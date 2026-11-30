begin;
-- Run after the community migration inside a transaction, then ROLLBACK.
create temp table community_fixtures(kind text primary key,id uuid not null);
create temp table community_baseline as select
 (select md5(string_agg(row_to_json(r)::text,'' order by id)) from public.pfsa_records r) records,
 (select md5(string_agg(row_to_json(p)::text,'' order by id)) from public.pfsa_profiles p) profiles,
 (select md5(string_agg(row_to_json(e)::text,'' order by user_id)) from public.pfsa_enrollments e) enrollments;
do $$ declare administrator uuid;uid uuid;k text;domain text;begin
 select id into administrator from auth.users where raw_app_meta_data->>'pfsa_role'='admin' limit 1;
 perform set_config('pfsa.test.community_admin',administrator::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',administrator,'role','authenticated','app_metadata',jsonb_build_object('pfsa_role','admin'))::text,true);
 insert into public.pfsa_batches(name,start_date,end_date) values('QA-ENDED-2020','2020-01-01','2020-01-28');
 foreach k in array array['mobile','network','legacy','suspended'] loop
  uid:=gen_random_uuid();domain:=case when k='network' then 'network' else 'mobile' end;
  perform public.pfsa_reserve_enrollment(uid,'community-'||k||'@example.invalid',jsonb_build_object('name','Community test '||k,'login_id','community-test-'||k,'programme',domain,'batch',case when k in ('network','legacy') then 'A2/2026' else 'QA-ENDED-2020' end,'status','active','payment_confirmed',true,'profile_validated',true,'payment_reference','COMMUNITY-TEST-NO-PAYMENT-'||k),administrator);
  insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data) values(uid,'community-'||k||'@example.invalid','{}',jsonb_build_object('name','Community test '||k));
  update public.pfsa_enrollments set must_change_password=false,account_class=case when k='legacy' then 'LEGACY_USER' else 'PAID_ENROLLMENT_USER' end,enrollment_status=case when k='suspended' then 'suspended' else 'active' end where user_id=uid;
  insert into community_fixtures values(k,uid);perform set_config('pfsa.test.community_'||k,uid::text,true);
 end loop;
