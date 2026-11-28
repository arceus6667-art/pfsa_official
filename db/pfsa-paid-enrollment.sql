-- Additive enrollment policy. No existing credentials or learning records are rewritten.
begin;
create table public.pfsa_enrollments (
 user_id uuid primary key references auth.users(id) on delete cascade,
 account_class text not null check(account_class in ('LEGACY_USER','PAID_ENROLLMENT_USER')),
 login_id text check(login_id ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{2,63}$'),
 enrollment_status text not null default 'active' check(enrollment_status in ('active','pending','suspended')),
 must_change_password boolean not null default false,
 payment_confirmed boolean not null default false,
 profile_validated boolean not null default false,
 payment_reference text, provisioned_by uuid references auth.users(id), created_at timestamptz not null default now()
);
create unique index pfsa_enrollment_login_unique on public.pfsa_enrollments(lower(login_id)) where login_id is not null;
insert into public.pfsa_enrollments(user_id,account_class) select id,'LEGACY_USER' from auth.users;
update public.pfsa_enrollments set login_id='admin123' where user_id=(select id from auth.users where lower(email)='admin@skillsetgoedutech.in');
alter table public.pfsa_enrollments enable row level security;
create function pfsa_private.is_enrollment_admin() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users where id=auth.uid() and raw_app_meta_data->>'pfsa_role'='admin');
$$;
revoke all on function pfsa_private.is_enrollment_admin() from public;
grant execute on function pfsa_private.is_enrollment_admin() to authenticated,service_role;
create function public.pfsa_portal_authorized() returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and (pfsa_private.is_enrollment_admin() or exists(select 1 from public.pfsa_enrollments e where e.user_id=auth.uid() and e.enrollment_status='active' and not e.must_change_password));
$$;
revoke all on function public.pfsa_portal_authorized() from public,anon;
grant execute on function public.pfsa_portal_authorized() to authenticated;
create policy enrollment_read on public.pfsa_enrollments for select to authenticated using(user_id=(select auth.uid()) or (select pfsa_private.is_enrollment_admin()));
grant select on public.pfsa_enrollments to authenticated;
grant all on public.pfsa_enrollments to service_role;
create function public.pfsa_access_status() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('authorized',public.pfsa_portal_authorized(),'must_change_password',coalesce((select must_change_password from public.pfsa_enrollments where user_id=auth.uid()),false),'account_class',(select account_class from public.pfsa_enrollments where user_id=auth.uid()),'enrollment_status',(select enrollment_status from public.pfsa_enrollments where user_id=auth.uid()));
$$;
revoke all on function public.pfsa_access_status() from public,anon;
grant execute on function public.pfsa_access_status() to authenticated;
-- Restrictive policies apply in addition to existing ownership / administrator rules.
do $$ declare t text; begin
 foreach t in array array['pfsa_profiles','pfsa_records','pfsa_batches','pfsa_start_selections','pfsa_email_jobs','pfsa_support_replies','pfsa_support_reads','pfsa_domain_changes','pfsa_notifications','pfsa_notification_receipts'] loop
 execute format('create policy pfsa_enrollment_required on public.%I as restrictive for all to authenticated using ((select public.pfsa_portal_authorized())) with check ((select public.pfsa_portal_authorized()))',t);
 end loop;
end $$;
create policy pfsa_enrollment_required on storage.objects as restrictive for all to authenticated using(bucket_id<>'pfsa-files' or (select public.pfsa_portal_authorized())) with check(bucket_id<>'pfsa-files' or (select public.pfsa_portal_authorized()));
-- Guard the existing SECURITY DEFINER entry points which otherwise bypass RLS.
do $$ declare f record; definition text; begin
 for f in select oid from pg_proc where pronamespace='public'::regnamespace and proname in ('pfsa_confirm_name','pfsa_ensure_programme_notice','pfsa_mark_support_read') loop
 definition:=pg_get_functiondef(f.oid);
 definition:=regexp_replace(definition,'\mbegin\M',E'begin\n if not public.pfsa_portal_authorized() then raise exception ''Enrollment authorization required.'' using errcode=''42501''; end if;', 'i');
 execute definition;
 end loop;
