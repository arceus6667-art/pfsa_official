-- Restrict new uploads at the database boundary; preserve all existing files and reads.
create policy pfsa_allowed_upload_extension on storage.objects as restrictive for insert to authenticated with check (bucket_id <> 'pfsa-files' or lower(storage.extension(name)) = any(array['pdf','doc','docx','zip','txt','csv','json','xlsx','pptx','sql','sqlite','db','png','jpg','jpeg','webp']));
-- Event-trigger entrypoint is not a public RPC.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
