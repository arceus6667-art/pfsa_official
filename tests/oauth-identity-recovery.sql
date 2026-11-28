-- Run after the migration inside BEGIN; always ROLLBACK. Only synthetic fixtures are modified.
create temp table oauth_baseline as select
 (select md5(string_agg(row_to_json(record_row)::text,'' order by id)) from public.pfsa_records record_row) records,
 (select md5(string_agg(row_to_json(p)::text,'' order by id)) from public.pfsa_profiles p) profiles,
 (select md5(string_agg(row_to_json(e)::text,'' order by user_id)) from public.pfsa_enrollments e) enrollments;
do $$ declare staff uuid;owner_id uuid:=gen_random_uuid();foreign_id uuid:=gen_random_uuid();outsider uuid:=gen_random_uuid();r jsonb;original public.pfsa_enrollments;begin
 select id into staff from auth.users where raw_app_meta_data->>'pfsa_role'='admin' limit 1;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',staff,'role','authenticated')::text,true);
 perform public.pfsa_reserve_enrollment(owner_id,'oauth-owner@example.invalid',jsonb_build_object('name','OAuth Owner QA','login_id','oauth-owner-qa','programme','mobile','batch','A1/2026','status','active','payment_confirmed',true,'profile_validated',true,'payment_reference','SYNTHETIC-NO-PAYMENT'),staff);
 insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values(owner_id,'oauth-owner@example.invalid',now(),'{}','{}');
 update public.pfsa_enrollments set account_class='LEGACY_USER',must_change_password=false,payment_confirmed=false,profile_validated=false where user_id=owner_id;
 insert into pfsa_private.legacy_identity_registry(user_id,verified_email,enrollment_snapshot) select user_id,'oauth-owner@example.invalid',to_jsonb(e) from public.pfsa_enrollments e where user_id=owner_id;
 perform set_config('pfsa.test.oauth_owner',owner_id::text,true);
 perform set_config('pfsa.test.oauth_foreign',foreign_id::text,true);
 perform set_config('pfsa.test.oauth_outsider',outsider::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 r:=public.pfsa_resolve_portal_access();if r->>'authorized'<>'true' or r->>'dashboard'<>'/student' then raise exception 'Legacy required new paid flags';end if;
 select * into original from public.pfsa_enrollments where user_id=owner_id;
 delete from public.pfsa_enrollments where user_id=owner_id;
 r:=public.pfsa_resolve_portal_access();if r->>'authorized'<>'true' or not exists(select 1 from public.pfsa_enrollments where user_id=owner_id and row_to_json(pfsa_enrollments)::jsonb=to_jsonb(original)) then raise exception 'Original legacy enrollment not restored exactly';end if;
 update public.pfsa_enrollments set enrollment_status='suspended' where user_id=owner_id;
 if public.pfsa_resolve_portal_access()->>'status'<>'restricted' then raise exception 'Suspended account bypassed';end if;
 update public.pfsa_enrollments set enrollment_status='active' where user_id=owner_id;
 -- Even forged metadata cannot create an account outside the trusted Auth/reservation path.
 begin insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data) values(foreign_id,'OAUTH-OWNER@example.invalid','{"provider":"google"}','{"email_verified":true}');raise exception 'Untrusted insert allowed';exception when insufficient_privilege then null;end;
end $$;
-- The SQL connection cannot impersonate the Auth service role. Build isolated test identities via authorized reservations, then remove only their synthetic candidate rows.
do $$ declare uid uuid;staff uuid;address text;begin
 select id into staff from auth.users where raw_app_meta_data->>'pfsa_role'='admin' limit 1;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',staff,'role','authenticated')::text,true);
 foreach uid in array array[current_setting('pfsa.test.oauth_foreign')::uuid,current_setting('pfsa.test.oauth_outsider')::uuid] loop
  address:=case when uid=current_setting('pfsa.test.oauth_foreign')::uuid then 'OAUTH-OWNER@example.invalid' else 'oauth-outsider@example.invalid' end;
  perform public.pfsa_reserve_enrollment(uid,address,jsonb_build_object('name','OAuth Identity QA','login_id','oauth-id-'||left(uid::text,8),'programme','mobile','batch','A1/2026','status','active','payment_confirmed',true,'profile_validated',true,'payment_reference','SYNTHETIC-NO-PAYMENT'),staff);
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values(uid,address,now(),'{"provider":"google","providers":["google"]}','{"pfsa_role":"admin","account_class":"LEGACY_USER"}');
  delete from public.pfsa_records where user_id=uid;
  delete from public.pfsa_profiles where id=uid;
  delete from public.pfsa_enrollments where user_id=uid;
 end loop;
