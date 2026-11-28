-- Additive Cashfree certificate orders. Historical pfsa_records are not rewritten.
begin;
create table public.pfsa_certificate_settings(
 singleton boolean primary key default true check(singleton),
 payment_url text not null check(payment_url ~ '^https://payments\.cashfree\.com/[^[:space:]]+$'),
 updated_at timestamptz not null default now()
);
insert into public.pfsa_certificate_settings(payment_url) values('https://payments.cashfree.com/forms?code=pramaan-certification');
create table public.pfsa_certificate_orders(
 id uuid primary key default gen_random_uuid(), user_id uuid not null unique references auth.users(id) on delete cascade,
 programme text not null, product text not null default 'Certificate of Completion + Letter of Recommendation',
 amount integer not null default 500 check(amount=500), currency text not null default 'INR' check(currency='INR'),
 status text not null default 'pending' check(status in ('pending','under_verification','verified','failed','rejected')),
 payment_url text not null, terms_accepted_at timestamptz not null default now(),
 cf_payment_id text unique, cf_order_id text unique, payer_email text,
 verified_by uuid references auth.users(id), verified_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(status<>'verified' or (cf_payment_id is not null and cf_order_id is not null and verified_by is not null and verified_at is not null))
);
create table public.pfsa_certificate_reviews(
 user_id uuid not null references auth.users(id) on delete cascade, programme text not null,
 reason text not null default 'Historical partial purchase or document entitlement',
 status text not null default 'pending' check(status in ('pending','resolved')),
 grant_certificate boolean not null default false,grant_lor boolean not null default false,
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,notes text,created_at timestamptz not null default now(),
 primary key(user_id,programme)
);
create table public.pfsa_completion_approvals(
 user_id uuid not null references auth.users(id) on delete cascade,programme text not null,
 approved_by uuid not null references auth.users(id),approved_at timestamptz not null default now(),notes text not null,
 primary key(user_id,programme)
);
create table public.pfsa_certificate_audit(
 id bigint generated always as identity primary key,user_id uuid not null references auth.users(id) on delete cascade,
 order_id uuid references public.pfsa_certificate_orders(id) on delete cascade,actor_id uuid references auth.users(id),
 action text not null,details jsonb not null default '{}',created_at timestamptz not null default now()
);
do $$ declare t text;begin
 foreach t in array array['pfsa_certificate_settings','pfsa_certificate_orders','pfsa_certificate_reviews','pfsa_completion_approvals','pfsa_certificate_audit'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant all on public.%I to service_role',t);
 end loop;
 foreach t in array array['pfsa_certificate_orders','pfsa_certificate_reviews','pfsa_completion_approvals','pfsa_certificate_audit'] loop
 execute format('create policy certificate_read on public.%I for select to authenticated using (public.pfsa_portal_authorized() and (user_id=auth.uid() or pfsa_private.is_enrollment_admin()))',t);
 execute format('grant select on public.%I to authenticated',t);
 end loop;
end $$;
create policy certificate_setting_read on public.pfsa_certificate_settings for select to authenticated using(public.pfsa_portal_authorized());
create policy certificate_setting_write on public.pfsa_certificate_settings for update to authenticated using(pfsa_private.is_enrollment_admin()) with check(pfsa_private.is_enrollment_admin());
grant select on public.pfsa_certificate_settings to authenticated;
grant update(payment_url,updated_at) on public.pfsa_certificate_settings to authenticated;

create function pfsa_private.certificate_entitlements(candidate uuid,domain_id text) returns jsonb language sql stable security definer set search_path='' as $$
 with entitlement as (
 select
 exists(select 1 from public.pfsa_enrollments where user_id=candidate and account_class='PAID_ENROLLMENT_USER' and payment_confirmed and profile_validated) as included,
 exists(select 1 from public.pfsa_records where user_id=candidate and kind='payment' and data->>'programme'=domain_id and data->>'status'='approved' and data->>'package' in ('bundle','199','200','600','experience','150')) as old_certificate,
 exists(select 1 from public.pfsa_records where user_id=candidate and kind='payment' and data->>'programme'=domain_id and data->>'status'='approved' and data->>'package' in ('bundle','199','200','600','recommendation','300')) as old_lor,
 exists(select 1 from public.pfsa_records where user_id=candidate and kind='document' and data->>'programme'=domain_id and data->>'status'='published' and data->>'type' in ('Certificate of Completion','Certificate of Experience','Letter of Experience','Letter of Completion')) as owned_certificate,
 exists(select 1 from public.pfsa_records where user_id=candidate and kind='document' and data->>'programme'=domain_id and data->>'status'='published' and data->>'type'='Letter of Recommendation') as owned_lor,
 exists(select 1 from public.pfsa_certificate_orders where user_id=candidate and programme=domain_id and status='verified') as cashfree,
 exists(select 1 from public.pfsa_certificate_reviews where user_id=candidate and programme=domain_id and status='resolved' and grant_certificate) as review_certificate,
 exists(select 1 from public.pfsa_certificate_reviews where user_id=candidate and programme=domain_id and status='resolved' and grant_lor) as review_lor
 ) select jsonb_build_object('included',included,'certificate',included or old_certificate or owned_certificate or cashfree or review_certificate,'lor',included or old_lor or owned_lor or cashfree or review_lor,'owned_certificate',owned_certificate,'owned_lor',owned_lor) from entitlement;
$$;
revoke all on function pfsa_private.certificate_entitlements(uuid,text) from public,anon,authenticated;

-- Flag partial historical entitlements without altering the financial/document rows.
insert into public.pfsa_certificate_reviews(user_id,programme)
select distinct r.user_id,r.data->>'programme' from public.pfsa_records r
cross join lateral (select pfsa_private.certificate_entitlements(r.user_id,r.data->>'programme') e) entitlement
where r.user_id is not null and r.kind in ('payment','document') and nullif(r.data->>'programme','') is not null
and ((e->>'certificate')::boolean is distinct from (e->>'lor')::boolean
 or (r.kind='payment' and r.data->>'package' in ('experience','150','recommendation','300') and r.data->>'status' in ('pending','follow-up','approved')))
on conflict do nothing;

create function public.pfsa_certificate_state() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();domain_id text;ent jsonb;submitted integer;reviewed integer;class text;history integer;checkout jsonb;begin
 if not public.pfsa_portal_authorized() then raise exception 'Enrollment authorization required.' using errcode='42501';end if;
 select data->>'programme' into domain_id from public.pfsa_records where user_id=uid and kind='application' and data->>'status'='approved' order by created_at limit 1;
 select account_class into class from public.pfsa_enrollments where user_id=uid;
 select count(distinct data->>'week'),count(distinct data->>'week') filter(where data->>'status'='reviewed' and data->>'marks' is not null) into submitted,reviewed from public.pfsa_records where user_id=uid and kind='submission' and data->>'programme'=domain_id and data->>'week' in ('1','2','3','4');
 select count(*) into history from public.pfsa_records where user_id=uid and (kind='payment' or (kind='document' and data->>'type'<>'Offer Letter' and data->>'status'='published'));
 ent:=pfsa_private.certificate_entitlements(uid,domain_id);
 select to_jsonb(o) into checkout from public.pfsa_certificate_orders o where user_id=uid;
 return jsonb_build_object('account_class',class,'programme',domain_id,'entitlements',ent,'submitted',submitted,'reviewed',reviewed,'completion_approved',exists(select 1 from public.pfsa_completion_approvals where user_id=uid and programme=domain_id),'historical_records',history,'partial_review',exists(select 1 from public.pfsa_certificate_reviews where user_id=uid and programme=domain_id and status='pending'),'checkout',checkout,'payment_url',(select payment_url from public.pfsa_certificate_settings where singleton),'can_purchase',class='LEGACY_USER' and submitted=4 and history=0 and checkout is null and not (ent->>'certificate')::boolean and not (ent->>'lor')::boolean);
end $$;
revoke all on function public.pfsa_certificate_state() from public,anon;
grant execute on function public.pfsa_certificate_state() to authenticated;

create function public.pfsa_begin_certificate_checkout(accept_terms boolean) returns public.pfsa_certificate_orders language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();s jsonb;o public.pfsa_certificate_orders;begin
 if not public.pfsa_portal_authorized() then raise exception 'Enrollment authorization required.' using errcode='42501';end if;
 if accept_terms is distinct from true then raise exception 'Accept the document review terms first.';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text||':certificate-purchase',0));
 s:=public.pfsa_certificate_state();
 if s->'checkout' is not null and s->'checkout'<>'null'::jsonb then raise exception 'A checkout already exists. Do not pay again. Contact support for reconciliation.' using errcode='23505';end if;
 if s->>'can_purchase' is distinct from 'true' then raise exception 'An additional purchase is not available. Check your entitlement or contact support.' using errcode='42501';end if;
 insert into public.pfsa_certificate_orders(user_id,programme,payment_url) values(uid,s->>'programme',s->>'payment_url') returning * into o;
 insert into public.pfsa_certificate_audit(user_id,order_id,actor_id,action,details) values(uid,o.id,uid,'checkout_started',jsonb_build_object('amount',500,'currency','INR','terms_version','PFSA-CERTIFICATE-CASHFREE-V1'));
 return o;
