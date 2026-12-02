-- Optional per-candidate start gate. NULL preserves every existing candidate's rules.
alter table public.pfsa_enrollments add column submission_available_at timestamptz;

create function pfsa_private.enforce_candidate_submission_date()
returns trigger language plpgsql set search_path='' as $gate$
declare opens_at timestamptz;
begin
 select e.submission_available_at into opens_at from public.pfsa_enrollments e where e.user_id=new.user_id;
 if opens_at is not null and clock_timestamp()<opens_at then
  raise exception 'Task submissions open on % (Asia/Kolkata). You can use the rest of your portal now.',to_char(opens_at at time zone 'Asia/Kolkata','DD Month YYYY HH24:MI') using errcode='42501';
 end if;
 return new;
end $gate$;
revoke all on function pfsa_private.enforce_candidate_submission_date() from public,anon,authenticated;
create trigger pfsa_00_candidate_submission_date before insert on public.pfsa_records for each row when(new.kind='submission') execute function pfsa_private.enforce_candidate_submission_date();
