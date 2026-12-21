begin;
alter table public.pfsa_admission_requests add column batch_name text references public.pfsa_batches(name),add column seat_expires_at timestamptz;
create function pfsa_private.batch_occupancy(batch_label text,excluded_email text default null) returns integer language sql stable security definer set search_path='' as $$
 select count(*)::integer from (
  select lower(btrim(email)) as identity from public.pfsa_profiles where cohort=batch_label
  union select lower(btrim(email)) from pfsa_private.enrollment_reservations where details->>'batch'=batch_label and expires_at>now()
  union select lower(btrim(email)) from public.pfsa_admission_requests where kind='internship' and batch_name=batch_label and review_status<>'rejected' and(payment_status='verified' or seat_expires_at>now())
 ) seats where excluded_email is null or identity<>lower(btrim(excluded_email));
$$;
create function pfsa_private.next_open_admission_batch(excluded_email text default null,at_time timestamptz default now()) returns jsonb language plpgsql security definer set search_path='' as $$
declare starts date;label text;occupied integer;closed jsonb:='[]'::jsonb;
begin
 select start_date into starts from public.pfsa_upcoming_batch(at_time);
 if starts<date '2027-01-01' then starts:=date '2027-01-01';end if;
 for i in 1..120 loop
  label:=to_char(starts,'MM/YYYY');
  insert into public.pfsa_batches(name,start_date,end_date,capacity) values(label,starts,starts+27,25) on conflict(name) do nothing;
  perform pg_advisory_xact_lock(hashtextextended('pfsa-internship-capacity:'||label,0));
  occupied:=pfsa_private.batch_occupancy(label,excluded_email);
  if occupied<25 then return jsonb_build_object('available_batch',jsonb_build_object('name',label,'start_date',starts,'capacity',25,'remaining',greatest(0,25-occupied),'enrollment_open',true),'closed_batches',closed);end if;
  closed:=closed||jsonb_build_array(jsonb_build_object('name',label,'start_date',starts,'capacity',25,'remaining',0,'enrollment_open',false));
  starts:=(starts+interval '1 month')::date;
 end loop;
 raise exception 'No batch seats are currently available. Contact the academy before paying.';
