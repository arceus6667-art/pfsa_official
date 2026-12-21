begin;
-- Count in Postgres rather than relying on PostgREST's default 1,000-row response limit.
create function public.pfsa_workshop_catalog(include_private boolean default false) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(item order by created_at desc),'[]'::jsonb) from(
  select w.created_at,
   (case when include_private then to_jsonb(w) else to_jsonb(w)-'whatsapp_url' end)||jsonb_build_object('slots',coalesce((
    select jsonb_agg(to_jsonb(s)||jsonb_build_object('available',greatest(0,s.capacity-(select count(*) from public.pfsa_workshop_bookings b where b.slot_id=s.id and(b.status='confirmed' or(b.status='pending' and b.expires_at>now()))))) order by s.starts_at)
    from public.pfsa_workshop_slots s where s.workshop_id=w.id
   ),'[]'::jsonb)) as item from public.pfsa_workshops w where include_private or w.published
 ) catalog
$$;
revoke all on function public.pfsa_workshop_catalog(boolean) from public,anon,authenticated;
grant execute on function public.pfsa_workshop_catalog(boolean) to service_role;
commit;

