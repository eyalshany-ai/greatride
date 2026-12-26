-- greatride – מבנה הנתונים ב-Supabase
-- הדביקו את כל הקובץ ב-SQL Editor של הפרויקט והריצו פעם אחת.
-- אפשר להריץ שוב בבטחה: הטבלאות נוצרות רק אם אינן קיימות, והפונקציות וההרשאות מתעדכנות.

-- ------------------------------------------------------------------ tables
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  level       smallint check (level between 0 and 2),
  created_at  timestamptz not null default now()
);

create table if not exists public.rides (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text,
  ridden_at   timestamptz not null default now(),
  length_m    real,
  climb_m     real,
  duration_s  integer,
  shared      boolean not null default false,
  source      text not null default 'app' check (source in ('app', 'gpx')),
  created_at  timestamptz not null default now()
);
create index if not exists rides_user_idx   on public.rides (user_id, ridden_at desc);
create index if not exists rides_shared_idx on public.rides (ridden_at) where shared;

-- לכל רכיבה נשמרים רק מזהי הקטעים שעברה בהם, לא המסלול עצמו
create table if not exists public.ride_edges (
  ride_id   bigint not null references public.rides(id) on delete cascade,
  edge_key  text   not null,
  primary key (ride_id, edge_key)
);
create index if not exists ride_edges_key_idx on public.ride_edges (edge_key);

create table if not exists public.plans (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null,
  data        jsonb not null,
  length_m    real,
  is_public   boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists plans_user_idx   on public.plans (user_id, created_at desc);
create index if not exists plans_public_idx on public.plans (is_public) where is_public;

-- מנהלים: רק הם יכולים לפרסם מסלול כמומלץ לכולם
create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

-- ------------------------------------------------------------------ row level security
alter table public.profiles   enable row level security;
alter table public.rides      enable row level security;
alter table public.ride_edges enable row level security;
alter table public.plans      enable row level security;
alter table public.admins     enable row level security;

drop policy if exists "own profile"        on public.profiles;
drop policy if exists "own rides"          on public.rides;
drop policy if exists "own ride edges sel" on public.ride_edges;
drop policy if exists "own ride edges ins" on public.ride_edges;
drop policy if exists "own ride edges del" on public.ride_edges;
drop policy if exists "read plans"         on public.plans;
drop policy if exists "insert own plans"   on public.plans;
drop policy if exists "update own plans"   on public.plans;
drop policy if exists "delete own plans"   on public.plans;
drop policy if exists "see self admin"     on public.admins;

create policy "own profile" on public.profiles for all to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- כל משתמש רואה ומנהל רק את הרכיבות שלו
create policy "own rides" on public.rides for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "own ride edges sel" on public.ride_edges for select to authenticated
  using (exists (select 1 from public.rides r where r.id = ride_id and r.user_id = auth.uid()));
create policy "own ride edges ins" on public.ride_edges for insert to authenticated
  with check (exists (select 1 from public.rides r where r.id = ride_id and r.user_id = auth.uid()));
create policy "own ride edges del" on public.ride_edges for delete to authenticated
  using (exists (select 1 from public.rides r where r.id = ride_id and r.user_id = auth.uid()));

create policy "read plans" on public.plans for select to anon, authenticated
  using (is_public or user_id = auth.uid());
create policy "insert own plans" on public.plans for insert to authenticated
  with check (user_id = auth.uid()
              and (not is_public or exists (select 1 from public.admins a where a.user_id = auth.uid())));
create policy "update own plans" on public.plans for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid()
              and (not is_public or exists (select 1 from public.admins a where a.user_id = auth.uid())));
create policy "delete own plans" on public.plans for delete to authenticated
  using (user_id = auth.uid());

create policy "see self admin" on public.admins for select to authenticated
  using (user_id = auth.uid());

grant select, insert, update, delete on public.profiles, public.rides, public.ride_edges, public.plans to authenticated;
grant select on public.plans  to anon;
grant select on public.admins to authenticated;
grant usage on all sequences in schema public to authenticated;

-- ------------------------------------------------------------------ functions
-- מספר הרכיבות המשותפות בכל קטע ב-12 החודשים האחרונים (קובע את עובי הקו).
-- מחזיר אובייקט אחד {edge_key: count} כדי לא להיתקע במגבלת השורות של ה-API.
create or replace function public.edge_counts_12m()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_object_agg(edge_key, n), '{}'::jsonb)
  from (
    select re.edge_key, count(*)::int as n
    from public.ride_edges re
    join public.rides r on r.id = re.ride_id
    where r.shared and r.ridden_at > now() - interval '365 days'
    group by re.edge_key
  ) s;
$$;
revoke all on function public.edge_counts_12m() from public;
grant execute on function public.edge_counts_12m() to anon, authenticated;

-- שמירת רכיבה וקטעיה בפעולה אחת
create or replace function public.submit_ride(
  p_name text, p_ridden_at timestamptz, p_length real, p_climb real, p_duration integer,
  p_shared boolean, p_source text, p_edges text[]
)
returns bigint
language plpgsql
security invoker
set search_path = public
as $$
declare v_id bigint;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if coalesce(array_length(p_edges, 1), 0) > 3000 then
    raise exception 'too many segments';
  end if;
  insert into public.rides (name, ridden_at, length_m, climb_m, duration_s, shared, source)
  values (left(p_name, 80), least(coalesce(p_ridden_at, now()), now()), p_length, p_climb, p_duration,
          coalesce(p_shared, false), coalesce(p_source, 'app'))
  returning id into v_id;
  insert into public.ride_edges (ride_id, edge_key)
  select v_id, k from (select distinct unnest(p_edges) as k) s where k is not null and length(k) < 80;
  return v_id;
end $$;
revoke all on function public.submit_ride(text, timestamptz, real, real, integer, boolean, text, text[]) from public;
grant execute on function public.submit_ride(text, timestamptz, real, real, integer, boolean, text, text[]) to authenticated;

-- ------------------------------------------------------------------ admin
-- להגדרת מנהל, אחרי שהמשתמש התחבר פעם אחת לאפליקציה:
-- insert into public.admins (user_id) select id from auth.users where email = 'you@example.com';
