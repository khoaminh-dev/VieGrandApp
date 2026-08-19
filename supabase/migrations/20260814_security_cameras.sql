create table if not exists public.security_cameras (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text,
  hls_url text not null,
  thumbnail_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.security_camera_viewers (
  camera_id uuid not null references public.security_cameras(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (camera_id, user_id)
);

create index if not exists security_cameras_owner_idx on public.security_cameras(owner_user_id, is_active);
create index if not exists security_camera_viewers_user_idx on public.security_camera_viewers(user_id, camera_id);

alter table public.security_cameras enable row level security;
alter table public.security_camera_viewers enable row level security;

drop policy if exists security_cameras_select on public.security_cameras;
drop policy if exists security_cameras_owner_insert on public.security_cameras;
drop policy if exists security_cameras_owner_update on public.security_cameras;
drop policy if exists security_cameras_owner_delete on public.security_cameras;
drop policy if exists security_camera_viewers_select on public.security_camera_viewers;

create policy security_cameras_select
  on public.security_cameras
  for select
  to authenticated
  using (
    owner_user_id = (select auth.uid())
    or exists (
      select 1
      from public.security_camera_viewers viewer
      where viewer.camera_id = security_cameras.id
        and viewer.user_id = (select auth.uid())
    )
  );

create policy security_cameras_owner_insert
  on public.security_cameras
  for insert
  to authenticated
  with check (owner_user_id = (select auth.uid()));

create policy security_cameras_owner_update
  on public.security_cameras
  for update
  to authenticated
  using (owner_user_id = (select auth.uid()))
  with check (owner_user_id = (select auth.uid()));

create policy security_cameras_owner_delete
  on public.security_cameras
  for delete
  to authenticated
  using (owner_user_id = (select auth.uid()));

create policy security_camera_viewers_select
  on public.security_camera_viewers
  for select
  to authenticated
  using (user_id = (select auth.uid()));

grant select on public.security_cameras to authenticated;
grant select on public.security_camera_viewers to authenticated;
