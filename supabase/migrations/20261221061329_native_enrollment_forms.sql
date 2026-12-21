begin;
create table public.pfsa_native_enrollment_settings(singleton boolean primary key default true check(singleton),internship_fee numeric(10,2) not null default 1000 check(internship_fee>=1));
insert into public.pfsa_native_enrollment_settings(singleton,internship_fee) values(true,1000);
create table public.pfsa_admission_requests(
 id uuid primary key default gen_random_uuid(),kind text not null check(kind in('internship','course')),programme text not null,
 name text not null check(length(name) between 2 and 120),email text not null check(length(email)<=254 and email=lower(btrim(email))),
 phone text not null check(length(phone) between 8 and 20),city text not null check(length(city) between 1 and 100),country text not null check(length(country) between 1 and 100),
 institution text not null default '' check(length(institution)<=200),education text not null default '' check(length(education)<=200),message text not null default '' check(length(message)<=2000),
 token_hash text not null check(token_hash ~ '^[a-f0-9]{64}$'),amount numeric(10,2),payment_status text not null check(payment_status in('not_required','pending','verified')),
 review_status text not null default 'submitted' check(review_status in('submitted','under_review','approved','rejected')),admin_notes text not null default '' check(length(admin_notes)<=2000),
 cf_order_id text unique,cf_payment_id text unique,payment_session_id text,created_at timestamptz not null default now(),paid_at timestamptz,reviewed_at timestamptz,reviewed_by uuid references auth.users(id),consent_at timestamptz not null default now(),
 unique(kind,programme,email),
 check((kind='course' and amount is null and payment_status='not_required' and cf_order_id is null) or(kind='internship' and amount>=1 and payment_status in('pending','verified') and cf_order_id is not null)),
 check((kind='internship' and programme in('computer-cyber','mobile','network','cloud','database','iot')) or(kind='course' and programme in('digital-evidence-foundations','forensic-documentation','cyber-incident-review')))
);
create index pfsa_admission_requests_created_idx on public.pfsa_admission_requests(created_at desc);
alter table public.pfsa_native_enrollment_settings enable row level security;
alter table public.pfsa_admission_requests enable row level security;
revoke all on public.pfsa_native_enrollment_settings,public.pfsa_admission_requests from public,anon,authenticated;
grant all on public.pfsa_native_enrollment_settings,public.pfsa_admission_requests to service_role;

create function public.pfsa_native_admission_submit(details jsonb,access_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.pfsa_admission_requests;fee numeric;
begin
 select * into r from public.pfsa_admission_requests where kind=details->>'kind' and programme=details->>'programme' and email=lower(btrim(details->>'email'));
 if r.id is not null then
  if r.token_hash=access_hash then return to_jsonb(r);end if;
  raise exception 'An application already exists for this email and programme. Use your original application page or contact academy support. Do not pay again.';
 end if;
 select internship_fee into fee from public.pfsa_native_enrollment_settings where singleton;
 insert into public.pfsa_admission_requests(kind,programme,name,email,phone,city,country,institution,education,message,token_hash,amount,payment_status,cf_order_id)
 values(details->>'kind',details->>'programme',btrim(details->>'name'),lower(btrim(details->>'email')),btrim(details->>'phone'),btrim(details->>'city'),btrim(details->>'country'),btrim(coalesce(details->>'institution','')),btrim(coalesce(details->>'education','')),btrim(coalesce(details->>'message','')),access_hash,case when details->>'kind'='internship' then fee else null end,case when details->>'kind'='internship' then 'pending' else 'not_required' end,case when details->>'kind'='internship' then 'pfsa_adm_'||replace(gen_random_uuid()::text,'-','') else null end) returning * into r;
 return to_jsonb(r);
exception when unique_violation then
 select * into r from public.pfsa_admission_requests where kind=details->>'kind' and programme=details->>'programme' and email=lower(btrim(details->>'email'));
 if r.id is not null and r.token_hash=access_hash then return to_jsonb(r);end if;
 raise exception 'An application already exists. Contact academy support before submitting or paying again.';
end $$;

create function public.pfsa_native_admission_confirm(provider_order text,provider_payment text,paid_amount numeric,paid_currency text) returns uuid language plpgsql security definer set search_path='' as $$
declare r public.pfsa_admission_requests;
begin
 select * into r from public.pfsa_admission_requests where cf_order_id=provider_order for update;
 if r.id is null or r.kind<>'internship' then raise exception 'Unknown internship payment order.';end if;
 if paid_currency<>'INR' or paid_amount<>r.amount or nullif(provider_payment,'') is null then raise exception 'Payment does not match this application.';end if;
 if r.payment_status='verified' then
  if r.cf_payment_id is distinct from provider_payment then raise exception 'A different payment is already recorded.';end if;
  return r.id;
 end if;
 update public.pfsa_admission_requests set payment_status='verified',cf_payment_id=provider_payment,paid_at=now() where id=r.id;
 return r.id;
end $$;
revoke all on function public.pfsa_native_admission_submit(jsonb,text),public.pfsa_native_admission_confirm(text,text,numeric,text) from public,anon,authenticated;
grant execute on function public.pfsa_native_admission_submit(jsonb,text),public.pfsa_native_admission_confirm(text,text,numeric,text) to service_role;
commit;
