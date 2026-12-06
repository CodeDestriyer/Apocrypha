-- Pizarras: one level of folders, and pinning for boards and folders.
-- The composite FK keeps a board from pointing at someone else's folder;
-- deleting a folder drops its boards back to the root, not the boards.
create table if not exists public.board_folders (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title      text not null default '',
  pinned     boolean not null default false,
  created_at timestamptz not null default now(),
  unique (id, user_id)
);
create index if not exists board_folders_user_idx on public.board_folders (user_id);

alter table public.board_folders enable row level security;

drop policy if exists board_folders_own on public.board_folders;
create policy board_folders_own on public.board_folders
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter table public.boards
  add column if not exists folder_id uuid,
  add column if not exists pinned boolean not null default false;

alter table public.boards drop constraint if exists boards_folder_fk;
alter table public.boards
  add constraint boards_folder_fk foreign key (folder_id, user_id)
  references public.board_folders (id, user_id) on delete set null (folder_id);

create index if not exists boards_folder_idx on public.boards (folder_id) where folder_id is not null;
