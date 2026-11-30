create table cobranza_interna.pares_ot_ajustados (
  ot_id uuid primary key references public.ordenes_trabajo(id) on delete cascade,
  venta_id uuid not null references public.ventas(id) on delete cascade,
  par smallint not null check (par in (1, 2)),
  items jsonb not null,
  stock jsonb not null
);
revoke all on cobranza_interna.pares_ot_ajustados from public, anon, authenticated;

create function cobranza_interna.ajustar_par_ot(
  p_tenant uuid, p_ot uuid, p_par smallint, p_reactivar boolean,
  p_revision timestamptz, p_marco uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  orden public.ordenes_trabajo%rowtype;
  venta public.ventas%rowtype;
  ajuste cobranza_interna.pares_ot_ajustados%rowtype;
  ventas_ids uuid[];
  cristal uuid;
  marcos uuid[];
  marco uuid;
  producto_marco uuid;
  descripcion_marco text;
  marco_propio boolean;
  retirados jsonb := '[]';
  movimientos jsonb := '[]';
  producto record;
  ubicaciones uuid[];
  nuevo_total bigint;
  pagado bigint;
begin
  if p_tenant is null or p_par is null or p_par not in (1, 2) or p_reactivar is null or p_revision is null then
    raise exception 'Solicitud de ajuste inválida.' using errcode = '22023';
  end if;

  select array_agg(distinct v.id) into ventas_ids
    from public.venta_items i join public.ventas v on v.id = i.venta_id
   where i.ot_id = p_ot and i.tenant_id = p_tenant and v.tenant_id = p_tenant and not v.anulada;
  if cardinality(ventas_ids) > 1 then
    raise exception 'La OT tiene más de una venta activa. Revisa el vínculo antes de cambiar el par.';
  end if;
  if ventas_ids[1] is not null then
    select * into strict venta from public.ventas where id = ventas_ids[1] and tenant_id = p_tenant for update;
    if venta.anulada then raise exception 'La venta se anuló. Recarga la OT.'; end if;
  end if;
  select * into orden from public.ordenes_trabajo where id = p_ot and tenant_id = p_tenant for update;
  if not found or orden.updated_at is distinct from p_revision then
    raise exception 'La orden cambió desde que la abriste. Recarga para ver su estado.';
  end if;
  if orden.estado not in ('recepcion', 'laboratorio') or orden.tipo_lente is null or orden.tipo_lente_2 is null then
    raise exception 'El cambio requiere una OT de dos pares en recepción o laboratorio.';
  end if;
  if (p_reactivar and orden.par_cancelado is distinct from p_par)
     or (not p_reactivar and orden.par_cancelado is not null and orden.par_cancelado <> p_par) then
    raise exception 'El par seleccionado no coincide con el estado actual de la OT.';
  end if;

  select * into ajuste from cobranza_interna.pares_ot_ajustados where ot_id = p_ot;
  if ajuste.ot_id is not null and (ajuste.venta_id is distinct from venta.id or ajuste.par <> p_par) then
    raise exception 'El ajuste previo pertenece a otra venta o par. Revisa la OT.';
  end if;
  if not p_reactivar and ajuste.ot_id is not null then
    return jsonb_build_object('venta_id', venta.id, 'total', venta.total);
  end if;
  if venta.id is not null and (not p_reactivar or ajuste.ot_id is not null) then
    if venta.boleta_folio is not null then
      raise exception 'La venta tiene una boleta registrada. Revisa ese documento antes de ajustar la venta.';
    end if;
    if p_reactivar then
      retirados := ajuste.items;
      movimientos := ajuste.stock;
      insert into public.venta_items select * from jsonb_populate_recordset(null::public.venta_items, retirados);
      delete from cobranza_interna.pares_ot_ajustados where ot_id = p_ot;
    else
      select i.id into strict cristal from public.venta_items i
       where i.venta_id = venta.id and i.tenant_id = p_tenant and i.ot_id = p_ot
         and i.cristal_slot = p_par and i.cantidad = 1;

      producto_marco := case p_par when 1 then orden.armazon_producto_id else orden.armazon_producto_id_2 end;
      descripcion_marco := case p_par when 1 then orden.marco_descripcion else orden.marco_descripcion_2 end;
      marco_propio := case p_par when 1 then orden.marco_propio else orden.marco_propio_2 end;
      select array_agg(i.id order by i.id) into marcos
        from public.venta_items i left join public.productos p on p.id = i.producto_id and p.tenant_id = p_tenant
        cross join lateral (
          select lower(btrim(regexp_replace(i.descripcion, '^marco[[:space:]·:]+', '', 'i'))) as texto
        ) referencia
       where i.venta_id = venta.id and i.tenant_id = p_tenant and i.ot_id is null and i.cantidad = 1
         and (p.categoria = 'armazon' or i.descripcion ~* '^marco([[:space:]·:]|$)')
         and (case when p_marco is not null then i.id = p_marco
               when marco_propio then false
               when producto_marco is not null then i.producto_id = producto_marco
               else i.producto_id is null and referencia.texto <> ''
                 and right(lower(btrim(descripcion_marco)), length(referencia.texto)) = referencia.texto
              end);
      if p_marco is not null and marcos is null then
        raise exception 'El marco elegido no pertenece a esta venta.';
      end if;
      if cardinality(marcos) > 1 and (select count(distinct (i.precio_unitario, i.descuento, i.producto_id))
          from public.venta_items i where i.id = any(marcos)) > 1 then
        raise exception 'Hay más de un marco posible con distinto precio. Selecciona el marco de este par.';
      end if;
      if marcos is null and not marco_propio and (producto_marco is not null or descripcion_marco is not null)
         and exists (select 1 from public.venta_items i left join public.productos p on p.id = i.producto_id
                      where i.venta_id = venta.id and i.ot_id is null
                        and (p.categoria = 'armazon' or i.descripcion ~* '^marco([[:space:]·:]|$)')) then
        raise exception 'Selecciona qué marco se retira con este par.';
      end if;
      marco := marcos[1];
      with eliminados as (
        delete from public.venta_items where id in (cristal, marco) returning *
      ) select jsonb_agg(to_jsonb(eliminados)) into retirados from eliminados;

      for producto in select producto_id, sum(cantidad) as cantidad
        from jsonb_populate_recordset(null::public.venta_items, retirados)
        where producto_id is not null group by producto_id
      loop
        select array_agg(m.sucursal_id) into ubicaciones from public.stock_neto_de_venta(venta.id) m
         where m.producto_id = producto.producto_id and m.neto >= producto.cantidad;
        if cardinality(ubicaciones) > 1 then raise exception 'Revisa en qué sucursal se reservó el marco.'; end if;
        if ubicaciones[1] is not null then
          movimientos := movimientos || jsonb_build_array(jsonb_build_object(
            'producto_id', producto.producto_id, 'sucursal_id', ubicaciones[1], 'cantidad', producto.cantidad));
        end if;
      end loop;
      insert into cobranza_interna.pares_ot_ajustados values (p_ot, venta.id, p_par, retirados, movimientos);
    end if;

    insert into public.movimientos_inventario(tenant_id, producto_id, sucursal_id, tipo, cantidad, referencia)
      select p_tenant, m.producto_id, m.sucursal_id, case when p_reactivar then 'salida' else 'entrada' end,
             m.cantidad, 'edicion_venta:' || venta.id
        from jsonb_to_recordset(movimientos) m(producto_id uuid, sucursal_id uuid, cantidad integer);
    select coalesce(sum(cantidad * precio_unitario - descuento), 0) into nuevo_total
      from public.venta_items where venta_id = venta.id and tenant_id = p_tenant;
    select coalesce(sum(monto), 0) into pagado
      from public.pagos_abonos where venta_id = venta.id and tenant_id = p_tenant;
    update public.ventas set total = nuevo_total,
      estado_pago = case when pagado >= nuevo_total then 'pagada' when pagado > 0 then 'abono_parcial' else 'pendiente' end
      where id = venta.id;
    insert into public.ventas_cambios(tenant_id, venta_id, usuario_id, accion, motivo, antes, despues)
      values (p_tenant, venta.id, auth.uid(), 'edicion',
        case when p_reactivar then 'Reactivación de par de OT' else 'Cancelación de par de OT' end,
        jsonb_build_object('total', venta.total, 'ot', p_ot, 'par', p_par, 'items_retirados', retirados),
        jsonb_build_object('total', nuevo_total, 'pagado', pagado, 'saldo_a_favor', greatest(pagado - nuevo_total, 0)));
  end if;
  update public.ordenes_trabajo set par_cancelado = case when p_reactivar then null else p_par end
    where id = p_ot and tenant_id = p_tenant;
  return jsonb_build_object('venta_id', venta.id, 'total', nuevo_total);
exception when no_data_found or too_many_rows then
  raise exception 'No se pudo identificar un solo ítem de venta para este par.';
end;
$$;
revoke all on function cobranza_interna.ajustar_par_ot(uuid, uuid, smallint, boolean, timestamptz, uuid) from public, anon, authenticated;

create function public.ajustar_par_ot(p_ot uuid, p_par smallint, p_reactivar boolean, p_revision timestamptz, p_marco uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t uuid := public.jwt_tenant_id();
begin
  if t is null or not coalesce(public.puede_editar_clinico(), false) then
    raise exception 'Sin permiso para ajustar los pares de la OT.' using errcode = '42501';
  end if;
  return cobranza_interna.ajustar_par_ot(t, p_ot, p_par, p_reactivar, p_revision, p_marco);
end;
$$;
revoke all on function public.ajustar_par_ot(uuid, smallint, boolean, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.ajustar_par_ot(uuid, smallint, boolean, timestamptz, uuid) to authenticated;

-- Mantiene la comprobación anterior y exige que toda OT con venta activa
-- cambie de par junto con sus ítems comerciales.
create or replace function public.validar_cancelacion_par_ot() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.par_cancelado is not distinct from old.par_cancelado then return new; end if;
  if not coalesce(public.puede_editar_clinico(), false) then
    raise exception 'No tienes permiso para cambiar los pares de una OT.' using errcode = '42501';
  end if;
  if old.estado not in ('recepcion', 'laboratorio') or new.estado not in ('recepcion', 'laboratorio') then
    raise exception 'Solo puedes cambiar pares en recepción o laboratorio.';
  end if;
  if old.par_cancelado is not null and new.par_cancelado is not null then
    raise exception 'Reactiva el par cancelado antes de cancelar otro.';
  end if;
  if exists (select 1 from public.venta_items i join public.ventas v on v.id = i.venta_id
              where i.ot_id = old.id and i.tenant_id = old.tenant_id and not v.anulada)
    and (new.par_cancelado is not null) is distinct from
        (exists (select 1 from cobranza_interna.pares_ot_ajustados a where a.ot_id = old.id)) then
    raise exception 'Actualiza la página y ajusta el par desde la OT para recalcular la venta.';
  end if;
  return new;
end;
$$;
