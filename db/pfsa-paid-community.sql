-- Additive community and paid-only self-paced learning. No historical rows are rewritten.
begin;
create function public.pfsa_paid_self_paced(candidate uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from public.pfsa_enrollments where user_id=candidate and account_class='PAID_ENROLLMENT_USER' and enrollment_status='active' and not must_change_password and payment_confirmed and profile_validated);
$$;
revoke all on function public.pfsa_paid_self_paced(uuid) from public,anon;
grant execute on function public.pfsa_paid_self_paced(uuid) to authenticated;
-- Preserve the legacy branches exactly, but let eligible paid candidates submit regardless of batch dates.
do $$ declare definition text;begin
 definition:=pg_get_functiondef('pfsa_private.enforce_learning_start()'::regprocedure);
 definition:=regexp_replace(definition,'\mbegin\M',E'begin\n if public.pfsa_paid_self_paced(new.user_id) then return new;end if;', 'i');
 execute definition;
 definition:=pg_get_functiondef('public.pfsa_can_submit_a2(uuid,timestamptz)'::regprocedure);
 definition:=replace(definition,'select exists(select 1 from public.pfsa_profiles','select public.pfsa_paid_self_paced(candidate_id) or exists(select 1 from public.pfsa_profiles');
 execute definition;
 -- New paid notices describe self-paced learning; existing legacy notices remain untouched.
 definition:=pg_get_functiondef('public.pfsa_ensure_programme_notice()'::regprocedure);
 definition:=replace(definition,' key:=uid::text',E' if public.pfsa_paid_self_paced(uid) then heading:=''Your self-paced internship is open'';message:=''Your assignments, resources and submissions are available at your own pace, including after your official batch end date. Complete all four assignments and obtain staff approval for your included completion documents. Use Community or Support for academic assistance.'';end if;\n key:=uid::text');
 execute definition;
end $$;

create table public.pfsa_community_channels(id text primary key,title text not null,programme text,sort_order integer not null);
insert into public.pfsa_community_channels values
 ('general','General Community',null,0),('computer-cyber','Computer & Cyber Forensics','computer-cyber',1),('mobile','Mobile Device Forensics','mobile',2),('network','Network Forensics','network',3),('cloud','Cloud Forensics','cloud',4),('database','Database Forensics','database',5),('iot','IoT Forensics','iot',6);
create table public.pfsa_community_messages(
 id bigint generated always as identity primary key,client_id uuid not null unique,
 channel_id text not null references public.pfsa_community_channels(id),sender_id uuid not null references auth.users(id) on delete cascade,
 sender_name text not null,sender_is_admin boolean not null default false,body text not null check(char_length(body) between 1 and 4000),
 reply_to bigint references public.pfsa_community_messages(id) on delete set null,created_at timestamptz not null default clock_timestamp(),
 removed boolean not null default false,answered boolean not null default false
);
create index pfsa_community_history_idx on public.pfsa_community_messages(channel_id,id desc);
create index pfsa_community_sender_idx on public.pfsa_community_messages(sender_id,created_at desc);
create table public.pfsa_community_reads(
 user_id uuid not null references auth.users(id) on delete cascade,channel_id text not null references public.pfsa_community_channels(id),
 last_read_id bigint not null default 0,updated_at timestamptz not null default now(),primary key(user_id,channel_id)
);
create table public.pfsa_community_restrictions(
 user_id uuid primary key references auth.users(id) on delete cascade,mode text not null check(mode in ('none','muted','blocked')),
 reason text not null,expires_at timestamptz,updated_by uuid not null references auth.users(id),updated_at timestamptz not null default now()
);
create table public.pfsa_community_reports(
 id bigint generated always as identity primary key,message_id bigint not null references public.pfsa_community_messages(id) on delete cascade,
 reporter_id uuid not null references auth.users(id) on delete cascade,reason text not null,
 status text not null default 'open' check(status in ('open','resolved','dismissed')),
 resolution text,resolved_by uuid references auth.users(id),resolved_at timestamptz,created_at timestamptz not null default now(),unique(message_id,reporter_id)
);
create index pfsa_community_report_queue_idx on public.pfsa_community_reports(status,id desc);
create table pfsa_private.community_rate_limits(user_id uuid primary key references auth.users(id) on delete cascade,window_started timestamptz not null,last_sent timestamptz not null,message_count integer not null);
create table pfsa_private.community_audit(id bigint generated always as identity primary key,actor_id uuid references auth.users(id) on delete set null,target_user uuid references auth.users(id) on delete cascade,message_id bigint references public.pfsa_community_messages(id) on delete cascade,action text not null,details jsonb not null default '{}',created_at timestamptz not null default clock_timestamp());
alter table pfsa_private.community_rate_limits enable row level security;
alter table pfsa_private.community_audit enable row level security;
revoke all on pfsa_private.community_rate_limits,pfsa_private.community_audit from public,anon,authenticated;

