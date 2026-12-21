begin;
create table public.pfsa_workshops(
 id uuid primary key default gen_random_uuid(),slug text not null unique check(slug ~ '^[a-z0-9-]{3,100}$'),
 title text not null check(length(title) between 3 and 160),description text not null check(length(description) between 10 and 2000),
 price numeric(10,2) not null check(price>=1 and price<=100000),certificates integer not null default 2 check(certificates between 0 and 10),
 published boolean not null default false,registration_open boolean not null default true,
 whatsapp_url text check(whatsapp_url is null or whatsapp_url ~ '^https://chat[.]whatsapp[.]com/[A-Za-z0-9_-]+([?].*)?$'),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create table public.pfsa_workshop_slots(
 id uuid primary key default gen_random_uuid(),workshop_id uuid not null references public.pfsa_workshops(id),starts_at timestamptz not null,
 capacity integer not null default 40 check(capacity between 1 and 1000),unique(workshop_id,starts_at)
);
create table public.pfsa_workshop_bookings(
 id uuid primary key default gen_random_uuid(),workshop_id uuid not null references public.pfsa_workshops(id),slot_id uuid not null references public.pfsa_workshop_slots(id),
 name text not null check(length(name) between 2 and 120),email text not null check(length(email)<=254),phone text not null check(length(phone) between 8 and 20),
 city text not null check(length(city) between 1 and 100),country text not null check(length(country) between 1 and 100),motivation text not null default '' check(length(motivation)<=1000),
 token_hash text not null check(token_hash ~ '^[a-f0-9]{64}$'),amount numeric(10,2) not null check(amount>=1),
 status text not null default 'pending' check(status in('pending','confirmed','expired','payment_review')),
 cf_order_id text not null unique,cf_payment_id text unique,payment_session_id text,
 created_at timestamptz not null default now(),expires_at timestamptz not null default(now()+interval '30 minutes'),confirmed_at timestamptz,
 consent_at timestamptz not null default now(),unique(workshop_id,email)
);
create index pfsa_workshop_bookings_slot_idx on public.pfsa_workshop_bookings(slot_id,status,expires_at);
create table pfsa_private.workshop_request_limits(fingerprint text primary key,window_at timestamptz not null default now(),attempts integer not null default 1);
alter table public.pfsa_workshops enable row level security;
alter table public.pfsa_workshop_slots enable row level security;
alter table public.pfsa_workshop_bookings enable row level security;
alter table pfsa_private.workshop_request_limits enable row level security;
-- The public feature goes through its Edge Function. No direct client grants, even for signed-in candidates.
revoke all on public.pfsa_workshops,public.pfsa_workshop_slots,public.pfsa_workshop_bookings,pfsa_private.workshop_request_limits from public,anon,authenticated;
grant all on public.pfsa_workshops,public.pfsa_workshop_slots,public.pfsa_workshop_bookings,pfsa_private.workshop_request_limits to service_role;

create function public.pfsa_workshop_rate(fingerprint text) returns boolean language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 insert into pfsa_private.workshop_request_limits as t(fingerprint) values(fingerprint)
 on conflict(fingerprint) do update set attempts=case when t.window_at<now()-interval '10 minutes' then 1 else t.attempts+1 end,window_at=case when t.window_at<now()-interval '10 minutes' then now() else t.window_at end returning attempts into n;
 return n<=80;
end $$;

create function public.pfsa_workshop_reserve(details jsonb,access_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.pfsa_workshop_slots;w public.pfsa_workshops;b public.pfsa_workshop_bookings;n integer;
begin
 -- One row lock serialises all reservations and confirmations for a session.
 select * into s from public.pfsa_workshop_slots where id=(details->>'slot_id')::uuid for update;
 if s.id is null or s.workshop_id<>(details->>'workshop_id')::uuid then raise exception 'Choose a valid session.';end if;
 select * into w from public.pfsa_workshops where id=s.workshop_id;
 if not w.published or not w.registration_open or s.starts_at<=now()+interval '35 minutes' then raise exception 'Registration is closed for this session.';end if;
 select * into b from public.pfsa_workshop_bookings where workshop_id=w.id and email=lower(btrim(details->>'email'));
 if b.id is not null then
  if b.token_hash=access_hash then return to_jsonb(b);end if;
  raise exception 'A registration already exists. Use your existing booking page or contact academy support. Do not pay again.';
 end if;
 update public.pfsa_workshop_bookings set status='expired' where slot_id=s.id and status='pending' and expires_at<=now();
 select count(*) into n from public.pfsa_workshop_bookings where slot_id=s.id and (status='confirmed' or(status='pending' and expires_at>now()));
 if n>=s.capacity then raise exception 'This session is full. Please choose another time slot.';end if;
 insert into public.pfsa_workshop_bookings(workshop_id,slot_id,name,email,phone,city,country,motivation,token_hash,amount,cf_order_id)
 values(w.id,s.id,btrim(details->>'name'),lower(btrim(details->>'email')),btrim(details->>'phone'),btrim(details->>'city'),btrim(details->>'country'),btrim(coalesce(details->>'motivation','')),access_hash,w.price,'pfsa_ws_'||replace(gen_random_uuid()::text,'-','')) returning * into b;
 return to_jsonb(b);
end $$;

create function public.pfsa_workshop_confirm(provider_order text,provider_payment text,paid_amount numeric,paid_currency text) returns text language plpgsql security definer set search_path='' as $$
declare b public.pfsa_workshop_bookings;s public.pfsa_workshop_slots;n integer;
begin
 select * into b from public.pfsa_workshop_bookings where cf_order_id=provider_order;
 if b.id is null then raise exception 'Unknown workshop order.';end if;
 select * into s from public.pfsa_workshop_slots where id=b.slot_id for update;
 select * into b from public.pfsa_workshop_bookings where cf_order_id=provider_order for update;
 if paid_currency<>'INR' or paid_amount<>b.amount or nullif(provider_payment,'') is null then raise exception 'Payment does not match this registration.';end if;
 if b.status in('confirmed','payment_review') then
  if b.cf_payment_id is distinct from provider_payment then raise exception 'A different payment is already recorded.';end if;
  return b.status;
 end if;
 select count(*) into n from public.pfsa_workshop_bookings where slot_id=s.id and id<>b.id and(status='confirmed' or(status='pending' and expires_at>now()));
 update public.pfsa_workshop_bookings set cf_payment_id=provider_payment,confirmed_at=now(),status=case when n<s.capacity then 'confirmed' else 'payment_review' end where id=b.id returning * into b;
 return b.status;
end $$;

create function public.pfsa_workshop_admin_save(details jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare wid uuid;item jsonb;sid uuid;occupied integer;new_capacity integer;new_start timestamptz;
begin
 if details->>'id' is null then
  insert into public.pfsa_workshops(slug,title,description,price,certificates,published,registration_open,whatsapp_url)
  values(details->>'slug',details->>'title',details->>'description',(details->>'price')::numeric,(details->>'certificates')::integer,(details->>'published')::boolean,(details->>'registration_open')::boolean,nullif(details->>'whatsapp_url','')) returning id into wid;
 else
  wid:=(details->>'id')::uuid;
  perform 1 from public.pfsa_workshops where id=wid for update;
  if not found then raise exception 'Workshop not found.';end if;
  update public.pfsa_workshops set slug=details->>'slug',title=details->>'title',description=details->>'description',price=(details->>'price')::numeric,certificates=(details->>'certificates')::integer,published=(details->>'published')::boolean,registration_open=(details->>'registration_open')::boolean,whatsapp_url=nullif(details->>'whatsapp_url',''),updated_at=now() where id=wid;
 end if;
 for item in select * from jsonb_array_elements(details->'slots') loop
  new_capacity:=(item->>'capacity')::integer;new_start:=(item->>'starts_at')::timestamptz;
  if nullif(item->>'id','') is null then
   insert into public.pfsa_workshop_slots(workshop_id,starts_at,capacity) values(wid,new_start,new_capacity);
  else
   sid:=(item->>'id')::uuid;
   perform 1 from public.pfsa_workshop_slots where id=sid and workshop_id=wid for update;
   if not found then raise exception 'Session does not belong to this workshop.';end if;
   select count(*) into occupied from public.pfsa_workshop_bookings where slot_id=sid and(status='confirmed' or(status='pending' and expires_at>now()));
   if occupied>new_capacity then raise exception 'Capacity cannot be lower than confirmed bookings and active seat holds.';end if;
   if exists(select 1 from public.pfsa_workshop_bookings where slot_id=sid) and exists(select 1 from public.pfsa_workshop_slots where id=sid and starts_at<>new_start) then raise exception 'A session with registrations cannot be rescheduled here. Create a new session and contact affected participants.';end if;
   update public.pfsa_workshop_slots set starts_at=new_start,capacity=new_capacity where id=sid;
  end if;
 end loop;
 return wid;
end $$;
revoke all on function public.pfsa_workshop_rate(text),public.pfsa_workshop_reserve(jsonb,text),public.pfsa_workshop_confirm(text,text,numeric,text),public.pfsa_workshop_admin_save(jsonb) from public,anon,authenticated;
grant execute on function public.pfsa_workshop_rate(text),public.pfsa_workshop_reserve(jsonb,text),public.pfsa_workshop_confirm(text,text,numeric,text),public.pfsa_workshop_admin_save(jsonb) to service_role;

insert into public.pfsa_workshops(slug,title,description,price,certificates,published)
values('master-autopsy-with-ai','Master Autopsy with AI','Explore Autopsy with AI-assisted learning in a live virtual workshop. Take part in an assessment, receive two certificates, and compete for surprise gifts awarded to the top three performers. Gift details will be announced later.',99,2,true);
insert into public.pfsa_workshop_slots(workshop_id,starts_at,capacity)
select w.id,t,40 from public.pfsa_workshops w cross join unnest(array['2026-12-27T10:00:00+05:30'::timestamptz,'2026-12-27T13:00:00+05:30'::timestamptz,'2026-12-27T16:00:00+05:30'::timestamptz,'2026-12-27T19:00:00+05:30'::timestamptz]) t where w.slug='master-autopsy-with-ai';
commit;