end $$;
revoke all on function public.pfsa_begin_certificate_checkout(boolean) from public,anon;
grant execute on function public.pfsa_begin_certificate_checkout(boolean) to authenticated;

create function public.pfsa_admin_certificate_status(order_id uuid,new_status text,review_note text) returns void language plpgsql security definer set search_path='' as $$
declare o public.pfsa_certificate_orders;begin
 if not pfsa_private.is_enrollment_admin() then raise exception 'Administrator required.' using errcode='42501';end if;
 if new_status not in ('pending','under_verification','failed','rejected') or new_status is null then raise exception 'Use verified Cashfree records to verify a payment.';end if;
 if char_length(btrim(coalesce(review_note,'')))<5 then raise exception 'Add a review note.';end if;
 select * into o from public.pfsa_certificate_orders where id=order_id for update;
 if not found or o.status='verified' then raise exception 'Verified transactions cannot be downgraded or removed.';end if;
 update public.pfsa_certificate_orders set status=new_status,updated_at=now() where id=o.id;
 insert into public.pfsa_certificate_audit(user_id,order_id,actor_id,action,details) values(o.user_id,o.id,auth.uid(),'status_changed',jsonb_build_object('from',o.status,'to',new_status,'note',review_note));
end $$;
revoke all on function public.pfsa_admin_certificate_status(uuid,text,text) from public,anon;
grant execute on function public.pfsa_admin_certificate_status(uuid,text,text) to authenticated;

