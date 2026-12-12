-- Cambiar la línea del marco de una orden ya vendida (pedido de Pablo,
-- 12-12-2026): el paciente pasa a un marco Selección, Premium o Colección
-- Especial (o vuelve a Esencial) sin anular la venta. En una transacción se
-- ajusta el cobro "Marco <línea> (par N)" de la venta, la línea que se lee
-- en la OT, y se recalculan total y estado de pago. Lo ya abonado se
-- mantiene. Solo agrega funciones nuevas.

create function cobranza_interna.cambiar_marco_ot(
  p_tenant uuid, p_ot uuid, p_par smallint, p_revision timestamptz, p_marco jsonb, p_motivo text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  orden public.ordenes_trabajo%rowtype;
  venta public.ventas%rowtype;
  recargo public.venta_items%rowtype;
  ventas_ids uuid[];
  v_linea text := p_marco ->> 'linea';
  v_precio bigint;
  v_lista bigint;
  v_cupo integer;
  v_desc_recargo text;
  v_desc_ot text;
  v_resto text;
  v_cobrado_antes bigint := 0;
  recargos integer;
  antes jsonb;
  nuevo_total bigint;
  pagado bigint;
begin
  if p_tenant is null or p_par is null or p_par not in (1, 2) or p_revision is null then
    raise exception 'Solicitud de cambio de marco inválida.' using errcode = '22023';
  end if;
  if v_linea is null or v_linea not in ('Esencial', 'Selección', 'Premium', 'Colección Especial')
     or coalesce(p_marco ->> 'precio', '') !~ '^[0-9]{1,12}$'
     or coalesce(p_marco ->> 'precio_lista', '') !~ '^[0-9]{1,12}$' then
    raise exception 'Los datos del marco nuevo no son válidos.' using errcode = '22023';
  end if;
  v_precio := (p_marco ->> 'precio')::bigint;
  v_lista := (p_marco ->> 'precio_lista')::bigint;

  select array_agg(distinct v.id) into ventas_ids
    from public.venta_items i join public.ventas v on v.id = i.venta_id
   where i.ot_id = p_ot and i.tenant_id = p_tenant and v.tenant_id = p_tenant and not v.anulada;
  if cardinality(ventas_ids) > 1 then
    raise exception 'La OT tiene más de una venta activa. Revisa el vínculo antes de cambiar el marco.';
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
    raise exception 'Solo se puede cambiar el marco mientras la orden está en recepción o laboratorio.';
  end if;
  if p_par = 2 and orden.tipo_lente_2 is null then
    raise exception 'La orden no tiene segundo par.';
  end if;
  if orden.par_cancelado = p_par then
    raise exception 'Ese par está cancelado. Reactívalo antes de cambiarle el marco.';
  end if;
  if (case p_par when 1 then orden.marco_propio else orden.marco_propio_2 end) then
    raise exception 'El paciente trae su propio marco en este par: no lleva línea de marco.';
  end if;

  v_desc_ot := case p_par when 1 then orden.marco_descripcion else orden.marco_descripcion_2 end;
  v_resto := nullif(btrim(regexp_replace(coalesce(v_desc_ot, ''),
    '^(Esencial|Selección|Premium|Colección Especial)([[:space:]]*·[[:space:]]*|$)', '')), '');
  antes := jsonb_build_object('marco_descripcion', v_desc_ot);
  v_desc_ot := left(v_linea || coalesce(' · ' || v_resto, ''), 120);

  if venta.id is not null then
    -- Número del par en la venta: 1 y 2 en la primera OT, 3 y 4 en la segunda.
    select count(distinct ot.id) * 2 + p_par into v_cupo
      from public.venta_items i join public.ordenes_trabajo ot on ot.id = i.ot_id
     where i.venta_id = venta.id and i.tenant_id = p_tenant and ot.folio < orden.folio;
    v_desc_recargo := 'Marco ' || v_linea || ' (par ' || v_cupo || ')';

    select count(*) into recargos from public.venta_items i
     where i.venta_id = venta.id and i.tenant_id = p_tenant and i.ot_id is null and i.producto_id is null
       and i.descripcion ~ ('^Marco .+ \(par ' || v_cupo || '\)$');
    if recargos > 1 then
      raise exception 'La venta tiene más de un cobro de marco para este par. Corrígelo desde Editar en la venta.';
    end if;
    select * into recargo from public.venta_items i
     where i.venta_id = venta.id and i.tenant_id = p_tenant and i.ot_id is null and i.producto_id is null
       and i.descripcion ~ ('^Marco .+ \(par ' || v_cupo || '\)$')
     for update;
    if recargo.id is not null then
      v_cobrado_antes := recargo.cantidad * recargo.precio_unitario - recargo.descuento;
      antes := antes || jsonb_build_object('item', jsonb_build_object('id', recargo.id, 'descripcion', recargo.descripcion,
        'precio_unitario', recargo.precio_unitario, 'descuento', recargo.descuento, 'precio_lista', recargo.precio_lista));
    end if;
    antes := antes || jsonb_build_object('total', venta.total);

    if venta.boleta_folio is not null and v_precio <> v_cobrado_antes then
      raise exception 'La venta tiene una boleta registrada. Revisa ese documento antes de cambiar el precio.';
    end if;

    if recargo.id is not null and v_linea = 'Esencial' and v_precio = 0 then
      delete from public.venta_items where id = recargo.id;
    elsif recargo.id is not null then
      update public.venta_items
         set descripcion = v_desc_recargo, cantidad = 1, precio_unitario = v_precio, precio_lista = v_lista, descuento = 0
       where id = recargo.id;
    elsif not (v_linea = 'Esencial' and v_precio = 0) then
      insert into public.venta_items (tenant_id, venta_id, descripcion, cantidad, precio_unitario, descuento, precio_lista)
      values (p_tenant, venta.id, v_desc_recargo, 1, v_precio, 0, v_lista);
    end if;

    select coalesce(sum(cantidad * precio_unitario - descuento), 0) into nuevo_total
      from public.venta_items where venta_id = venta.id and tenant_id = p_tenant;
    select coalesce(sum(monto), 0) into pagado
      from public.pagos_abonos where venta_id = venta.id and tenant_id = p_tenant;
    if nuevo_total < pagado then
      raise exception 'El nuevo total (%) queda bajo lo que ya se pagó (%): eso es una devolución, no un cambio de marco.',
        nuevo_total, pagado using errcode = '22023';
    end if;
    update public.ventas
       set total = nuevo_total,
           estado_pago = case when pagado >= nuevo_total then 'pagada' when pagado > 0 then 'abono_parcial' else 'pendiente' end
     where id = venta.id;
  end if;

  if p_par = 1 then
    update public.ordenes_trabajo set marco_descripcion = v_desc_ot where id = p_ot and tenant_id = p_tenant;
  else
    update public.ordenes_trabajo set marco_descripcion_2 = v_desc_ot where id = p_ot and tenant_id = p_tenant;
  end if;

  if venta.id is not null then
    insert into public.ventas_cambios(tenant_id, venta_id, usuario_id, accion, motivo, antes, despues)
    values (p_tenant, venta.id, auth.uid(), 'edicion',
      coalesce(nullif(btrim(p_motivo), ''), 'Cambio de marco en la OT'),
      antes || jsonb_build_object('ot', p_ot, 'par', p_par),
      p_marco || jsonb_build_object('marco_descripcion', v_desc_ot, 'total', nuevo_total, 'pagado', pagado));
  end if;

  return jsonb_build_object('venta_id', venta.id, 'total', nuevo_total, 'pagado', pagado);
end;
$$;
revoke all on function cobranza_interna.cambiar_marco_ot(uuid, uuid, smallint, timestamptz, jsonb, text) from public, anon, authenticated;

create function public.cambiar_marco_ot(
  p_ot uuid, p_par smallint, p_revision timestamptz, p_marco jsonb, p_motivo text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t uuid := public.jwt_tenant_id();
begin
  if t is null or not coalesce(public.puede_editar_ventas(), false) then
    raise exception 'Sin permiso para cambiar el marco de la venta.' using errcode = '42501';
  end if;
  return cobranza_interna.cambiar_marco_ot(t, p_ot, p_par, p_revision, p_marco, p_motivo);
end;
$$;
revoke all on function public.cambiar_marco_ot(uuid, smallint, timestamptz, jsonb, text) from public, anon, authenticated;
grant execute on function public.cambiar_marco_ot(uuid, smallint, timestamptz, jsonb, text) to authenticated;

notify pgrst, 'reload schema';