create function pfsa_private.community_member() returns boolean language sql stable security definer set search_path='' as $$
 select public.pfsa_portal_authorized() and (pfsa_private.is_enrollment_admin() or (public.pfsa_paid_self_paced(auth.uid()) and exists(select 1 from public.pfsa_records where kind='application' and user_id=auth.uid() and data->>'status'='approved')));
$$;
revoke all on function pfsa_private.community_member() from public,anon;
grant execute on function pfsa_private.community_member() to authenticated;
create function public.pfsa_community_can_read(channel text) returns boolean language sql stable security definer set search_path='' as $$
 select pfsa_private.community_member() and exists(select 1 from public.pfsa_community_channels c where c.id=channel and (
 pfsa_private.is_enrollment_admin() or (
 not exists(select 1 from public.pfsa_community_restrictions r where r.user_id=auth.uid() and r.mode='blocked' and (r.expires_at is null or r.expires_at>now()))
 and (c.id='general' or exists(select 1 from public.pfsa_records a where a.kind='application' and a.user_id=auth.uid() and a.data->>'status'='approved' and a.data->>'programme'=c.programme))
 )));
$$;
revoke all on function public.pfsa_community_can_read(text) from public,anon;
grant execute on function public.pfsa_community_can_read(text) to authenticated;
create function pfsa_private.community_can_post(channel text) returns boolean language sql stable security definer set search_path='' as $$
 select public.pfsa_community_can_read(channel) and (pfsa_private.is_enrollment_admin() or not exists(select 1 from public.pfsa_community_restrictions where user_id=auth.uid() and mode in ('muted','blocked') and (expires_at is null or expires_at>now())));
$$;
revoke all on function pfsa_private.community_can_post(text) from public,anon,authenticated;

do $$ declare t text;begin
 foreach t in array array['pfsa_community_channels','pfsa_community_messages','pfsa_community_reads','pfsa_community_restrictions','pfsa_community_reports'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('grant all on public.%I to service_role',t);
 end loop;
end $$;
create policy community_channel_read on public.pfsa_community_channels for select to authenticated using(public.pfsa_community_can_read(id));
create policy community_message_read on public.pfsa_community_messages for select to authenticated using(public.pfsa_community_can_read(channel_id));
create policy community_receipt_read on public.pfsa_community_reads for select to authenticated using(user_id=auth.uid() and public.pfsa_community_can_read(channel_id));
create policy community_restriction_read on public.pfsa_community_restrictions for select to authenticated using(public.pfsa_portal_authorized() and (user_id=auth.uid() or pfsa_private.is_enrollment_admin()));
create policy community_report_read on public.pfsa_community_reports for select to authenticated using(public.pfsa_portal_authorized() and (reporter_id=auth.uid() or pfsa_private.is_enrollment_admin()));

create function pfsa_private.community_clean(value text,max_length integer) returns text language plpgsql immutable set search_path='' as $$
declare clean text:=btrim(replace(coalesce(value,''),chr(13),''));begin
 if char_length(clean)<1 or char_length(clean)>max_length or replace(replace(clean,chr(10),''),chr(9),'') ~ '[[:cntrl:]]' then raise exception 'Enter plain text within the permitted length. Control characters are not allowed.' using errcode='22023';end if;
 return clean;
end $$;
revoke all on function pfsa_private.community_clean(text,integer) from public,anon,authenticated;

create function public.pfsa_community_overview() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare channels jsonb;restriction jsonb;begin
 if not pfsa_private.community_member() then raise exception 'Community access is available to eligible paid candidates and authorized administrators.' using errcode='42501';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'title',c.title,'programme',c.programme,'unread',(select count(*) from public.pfsa_community_messages m where m.channel_id=c.id and m.sender_id<>auth.uid() and not m.removed and m.id>coalesce((select last_read_id from public.pfsa_community_reads where user_id=auth.uid() and channel_id=c.id),0))) order by c.sort_order),'[]'::jsonb) into channels from public.pfsa_community_channels c where public.pfsa_community_can_read(c.id);
 select jsonb_build_object('mode',mode,'reason',reason,'expires_at',expires_at) into restriction from public.pfsa_community_restrictions where user_id=auth.uid() and mode<>'none' and (expires_at is null or expires_at>now());
 return jsonb_build_object('channels',channels,'restriction',restriction,'open_reports',case when pfsa_private.is_enrollment_admin() then (select count(*) from public.pfsa_community_reports where status='open') else 0 end,'disclosure','Authorized administrators can access community conversations for academic assistance and moderation.');
