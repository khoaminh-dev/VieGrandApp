alter table public.chat_participants
  add column if not exists last_read_at timestamptz;

alter table public.chat_participants enable row level security;

drop policy if exists chat_participants_room_select on public.chat_participants;
drop policy if exists chat_participants_own_update on public.chat_participants;

create policy chat_participants_room_select
  on public.chat_participants for select to authenticated
  using (
    exists (
      select 1
      from public.chat_participants viewer
      where viewer.room_id = chat_participants.room_id
        and viewer.profile_id = (select auth.uid())
    )
  );

create policy chat_participants_own_update
  on public.chat_participants for update to authenticated
  using ((select auth.uid()) = profile_id)
  with check ((select auth.uid()) = profile_id);

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'chat_participants'
  ) then
    alter publication supabase_realtime add table public.chat_participants;
  end if;
end $$;

notify pgrst, 'reload schema';