end $$;
do $$ declare mobile uuid:=current_setting('pfsa.test.community_mobile')::uuid;network uuid:=current_setting('pfsa.test.community_network')::uuid;legacy uuid:=current_setting('pfsa.test.community_legacy')::uuid;suspended uuid:=current_setting('pfsa.test.community_suspended')::uuid;administrator uuid:=current_setting('pfsa.test.community_admin')::uuid;
 m public.pfsa_community_messages;g public.pfsa_community_messages;reply public.pfsa_community_messages;o jsonb;report_id bigint;duplicate uuid:=gen_random_uuid();i integer;begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',mobile,'role','authenticated','app_metadata','{}'::jsonb)::text,true);
 o:=public.pfsa_community_overview();if jsonb_array_length(o->'channels')<>2 or not public.pfsa_community_can_read('general') or not public.pfsa_community_can_read('mobile') or public.pfsa_community_can_read('network') then raise exception 'Paid domain channel permissions failed';end if;
 if not public.pfsa_paid_self_paced(mobile) then raise exception 'Ended batch locked a paid candidate';end if;
 insert into public.pfsa_records(kind,user_id,data) values('submission',mobile,'{"programme":"mobile","week":1,"status":"submitted","description":"Test submission after the official 2020 end date"}');
 m:=public.pfsa_send_community_message('mobile','<img src=x onerror=alert(1)> is plain text',null,duplicate);
 if m.sender_id<>mobile or m.sender_is_admin or m.sender_name<>'Community test mobile' then raise exception 'Sender identity was not assigned by the backend';end if;
 if (public.pfsa_send_community_message('mobile','<img src=x onerror=alert(1)> is plain text',null,duplicate)).id<>m.id then raise exception 'Idempotent send duplicated a message';end if;
 begin perform public.pfsa_send_community_message('mobile','Rate test too fast',null,gen_random_uuid());raise exception 'Send interval bypass';exception when raise_exception then if sqlerrm='Send interval bypass' then raise;end if;end;
 update pfsa_private.community_rate_limits set last_sent=clock_timestamp()-interval '2 seconds' where user_id=mobile;
 g:=public.pfsa_send_community_message('general','General academic question',null,gen_random_uuid());
 perform set_config('pfsa.test.community_general_message',g.id::text,true);perform set_config('pfsa.test.community_private_message',m.id::text,true);
 begin perform public.pfsa_send_community_message('network','Forbidden cross-domain message',null,gen_random_uuid());raise exception 'Cross-domain write allowed';exception when insufficient_privilege then null;end;
 begin perform public.pfsa_mark_community_read('general',m.id);raise exception 'Cross-channel read receipt accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',network,'role','authenticated','app_metadata','{}'::jsonb)::text,true);
 if public.pfsa_community_can_read('mobile') or not public.pfsa_community_can_read('network') then raise exception 'Network candidate can read mobile channel';end if;
 if not public.pfsa_can_submit_a2(network,'2026-12-01T00:00:00Z') then raise exception 'A2 paid candidate still locked by start date';end if;
 insert into public.pfsa_records(kind,user_id,data) values('submission',network,'{"programme":"network","week":1,"status":"submitted","description":"Paid self-paced A2 test"}');
 begin perform public.pfsa_community_history('mobile',null,30);raise exception 'Cross-domain history RPC allowed';exception when insufficient_privilege then null;end;
 begin perform public.pfsa_send_community_message('general','Cross-channel reply',m.id,gen_random_uuid());raise exception 'Cross-channel reply accepted';exception when insufficient_privilege then null;end;
 o:=public.pfsa_community_overview();if not exists(select 1 from jsonb_array_elements(o->'channels') c where c->>'id'='general' and (c->>'unread')::integer>0) then raise exception 'Unread count missing';end if;
 reply:=public.pfsa_send_community_message('general','Reply to the academic question',g.id,gen_random_uuid());if reply.reply_to<>g.id then raise exception 'Reply relationship missing';end if;
 perform public.pfsa_mark_community_read('general',reply.id);o:=public.pfsa_community_overview();if exists(select 1 from jsonb_array_elements(o->'channels') c where c->>'id'='general' and (c->>'unread')::integer<>0) then raise exception 'Read receipt did not clear unread count';end if;
 report_id:=public.pfsa_report_community_message(g.id,'Synthetic moderation report');if public.pfsa_report_community_message(g.id,'Duplicate report')<>report_id then raise exception 'Duplicate report created';end if;
 begin perform public.pfsa_moderate_community_message(g.id,'hide','Student cannot moderate');raise exception 'Student moderation allowed';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',legacy,'role','authenticated','app_metadata',jsonb_build_object('account_class','PAID_ENROLLMENT_USER'))::text,true);
 if public.pfsa_community_can_read('general') or public.pfsa_can_submit_a2(legacy,'2026-12-01T00:00:00Z') then raise exception 'Legacy rules changed or fake classification trusted';end if;
 begin perform public.pfsa_community_overview();raise exception 'Legacy community access allowed';exception when insufficient_privilege then null;end;
 begin insert into public.pfsa_records(kind,user_id,data) values('submission',legacy,'{"programme":"mobile","week":1,"status":"submitted"}');raise exception 'Legacy A2 lock changed';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',suspended,'role','authenticated','app_metadata','{}'::jsonb)::text,true);
 if public.pfsa_community_can_read('general') then raise exception 'Suspended enrollment allowed community';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',administrator,'role','authenticated','app_metadata',jsonb_build_object('pfsa_role','admin'))::text,true);
 o:=public.pfsa_community_overview();if jsonb_array_length(o->'channels')<>7 then raise exception 'Admin cannot access all seven channels';end if;
 reply:=public.pfsa_send_community_message('general','Administrator academic assistance',g.id,gen_random_uuid());if not reply.sender_is_admin then raise exception 'Administrator badge missing';end if;
 perform public.pfsa_moderate_community_message(g.id,'answered','Academic query answered');
 perform public.pfsa_moderate_community_message(g.id,'hide','Synthetic moderation hide test');
 if exists(select 1 from public.pfsa_community_messages where id=g.id and (not removed or body<>'[Message removed by an administrator]')) then raise exception 'Removed content remains public';end if;
 if not exists(select 1 from public.pfsa_community_report_queue('open',null,25) q where q->>'message_body'='General academic question') then raise exception 'Moderation context not available to staff';end if;
 perform public.pfsa_resolve_community_report(report_id,'resolved','Reviewed and action completed');
 perform public.pfsa_moderate_community_message(g.id,'restore','Restore synthetic test message');
 if not exists(select 1 from public.pfsa_community_messages where id=g.id and not removed and body='General academic question' and answered) then raise exception 'Restoration or answered state failed';end if;
 perform public.pfsa_restrict_community_account(network,'muted',24,'Synthetic posting restriction');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',network,'role','authenticated','app_metadata','{}'::jsonb)::text,true);
 if not public.pfsa_community_can_read('general') or not public.pfsa_paid_self_paced(network) then raise exception 'Mute changed learning access or read permission';end if;
 begin perform public.pfsa_send_community_message('general','Muted send',null,gen_random_uuid());raise exception 'Muted account posted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',administrator,'role','authenticated','app_metadata',jsonb_build_object('pfsa_role','admin'))::text,true);
 perform public.pfsa_restrict_community_account(network,'blocked',24,'Synthetic community block');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',network,'role','authenticated','app_metadata','{}'::jsonb)::text,true);
 if public.pfsa_community_can_read('general') or not public.pfsa_portal_authorized() then raise exception 'Community block leaked channel access or suspended portal';end if;
 o:=public.pfsa_community_overview();if jsonb_array_length(o->'channels')<>0 or o->'restriction'->>'mode'<>'blocked' then raise exception 'Blocked state not disclosed';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',administrator,'role','authenticated','app_metadata',jsonb_build_object('pfsa_role','admin'))::text,true);
 perform public.pfsa_restrict_community_account(network,'none',0,'Community restriction reviewed and lifted');
 perform public.pfsa_admin_change_domain(network,'mobile','network','Synthetic permission reassignment test');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',network,'role','authenticated','app_metadata','{}'::jsonb)::text,true);
 if public.pfsa_community_can_read('network') or not public.pfsa_community_can_read('mobile') then raise exception 'Domain reassignment did not update backend permissions';end if;
 delete from pfsa_private.community_rate_limits where user_id=network;
 for i in 1..12 loop
  update pfsa_private.community_rate_limits set last_sent=clock_timestamp()-interval '2 seconds' where user_id=network;
  perform public.pfsa_send_community_message('general','Rate test message '||i,null,gen_random_uuid());
 end loop;
 update pfsa_private.community_rate_limits set last_sent=clock_timestamp()-interval '2 seconds' where user_id=network;
 begin perform public.pfsa_send_community_message('general','Thirteenth rate test',null,gen_random_uuid());raise exception 'Minute rate limit bypass';exception when raise_exception then if sqlerrm='Minute rate limit bypass' then raise;end if;end;
 if (select count(*) from public.pfsa_community_history('general',null,2))<>2 then raise exception 'History pagination limit not enforced';end if;
 begin perform public.pfsa_send_community_message('general','bad'||chr(1)||'control',null,gen_random_uuid());raise exception 'Control character accepted';exception when invalid_parameter_value then null;end;
 if exists(select 1 from community_baseline where records is distinct from (select md5(string_agg(row_to_json(r)::text,'' order by id)) from public.pfsa_records r where not exists(select 1 from community_fixtures f where f.id=r.user_id))) then raise exception 'Historical records changed';end if;
 if exists(select 1 from community_baseline where profiles is distinct from (select md5(string_agg(row_to_json(p)::text,'' order by id)) from public.pfsa_profiles p where not exists(select 1 from community_fixtures f where f.id=p.id))) then raise exception 'Historical profiles changed';end if;
 if exists(select 1 from community_baseline where enrollments is distinct from (select md5(string_agg(row_to_json(e)::text,'' order by user_id)) from public.pfsa_enrollments e where not exists(select 1 from community_fixtures f where f.id=e.user_id))) then raise exception 'Historical enrollment data changed';end if;
