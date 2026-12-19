create table if not exists public.app_users (
  user_id text primary key,
  email text unique not null,
  name text not null,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.user_plans (
  user_id text not null references public.app_users(user_id) on delete cascade,
  plan_id text not null,
  scenario_json jsonb not null,
  updated_at timestamptz not null,
  deleted boolean not null default false,
  primary key (user_id, plan_id)
);

create index if not exists idx_user_plans_user_updated
  on public.user_plans (user_id, updated_at desc);

-- Default-deny all direct client/anon PostgREST access; only server service_role writes.
alter table public.app_users enable row level security;
alter table public.user_plans enable row level security;
