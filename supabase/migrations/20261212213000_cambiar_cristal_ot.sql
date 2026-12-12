-- Cambiar el cristal de una orden ya vendida (pedido de Pablo, 12-12-2026):
-- el paciente pide otro tratamiento, uno más caro o sumarle filtro ámbar, y
-- no hay que anular la venta ni crear otra OT. En una sola transacción se
-- cambia el cristal del par en la OT, el ítem de ese par en la venta
-- (descripción, precio cobrado y de lista) y se recalculan el total y el
-- estado de pago. Solo agrega funciones nuevas.

create function cobranza_interna.cambiar_cristal_ot(
  p_tenant uuid, p_ot uuid, p_par smallint, p_revision timestamptz, p_cristal jsonb, p_motivo text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  orden public.ordenes_trabajo%rowtype;
  venta public.ventas%rowtype;
  item public.venta_items%rowtype;
  ventas_ids uuid[];
  v_tipo text := nullif(btrim(p_cristal ->> 'tipo_lente'), '');
  v_tratamiento text := nullif(btrim(p_cristal ->> 'tratamiento'), '');
  v_rango text := nullif(btrim(p_cristal ->> 'rango_receta'), '');
  v_posicion text := p_cristal ->> 'posicion';
  v_origen text := p_cristal ->> 'origen';
  v_diseno text := nullif(btrim(p_cristal ->> 'diseno'), '');
  v_descripcion text := nullif(btrim(p_cristal ->> 'descripcion'), '');
  v_ambar boolean;
  v_costo bigint;
  v_precio bigint;
  v_lista bigint;
  antes jsonb;
  nuevo_total bigint;
  pagado bigint;
begin
  if p_tenant is null or p_par is null or p_par not in (1, 2) or p_revision is null then
    raise exception 'Solicitud de cambio de cristal inválida.' using errcode = '22023';
  end if;
  if v_tipo is null or v_tratamiento is null or v_rango is null or v_descripcion is null
     or v_origen not in ('stock', 'laboratorio')
     or (v_posicion is not null and v_posicion not in ('lejos', 'cerca'))
     or coalesce(p_cristal ->> 'costo', '') !~ '^[0-9]{1,12}$'
     or coalesce(p_cristal ->> 'precio', '') !~ '^[0-9]{1,12}$'
     or (p_cristal ->> 'precio_lista' is not null and p_cristal ->> 'precio_lista' !~ '^[0-9]{1,12}$')
     or jsonb_typeof(p_cristal -> 'filtro_ambar') is distinct from 'boolean' then
    raise exception 'Los datos del cristal nuevo no son válidos.' using errcode = '22023';
  end if;
  v_ambar := (p_cristal ->> 'filtro_ambar')::boolean;
  v_costo := (p_cristal ->> 'costo')::bigint;
  v_precio := (p_cristal ->> 'precio')::bigint;
  v_lista := (p_cristal ->> 'precio_lista')::bigint;

  -- Mismo orden de bloqueo que ajustar_par_ot: primero la venta, después la OT.
  select array_agg(distinct v.id) into ventas_ids
    from public.venta_items i join public.ventas v on v.id = i.venta_id
   where i.ot_id = p_ot and i.tenant_id = p_tenant and v.tenant_id = p_tenant and not v.anulada;
  if cardinality(ventas_ids) > 1 then
    raise exception 'La OT tiene más de una venta activa. Revisa el vínculo antes de cambiar el cristal.';
  end if;
  if ventas_ids[1] is not null then
    select * into strict venta from public.ventas where id = ventas_ids[1] and tenant_id = p_tenant for update;
    if venta.anulada then raise exception 'La venta se anuló. Recarga la OT.'; end if;
  end if;

  select * into orden from public.ordenes_trabajo where id = p_ot and tenant_id = p_tenant for update;
  if not found or orden.updated_at is distinct from p_revision then
    raise exception 'La orden cambió desde que la abriste. Recarga para ver su estado.';
  end if;
  if orden.estado not in ('recepcion', 'laboratorio') then
    raise exception 'Solo se puede cambiar el cristal mientras la orden está en recepción o laboratorio.';
  end if;
  if p_par = 2 and orden.tipo_lente_2 is null then
    raise exception 'La orden no tiene segundo par.';
  end if;
  if orden.par_cancelado = p_par then
    raise exception 'Ese par está cancelado. Reactívalo antes de cambiarle el cristal.';
  end if;

  antes := case p_par
    when 1 then jsonb_build_object('tipo_lente', orden.tipo_lente, 'tratamiento', orden.tratamiento,
      'rango_receta', orden.rango_receta, 'posicion', orden.posicion, 'origen', orden.origen_cristal,
      'diseno', orden.diseno_laboratorio, 'costo', orden.costo_laboratorio, 'filtro_ambar', orden.filtro_ambar)
    else jsonb_build_object('tipo_lente', orden.tipo_lente_2, 'tratamiento', orden.tratamiento_2,
      'rango_receta', orden.rango_receta_2, 'posicion', orden.posicion_2, 'origen', orden.origen_cristal_2,
      'diseno', orden.diseno_laboratorio_2, 'costo', orden.costo_laboratorio_2, 'filtro_ambar', orden.filtro_ambar_2)
  end;

  if venta.id is not null then
    select * into strict item from public.venta_items i
     where i.venta_id = venta.id and i.tenant_id = p_tenant and i.ot_id = p_ot
       and i.cristal_slot = p_par and i.cantidad = 1
     for update;
    antes := antes || jsonb_build_object('item', jsonb_build_object('id', item.id, 'descripcion', item.descripcion,
      'precio_unitario', item.precio_unitario, 'descuento', item.descuento, 'precio_lista', item.precio_lista),
      'total', venta.total);

    if venta.boleta_folio is not null and v_precio - least(item.descuento, v_precio)
                                          <> item.precio_unitario - item.descuento then
      raise exception 'La venta tiene una boleta registrada. Revisa ese documento antes de cambiar el precio.';
    end if;

    update public.venta_items
       set descripcion = v_descripcion, precio_unitario = v_precio, precio_lista = v_lista,
           descuento = least(item.descuento, v_precio)
     where id = item.id;

    select coalesce(sum(cantidad * precio_unitario - descuento), 0) into nuevo_total
      from public.venta_items where venta_id = venta.id and tenant_id = p_tenant;
    select coalesce(sum(monto), 0) into pagado
      from public.pagos_abonos where venta_id = venta.id and tenant_id = p_tenant;
    if nuevo_total < pagado then
      raise exception 'El nuevo total (%) queda bajo lo que ya se pagó (%): eso es una devolución, no un cambio de cristal.',
        nuevo_total, pagado using errcode = '22023';
    end if;
    update public.ventas
       set total = nuevo_total,
           estado_pago = case when pagado >= nuevo_total then 'pagada' when pagado > 0 then 'abono_parcial' else 'pendiente' end
     where id = venta.id;
  end if;

  if p_par = 1 then
    update public.ordenes_trabajo
       set tipo_lente = v_tipo, tratamiento = v_tratamiento, rango_receta = v_rango, posicion = v_posicion,
           origen_cristal = v_origen, diseno_laboratorio = v_diseno, costo_laboratorio = v_costo, filtro_ambar = v_ambar
     where id = p_ot and tenant_id = p_tenant;
  else
    update public.ordenes_trabajo
       set tipo_lente_2 = v_tipo, tratamiento_2 = v_tratamiento, rango_receta_2 = v_rango, posicion_2 = v_posicion,
           origen_cristal_2 = v_origen, diseno_laboratorio_2 = v_diseno, costo_laboratorio_2 = v_costo, filtro_ambar_2 = v_ambar
     where id = p_ot and tenant_id = p_tenant;
  end if;

  if venta.id is not null then
    insert into public.ventas_cambios(tenant_id, venta_id, usuario_id, accion, motivo, antes, despues)
    values (p_tenant, venta.id, auth.uid(), 'edicion',
      coalesce(nullif(btrim(p_motivo), ''), 'Cambio de cristal en la OT'),
      antes || jsonb_build_object('ot', p_ot, 'par', p_par),
      p_cristal || jsonb_build_object('total', nuevo_total, 'pagado', pagado));
  end if;

  return jsonb_build_object('venta_id', venta.id, 'total', nuevo_total, 'pagado', pagado);
exception when no_data_found or too_many_rows then
  raise exception 'No se pudo identificar un solo ítem de venta para este par.';
end;
$$;
revoke all on function cobranza_interna.cambiar_cristal_ot(uuid, uuid, smallint, timestamptz, jsonb, text) from public, anon, authenticated;

create function public.cambiar_cristal_ot(
  p_ot uuid, p_par smallint, p_revision timestamptz, p_cristal jsonb, p_motivo text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t uuid := public.jwt_tenant_id();
begin
  if t is null or not coalesce(public.puede_editar_ventas(), false) then
    raise exception 'Sin permiso para cambiar el cristal de la venta.' using errcode = '42501';
  end if;
  return cobranza_interna.cambiar_cristal_ot(t, p_ot, p_par, p_revision, p_cristal, p_motivo);
end;
$$;
revoke all on function public.cambiar_cristal_ot(uuid, smallint, timestamptz, jsonb, text) from public, anon, authenticated;
grant execute on function public.cambiar_cristal_ot(uuid, smallint, timestamptz, jsonb, text) to authenticated;

notify pgrst, 'reload schema';
