-- Preserve canonical account UUIDs, credentials and all learning/financial rows.
begin;
create table pfsa_private.legacy_identity_registry(
 user_id uuid primary key references auth.users(id) on delete cascade,
 verified_email text not null,
 enrollment_snapshot jsonb not null,
 captured_at timestamptz not null default now()
);
create index legacy_identity_email_idx on pfsa_private.legacy_identity_registry(verified_email);
insert into pfsa_private.legacy_identity_registry(user_id,verified_email,enrollment_snapshot)
select u.id,lower(btrim(u.email)),to_jsonb(e) from auth.users u join public.pfsa_enrollments e on e.user_id=u.id
where e.account_class='LEGACY_USER' and nullif(btrim(u.email),'') is not null;
create table pfsa_private.identity_reconciliation_audit(
 id bigint generated always as identity primary key,
 source_user uuid not null references auth.users(id) on delete cascade,
 canonical_user uuid not null references auth.users(id) on delete cascade,
 action text not null,created_at timestamptz not null default now()
);
alter table pfsa_private.legacy_identity_registry enable row level security;
alter table pfsa_private.identity_reconciliation_audit enable row level security;
revoke all on pfsa_private.legacy_identity_registry,pfsa_private.identity_reconciliation_audit from public,anon,authenticated;

-- Auth may create an unprivileged Google identity, never an internship account.
-- Only the trusted Auth database role can identify this provider at insertion.
create or replace function pfsa_private.guard_new_identity() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update pfsa_private.enrollment_reservations set user_id=new.id where token=new.id and email=lower(new.email) and expires_at>now() and user_id is null;
 if found then return new;end if;
 if (session_user='supabase_auth_admin' or current_setting('role',true)='supabase_auth_admin') and new.raw_app_meta_data->>'provider'='google' then return new;end if;
 raise exception 'Updated Internship Enrollment Policy: complete official enrollment before portal access.' using errcode='42501';
end $$;

create function public.pfsa_resolve_portal_access() returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();u auth.users;e public.pfsa_enrollments;legacy pfsa_private.legacy_identity_registry;matches integer;google_sub text;target auth.users;
begin
 if uid is null then raise exception 'Sign in before verifying your account.' using errcode='42501';end if;
 select * into u from auth.users where id=uid;
 if not found then return jsonb_build_object('authorized',false,'status','identity_missing');end if;
 -- UUID and actual administrator role are authoritative. No payment requirement for legacy accounts.
 if pfsa_private.is_enrollment_admin() then return jsonb_build_object('authorized',true,'status','authorized','dashboard','/admin','must_change_password',false,'account_class','LEGACY_USER','enrollment_status','active');end if;
 select * into e from public.pfsa_enrollments where user_id=uid;
 if not found then
  select * into legacy from pfsa_private.legacy_identity_registry where user_id=uid;
  if found then
   if u.email_confirmed_at is null or legacy.verified_email<>lower(btrim(u.email)) then return jsonb_build_object('authorized',false,'status','identity_conflict');end if;
   -- Restore only the original, server-captured legacy enrollment. Never invent paid flags or move records.
   perform pg_advisory_xact_lock(hashtextextended(uid::text||':identity-recovery',0));
   insert into public.pfsa_enrollments select * from jsonb_populate_record(null::public.pfsa_enrollments,legacy.enrollment_snapshot) on conflict(user_id) do nothing;
   insert into pfsa_private.identity_reconciliation_audit(source_user,canonical_user,action) values(uid,uid,'restored_original_legacy_enrollment');
   select * into e from public.pfsa_enrollments where user_id=uid;
  end if;
 end if;
 if e.user_id is not null then
  if e.enrollment_status<>'active' then return jsonb_build_object('authorized',false,'status','restricted','enrollment_status',e.enrollment_status);end if;
  if e.must_change_password then return jsonb_build_object('authorized',false,'status','password_change','must_change_password',true,'account_class',e.account_class,'enrollment_status',e.enrollment_status);end if;
  return jsonb_build_object('authorized',true,'status','authorized','dashboard','/student','must_change_password',false,'account_class',e.account_class,'enrollment_status',e.enrollment_status);
 end if;
 -- Email fallback is self-only and comes from server-verified Google identity data, never user_metadata or an email argument.
 if u.email_confirmed_at is null or nullif(btrim(u.email),'') is null then return jsonb_build_object('authorized',false,'status','email_unverified');end if;
 select provider_id into google_sub from auth.identities where user_id=uid and provider='google' and identity_data->>'email_verified'='true' and lower(btrim(identity_data->>'email'))=lower(btrim(u.email)) limit 1;
 if google_sub is null then return jsonb_build_object('authorized',false,'status',case when exists(select 1 from pfsa_private.legacy_identity_registry where verified_email=lower(btrim(u.email))) then 'email_unverified' else 'unregistered' end);end if;
 select count(*) into matches from pfsa_private.legacy_identity_registry where verified_email=lower(btrim(u.email));
 if matches=0 then return jsonb_build_object('authorized',false,'status','unregistered');end if;
 if matches<>1 then return jsonb_build_object('authorized',false,'status','identity_conflict');end if;
 select * into legacy from pfsa_private.legacy_identity_registry where verified_email=lower(btrim(u.email));
 select * into target from auth.users where id=legacy.user_id;
 if target.id is null or target.email_confirmed_at is null or lower(btrim(target.email)) is distinct from legacy.verified_email or target.raw_app_meta_data->>'pfsa_role'='admin'
  or exists(select 1 from public.pfsa_profiles where id=uid)
  or exists(select 1 from public.pfsa_records where user_id=uid)
  or exists(select 1 from public.pfsa_profiles where lower(btrim(email))=legacy.verified_email and id<>legacy.user_id)
  or exists(select 1 from public.pfsa_profiles where id=legacy.user_id and lower(btrim(email))<>legacy.verified_email)
  or exists(select 1 from auth.identities where user_id=legacy.user_id and provider='google' and provider_id<>google_sub)
 then return jsonb_build_object('authorized',false,'status','identity_conflict');end if;
 select * into e from public.pfsa_enrollments where user_id=legacy.user_id;
 if (e.user_id is not null and (e.account_class<>'LEGACY_USER' or e.enrollment_status<>'active' or e.must_change_password))
  or (e.user_id is null and (legacy.enrollment_snapshot->>'enrollment_status'<>'active' or (legacy.enrollment_snapshot->>'must_change_password')::boolean))
 then return jsonb_build_object('authorized',false,'status','identity_conflict');end if;
 -- The service can establish a canonical session after repeating this check. No rows or identities are reassigned.
 return jsonb_build_object('authorized',false,'status','reconcile_required','canonical_user_id',legacy.user_id);
end $$;
revoke all on function public.pfsa_resolve_portal_access() from public,anon;
grant execute on function public.pfsa_resolve_portal_access() to authenticated;

create function public.pfsa_audit_identity_reconciliation(canonical uuid) returns void language plpgsql security definer set search_path='' as $$
declare resolution jsonb;begin
 resolution:=public.pfsa_resolve_portal_access();
 if resolution->>'status'<>'reconcile_required' or resolution->>'canonical_user_id' is distinct from canonical::text then raise exception 'Identity reconciliation is not authorized.' using errcode='42501';end if;
 insert into pfsa_private.identity_reconciliation_audit(source_user,canonical_user,action) values(auth.uid(),canonical,'verified_google_email_canonical_session');
end $$;
revoke all on function public.pfsa_audit_identity_reconciliation(uuid) from public,anon;
grant execute on function public.pfsa_audit_identity_reconciliation(uuid) to authenticated;
commit;