create function public.pfsa_admin_verify_cashfree(candidate uuid,provider_order_id text,provider_payment_id text,paid_amount numeric,paid_currency text,registered_payer_email text,record_checked boolean,review_note text) returns uuid language plpgsql security definer set search_path='' as $$
declare domain_id text;o public.pfsa_certificate_orders;email text;begin
 if not pfsa_private.is_enrollment_admin() then raise exception 'Administrator required.' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(candidate::text||':certificate-purchase',0));
 if not exists(select 1 from public.pfsa_enrollments where user_id=candidate and account_class='LEGACY_USER') then raise exception 'Paid-enrollment documents are included. Do not collect another certificate payment.';end if;
 select data->>'programme' into domain_id from public.pfsa_records where user_id=candidate and kind='application' and data->>'status'='approved' order by created_at limit 1;
 if domain_id is null then raise exception 'An approved internship account is required.';end if;
 select p.email into email from public.pfsa_profiles p where p.id=candidate;
 if record_checked is distinct from true or paid_amount is distinct from 500 or upper(paid_currency) is distinct from 'INR' or lower(btrim(registered_payer_email)) is distinct from lower(email) then raise exception 'Verify a successful INR 500 Cashfree record and match its payer email to this student.';end if;
 if nullif(btrim(provider_order_id),'') is null or nullif(btrim(provider_payment_id),'') is null or char_length(coalesce(review_note,''))<5 then raise exception 'Record the Cashfree order, payment ID and verification notes.';end if;
 if exists(select 1 from public.pfsa_records where kind='payment' and user_id=candidate) then raise exception 'Historical payment exists. Resolve it without charging again.';end if;
 if exists(select 1 from public.pfsa_enrollments where account_class='PAID_ENROLLMENT_USER' and payment_reference in (btrim(provider_order_id),btrim(provider_payment_id))) then raise exception 'This transaction is already associated with an enrollment fee.';end if;
 select * into o from public.pfsa_certificate_orders where user_id=candidate for update;
 if found and o.status='verified' then
  if o.cf_payment_id=btrim(provider_payment_id) and o.cf_order_id=btrim(provider_order_id) then return o.id;end if;
  raise exception 'This account already has a verified payment. Do not charge again.';
 end if;
 if not found then
  if exists(select 1 from public.pfsa_records where kind='document' and user_id=candidate and data->>'type'<>'Offer Letter' and data->>'status'='published') then raise exception 'Historical documents exist. Resolve their entitlements without charging again.';end if;
  insert into public.pfsa_certificate_orders(user_id,programme,payment_url) values(candidate,domain_id,(select payment_url from public.pfsa_certificate_settings where singleton)) returning * into o;
 end if;
 if o.programme<>domain_id then raise exception 'The account domain changed. Review this order before associating a payment.';end if;
 update public.pfsa_certificate_orders set status='verified',cf_order_id=btrim(provider_order_id),cf_payment_id=btrim(provider_payment_id),payer_email=lower(btrim(registered_payer_email)),verified_by=auth.uid(),verified_at=now(),updated_at=now() where id=o.id;
 insert into public.pfsa_certificate_audit(user_id,order_id,actor_id,action,details) values(candidate,o.id,auth.uid(),'cashfree_verified',jsonb_build_object('source','cashfree_merchant_dashboard','success_record_checked',true,'amount',paid_amount,'currency',upper(paid_currency),'provider_order_id',provider_order_id,'provider_payment_id',provider_payment_id,'note',review_note));
 perform pfsa_private.issue_completion(candidate,domain_id);
 return o.id;
