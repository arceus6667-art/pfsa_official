-- Run inside a transaction after pfsa-paid-enrollment.sql; always roll back fixtures.
do $$
declare admin_id uuid; candidate uuid:=gen_random_uuid(); reservation uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); legacy uuid; result boolean;
 profiles_before text; records_before text; credentials_before text;
begin
 select id into admin_id from auth.users where raw_app_meta_data->>'pfsa_role'='admin' limit 1;
 if admin_id is null then raise exception 'Fixture requires an existing administrator';end if;
 select md5(string_agg(row_to_json(p)::text,'' order by id)) into profiles_before from public.pfsa_profiles p;
 select md5(string_agg(row_to_json(r)::text,'' order by id)) into records_before from public.pfsa_records r;
 select md5(string_agg(id::text||coalesce(encrypted_password,'')||coalesce(raw_app_meta_data::text,''),'' order by id)) into credentials_before from auth.users;
 if exists(select 1 from auth.users u left join public.pfsa_enrollments e on e.user_id=u.id where e.user_id is null) then raise exception 'An existing user was not classified';end if;
 -- The Auth signup path cannot create a user, even with forged user_metadata.
 begin
 insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data) values(outsider,'unregistered-policy-test@example.invalid','{}','{"pfsa_role":"admin","account_class":"LEGACY_USER"}');
 raise exception 'Public identity guard failed';
 exception when insufficient_privilege then null;end;
 perform public.pfsa_reserve_enrollment(reservation,'paid-policy-test@example.invalid',jsonb_build_object('name','Policy Test Student','login_id','policy-test-unique','programme','mobile','batch','A2/2026','status','active','payment_confirmed',true,'profile_validated',true,'payment_reference','SYNTHETIC-TEST-NO-PAYMENT'),admin_id);
 candidate:=reservation;
 insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data) values(candidate,'paid-policy-test@example.invalid','{}','{}');
 if not exists(select 1 from public.pfsa_enrollments where user_id=candidate and account_class='PAID_ENROLLMENT_USER' and must_change_password and payment_confirmed and profile_validated) then raise exception 'Provisioned account metadata incorrect';end if;
 if not exists(select 1 from public.pfsa_profiles where id=candidate and cohort='A2/2026' and name='Policy Test Student') then raise exception 'Assigned profile incorrect';end if;
 if not exists(select 1 from public.pfsa_records where user_id=candidate and kind='application' and data->>'programme'='mobile') then raise exception 'Domain assignment failed';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',candidate,'role','authenticated','app_metadata','{}'::jsonb)::text,true);
 if public.pfsa_portal_authorized() then raise exception 'Temporary password bypassed authorization';end if;
 update public.pfsa_enrollments set must_change_password=false where user_id=candidate;
 if not public.pfsa_portal_authorized() then raise exception 'Validated paid account denied access';end if;
 update public.pfsa_enrollments set enrollment_status='suspended' where user_id=candidate;
 if public.pfsa_portal_authorized() then raise exception 'Suspended account allowed access';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider,'role','authenticated','app_metadata','{}'::jsonb)::text,true);
 if public.pfsa_portal_authorized() then raise exception 'Unknown identity allowed access';end if;
 begin perform public.pfsa_confirm_name('Unauthorized Student');raise exception 'Name RPC bypassed enrollment';exception when insufficient_privilege then null;end;
 select user_id into legacy from public.pfsa_enrollments where account_class='LEGACY_USER' and user_id<>admin_id limit 1;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',legacy,'role','authenticated','app_metadata','{}'::jsonb)::text,true);
 if not public.pfsa_portal_authorized() then raise exception 'Legacy account lost access';end if;
 -- Verify historical rows byte-for-byte excluding the dedicated fixture.
 if profiles_before is distinct from (select md5(string_agg(row_to_json(p)::text,'' order by id)) from public.pfsa_profiles p where id<>candidate) then raise exception 'Historical profiles changed';end if;
 if records_before is distinct from (select md5(string_agg(row_to_json(r)::text,'' order by id)) from public.pfsa_records r where user_id is distinct from candidate) then raise exception 'Historical records changed';end if;
 if credentials_before is distinct from (select md5(string_agg(id::text||coalesce(encrypted_password,'')||coalesce(raw_app_meta_data::text,''),'' order by id)) from auth.users where id<>candidate) then raise exception 'Existing credentials changed';end if;
end $$;
-- Actual RLS check as the client database role, with an unknown authenticated identity.
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000099","role":"authenticated","app_metadata":{"account_class":"LEGACY_USER"}}',true);
do $$ begin
 if exists(select 1 from public.pfsa_records) or exists(select 1 from public.pfsa_profiles) or exists(select 1 from public.pfsa_batches) or exists(select 1 from public.pfsa_notifications) or exists(select 1 from storage.objects where bucket_id='pfsa-files') then raise exception 'Unknown identity can read portal resources';end if;
 if has_function_privilege('authenticated','public.pfsa_reserve_enrollment(uuid,text,jsonb,uuid)','execute') or has_function_privilege('authenticated','public.pfsa_resolve_login(text)','execute') or has_function_privilege('authenticated','public.pfsa_choose_start(text,boolean,text,text)','execute') then raise exception 'Protected provisioning or retired registration RPC exposed';end if;
 begin
 insert into public.pfsa_profiles(id,name,email) values(auth.uid(),'Unauthorized','unauthorized@example.invalid');raise exception 'Unknown identity wrote a profile';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
select 'Enrollment policy: legacy preservation, paid provisioning, password gate, suspended / unknown identity denial, RLS and retired flows passed' as result;
