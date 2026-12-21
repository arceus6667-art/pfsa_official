begin;
do $$
declare first_batch jsonb;after_full jsonb;administrator uuid;d jsonb;a jsonb;next_app jsonb;occupied integer;created_ids uuid[]:='{}';original_profiles bigint;original_payments bigint;bad boolean;
begin
 select count(*) into original_profiles from public.pfsa_profiles;
 select count(*) into original_payments from public.pfsa_admission_requests where payment_status='verified';
 select id into administrator from auth.users where raw_app_meta_data->>'pfsa_role'='admin' limit 1;
 first_batch:=public.pfsa_admission_availability()->'available_batch';
 occupied:=25-(first_batch->>'remaining')::integer;
 for i in occupied+1..24 loop
  insert into pfsa_private.enrollment_reservations(token,email,details,admin_id) values(gen_random_uuid(),'batch-allocation-qa-'||i||'@example.invalid',jsonb_build_object('batch',first_batch->>'name'),administrator);
 end loop;
 if (public.pfsa_admission_availability()->'available_batch'->>'remaining')::integer<>1 then raise exception 'Last seat count wrong';end if;
 d:=jsonb_build_object('kind','internship','programme','mobile','name','Isolated Seat Allocation QA','email','seat-allocation-last@example.invalid','phone','+919000000001','city','Test','country','Test');
 a:=public.pfsa_native_admission_submit(d,repeat('a',64));created_ids:=array_append(created_ids,(a->>'id')::uuid);
 if a->>'batch_name'<>first_batch->>'name' then raise exception 'Last seat not assigned to current batch';end if;
 after_full:=public.pfsa_admission_availability();
 if after_full->'available_batch'->>'name'=first_batch->>'name' or after_full->'closed_batches'->0->>'enrollment_open'<>'false' then raise exception 'Full batch not closed';end if;
 if (after_full->'available_batch'->>'remaining')::integer<>25 then raise exception 'Next batch seats wrong';end if;
 next_app:=public.pfsa_native_admission_submit(d||'{"email":"seat-allocation-next@example.invalid"}'::jsonb,repeat('b',64));created_ids:=array_append(created_ids,(next_app->>'id')::uuid);
 if next_app->>'batch_name'<>after_full->'available_batch'->>'name' then raise exception 'New applicant not moved';end if;
 if public.pfsa_native_admission_submit(d,repeat('a',64))->>'batch_name'<>a->>'batch_name' then raise exception 'Retry moved a reserved seat';end if;
 perform public.pfsa_native_admission_confirm(a->>'cf_order_id','seat-allocation-qa-payment',1000,'INR');
 if (select batch_name from public.pfsa_admission_requests where id=(a->>'id')::uuid)<>a->>'batch_name' then raise exception 'Payment changed reserved batch';end if;
 update public.pfsa_admission_requests set seat_expires_at=now()-interval '1 second' where id=(next_app->>'id')::uuid;
 if pfsa_private.batch_occupancy(next_app->>'batch_name')<>0 then raise exception 'Expired reservation not released';end if;
 bad:=false;begin insert into pfsa_private.enrollment_reservations(token,email,details,admin_id) values(gen_random_uuid(),'batch-allocation-overflow@example.invalid',jsonb_build_object('batch',first_batch->>'name'),administrator);exception when check_violation then bad:=true;end;if not bad then raise exception 'Manual provisioning overbooked batch';end if;
 if (select count(*) from public.pfsa_profiles)<>original_profiles then raise exception 'Existing profiles changed';end if;
 if (select count(*) from public.pfsa_admission_requests where payment_status='verified' and not id=any(created_ids))<>original_payments then raise exception 'Historical payments changed';end if;
end $$;
rollback;
select 'PASS: last seat, full-batch closure, monthly rollover, new applicant assignment, retry stability, payment seat retention, expired seat release, admin capacity enforcement and historical data preservation. Fixtures rolled back.' as result;
