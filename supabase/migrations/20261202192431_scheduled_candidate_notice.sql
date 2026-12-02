CREATE OR REPLACE FUNCTION public.pfsa_ensure_programme_notice()
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid();s public.pfsa_start_selections;stage text;key text;notice uuid;heading text;message text;
begin
 if not public.pfsa_portal_authorized() then raise exception 'Enrollment authorization required.' using errcode='42501'; end if;
 if uid is null then raise exception 'Sign in to view notifications.' using errcode='42501';end if;
 if auth.jwt()->'app_metadata'->>'pfsa_role'='admin' then return null;end if;
 select ss.* into s from public.pfsa_start_selections ss join public.pfsa_records a on a.kind='application' and a.user_id=ss.user_id and a.data->>'programme'=ss.programme and a.data->>'status'='approved' where ss.user_id=uid;
 if not found then return null;end if;
 if not public.pfsa_can_submit_a2(uid) then return null;end if;
   if s.start_at<=now() then
  stage:='official';heading:='Your programme has officially started';
  message:='Your programme has officially started. You can now submit your weekly tasks from the Tasks section. Please read the task briefs carefully and submit your project work with the required description. Follow the deadlines in your Schedule, and contact Support if you need assistance. Welcome aboard!';
 elsif s.mode='regular' or s.legacy_access or (s.mode='early' and s.payment_id is not null) then
  stage:='early';heading:='Your learning access is open';
  message:='Your internship workspace is open, and you can submit your weekly tasks now. Read the task briefs in Tasks, use your domain resources, and contact Support if you need assistance. Your regular batch start date remains unchanged.';
 else return null;end if;
 if exists(select 1 from public.pfsa_enrollments e where e.user_id=uid and e.submission_available_at>now()) then heading:='Your internship submission window is scheduled'; select 'Your portal, task instructions, resources and offer letter are available now. Task submissions open on '||to_char(e.submission_available_at at time zone 'Asia/Kolkata','DD Month YYYY HH24:MI')||' IST. Check the countdown on Today or Tasks. No task submission is available before this date.' into message from public.pfsa_enrollments e where e.user_id=uid; elsif public.pfsa_paid_self_paced(uid) then heading:='Your self-paced internship is open';message:='Your assignments, resources and submissions are available at your own pace, including after your official batch end date. Complete all four assignments and obtain staff approval for your included completion documents. Use Community or Support for academic assistance.';end if;
 key:=uid::text||':'||s.programme||':'||stage||':'||s.start_at::text;
 insert into public.pfsa_notifications(category,title,body,audience,target_programme,target_user,created_by,system_key,start_stage,programme_start_at)
 values('programme_start',heading,message,'student',s.programme,uid,null,key,stage,s.start_at) on conflict(system_key) do nothing returning id into notice;
 if notice is null then select id into notice from public.pfsa_notifications where system_key=key;end if;
 return notice;
end $function$