end $$;
revoke all on function public.pfsa_admin_verify_cashfree(uuid,text,text,numeric,text,text,boolean,text) from public,anon;
grant execute on function public.pfsa_admin_verify_cashfree(uuid,text,text,numeric,text,text,boolean,text) to authenticated;

create function public.pfsa_admin_resolve_certificate_review(candidate uuid,domain_id text,include_certificate boolean,include_lor boolean,review_note text) returns void language plpgsql security definer set search_path='' as $$
begin
 if not pfsa_private.is_enrollment_admin() then raise exception 'Administrator required.' using errcode='42501';end if;
 if char_length(btrim(coalesce(review_note,'')))<5 then raise exception 'Document the entitlement decision.';end if;
 update public.pfsa_certificate_reviews set status='resolved',grant_certificate=coalesce(include_certificate,false),grant_lor=coalesce(include_lor,false),notes=review_note,reviewed_by=auth.uid(),reviewed_at=now() where user_id=candidate and programme=domain_id and status='pending';
 if not found then raise exception 'No pending historical entitlement review exists.';end if;
 insert into public.pfsa_certificate_audit(user_id,actor_id,action,details) values(candidate,auth.uid(),'historical_entitlement_resolved',jsonb_build_object('programme',domain_id,'certificate',include_certificate,'lor',include_lor,'note',review_note));
 perform pfsa_private.issue_completion(candidate,domain_id);
end $$;
revoke all on function public.pfsa_admin_resolve_certificate_review(uuid,text,boolean,boolean,text) from public,anon;
grant execute on function public.pfsa_admin_resolve_certificate_review(uuid,text,boolean,boolean,text) to authenticated;

create function public.pfsa_admin_approve_completion(candidate uuid,domain_id text,review_note text) returns void language plpgsql security definer set search_path='' as $$
begin
 if not pfsa_private.is_enrollment_admin() then raise exception 'Administrator required.' using errcode='42501';end if;
 if (select count(distinct data->>'week') from public.pfsa_records where kind='submission' and user_id=candidate and data->>'programme'=domain_id and data->>'week' in ('1','2','3','4') and data->>'status'='reviewed' and data->>'marks' is not null)<>4 then raise exception 'Assess all four weekly submissions before approving completion.';end if;
 if not exists(select 1 from public.pfsa_records where kind='application' and user_id=candidate and data->>'programme'=domain_id and data->>'status'='approved') then raise exception 'Approved internship required.';end if;
 if char_length(btrim(coalesce(review_note,'')))<5 then raise exception 'Record your completion approval notes.';end if;
 insert into public.pfsa_completion_approvals(user_id,programme,approved_by,notes) values(candidate,domain_id,auth.uid(),review_note) on conflict(user_id,programme) do nothing;
 insert into public.pfsa_certificate_audit(user_id,actor_id,action,details) values(candidate,auth.uid(),'completion_approved',jsonb_build_object('programme',domain_id,'note',review_note));
 perform pfsa_private.issue_completion(candidate,domain_id);
