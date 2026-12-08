create table if not exists public.avisos_entrega_envios (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  operativo_id uuid not null references public.operativos(id) on delete cascade,
  paciente_id uuid not null references public.pacientes(id) on delete cascade,
  huella text not null,
  estado text not null check (estado in ('procesando','aceptado','rechazado','incierto')),
  proveedor_id text,
  creado_en timestamptz not null default now(),
  primary key (tenant_id, operativo_id, paciente_id, huella)
);
alter table public.avisos_entrega_envios enable row level security;
revoke all on public.avisos_entrega_envios from anon, authenticated;
grant select, insert, update, delete on public.avisos_entrega_envios to service_role;
