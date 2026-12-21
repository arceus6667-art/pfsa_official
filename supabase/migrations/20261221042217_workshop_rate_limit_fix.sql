begin;
create or replace function public.pfsa_workshop_rate(fingerprint text) returns boolean language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 insert into pfsa_private.workshop_request_limits as t(fingerprint) values($1)
 on conflict on constraint workshop_request_limits_pkey do update set attempts=case when t.window_at<now()-interval '10 minutes' then 1 else t.attempts+1 end,window_at=case when t.window_at<now()-interval '10 minutes' then now() else t.window_at end returning t.attempts into n;
 return n<=80;
end $$;
commit;