end $$;
revoke all on function public.pfsa_admin_approve_completion(uuid,text,text) from public,anon;
grant execute on function public.pfsa_admin_approve_completion(uuid,text,text) to authenticated;

-- Use the existing document / verification pipeline with additional entitlement and approval checks.
create or replace function pfsa_private.issue_completion(candidate_id uuid,domain_id text) returns void language plpgsql security definer set search_path='' as $$
declare profile public.pfsa_profiles;application public.pfsa_records;ent jsonb;doc_type text;types text[]:=array[]::text[];batch_end date;begin
 perform pg_advisory_xact_lock(hashtextextended(candidate_id::text||':completion:'||domain_id,0));
 if not exists(select 1 from public.pfsa_completion_approvals where user_id=candidate_id and programme=domain_id) then return;end if;
 if (select count(distinct data->>'week') from public.pfsa_records where kind='submission' and user_id=candidate_id and data->>'programme'=domain_id and data->>'week' in ('1','2','3','4') and data->>'status'='reviewed' and data->>'marks' is not null)<>4 then return;end if;
 select * into application from public.pfsa_records where kind='application' and user_id=candidate_id and data->>'programme'=domain_id and data->>'status'='approved';if not found then return;end if;
 select * into profile from public.pfsa_profiles where id=candidate_id;if profile.name_confirmed_at is null then return;end if;
 ent:=pfsa_private.certificate_entitlements(candidate_id,domain_id);
 if ent->>'certificate'='true' and ent->>'owned_certificate'<>'true' then types:=array_append(types,'Certificate of Completion');end if;
 if ent->>'lor'='true' and ent->>'owned_lor'<>'true' then types:=array_append(types,'Letter of Recommendation');end if;
 select end_date into batch_end from public.pfsa_batches where name=profile.cohort;
 foreach doc_type in array types loop
  if exists(select 1 from public.pfsa_records where kind='document' and user_id=candidate_id and data->>'programme'=domain_id and (data->>'type'=doc_type or (doc_type='Certificate of Completion' and data->>'type' in ('Certificate of Experience','Letter of Experience','Letter of Completion')))) then continue;end if;
  insert into public.pfsa_records(kind,user_id,data) values('document',candidate_id,jsonb_build_object('type',doc_type,'number','PFSA-'||case when doc_type='Letter of Recommendation' then 'LOR' else 'COM' end||'-'||to_char(now(),'YYYY')||'-'||upper(replace(gen_random_uuid()::text,'-','')),'candidate',profile.name,'email',profile.email,'programme',domain_id,'batch',profile.cohort,'start_date',profile.start_date,'end_date',coalesce(batch_end,profile.start_date+27),'status','published','generated',1,'auto_issued',1,'entitlement_policy','PFSA-CERTIFICATE-CASHFREE-V1','application',application.id));
 end loop;
end $$;
revoke all on function pfsa_private.issue_completion(uuid,text) from public,anon,authenticated;

create function pfsa_private.can_publish_completion(candidate uuid,domain_id text,document_type text) returns boolean language sql stable security definer set search_path='' as $$
 select public.pfsa_portal_authorized() and (candidate=auth.uid() or pfsa_private.is_enrollment_admin())
 and exists(select 1 from public.pfsa_completion_approvals where user_id=candidate and programme=domain_id)
 and (select count(distinct data->>'week') from public.pfsa_records where kind='submission' and user_id=candidate and data->>'programme'=domain_id and data->>'week' in ('1','2','3','4') and data->>'status'='reviewed' and data->>'marks' is not null)=4
 and (pfsa_private.certificate_entitlements(candidate,domain_id)->>case when document_type='Letter of Recommendation' then 'lor' else 'certificate' end)='true';
