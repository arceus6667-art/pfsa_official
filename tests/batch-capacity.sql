begin;
do $$
declare administrator uuid;batch_label text:='01/2090';candidate uuid;bad boolean;
begin
 select id into administrator from auth.users where raw_app_meta_data->>'pfsa_role'='admin' limit 1;
 if administrator is null then raise exception 'Admin fixture reference unavailable';end if;
 insert into public.pfsa_batches(name,start_date,end_date) values(batch_label,'2090-01-01','2090-01-28');
 for i in 1..25 loop
  candidate:=gen_random_uuid();
  insert into pfsa_private.enrollment_reservations(token,email,details,admin_id) values(candidate,'batch-capacity-qa-'||i||'@example.invalid',jsonb_build_object('batch',batch_label),administrator);
 end loop;
 perform pfsa_private.assert_batch_seat(batch_label,candidate);
 bad:=false;begin insert into pfsa_private.enrollment_reservations(token,email,details,admin_id) values(gen_random_uuid(),'batch-capacity-qa-26@example.invalid',jsonb_build_object('batch',batch_label),administrator);exception when check_violation then bad:=true;end;if not bad then raise exception '26th reservation accepted';end if;
 bad:=false;begin perform pfsa_private.assert_batch_seat(batch_label,gen_random_uuid());exception when check_violation then bad:=true;end;if not bad then raise exception '26th profile seat accepted';end if;
 update pfsa_private.enrollment_reservations set expires_at=now()-interval '1 second' where token=candidate;
 perform pfsa_private.assert_batch_seat(batch_label,gen_random_uuid());
 bad:=false;begin update public.pfsa_batches set capacity=null where name=batch_label;exception when check_violation then bad:=true;end;if not bad then raise exception 'Future capacity cleared';end if;
 if not exists(select 1 from public.pfsa_batches where name='A1/2026' and start_date='2026-11-17' and capacity is null) or not exists(select 1 from public.pfsa_batches where name='A2/2026' and start_date='2026-12-15' and capacity is null) then raise exception 'Historical batches changed';end if;
 if not exists(select 1 from public.pfsa_batches where name='01/2027' and start_date='2027-01-01' and end_date='2027-01-28' and capacity=25) then raise exception 'January dates incorrect';end if;
end $$;
rollback;
select 'PASS: 25 seat reservations, 26th seat blocked, reserved candidate not counted twice, expired reservation releases seat and historical batches preserved. Test records rolled back.' as result;
