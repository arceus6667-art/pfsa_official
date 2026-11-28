-- Transaction-only synthetic accounts. Run BEFORE the migration in a single ROLLBACK test.
begin;
create temp table cf_fixtures(kind text primary key,id uuid not null,email text not null);
create temp table cf_baseline as select
 (select md5(string_agg(row_to_json(r)::text,'' order by id)) from public.pfsa_records r) records,
 (select md5(string_agg(row_to_json(p)::text,'' order by id)) from public.pfsa_profiles p) profiles,
 (select md5(string_agg(row_to_json(e)::text,'' order by user_id)) from public.pfsa_enrollments e) enrollments,
 (select md5(string_agg(id::text||coalesce(encrypted_password,'')||coalesce(raw_app_meta_data::text,''),'' order by id)) from auth.users) credentials;
do $$ declare administrator uuid;uid uuid;k text;w integer;payment uuid;begin
 select id into administrator from auth.users where raw_app_meta_data->>'pfsa_role'='admin' limit 1;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',administrator,'role','authenticated','app_metadata',jsonb_build_object('pfsa_role','admin'))::text,true);
 perform set_config('pfsa.test.admin',administrator::text,true);
 foreach k in array array['legacy','paid','partial','other'] loop
  uid:=gen_random_uuid();
  perform public.pfsa_reserve_enrollment(uid,'cashfree-'||k||'@example.invalid',jsonb_build_object('name','Cashfree Test '||k,'login_id','cashfree-test-'||k,'programme','mobile','batch','A1/2026','status','active','payment_confirmed',true,'profile_validated',true,'payment_reference','NO-REAL-ENROLLMENT-PAYMENT-'||k),administrator);
  insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data) values(uid,'cashfree-'||k||'@example.invalid','{}',jsonb_build_object('name','Cashfree Test '||k));
  update public.pfsa_enrollments set must_change_password=false,account_class=case when k='paid' then 'PAID_ENROLLMENT_USER' else 'LEGACY_USER' end where user_id=uid;
  insert into cf_fixtures values(k,uid,'cashfree-'||k||'@example.invalid');
  perform set_config('pfsa.test.'||k,uid::text,true);
  for w in 1..4 loop
   insert into public.pfsa_records(kind,user_id,data) values('submission',uid,jsonb_build_object('programme','mobile','week',w,'status','submitted','description','Synthetic transaction-only test submission'));
  end loop;
  if k='partial' then
   insert into public.pfsa_records(kind,user_id,data) values('payment',uid,jsonb_build_object('programme','mobile','package','experience','amount',350,'status','pending','price_version',public.pfsa_pricing_version(),'utr','TEST-ONLY-HISTORICAL','terms_accepted',1,'terms_version','PFSA-DOCUMENTS-2026-11-12')) returning id into payment;
   update public.pfsa_records set data=data||'{"status":"approved"}'::jsonb where id=payment;
  end if;
 end loop;
end $$;
