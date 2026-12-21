begin;
do $$
declare d jsonb;a jsonb;c jsonb;bad boolean;before_users bigint;
begin
 if has_table_privilege('anon','public.pfsa_admission_requests','select') or has_table_privilege('authenticated','public.pfsa_admission_requests','update') then raise exception 'Public admission access';end if;
 if has_function_privilege('authenticated','public.pfsa_native_admission_confirm(text,text,numeric,text)','execute') then raise exception 'Public payment confirmation';end if;
 select count(*) into before_users from auth.users;
 d:=jsonb_build_object('kind','internship','programme','mobile','name','Isolated Native SQL QA','email','native-sql-qa@example.invalid','phone','+919000000001','city','Test','country','Test','amount',1);
 a:=public.pfsa_native_admission_submit(d,repeat('a',64));
 if (a->>'amount')::numeric<>1000 or a->>'payment_status'<>'pending' then raise exception 'Server price failed';end if;
 if public.pfsa_native_admission_submit(d,repeat('a',64))->>'id'<>a->>'id' then raise exception 'Retry duplicate';end if;
 bad:=false;begin perform public.pfsa_native_admission_submit(d||'{"email":"NATIVE-SQL-QA@EXAMPLE.INVALID"}'::jsonb,repeat('b',64));exception when others then bad:=true;end;if not bad then raise exception 'Duplicate email';end if;
 c:=public.pfsa_native_admission_submit(d||'{"kind":"course","programme":"digital-evidence-foundations"}'::jsonb,repeat('c',64));
 if c->>'amount' is not null or c->>'cf_order_id' is not null or c->>'payment_status'<>'not_required' then raise exception 'Course charged';end if;
 bad:=false;begin perform public.pfsa_native_admission_confirm(a->>'cf_order_id','qa-111',1,'INR');exception when others then bad:=true;end;if not bad then raise exception 'Wrong amount';end if;
 bad:=false;begin perform public.pfsa_native_admission_confirm(a->>'cf_order_id','qa-111',1000,'USD');exception when others then bad:=true;end;if not bad then raise exception 'Wrong currency';end if;
 perform public.pfsa_native_admission_confirm(a->>'cf_order_id','qa-111',1000,'INR');
 perform public.pfsa_native_admission_confirm(a->>'cf_order_id','qa-111',1000,'INR');
 bad:=false;begin perform public.pfsa_native_admission_confirm(a->>'cf_order_id','qa-222',1000,'INR');exception when others then bad:=true;end;if not bad then raise exception 'Payment overwritten';end if;
 if (select review_status from public.pfsa_admission_requests where id=(a->>'id')::uuid)<>'submitted' then raise exception 'Payment grants approval';end if;
 if (select count(*) from auth.users)<>before_users then raise exception 'Unexpected auth creation';end if;
end $$;
select 'PASS: server pricing, course no-payment, retry, duplicate email, currency/amount checks, confirmation replay, access grants and no automatic auth account creation' as result;
rollback;