end $$;
revoke all on function public.pfsa_community_overview() from public,anon;
grant execute on function public.pfsa_community_overview() to authenticated;

create function public.pfsa_community_history(channel text,before_message bigint default null,page_size integer default 30) returns setof public.pfsa_community_messages language plpgsql stable set search_path='' as $$
begin
 if not public.pfsa_community_can_read(channel) then raise exception 'Channel access denied.' using errcode='42501';end if;
 return query select * from public.pfsa_community_messages where channel_id=channel and (before_message is null or id<before_message) order by id desc limit greatest(1,least(coalesce(page_size,30),50));
end $$;
revoke all on function public.pfsa_community_history(text,bigint,integer) from public,anon;
grant execute on function public.pfsa_community_history(text,bigint,integer) to authenticated;

create function public.pfsa_send_community_message(channel text,message_body text,reply_message bigint default null,client_key uuid default gen_random_uuid()) returns public.pfsa_community_messages language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();clean text;prior public.pfsa_community_messages;limits pfsa_private.community_rate_limits;sent public.pfsa_community_messages;author text;admin boolean;instant timestamptz:=clock_timestamp();begin
 if not pfsa_private.community_can_post(channel) then raise exception 'You cannot post to this community channel.' using errcode='42501';end if;
 clean:=pfsa_private.community_clean(message_body,4000);
 perform pg_advisory_xact_lock(hashtextextended(uid::text||':community-send',0));
 select * into prior from public.pfsa_community_messages where client_id=client_key;
 if found then
  if prior.sender_id=uid and prior.channel_id=channel and prior.body=clean and prior.reply_to is not distinct from reply_message then return prior;end if;
  raise exception 'This message request was already used.' using errcode='23505';
 end if;
 if reply_message is not null and not exists(select 1 from public.pfsa_community_messages where id=reply_message and channel_id=channel) then raise exception 'Replies must reference a message in this channel.' using errcode='42501';end if;
 select * into limits from pfsa_private.community_rate_limits where user_id=uid for update;
 if found and instant-limits.last_sent<interval '1 second' then raise exception 'Please wait a second before sending another message.';end if;
 if found and instant-limits.window_started<interval '1 minute' and limits.message_count>=12 then raise exception 'Message limit reached. Please wait a minute.';end if;
 insert into pfsa_private.community_rate_limits as current_limit(user_id,window_started,last_sent,message_count) values(uid,instant,instant,1) on conflict(user_id) do update set window_started=case when instant-current_limit.window_started>=interval '1 minute' then instant else current_limit.window_started end,last_sent=instant,message_count=case when instant-current_limit.window_started>=interval '1 minute' then 1 else current_limit.message_count+1 end;
 select name into author from public.pfsa_profiles where id=uid;admin:=pfsa_private.is_enrollment_admin();
 author:=coalesce(nullif(author,''),case when admin then 'Academy administrator' else 'Candidate' end);
 insert into public.pfsa_community_messages(client_id,channel_id,sender_id,sender_name,sender_is_admin,body,reply_to) values(client_key,channel,uid,author,admin,clean,reply_message) returning * into sent;
 return sent;
end $$;
revoke all on function public.pfsa_send_community_message(text,text,bigint,uuid) from public,anon;
grant execute on function public.pfsa_send_community_message(text,text,bigint,uuid) to authenticated;

create function public.pfsa_mark_community_read(channel text,through_message bigint) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.pfsa_community_can_read(channel) or not exists(select 1 from public.pfsa_community_messages where id=through_message and channel_id=channel) then raise exception 'Message is not available in this channel.' using errcode='42501';end if;
 insert into public.pfsa_community_reads(user_id,channel_id,last_read_id) values(auth.uid(),channel,through_message) on conflict(user_id,channel_id) do update set last_read_id=greatest(public.pfsa_community_reads.last_read_id,excluded.last_read_id),updated_at=now();
end $$;
revoke all on function public.pfsa_mark_community_read(text,bigint) from public,anon;
grant execute on function public.pfsa_mark_community_read(text,bigint) to authenticated;

