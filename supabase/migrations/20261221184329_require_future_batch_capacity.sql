alter table public.pfsa_batches drop constraint pfsa_monthly_batch_dates;
alter table public.pfsa_batches add constraint pfsa_monthly_batch_dates check(start_date<date '2027-01-01' or(capacity is not null and capacity=25 and extract(day from start_date)=1 and end_date=start_date+27));
