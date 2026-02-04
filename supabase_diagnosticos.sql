create extension if not exists "pgcrypto";

create table if not exists public.diagnosticos (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  status text not null default 'draft',
  email text,
  started_at timestamptz,
  completed_at timestamptz,
  business_type text,
  other_business_type text,
  team_size text,
  frictions text[] not null default '{}'::text[],
  process_management text,
  priority_level text,
  improvement_goal text,
  report_md text,
  report_version text default 'v1',
  report_generated_at timestamptz,
  report_inputs_hash text,
  answers jsonb not null default '{}'::jsonb,
  meta jsonb not null default '{}'::jsonb,
  constraint diagnosticos_status_check check (status in ('draft', 'completed')),
  constraint diagnosticos_business_type_check check (
    business_type is null
    or business_type in ('services', 'ecommerce', 'academy', 'agency', 'local', 'other')
  ),
  constraint diagnosticos_team_size_check check (
    team_size is null
    or team_size in ('solo', '2_5', '6_15', '16_50', '50_plus')
  ),
  constraint diagnosticos_frictions_check check (
    frictions <@ array[
      'repetitive_tasks',
      'client_leads',
      'sales_followup',
      'messy_data',
      'internal_comms',
      'support'
    ]::text[]
  ),
  constraint diagnosticos_process_management_check check (
    process_management is null
    or process_management in ('manual','disconnected_tools','sheets','specific_software','well_setup')
  ),
  constraint diagnosticos_priority_level_check check (
    priority_level is null
    or priority_level in ('urgent','important','exploring','info_only')
  ),
  constraint diagnosticos_improvement_goal_check check (
    improvement_goal is null
    or improvement_goal in (
      'save_time',
      'more_control',
      'scale_without_hiring',
      'reduce_errors',
      'sell_better',
      'all'
    )
  ),
  constraint diagnosticos_other_type_check check (
    (
      business_type = 'other'
      and (other_business_type is null or char_length(other_business_type) <= 120)
    )
    or
    (
      business_type is distinct from 'other'
      and other_business_type is null
    )
    or
    (
      business_type is null and other_business_type is null
    )
  ),
  constraint diagnosticos_completed_email_check check (
    status <> 'completed' or email is not null
  )
);

alter table public.diagnosticos
  add column if not exists report_md text,
  add column if not exists report_version text default 'v1',
  add column if not exists report_generated_at timestamptz,
  add column if not exists report_inputs_hash text;

create index if not exists diagnosticos_created_at_idx on public.diagnosticos (created_at desc);
create index if not exists diagnosticos_email_idx on public.diagnosticos (email);
create index if not exists diagnosticos_status_idx on public.diagnosticos (status);

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_set_updated_at on public.diagnosticos;

create trigger trg_set_updated_at
before update on public.diagnosticos
for each row
execute function public.set_updated_at();
