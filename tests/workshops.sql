-- Synthetic workshop only, all changes rolled back. Never creates a Cashfree order or sends an email.
begin;
do $$
declare wid uuid;sid uuid;b1 jsonb;b2 jsonb;b3 jsonb;bad boolean;d jsonb;result text;
begin
 if not public.pfsa_workshop_rate('isolated-workshop-qa-rate') or not public.pfsa_workshop_rate('isolated-workshop-qa-rate') then raise exception 'Normal rate-limited requests blocked';end if;
 if has_table_privilege('anon','public.pfsa_workshop_bookings','SELECT') or has_table_privilege('authenticated','public.pfsa_workshop_bookings','SELECT') then raise exception 'Private bookings exposed';end if;
 if has_function_privilege('anon','public.pfsa_workshop_confirm(text,text,numeric,text)','EXECUTE') or has_function_privilege('authenticated','public.pfsa_workshop_confirm(text,text,numeric,text)','EXECUTE') then raise exception 'Payment confirmation exposed';end if;
 insert into public.pfsa_workshops(slug,title,description,price,published,whatsapp_url) values('isolated-workshop-qa','Isolated QA workshop','Synthetic fixture; no actual attendance or payment.',99,true,'https://chat.whatsapp.com/IsolatedFixtureOnly') returning id into wid;
 insert into public.pfsa_workshop_slots(workshop_id,starts_at,capacity) values(wid,now()+interval '30 days',2) returning id into sid;
 d:=jsonb_build_object('workshop_id',wid,'slot_id',sid,'name','QA One','email','one@example.invalid','phone','+919000000001','city','Test','country','Test','motivation','Synthetic');
 b1:=public.pfsa_workshop_reserve(d,repeat('a',64));
 if public.pfsa_workshop_reserve(d,repeat('a',64))->>'id'<>b1->>'id' then raise exception 'Idempotency failed';end if;
 bad:=false;begin perform public.pfsa_workshop_reserve(d||'{"email":"ONE@EXAMPLE.INVALID"}'::jsonb,repeat('b',64));exception when others then bad:=true;end;if not bad then raise exception 'Duplicate email accepted';end if;
 b2:=public.pfsa_workshop_reserve(d||'{"email":"two@example.invalid"}'::jsonb,repeat('b',64));
 bad:=false;begin perform public.pfsa_workshop_reserve(d||'{"email":"three@example.invalid"}'::jsonb,repeat('c',64));exception when others then bad:=true;end;if not bad then raise exception 'Capacity exceeded';end if;
 bad:=false;begin perform public.pfsa_workshop_confirm(b1->>'cf_order_id','111',1,'INR');exception when others then bad:=true;end;if not bad then raise exception 'Wrong amount accepted';end if;
 result:=public.pfsa_workshop_confirm(b1->>'cf_order_id','111',99,'INR');if result<>'confirmed' then raise exception 'Verified confirmation failed';end if;
 if public.pfsa_workshop_confirm(b1->>'cf_order_id','111',99,'INR')<>'confirmed' then raise exception 'Webhook replay duplicated or changed confirmation';end if;
 bad:=false;begin perform public.pfsa_workshop_confirm(b1->>'cf_order_id','999',99,'INR');exception when others then bad:=true;end;if not bad then raise exception 'Second payment overwritten';end if;
 update public.pfsa_workshop_bookings set expires_at=now()-interval '1 minute' where id=(b2->>'id')::uuid;
 b3:=public.pfsa_workshop_reserve(d||'{"email":"three@example.invalid"}'::jsonb,repeat('c',64));
 if public.pfsa_workshop_confirm(b2->>'cf_order_id','222',99,'INR')<>'payment_review' then raise exception 'Late payment silently overbooked';end if;
 perform public.pfsa_workshop_confirm(b3->>'cf_order_id','333',99,'INR');
 if (select count(*) from public.pfsa_workshop_bookings where slot_id=sid and status='confirmed')<>2 then raise exception 'Confirmed seat count incorrect';end if;
 bad:=false;begin perform public.pfsa_workshop_admin_save(jsonb_build_object('id',wid,'slug','isolated-workshop-qa','title','Isolated QA workshop','description','Synthetic fixture; no actual attendance or payment.','price',99,'certificates',2,'published',true,'registration_open',true,'slots',jsonb_build_array(jsonb_build_object('id',sid,'starts_at',now()+interval '30 days','capacity',1))));exception when others then bad:=true;end;if not bad then raise exception 'Capacity reduced below bookings';end if;
 raise notice 'PASS: privacy grants, duplicate email, retry idempotence, capacity enforcement, verified payment, replay protection, amount mismatch, expired seat release, late-payment review and admin capacity guard.';
end $$;
rollback;

