-- Cobranza por WhatsApp: registro de cada mensaje que Lentia envía.
-- Sirve para no repetir el mismo cobro (misma venta, misma plantilla, mismo
-- saldo) y para ver si llegó, se leyó o falló (lo avisa Meta por webhook).
-- Solo el servidor escribe (service_role); el administrador lo lee.

create table public.whatsapp_envios (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  venta_id uuid not null references public.ventas (id),
  telefono text not null check (telefono ~ '^[0-9]{8,15}$'),
  plantilla text not null check (length(plantilla) <= 100),
  saldo bigint not null check (saldo > 0),
  wamid text unique check (length(wamid) <= 200),
  estado text not null check (estado in ('enviado', 'entregado', 'leido', 'fallido', 'error')),
  error text check (length(error) <= 500),
  creado_por uuid references auth.users (id),
  creado_en timestamptz not null default now()
);

-- Un mismo cobro no se manda dos veces. Si falló, se puede reintentar.
create unique index whatsapp_envios_una_vez on public.whatsapp_envios (venta_id, plantilla, saldo)
  where estado in ('enviado', 'entregado', 'leido');
create index whatsapp_envios_tenant on public.whatsapp_envios (tenant_id, creado_en desc);

alter table public.whatsapp_envios enable row level security;
create policy whatsapp_envios_lectura on public.whatsapp_envios
  for select to authenticated using (tenant_id = (select public.jwt_tenant_id()) and (select public.es_admin()));

revoke insert, update, delete on public.whatsapp_envios from anon, authenticated;