end $$;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('pfsa.test.community_legacy'),'role','authenticated','app_metadata','{}'::jsonb)::text,true);
set local role authenticated;
do $$ begin
 if exists(select 1 from public.pfsa_community_messages) or exists(select 1 from public.pfsa_community_channels) then raise exception 'Legacy RLS exposes community records';end if;
 begin insert into public.pfsa_community_messages(client_id,channel_id,sender_id,sender_name,sender_is_admin,body) values(gen_random_uuid(),'general',auth.uid(),'Forged administrator',true,'Forged direct insert');raise exception 'Direct forged sender write allowed';exception when insufficient_privilege then null;end;
 begin perform public.pfsa_community_admin_members('',0,25);raise exception 'Student read admin directory';exception when insufficient_privilege then null;end;
 begin perform public.pfsa_community_report_queue('all',null,25);raise exception 'Student read moderation queue';exception when insufficient_privilege then null;end;
end $$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('pfsa.test.community_mobile'),'role','authenticated','app_metadata','{}'::jsonb)::text,true);
set local role authenticated;
do $$ begin
 if exists(select 1 from public.pfsa_community_messages where channel_id not in ('general','mobile')) then raise exception 'Cross-domain message read';end if;
 begin update public.pfsa_community_messages set sender_is_admin=true where sender_id=auth.uid();raise exception 'Student forged admin badge';exception when insufficient_privilege then null;end;
 begin perform 1 from pfsa_private.community_audit;raise exception 'Student read private moderation audit';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $qa$ declare student uuid:=current_setting('pfsa.test.community_mobile')::uuid;administrator uuid:=current_setting('pfsa.test.community_admin')::uuid;ticket uuid;task uuid;r public.pfsa_support_replies;begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',administrator,'role','authenticated','app_metadata',jsonb_build_object('pfsa_role','admin'))::text,true);
 insert into public.pfsa_records(kind,user_id,data) values('task',administrator,'{"programme":"mobile","week":1,"title":"Isolated task CRUD QA","description":"Rollback-only instructions.","due":"2030-01-01"}') returning id into task;
 update public.pfsa_records set data=data||'{"title":"Updated isolated QA task"}' where id=task;
 if not exists(select 1 from public.pfsa_records where id=task and data->>'title'='Updated isolated QA task') then raise exception 'Task update failed';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',student,'role','authenticated','app_metadata','{}'::jsonb)::text,true);execute 'set local role authenticated';
 insert into public.pfsa_records(kind,user_id,data) values('support',student,'{"subject":"Isolated support QA","message":"Synthetic academic help.","status":"open"}') returning id into ticket;
 insert into public.pfsa_support_replies(ticket_id,body) values(ticket,'Synthetic candidate follow-up') returning * into r;
 if r.author_id<>student or r.author_role<>'student' then raise exception 'Support sender mismatch';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',administrator,'role','authenticated','app_metadata',jsonb_build_object('pfsa_role','admin'))::text,true);
 insert into public.pfsa_support_replies(ticket_id,body) values(ticket,'Synthetic administrator answer') returning * into r;
 if r.author_id<>administrator or r.author_role<>'admin' then raise exception 'Admin sender mismatch';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',student,'role','authenticated','app_metadata','{}'::jsonb)::text,true);
 if not exists(select 1 from public.pfsa_support_replies where ticket_id=ticket and author_role='admin') then raise exception 'Support answer not visible';end if;execute 'reset role';
end $qa$;
select 'PASS: isolated admin task CRUD, student/admin support replies; paid self-paced access, legacy preservation, seven-channel permissions, replies, unread receipts, identity, sanitization, throttling, reporting, moderation, restriction isolation, reassignment, pagination and RLS' as result;
rollback;


