-- Pictures on Pizarras. Public bucket: files are served by their unguessable
-- uuid URL; no select policy, so the bucket can't be listed. Writes only into
-- the caller's own <uid>/ folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('board-images', 'board-images', true, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists board_images_insert_own on storage.objects;
create policy board_images_insert_own on storage.objects
  for insert to authenticated
  with check (bucket_id = 'board-images' and (select auth.uid())::text = (storage.foldername(name))[1]);

drop policy if exists board_images_delete_own on storage.objects;
create policy board_images_delete_own on storage.objects
  for delete to authenticated
  using (bucket_id = 'board-images' and (select auth.uid())::text = (storage.foldername(name))[1]);
