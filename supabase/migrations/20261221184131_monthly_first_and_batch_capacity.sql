begin;
alter table public.pfsa_batches add column capacity integer check(capacity is null or capacity=25);
update public.pfsa_batches set start_date=date '2027-01-01',end_date=date '2027-01-28',capacity=25 where name='01/2027' and not exists(select 1 from public.pfsa_profiles where cohort='01/2027');
alter table public.pfsa_batches alter column capacity set default 25;
alter table public.pfsa_batches add constraint pfsa_monthly_batch_dates check(start_date<date '2027-01-01' or(capacity=25 and extract(day from start_date)=1 and end_date=start_date+27));
create or replace function public.pfsa_upcoming_batch(at_time timestamptz default now()) returns table(name text,start_date date,end_date date) language plpgsql stable set search_path='' as $$
declare local_time timestamp:=at_time at time zone 'Asia/Kolkata';starts date;label text;
begin
 if at_time<'2026-11-17T00:00:00+05:30'::timestamptz then starts:=date '2026-11-17';label:='A1/2026';
 elsif at_time<'2026-12-15T00:00:00+05:30'::timestamptz then starts:=date '2026-12-15';label:='A2/2026';
 else starts:=(date_trunc('month',local_time)+interval '1 month')::date;label:=to_char(starts,'MM/YYYY');end if;
 return query select label,starts,starts+27;
end $$;
create function pfsa_private.assert_batch_seat(batch_name text,candidate_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare seat_limit integer;occupied integer;
begin
 perform pg_advisory_xact_lock(hashtextextended('pfsa-internship-capacity:'||batch_name,0));
 select capacity into seat_limit from public.pfsa_batches where name=batch_name;
 if seat_limit is null then return;end if;
 select count(*) into occupied from (
  select lower(email) as identity from public.pfsa_profiles where cohort=batch_name and id is distinct from candidate_id
  union
  select lower(email) from pfsa_private.enrollment_reservations where details->>'batch'=batch_name and expires_at>now() and token is distinct from candidate_id
 ) seats;
 if occupied>=seat_limit then raise exception 'Batch % is full (25 candidates). Please select another batch before provisioning access.',batch_name using errcode='23514';end if;
end $$;
create function pfsa_private.guard_batch_profile_capacity() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if TG_OP='INSERT' then perform pfsa_private.assert_batch_seat(new.cohort,new.id);
 elsif new.cohort is distinct from old.cohort then perform pfsa_private.assert_batch_seat(new.cohort,new.id);end if;
 return new;
end $$;
create function pfsa_private.guard_batch_reservation_capacity() returns trigger language plpgsql security definer set search_path='' as $$
begin perform pfsa_private.assert_batch_seat(new.details->>'batch',new.token);return new;end $$;
create trigger pfsa_zz_profile_capacity before insert or update of cohort on public.pfsa_profiles for each row execute function pfsa_private.guard_batch_profile_capacity();
create trigger pfsa_reservation_capacity before insert on pfsa_private.enrollment_reservations for each row execute function pfsa_private.guard_batch_reservation_capacity();
revoke all on function pfsa_private.assert_batch_seat(text,uuid),pfsa_private.guard_batch_profile_capacity(),pfsa_private.guard_batch_reservation_capacity() from public,anon,authenticated;
select pfsa_private.ensure_upcoming_batch();
commit;