end $$;
insert into auth.identities(id,user_id,provider_id,provider,identity_data) values
 (gen_random_uuid(),current_setting('pfsa.test.oauth_foreign')::uuid,'google-owner-qa','google','{"sub":"google-owner-qa","email":"OAUTH-OWNER@example.invalid","email_verified":true}'),
 (gen_random_uuid(),current_setting('pfsa.test.oauth_outsider')::uuid,'google-outsider-qa','google','{"sub":"google-outsider-qa","email":"oauth-outsider@example.invalid","email_verified":true}');
do $$ declare owner_id uuid:=current_setting('pfsa.test.oauth_owner')::uuid;foreign_id uuid:=current_setting('pfsa.test.oauth_foreign')::uuid;outsider uuid:=current_setting('pfsa.test.oauth_outsider')::uuid;r jsonb;staff uuid;begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',foreign_id,'role','authenticated')::text,true);
 r:=public.pfsa_resolve_portal_access();if r->>'status'<>'identity_conflict' then raise exception 'Different UUID with verified matching email was not held for ownership review';end if;
 if public.pfsa_portal_authorized() then raise exception 'Identity alone granted internship privileges';end if;
 if exists(select 1 from public.pfsa_enrollments where user_id=foreign_id) or exists(select 1 from public.pfsa_profiles where id=foreign_id) or exists(select 1 from public.pfsa_records where user_id=foreign_id) then raise exception 'Duplicate candidate created';end if;
 insert into auth.identities(id,user_id,provider_id,provider,identity_data) values(gen_random_uuid(),owner_id,'conflicting-google-sub','google','{"email":"oauth-owner@example.invalid","email_verified":true}');
 if public.pfsa_resolve_portal_access()->>'status'<>'identity_conflict' then raise exception 'Conflicting Google identity overwritten';end if;
 delete from auth.identities where user_id=owner_id and provider='google';
 update auth.identities set identity_data=identity_data||'{"email_verified":false}'::jsonb where user_id=foreign_id;
 if public.pfsa_resolve_portal_access()->>'status'<>'email_unverified' then raise exception 'Unverified provider email trusted';end if;
 update auth.identities set identity_data=identity_data||'{"email_verified":true}'::jsonb where user_id=foreign_id;
 insert into pfsa_private.legacy_identity_registry(user_id,verified_email,enrollment_snapshot) select outsider,verified_email,enrollment_snapshot from pfsa_private.legacy_identity_registry where user_id=owner_id;
 if public.pfsa_resolve_portal_access()->>'status'<>'identity_conflict' then raise exception 'Ambiguous email lookup accepted';end if;
 delete from pfsa_private.legacy_identity_registry where user_id=outsider;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider,'role','authenticated','app_metadata',jsonb_build_object('pfsa_role','admin'))::text,true);
 r:=public.pfsa_resolve_portal_access();if r->>'status'<>'unregistered' or r->>'authorized'<>'false' then raise exception 'Unknown Google identity gained access';end if;
 select id into staff from auth.users where raw_app_meta_data->>'pfsa_role'='admin' limit 1;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',staff,'role','authenticated')::text,true);
 r:=public.pfsa_resolve_portal_access();if r->>'dashboard'<>'/admin' or r->>'authorized'<>'true' then raise exception 'Admin lost access';end if;
 if exists(select 1 from oauth_baseline where records is distinct from (select md5(string_agg(row_to_json(record_row)::text,'' order by id)) from public.pfsa_records record_row where record_row.user_id is distinct from owner_id)) then raise exception 'Historical records changed';end if;
 if exists(select 1 from oauth_baseline where profiles is distinct from (select md5(string_agg(row_to_json(p)::text,'' order by id)) from public.pfsa_profiles p where p.id<>owner_id)) then raise exception 'Historical profiles changed';end if;
 if exists(select 1 from oauth_baseline where enrollments is distinct from (select md5(string_agg(row_to_json(e)::text,'' order by user_id)) from public.pfsa_enrollments e where e.user_id<>owner_id)) then raise exception 'Historical enrollments changed';end if;
end $$;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('pfsa.test.oauth_outsider'),'role','authenticated')::text,true);
set local role authenticated;
do $$begin
 if exists(select 1 from public.pfsa_records) or exists(select 1 from public.pfsa_profiles) then raise exception 'Unknown Google identity bypassed RLS';end if;
 begin perform 1 from pfsa_private.legacy_identity_registry;raise exception 'Registry exposed';exception when insufficient_privilege then null;end;
 if has_function_privilege('anon','public.pfsa_resolve_portal_access()','execute') then raise exception 'Anonymous lookup exposed';end if;
end $$;
reset role;
select 'PASS: UUID-first legacy access, no paid-field requirement, exact legacy recovery, verified case-insensitive Google ownership, conflict rejection, unregistered identity denial, admin routing, private registry, RLS and historical preservation' as result;
rollback;
