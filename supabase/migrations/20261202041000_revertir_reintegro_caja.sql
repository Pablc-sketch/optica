-- Conserva el asiento original de un reintegro registrado por error.
alter table public.caja_movimientos
  add column anulado_en timestamptz,
  add column anulado_por uuid references public.users(id),
  add column motivo_anulacion text,
  add constraint caja_movimientos_anulacion_completa check (
    (anulado_en is null and anulado_por is null and motivo_anulacion is null)
    or (tipo = 'devolucion' and anulado_en is not null and anulado_por is not null
        and motivo_anulacion is not null and length(btrim(motivo_anulacion)) between 3 and 250)
  );

create function public.anular_registro_reintegro(p_movimiento uuid, p_motivo text) returns void
language plpgsql security definer set search_path='' as $$
declare
  t uuid := public.jwt_tenant_id();
  actor uuid := auth.uid();
  registro public.caja_movimientos;
begin
  if t is null or actor is null or public.jwt_rol() is distinct from 'admin'
    or public.suscripcion_vigente() is not true
    or not exists (select 1 from public.users u where u.id=actor and u.tenant_id=t and u.rol='admin' and u.estado='activo') then
    raise exception 'Solo administración puede corregir el registro del reintegro' using errcode='42501';
  end if;
  if p_motivo is null or length(btrim(p_motivo)) not between 3 and 250 then
    raise exception 'Indica el motivo de la corrección' using errcode='22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('caja:'||t::text,0));
  select * into registro from public.caja_movimientos
    where id=p_movimiento and tenant_id=t and tipo='devolucion' for update;
  if not found then raise exception 'Reintegro no disponible' using errcode='P0002'; end if;
  if registro.anulado_en is not null then return; end if;

  update public.caja_movimientos set anulado_en=clock_timestamp(), anulado_por=actor,
    motivo_anulacion=btrim(p_motivo) where id=registro.id and tenant_id=t;
end;
$$;
revoke all on function public.anular_registro_reintegro(uuid,text) from public,anon,authenticated;
grant execute on function public.anular_registro_reintegro(uuid,text) to authenticated;

create or replace function public.validar_devolucion_caja() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare g public.gastos_globales; devuelto bigint;
begin
  if new.anulado_en is not null then
    raise exception 'Registra las anulaciones con la acción de Caja' using errcode='42501';
  end if;
  if exists (select 1 from public.caja_movimientos where id=new.id and tenant_id=new.tenant_id) then return null; end if;
  if new.tipo = 'devolucion' then
    new.created_at := clock_timestamp();
    select * into g from public.gastos_globales where id = new.gasto_id and tenant_id = new.tenant_id for update;
    if not found or g.caja <> 'personal' then raise exception 'Gasto personal no disponible'; end if;
    select coalesce(sum(monto),0) into devuelto from public.caja_movimientos where gasto_id = g.id and tenant_id = new.tenant_id and anulado_en is null;
    if new.fecha < g.fecha or new.monto + devuelto > g.monto then raise exception 'Revisa la fecha y el saldo pendiente del gasto personal'; end if;
  end if;
  return new;
end;
$$;

create or replace function public.deuda_personal_pendiente() returns bigint
language sql stable security invoker set search_path='' as $$
 select coalesce(sum(greatest(0,g.monto-coalesce(d.monto,0))),0)::bigint
 from public.gastos_globales g left join lateral
 (select sum(m.monto) as monto from public.caja_movimientos m where m.gasto_id=g.id and m.tenant_id=g.tenant_id and m.tipo='devolucion' and m.anulado_en is null) d on true
 where g.tenant_id=(select public.jwt_tenant_id()) and g.caja='personal';
$$;

create or replace function public.priorizar_reintegro_personal() returns trigger
language plpgsql security invoker set search_path='' as $$
declare deuda bigint;
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('caja:'||new.tenant_id::text,0));
 if new.monto>0 and (tg_op='INSERT' or new.monto>old.monto or new.tenant_id is distinct from old.tenant_id) then
  select coalesce(sum(greatest(0,g.monto-coalesce(d.monto,0))),0) into deuda
  from public.gastos_globales g left join lateral
   (select sum(m.monto) as monto from public.caja_movimientos m where m.gasto_id=g.id and m.tenant_id=g.tenant_id and m.tipo='devolucion' and m.anulado_en is null) d on true
  where g.tenant_id=new.tenant_id and g.caja='personal';
  if deuda>0 then raise exception 'Primero devuelve los gastos pagados personalmente. El reparto y el ahorro siguen pendientes.' using errcode='23514'; end if;
 end if;
 return new;
end;
$$;