$$;
revoke all on function pfsa_private.can_publish_completion(uuid,text,text) from public,anon;
grant execute on function pfsa_private.can_publish_completion(uuid,text,text) to authenticated,service_role;
create function public.pfsa_admin_can_publish_completion(candidate uuid,domain_id text,document_type text) returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 if not pfsa_private.is_enrollment_admin() then raise exception 'Administrator required.' using errcode='42501';end if;
 return pfsa_private.can_publish_completion(candidate,domain_id,document_type);
end $$;
revoke all on function public.pfsa_admin_can_publish_completion(uuid,text,text) from public,anon;
grant execute on function public.pfsa_admin_can_publish_completion(uuid,text,text) to authenticated;

-- Keep existing task/payment validation; replace only the old payment-only publication test.
do $$ declare definition text;start_at integer;end_at integer;begin
 definition:=pg_get_functiondef('public.pfsa_validate_record()'::regprocedure);
 start_at:=strpos(definition,'  if not exists(select 1 from public.pfsa_records p where p.kind=''payment''');
 end_at:=strpos(substr(definition,start_at),'end if;');
 if start_at=0 or end_at=0 then raise exception 'Unexpected document validator. Stop for inspection.';end if;
 definition:=substr(definition,1,start_at-1)||$guard$
  if not (TG_OP='UPDATE' and old.kind='document' and old.data->>'status'='published' and old.user_id=new.user_id and old.data->>'programme'=new.data->>'programme' and old.data->>'type'=new.data->>'type') then
   if new.data->>'type' not in ('Certificate of Completion','Certificate of Experience','Letter of Experience','Letter of Completion','Letter of Recommendation') then raise exception 'Unsupported completion document.';end if;
   if pfsa_private.can_publish_completion(new.user_id,new.data->>'programme',new.data->>'type') is distinct from true then raise exception 'Verified entitlement and staff approval of all four assessed weeks are required.';end if;
  end if;
 $guard$||substr(definition,start_at+end_at+6);
 execute definition;
end $$;
-- Public clients and stale forms cannot create any new manual payment records.
create function pfsa_private.reject_manual_certificate_payment() returns trigger language plpgsql set search_path='' as $$
begin
 if new.kind='payment' then raise exception 'New certificate purchases use the combined Cashfree checkout. Existing payments remain available for review.' using errcode='42501';end if;
 return new;
end $$;
create trigger pfsa_00_cashfree_only before insert on public.pfsa_records for each row execute function pfsa_private.reject_manual_certificate_payment();

-- A database-level uniqueness check covers both generated and administrator-uploaded new documents.
create function pfsa_private.guard_duplicate_completion_document() returns trigger language plpgsql set search_path='' as $$
begin
 if TG_OP='UPDATE' and new.kind=old.kind and new.user_id=old.user_id and new.data->>'programme'=old.data->>'programme' and new.data->>'type'=old.data->>'type' then return new;end if;
 if new.kind='document' and new.data->>'type'<>'Offer Letter' then
 perform pg_advisory_xact_lock(hashtextextended(new.user_id::text||':completion:'||(new.data->>'programme'),0));
 if exists(select 1 from public.pfsa_records r where r.kind='document' and r.user_id=new.user_id and r.id<>new.id and r.data->>'programme'=new.data->>'programme' and ((new.data->>'type'='Letter of Recommendation' and r.data->>'type'='Letter of Recommendation') or (new.data->>'type' in ('Certificate of Completion','Certificate of Experience','Letter of Experience','Letter of Completion') and r.data->>'type' in ('Certificate of Completion','Certificate of Experience','Letter of Experience','Letter of Completion')))) then raise exception 'This completion document already exists. Reuse its existing record and verification number.' using errcode='23505';end if;
 end if;return new;
end $$;
create trigger pfsa_01_unique_completion_document before insert or update on public.pfsa_records for each row execute function pfsa_private.guard_duplicate_completion_document();
do $$ declare t text;begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  foreach t in array array['pfsa_certificate_orders','pfsa_certificate_reviews','pfsa_completion_approvals'] loop
   execute format('alter publication supabase_realtime add table public.%I',t);
  end loop;
 end if;
end $$;
commit;