create function public.pfsa_report_community_message(message_id bigint,report_reason text) returns bigint language plpgsql security definer set search_path='' as $$
declare channel text;report bigint;clean text;begin
 select channel_id into channel from public.pfsa_community_messages where id=message_id;
 if channel is null or not public.pfsa_community_can_read(channel) then raise exception 'Message access denied.' using errcode='42501';end if;
 clean:=pfsa_private.community_clean(report_reason,1000);if char_length(clean)<5 then raise exception 'Add a report reason of at least 5 characters.';end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':community-report',0));
 select id into report from public.pfsa_community_reports where pfsa_community_reports.message_id=pfsa_report_community_message.message_id and reporter_id=auth.uid();if found then return report;end if;
 if (select count(*) from public.pfsa_community_reports where reporter_id=auth.uid() and created_at>now()-interval '1 hour')>=5 then raise exception 'Report limit reached. Contact Support for urgent concerns.';end if;
 insert into public.pfsa_community_reports(message_id,reporter_id,reason) values(message_id,auth.uid(),clean) returning id into report;return report;
end $$;
revoke all on function public.pfsa_report_community_message(bigint,text) from public,anon;
grant execute on function public.pfsa_report_community_message(bigint,text) to authenticated;

create function public.pfsa_moderate_community_message(message_id bigint,moderation_action text,moderation_note text) returns void language plpgsql security definer set search_path='' as $$
declare original public.pfsa_community_messages;restored text;note text;begin
 if not pfsa_private.is_enrollment_admin() then raise exception 'Administrator required.' using errcode='42501';end if;
 note:=pfsa_private.community_clean(moderation_note,1000);if char_length(note)<5 then raise exception 'Add a moderation note.';end if;
 select * into original from public.pfsa_community_messages where id=message_id for update;if not found then raise exception 'Message not found.';end if;
 if moderation_action='hide' then
  if original.removed then return;end if;
  update public.pfsa_community_messages set body='[Message removed by an administrator]',removed=true where id=message_id;
 elsif moderation_action='restore' then
  if not original.removed then return;end if;
  select details->>'original_body' into restored from pfsa_private.community_audit where pfsa_private.community_audit.message_id=pfsa_moderate_community_message.message_id and action='hide' order by id desc limit 1;
  if restored is null then raise exception 'Original message is not available.';end if;
  update public.pfsa_community_messages set body=restored,removed=false where id=message_id;
 elsif moderation_action in ('answered','reopen') then
  update public.pfsa_community_messages set answered=moderation_action='answered' where id=message_id;
 else raise exception 'Choose a valid moderation action.';end if;
 insert into pfsa_private.community_audit(actor_id,target_user,message_id,action,details) values(auth.uid(),original.sender_id,message_id,moderation_action,jsonb_build_object('note',note,'original_body',original.body));
end $$;
revoke all on function public.pfsa_moderate_community_message(bigint,text,text) from public,anon;
grant execute on function public.pfsa_moderate_community_message(bigint,text,text) to authenticated;

create function public.pfsa_restrict_community_account(candidate uuid,restriction_mode text,duration_hours integer,restriction_reason text) returns void language plpgsql security definer set search_path='' as $$
declare note text;until_at timestamptz;begin
 if not pfsa_private.is_enrollment_admin() then raise exception 'Administrator required.' using errcode='42501';end if;
 if restriction_mode is null or restriction_mode not in ('none','muted','blocked') or duration_hours<0 or duration_hours>8760 then raise exception 'Choose a valid restriction and duration.';end if;
 if exists(select 1 from auth.users where id=candidate and raw_app_meta_data->>'pfsa_role'='admin') or not exists(select 1 from public.pfsa_enrollments where user_id=candidate and account_class='PAID_ENROLLMENT_USER') then raise exception 'Choose a paid candidate account.';end if;
 note:=pfsa_private.community_clean(restriction_reason,1000);if char_length(note)<5 then raise exception 'Record the reason for this restriction decision.';end if;
 until_at:=case when duration_hours is null or duration_hours=0 then null else now()+make_interval(hours=>duration_hours) end;
 insert into public.pfsa_community_restrictions(user_id,mode,reason,expires_at,updated_by) values(candidate,restriction_mode,note,until_at,auth.uid()) on conflict(user_id) do update set mode=excluded.mode,reason=excluded.reason,expires_at=excluded.expires_at,updated_by=auth.uid(),updated_at=now();
 insert into pfsa_private.community_audit(actor_id,target_user,action,details) values(auth.uid(),candidate,'restriction_changed',jsonb_build_object('mode',restriction_mode,'expires_at',until_at,'note',note));