end $$;
create table public.pfsa_enrollment_settings (
 singleton boolean primary key default true check(singleton),
 form_url text not null check(form_url ~ '^https://(forms\.gle/|docs\.google\.com/forms/)'),
 updated_at timestamptz not null default now()
);
insert into public.pfsa_enrollment_settings(form_url) values('https://forms.gle/Q3NUwxC8e2dmo4sD8');
alter table public.pfsa_enrollment_settings enable row level security;
create policy enrollment_settings_read on public.pfsa_enrollment_settings for select to anon,authenticated using(true);
create policy enrollment_settings_admin on public.pfsa_enrollment_settings for update to authenticated using((select pfsa_private.is_enrollment_admin())) with check((select pfsa_private.is_enrollment_admin()));
grant select on public.pfsa_enrollment_settings to anon,authenticated;
grant update(form_url,updated_at) on public.pfsa_enrollment_settings to authenticated;
-- Service-only, short-lived provisioning reservations. Only the Auth Admin API can assign a user UUID.
create table pfsa_private.enrollment_reservations (
 token uuid primary key, email text not null, details jsonb not null, admin_id uuid not null,
 user_id uuid, expires_at timestamptz not null default now()+interval '5 minutes'
);
alter table pfsa_private.enrollment_reservations enable row level security;
revoke all on pfsa_private.enrollment_reservations from public,anon,authenticated;
create function public.pfsa_reserve_enrollment(token uuid, email_address text, details jsonb, administrator uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from auth.users where id=administrator and raw_app_meta_data->>'pfsa_role'='admin') then raise exception 'Administrator required';end if;
 if details->>'login_id' !~ '^[A-Za-z0-9][A-Za-z0-9_.-]{2,63}$' or details->>'login_id' is null then raise exception 'Enter a valid User ID.';end if;
 if exists(select 1 from public.pfsa_enrollments where lower(login_id)=lower(details->>'login_id')) then raise exception 'User ID is already assigned.';end if;
 if details->>'programme' not in ('computer-cyber','mobile','network','cloud','database','iot') or details->>'programme' is null then raise exception 'Select a domain.';end if;
 if not exists(select 1 from public.pfsa_batches where name=details->>'batch') then raise exception 'Select an existing batch.';end if;
 if details->>'status' not in ('active','pending','suspended') or details->>'status' is null then raise exception 'Select an enrollment status.';end if;
 if details->>'payment_confirmed' is distinct from 'true' or details->>'profile_validated' is distinct from 'true' or nullif(btrim(details->>'payment_reference'),'') is null then raise exception 'Confirm payment and validate the profile before provisioning.';end if;
 if char_length(btrim(details->>'name')) not between 2 and 120 or details->>'name' is null then raise exception 'Enter a valid full name.';end if;
 delete from pfsa_private.enrollment_reservations where expires_at<now();
 insert into pfsa_private.enrollment_reservations(token,email,details,admin_id) values(token,lower(btrim(email_address)),details,administrator);
