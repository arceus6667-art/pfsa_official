create or replace function pfsa_private.next_open_admission_batch(excluded_email text default null,at_time timestamptz default now()) returns jsonb language plpgsql security definer set search_path='' as $$
declare starts date;label text;occupied integer;closed jsonb:='[]'::jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('pfsa-admission-allocation',0));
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
create or replace function pfsa_private.allocate_admission_batch(application_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare r public.pfsa_admission_requests;chosen jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('pfsa-admission-allocation',0));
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
create index pfsa_admission_batch_seats_idx on public.pfsa_admission_requests(batch_name,lower(email)) where kind='internship' and review_status<>'rejected';
