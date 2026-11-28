begin;
create or replace function public.pfsa_resolve_portal_access() returns jsonb language plpgsql security definer set search_path='' as $$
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
 -- A distinct Auth UUID already exists for this verified email. Do not guess, move or overwrite identity ownership.
 return jsonb_build_object('authorized',false,'status','identity_conflict');
end $$;
drop function public.pfsa_audit_identity_reconciliation(uuid);
commit;
