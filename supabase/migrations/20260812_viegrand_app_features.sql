create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  title text not null, note text, remind_at timestamptz not null, repeat_rule text not null default 'once',
  is_active boolean not null default true, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists reminders_user_active_idx on public.reminders(user_id, is_active, remind_at);

create table if not exists public.safety_checkin_settings (
  user_id uuid primary key references auth.users(id) on delete cascade, enabled boolean not null default false,
  morning_time time, evening_time time, custom_times jsonb not null default '[]'::jsonb, updated_at timestamptz not null default now()
);
create table if not exists public.safety_checkins (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'checked_in', response text, note text, checked_at timestamptz not null default now()
);
create index if not exists safety_checkins_user_time_idx on public.safety_checkins(user_id, checked_at desc);

create table if not exists public.camera_snapshots (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  image_url text, captured_at timestamptz not null default now(), note text
);
create index if not exists camera_snapshots_user_time_idx on public.camera_snapshots(user_id, captured_at desc);

create table if not exists public.stroke_risk_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade, score integer not null default 0,
  risk_level text not null default 'low', profile jsonb not null default '{}'::jsonb, updated_at timestamptz not null default now()
);

alter table public.profiles add column if not exists age integer;
alter table public.profiles add column if not exists gender text;
alter table public.profiles add column if not exists address text;
alter table public.profiles add column if not exists blood_type text;
alter table public.profiles add column if not exists allergy text;
alter table public.profiles add column if not exists chronic_disease text;
alter table public.profiles add column if not exists hypertension text;
alter table public.profiles add column if not exists heart_disease text;
alter table public.profiles add column if not exists stroke text;
alter table public.profiles add column if not exists marital_status text;
alter table public.profiles add column if not exists job_type text;
alter table public.profiles add column if not exists residence text;
alter table public.profiles add column if not exists glucose numeric;
alter table public.profiles add column if not exists bmi numeric;
alter table public.profiles add column if not exists smoking text;

alter table public.reminders enable row level security;
alter table public.safety_checkin_settings enable row level security;
alter table public.safety_checkins enable row level security;
alter table public.camera_snapshots enable row level security;
alter table public.stroke_risk_profiles enable row level security;

drop policy if exists reminders_own_select on public.reminders;
drop policy if exists reminders_own_insert on public.reminders;
drop policy if exists reminders_own_update on public.reminders;
drop policy if exists reminders_own_delete on public.reminders;
drop policy if exists safety_settings_own_all on public.safety_checkin_settings;
drop policy if exists safety_checkins_own_select on public.safety_checkins;
drop policy if exists safety_checkins_own_insert on public.safety_checkins;
drop policy if exists camera_snapshots_own_all on public.camera_snapshots;
drop policy if exists stroke_profile_own_all on public.stroke_risk_profiles;

create policy reminders_own_select on public.reminders for select to public using (auth.uid() = user_id);
create policy reminders_own_insert on public.reminders for insert to public with check (auth.uid() = user_id);
create policy reminders_own_update on public.reminders for update to public using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy reminders_own_delete on public.reminders for delete to public using (auth.uid() = user_id);
create policy safety_settings_own_all on public.safety_checkin_settings for all to public using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy safety_checkins_own_select on public.safety_checkins for select to public using (auth.uid() = user_id);
create policy safety_checkins_own_insert on public.safety_checkins for insert to public with check (auth.uid() = user_id);
create policy camera_snapshots_own_all on public.camera_snapshots for all to public using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy stroke_profile_own_all on public.stroke_risk_profiles for all to public using (auth.uid() = user_id) with check (auth.uid() = user_id);
