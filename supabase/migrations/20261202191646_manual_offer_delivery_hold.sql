create table pfsa_private.manual_offer_delivery (email text primary key check(email=lower(btrim(email))),requested_at timestamptz not null default now(),completed_at timestamptz,message_id text);
alter table pfsa_private.manual_offer_delivery enable row level security;
revoke all on pfsa_private.manual_offer_delivery from public,anon,authenticated;
create function pfsa_private.hold_manual_offer_delivery() returns trigger language plpgsql security definer set search_path='' as $hold$
begin
 if new.kind='offer' and exists(select 1 from pfsa_private.manual_offer_delivery h join auth.users u on lower(u.email)=h.email where u.id=new.user_id and h.completed_at is null) then new.status:='blocked';new.last_error:='Pending individually tested account and personalized offer delivery.';new.next_attempt_at:='infinity'::timestamptz;end if;
 return new;
end $hold$;
revoke all on function pfsa_private.hold_manual_offer_delivery() from public,anon,authenticated;
create trigger pfsa_manual_offer_hold before insert on public.pfsa_email_jobs for each row execute function pfsa_private.hold_manual_offer_delivery();