end $$;
revoke all on function public.pfsa_restrict_community_account(uuid,text,integer,text) from public,anon;
grant execute on function public.pfsa_restrict_community_account(uuid,text,integer,text) to authenticated;

create function public.pfsa_resolve_community_report(report_id bigint,resolution_status text,resolution_note text) returns void language plpgsql security definer set search_path='' as $$
declare note text;r public.pfsa_community_reports;begin
 if not pfsa_private.is_enrollment_admin() then raise exception 'Administrator required.' using errcode='42501';end if;
 if resolution_status is null or resolution_status not in ('resolved','dismissed') then raise exception 'Choose a report resolution.';end if;
 note:=pfsa_private.community_clean(resolution_note,1000);if char_length(note)<5 then raise exception 'Add resolution notes.';end if;
 select * into r from public.pfsa_community_reports where id=report_id for update;if not found then raise exception 'Report not found.';end if;
 update public.pfsa_community_reports set status=resolution_status,resolution=note,resolved_by=auth.uid(),resolved_at=now() where id=report_id;
 insert into pfsa_private.community_audit(actor_id,target_user,message_id,action,details) values(auth.uid(),r.reporter_id,r.message_id,'report_resolved',jsonb_build_object('report_id',report_id,'status',resolution_status,'note',note));
end $$;
revoke all on function public.pfsa_resolve_community_report(bigint,text,text) from public,anon;
grant execute on function public.pfsa_resolve_community_report(bigint,text,text) to authenticated;

create function public.pfsa_community_admin_members(search_text text default '',page_offset integer default 0,page_size integer default 25) returns table(user_id uuid,name text,email text,programme text,mode text,expires_at timestamptz) language plpgsql stable security definer set search_path='' as $$
begin
 if not pfsa_private.is_enrollment_admin() then raise exception 'Administrator required.' using errcode='42501';end if;
 return query select p.id,p.name,p.email,a.data->>'programme',case when r.expires_at is null or r.expires_at>now() then coalesce(r.mode,'none') else 'none' end,r.expires_at
 from public.pfsa_enrollments e join public.pfsa_profiles p on p.id=e.user_id left join public.pfsa_records a on a.user_id=p.id and a.kind='application' left join public.pfsa_community_restrictions r on r.user_id=p.id
 where e.account_class='PAID_ENROLLMENT_USER' and (p.name||' '||p.email||' '||p.id::text) ilike '%'||left(coalesce(search_text,''),120)||'%'
 order by p.name,p.id limit greatest(1,least(coalesce(page_size,25),50)) offset greatest(0,least(coalesce(page_offset,0),100000));
end $$;
revoke all on function public.pfsa_community_admin_members(text,integer,integer) from public,anon;
grant execute on function public.pfsa_community_admin_members(text,integer,integer) to authenticated;
create function public.pfsa_community_report_queue(queue_status text default 'open',before_report bigint default null,page_size integer default 25) returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not pfsa_private.is_enrollment_admin() then raise exception 'Administrator required.' using errcode='42501';end if;
 if queue_status not in ('open','resolved','dismissed','all') then raise exception 'Choose a valid report status.';end if;
 return query select to_jsonb(r)||jsonb_build_object('channel_id',m.channel_id,'sender_name',m.sender_name,'sender_id',m.sender_id,'message_body',case when m.removed then coalesce((select details->>'original_body' from pfsa_private.community_audit where message_id=m.id and action='hide' order by id desc limit 1),'[Removed message]') else m.body end,'reporter_name',p.name)
 from public.pfsa_community_reports r join public.pfsa_community_messages m on m.id=r.message_id left join public.pfsa_profiles p on p.id=r.reporter_id
 where (queue_status='all' or r.status=queue_status) and (before_report is null or r.id<before_report) order by r.id desc limit greatest(1,least(coalesce(page_size,25),50));
end $$;
revoke all on function public.pfsa_community_report_queue(text,bigint,integer) from public,anon;
grant execute on function public.pfsa_community_report_queue(text,bigint,integer) to authenticated;

-- Only INSERT / UPDATE events are used. RLS authorizes each subscribed row; no public broadcast or DELETE payloads.
alter publication supabase_realtime add table public.pfsa_community_messages,public.pfsa_community_restrictions,public.pfsa_community_reports;
commit;
