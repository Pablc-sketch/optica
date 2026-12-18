-- Presupuestos de cierre. No constituyen declaraciones ni salidas de caja.
create table public.caja_provisiones (
  tenant_id uuid not null references public.tenants(id),
  periodo date not null check (extract(day from periodo) = 1),
  impuesto bigint check (impuesto between 0 and 999999999999),
  contador bigint check (contador between 0 and 999999999999),
  primary key (tenant_id, periodo)
);
alter table public.caja_provisiones enable row level security;
revoke all on table public.caja_provisiones from public, anon, authenticated;
grant select, insert, update on public.caja_provisiones to authenticated;
create policy leer_provisiones on public.caja_provisiones for select to authenticated
using (tenant_id = (select public.jwt_tenant_id()) and (select public.jwt_rol()) = 'admin');
create policy crear_provisiones on public.caja_provisiones for insert to authenticated
with check (tenant_id = (select public.jwt_tenant_id()) and (select public.jwt_rol()) = 'admin' and (select public.suscripcion_vigente()));
create policy editar_provisiones on public.caja_provisiones for update to authenticated
using (tenant_id = (select public.jwt_tenant_id()) and (select public.jwt_rol()) = 'admin' and (select public.suscripcion_vigente()))
with check (tenant_id = (select public.jwt_tenant_id()) and (select public.jwt_rol()) = 'admin' and (select public.suscripcion_vigente()));