end $$;
create function pfsa_private.allocate_admission_batch(application_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare r public.pfsa_admission_requests;chosen jsonb;
begin
 select * into r from public.pfsa_admission_requests where id=application_id for update;
 if r.id is null or r.kind<>'internship' or r.review_status='rejected' then return;end if;
 if r.payment_status<>'verified' and r.created_at+interval '7 days'<=now() then return;end if;
 if r.batch_name is not null then
  perform pg_advisory_xact_lock(hashtextextended('pfsa-internship-capacity:'||r.batch_name,0));
  if (r.payment_status='verified' or r.seat_expires_at>now()) and pfsa_private.batch_occupancy(r.batch_name,r.email)<25 then return;end if;
 end if;
 chosen:=pfsa_private.next_open_admission_batch(r.email)->'available_batch';
 update public.pfsa_admission_requests set batch_name=chosen->>'name',seat_expires_at=case when r.payment_status='verified' then null else r.created_at+interval '7 days' end where id=r.id;
end $$;
create function public.pfsa_admission_availability() returns jsonb language sql security definer set search_path='' as $$select pfsa_private.next_open_admission_batch();$$;
create or replace function pfsa_private.assert_batch_seat(batch_name text,candidate_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare seat_limit integer;occupied integer;candidate_email text;
begin
 perform pg_advisory_xact_lock(hashtextextended('pfsa-internship-capacity:'||batch_name,0));
 select capacity into seat_limit from public.pfsa_batches where name=batch_name;
 if seat_limit is null then return;end if;
 select lower(email) into candidate_email from auth.users where id=candidate_id;
 if candidate_email is null then select lower(email) into candidate_email from pfsa_private.enrollment_reservations where token=candidate_id;end if;
 occupied:=pfsa_private.batch_occupancy(batch_name,candidate_email);
 if occupied>=seat_limit then raise exception 'Batch % is full (25 candidates). Please select the next available batch.',batch_name using errcode='23514';end if;
end $$;
create or replace function pfsa_private.guard_batch_reservation_capacity() returns trigger language plpgsql security definer set search_path='' as $$
declare occupied integer;seat_limit integer;
begin
 perform pg_advisory_xact_lock(hashtextextended('pfsa-internship-capacity:'||(new.details->>'batch'),0));
 select capacity into seat_limit from public.pfsa_batches where name=new.details->>'batch';
 if seat_limit is not null then
  occupied:=pfsa_private.batch_occupancy(new.details->>'batch',new.email);
  if occupied>=seat_limit then raise exception 'Batch % is full (25 candidates). Please select the next available batch.',new.details->>'batch' using errcode='23514';end if;
 end if;
 return new;
end $$;
revoke all on function pfsa_private.batch_occupancy(text,text),pfsa_private.next_open_admission_batch(text,timestamptz),pfsa_private.allocate_admission_batch(uuid),public.pfsa_admission_availability() from public,anon,authenticated;
grant execute on function public.pfsa_admission_availability() to service_role;
create or replace function public.pfsa_native_admission_submit(details jsonb,access_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.pfsa_admission_requests;fee numeric;
begin
 select * into r from public.pfsa_admission_requests where kind=details->>'kind' and programme=details->>'programme' and email=lower(btrim(details->>'email'));
 if r.id is not null then
  if r.token_hash=access_hash then perform pfsa_private.allocate_admission_batch(r.id);select * into r from public.pfsa_admission_requests where id=r.id;return to_jsonb(r);end if;
  raise exception 'An application already exists for this email and programme. Use your original application page or contact academy support. Do not pay again.';
 end if;
 select internship_fee into fee from public.pfsa_native_enrollment_settings where singleton;
 insert into public.pfsa_admission_requests(kind,programme,name,email,phone,city,country,institution,education,message,token_hash,amount,payment_status,cf_order_id)
 values(details->>'kind',details->>'programme',btrim(details->>'name'),lower(btrim(details->>'email')),btrim(details->>'phone'),btrim(details->>'city'),btrim(details->>'country'),btrim(coalesce(details->>'institution','')),btrim(coalesce(details->>'education','')),btrim(coalesce(details->>'message','')),access_hash,case when details->>'kind'='internship' then fee else null end,case when details->>'kind'='internship' then 'pending' else 'not_required' end,case when details->>'kind'='internship' then 'pfsa_adm_'||replace(gen_random_uuid()::text,'-','') else null end) returning * into r;
 perform pfsa_private.allocate_admission_batch(r.id);select * into r from public.pfsa_admission_requests where id=r.id;return to_jsonb(r);
exception when unique_violation then
 select * into r from public.pfsa_admission_requests where kind=details->>'kind' and programme=details->>'programme' and email=lower(btrim(details->>'email'));
 if r.id is not null and r.token_hash=access_hash then perform pfsa_private.allocate_admission_batch(r.id);select * into r from public.pfsa_admission_requests where id=r.id;return to_jsonb(r);end if;
 raise exception 'An application already exists. Contact academy support before submitting or paying again.';
end $$;

create or replace function public.pfsa_native_admission_confirm(provider_order text,provider_payment text,paid_amount numeric,paid_currency text) returns uuid language plpgsql security definer set search_path='' as $$
declare r public.pfsa_admission_requests;
begin
 select * into r from public.pfsa_admission_requests where cf_order_id=provider_order for update;
 if r.id is null or r.kind<>'internship' then raise exception 'Unknown internship payment order.';end if;
 if paid_currency<>'INR' or paid_amount<>r.amount or nullif(provider_payment,'') is null then raise exception 'Payment does not match this application.';end if;
 if r.payment_status='verified' then
  if r.cf_payment_id is distinct from provider_payment then raise exception 'A different payment is already recorded.';end if;
  perform pfsa_private.allocate_admission_batch(r.id);return r.id;
 end if;
 update public.pfsa_admission_requests set payment_status='verified',cf_payment_id=provider_payment,paid_at=now() where id=r.id;
 perform pfsa_private.allocate_admission_batch(r.id);return r.id;
end $$;
do $$declare app record;begin for app in select id from public.pfsa_admission_requests where kind='internship' and review_status<>'rejected' and(payment_status='verified' or created_at+interval '7 days'>now()) order by created_at,id loop perform pfsa_private.allocate_admission_batch(app.id);end loop;end $$;
commit;