end $$;
revoke all on function public.pfsa_reserve_enrollment(uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.pfsa_reserve_enrollment(uuid,text,jsonb,uuid) to service_role;
create function pfsa_private.guard_new_identity() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update pfsa_private.enrollment_reservations set user_id=new.id where token=new.id and email=lower(new.email) and expires_at>now() and user_id is null;
 if not found then raise exception 'Updated Internship Enrollment Policy: complete official enrollment before portal access.' using errcode='42501';end if;
 return new;
end $$;
create trigger pfsa_enrollment_identity_guard before insert on auth.users for each row execute function pfsa_private.guard_new_identity();
create function pfsa_private.install_paid_enrollment() returns trigger language plpgsql security definer set search_path='' as $$
declare r pfsa_private.enrollment_reservations; starts date; original_claims text:=current_setting('request.jwt.claims',true); begin
 select * into r from pfsa_private.enrollment_reservations where user_id=new.id;
 if not found then return new;end if;
 -- The reservation was created by the service after validating this administrator.
 -- Scope the existing offer / audit triggers to that administrator, then restore claims.
 perform set_config('request.jwt.claims',jsonb_build_object('sub',r.admin_id,'role','authenticated','app_metadata',jsonb_build_object('pfsa_role','admin'))::text,true);
 select start_date into starts from public.pfsa_batches where name=r.details->>'batch';
 insert into public.pfsa_enrollments(user_id,account_class,login_id,enrollment_status,must_change_password,payment_confirmed,profile_validated,payment_reference,provisioned_by)
 values(new.id,'PAID_ENROLLMENT_USER',r.details->>'login_id',r.details->>'status',true,true,true,r.details->>'payment_reference',r.admin_id);
 insert into public.pfsa_profiles(id,name,email,cohort,start_date,name_confirmed_at) values(new.id,btrim(r.details->>'name'),new.email,r.details->>'batch',starts,now());
 insert into public.pfsa_records(kind,user_id,data) values('application',new.id,jsonb_build_object('programme',r.details->>'programme','status','approved'));
 insert into public.pfsa_start_selections(user_id,programme,mode,terms_version,start_at,legacy_access) values(new.id,r.details->>'programme','regular','PFSA-PAID-ENROLLMENT-2026-11-29',starts::timestamp at time zone 'Asia/Kolkata',false);
 delete from pfsa_private.enrollment_reservations where token=r.token;
 perform set_config('request.jwt.claims',coalesce(nullif(original_claims,''),'{}'),true);
 return new;
end $$;
create trigger pfsa_install_paid_enrollment after insert on auth.users for each row execute function pfsa_private.install_paid_enrollment();
-- Login resolution is only available to the server, never a public email-directory RPC.
create function public.pfsa_resolve_login(identifier text) returns text language sql stable security definer set search_path='' as $$
 select u.email from public.pfsa_enrollments e join auth.users u on u.id=e.user_id where lower(e.login_id)=lower(btrim(identifier)) limit 1;
$$;
revoke all on function public.pfsa_resolve_login(text) from public,anon,authenticated;
grant execute on function public.pfsa_resolve_login(text) to service_role;
create table pfsa_private.login_attempts(fingerprint text primary key, attempts integer not null, window_start timestamptz not null);
alter table pfsa_private.login_attempts enable row level security;
revoke all on pfsa_private.login_attempts from public,anon,authenticated;
create function public.pfsa_login_attempt(fingerprint text) returns boolean language plpgsql security definer set search_path='' as $$
declare hits integer; begin
 delete from pfsa_private.login_attempts where window_start<now()-interval '1 day';
 insert into pfsa_private.login_attempts as a values(fingerprint,1,now()) on conflict on constraint login_attempts_pkey do update
 set attempts=case when a.window_start<now()-interval '10 minutes' then 1 else a.attempts+1 end,
 window_start=case when a.window_start<now()-interval '10 minutes' then now() else a.window_start end returning attempts into hits;
 return hits<=12;
end $$;
revoke all on function public.pfsa_login_attempt(text) from public,anon,authenticated;
grant execute on function public.pfsa_login_attempt(text) to service_role;
-- Password completion is implemented by the service endpoint; only it may update this flag.
-- Retire registration / early-purchase RPCs. Existing selections and payments remain intact.
revoke execute on function public.pfsa_choose_start(text,boolean,text,text) from public,anon,authenticated;
revoke execute on function pfsa_private.choose_start(text,boolean,text,text) from public,anon,authenticated;
revoke execute on function public.pfsa_upgrade_a2_early_start(boolean,text,text) from public,anon,authenticated;
revoke execute on function pfsa_private.upgrade_a2_early_start(boolean,text,text) from public,anon,authenticated;
-- Existing legacy candidates who had not picked a start mode keep normal learning access.
create function public.pfsa_ensure_legacy_start() returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.pfsa_portal_authorized() then raise exception 'Enrollment authorization required.' using errcode='42501';end if;
 insert into public.pfsa_start_selections(user_id,programme,mode,terms_version,start_at,legacy_access)
 select a.user_id,a.data->>'programme','regular','PFSA-LEGACY-ACCESS',coalesce(p.start_date,date '2026-11-17')::timestamp at time zone 'Asia/Kolkata',true
 from public.pfsa_records a join public.pfsa_profiles p on p.id=a.user_id join public.pfsa_enrollments e on e.user_id=a.user_id
 where a.user_id=auth.uid() and a.kind='application' and a.data->>'status'='approved' and e.account_class='LEGACY_USER' on conflict(user_id) do nothing;
end $$;
revoke all on function public.pfsa_ensure_legacy_start() from public,anon;
grant execute on function public.pfsa_ensure_legacy_start() to authenticated;
-- Stop new early-price payment records even if an obsolete client is used.
create function pfsa_private.reject_retired_enrollment() returns trigger language plpgsql set search_path='' as $$
begin
 if new.kind='payment' and new.data->>'order_type'='early_start' then raise exception 'Early Bird registration is no longer available.';end if;
 if new.kind='application' and current_user not in ('postgres','supabase_admin','service_role') and not pfsa_private.is_enrollment_admin() and not exists(select 1 from public.pfsa_enrollments where user_id=auth.uid() and account_class='LEGACY_USER' and public.pfsa_portal_authorized()) then raise exception 'Only administrators can provision a paid internship.' using errcode='42501';end if;
 return new;
end $$;
create trigger pfsa_01_enrollment_policy before insert on public.pfsa_records for each row execute function pfsa_private.reject_retired_enrollment();
-- Hide the obsolete Early Bird announcement without deleting notification history.
create policy pfsa_retired_enrollment_notice on public.pfsa_notifications as restrictive for select to authenticated using(system_key is distinct from 'pfsa-a2-submission-window-v1' or (select pfsa_private.is_enrollment_admin()));
commit;