create or replace function public.caja_global()
returns table(entro_efectivo bigint, entro_digital bigint, entro_debito bigint, entro_credito bigint, salio_efectivo bigint, salio_digital bigint, gastos_operativo bigint)
language sql stable security invoker set search_path = '' as $$
  select
    coalesce((select sum(pa.monto) from public.pagos_abonos pa join public.ventas v on v.id=pa.venta_id and v.tenant_id=pa.tenant_id where pa.tenant_id=(select public.jwt_tenant_id()) and (not v.anulada or exists (
      select 1 from public.devoluciones_venta d where d.abono_id=pa.id and d.tenant_id=pa.tenant_id
    )) and (pa.medio_pago='efectivo' or pa.medio_pago is null)),0)::bigint,
    coalesce((select sum(pa.monto) from public.pagos_abonos pa join public.ventas v on v.id=pa.venta_id and v.tenant_id=pa.tenant_id where pa.tenant_id=(select public.jwt_tenant_id()) and (not v.anulada or exists (
      select 1 from public.devoluciones_venta d where d.abono_id=pa.id and d.tenant_id=pa.tenant_id
    )) and pa.medio_pago is not null and pa.medio_pago<>'efectivo'),0)::bigint,
    coalesce((select sum(pa.monto) from public.pagos_abonos pa join public.ventas v on v.id=pa.venta_id and v.tenant_id=pa.tenant_id where pa.tenant_id=(select public.jwt_tenant_id()) and (not v.anulada or exists (
      select 1 from public.devoluciones_venta d where d.abono_id=pa.id and d.tenant_id=pa.tenant_id
    )) and pa.medio_pago='debito'),0)::bigint,
    coalesce((select sum(pa.monto) from public.pagos_abonos pa join public.ventas v on v.id=pa.venta_id and v.tenant_id=pa.tenant_id where pa.tenant_id=(select public.jwt_tenant_id()) and (not v.anulada or exists (
      select 1 from public.devoluciones_venta d where d.abono_id=pa.id and d.tenant_id=pa.tenant_id
    )) and pa.medio_pago='credito'),0)::bigint,
    (coalesce((select sum(monto) from public.retiros_sueldo where tenant_id=(select public.jwt_tenant_id()) and caja='efectivo'),0) + coalesce((select sum(monto) from public.gastos_globales where tenant_id=(select public.jwt_tenant_id()) and caja='efectivo'),0)
      + coalesce((select sum(case when tipo='deposito' then monto when tipo='retiro' then -monto when caja='efectivo' then monto else 0 end) from public.caja_movimientos where tenant_id=(select public.jwt_tenant_id()) and anulado_en is null),0)
      + coalesce((select sum(d.monto) from public.devoluciones_venta d
        where d.tenant_id=(select public.jwt_tenant_id()) and d.caja='efectivo' and d.devuelto_en is not null),0))::bigint,
    (coalesce((select sum(monto) from public.retiros_sueldo where tenant_id=(select public.jwt_tenant_id()) and caja='digital'),0) + coalesce((select sum(monto) from public.gastos_globales where tenant_id=(select public.jwt_tenant_id()) and caja='digital'),0)
      + coalesce((select sum(case when tipo='deposito' then -monto when tipo='retiro' then monto when caja='digital' then monto else 0 end) from public.caja_movimientos where tenant_id=(select public.jwt_tenant_id()) and anulado_en is null),0)
      + coalesce((select sum(d.monto) from public.devoluciones_venta d
        where d.tenant_id=(select public.jwt_tenant_id()) and d.caja='digital' and d.devuelto_en is not null),0))::bigint,
    coalesce((select sum(costo_transporte+costo_arriendo+costo_viaticos+costo_otros+costo_ayudante+costo_equipos+coalesce(costo_hospedaje,0)+coalesce(costo_comida,0)+coalesce(costo_peajes,0)) from public.operativos where tenant_id=(select public.jwt_tenant_id()) and coalesce(fecha_fin,fecha)<=(now() at time zone 'America/Santiago')::date),0)::bigint;
$$;

create or replace function public.preparar_conteo_caja() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('caja:'||new.tenant_id::text,0));
  select entro_efectivo-salio_efectivo into new.esperado from public.caja_global();
  new.created_at := clock_timestamp();
  return new;
end;
$$;

-- Si el conteo ocurrió mientras un falso egreso de efectivo estaba en el
-- libro, corregir su saldo esperado evita atribuir la anulación al billete
-- contado. El conteo y su diferencia original se conservan.
create view public.caja_conteos_con_libro with (security_invoker = true) as
select c.id, c.tenant_id, c.contado, c.esperado, c.nota, c.created_at,
  (c.esperado + coalesce((
    select sum(m.monto) from public.caja_movimientos m
    where m.tenant_id=c.tenant_id and m.caja='efectivo' and m.tipo='devolucion'
      and m.created_at <= c.created_at and m.anulado_en > c.created_at
  ),0))::bigint as esperado_vigente
from public.caja_conteos c;
revoke all on public.caja_conteos_con_libro from public,anon,authenticated;
grant select on public.caja_conteos_con_libro to authenticated;
notify pgrst,'reload schema';
