insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('documentos-pacientes', 'documentos-pacientes', false, 15728640, array['image/png', 'image/jpeg', 'application/pdf']),
  ('documentos-pacientes-temporales', 'documentos-pacientes-temporales', false, 15728640, null);

create table public.documentos_paciente (
  id uuid primary key,
  tenant_id uuid not null references public.tenants(id),
  paciente_id uuid not null references public.pacientes(id),
  venta_id uuid references public.ventas(id) on delete set null,
  abono_id uuid references public.pagos_abonos(id) on delete set null,
  tipo text not null check (tipo in ('receta','boleta','voucher','comprobante','certificado','expediente','otro')),
  nombre text not null,
  ruta text not null unique,
  bytes integer not null check (bytes between 1 and 15728640),
  creado_por uuid references public.users(id) on delete set null,
  creado_en timestamptz not null default now()
);

create index documentos_paciente_carpeta on public.documentos_paciente (tenant_id, paciente_id, creado_en desc);
create index documentos_paciente_venta on public.documentos_paciente (venta_id);
create index documentos_paciente_abono on public.documentos_paciente (abono_id);
alter table public.documentos_paciente enable row level security;
revoke all on public.documentos_paciente from anon, authenticated;
grant select on public.documentos_paciente to authenticated;
grant select, insert, delete on public.documentos_paciente to service_role;

create policy "documentos: lectura del tenant" on public.documentos_paciente for select to authenticated
  using (
    tenant_id = (select public.jwt_tenant_id())
    and ((select public.jwt_rol()) in ('admin', 'ventas')
      or ((select public.jwt_rol()) = 'clinico' and tipo = 'receta' and venta_id is null and abono_id is null))
  );

create table public.documentos_envios (
  documento_id uuid not null references public.documentos_paciente(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id),
  destinatario_hash text not null,
  estado text not null check (estado in ('procesando','aceptado','rechazado','incierto')),
  proveedor_id text,
  creado_en timestamptz not null default now(),
  primary key (documento_id, destinatario_hash)
);

alter table public.documentos_envios enable row level security;
revoke all on public.documentos_envios from anon, authenticated;
grant select, insert, update on public.documentos_envios to service_role;
