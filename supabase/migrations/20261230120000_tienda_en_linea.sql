-- PENDIENTE DE APLICAR: espera el sí del dueño. Recibe las compras de la tienda en línea (opticaglobal.cl).
-- La tienda vive en otra base, así que cada paso es una transacción completa aquí y se puede repetir sin duplicar:
-- la venta usa el mismo identificador que el pedido.
-- Acceso: solo estas funciones, con un secreto propio. La tienda no recibe service_role ni puede leer pacientes, recetas o caja.
create schema if not exists tienda_interna;
revoke all on schema tienda_interna from public, anon, authenticated, service_role;

create table tienda_interna.config (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  secreto_sha256 text not null unique check (secreto_sha256 ~ '^[0-9a-f]{64}$'),
  sucursal_id uuid not null references public.sucursales(id),
  responsable_id uuid not null references public.users(id), -- figura en las devoluciones automáticas; la referencia dice que vinieron de la tienda
  activo boolean not null default false
);
create table tienda_interna.pedidos (
  pedido_id uuid primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  venta_id uuid not null unique references public.ventas(id) on delete cascade,
  paciente_id uuid references public.pacientes(id) on delete set null,
  abono_id uuid,
  total bigint not null check (total > 0),
  devuelto bigint not null default 0 check (devuelto >= 0 and devuelto <= total),
  resultado jsonb not null,
  creado_en timestamptz not null default now()
);
create table tienda_interna.reservas (
  pedido_id uuid not null,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  producto_id uuid not null references public.productos(id) on delete cascade,
  cantidad integer not null check (cantidad between 1 and 50),
  vence_en timestamptz not null,
  primary key (pedido_id, producto_id)
);
create index reservas_producto on tienda_interna.reservas(producto_id, vence_en);
revoke all on all tables in schema tienda_interna from public, anon, authenticated, service_role;

create function tienda_interna.abrir(p_secreto text) returns tienda_interna.config
language plpgsql stable security definer set search_path = '' as $$
declare c tienda_interna.config;
begin
  select * into c from tienda_interna.config
   where secreto_sha256 = encode(sha256(convert_to(coalesce(p_secreto, ''), 'UTF8')), 'hex');
  if not found then raise exception 'no_autorizado' using errcode = '42501'; end if;
  if not c.activo then raise exception 'tienda_inactiva' using errcode = '55000'; end if;
  return c;
end $$;

-- Unidades libres: saldo menos lo que otra compra en línea tiene apartado y sin vencer.
create function tienda_interna.libre(c tienda_interna.config, p_producto uuid, p_salvo uuid) returns integer
language sql volatile security definer set search_path = '' as $$
  select i.stock_actual - coalesce((select sum(r.cantidad) from tienda_interna.reservas r
    where r.producto_id = i.producto_id and r.vence_en > now() and r.pedido_id is distinct from p_salvo), 0)::integer
  from public.inventario i where i.producto_id = p_producto and i.sucursal_id = c.sucursal_id and i.tenant_id = c.tenant_id;
$$;

create function public.tienda_stock(p_secreto text, p_productos uuid[])
returns table (producto_id uuid, disponible integer) language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare c tienda_interna.config := tienda_interna.abrir(p_secreto);
begin
  return query select p.id, greatest(coalesce(tienda_interna.libre(c, p.id, null), 0), 0)
    from public.productos p where p.tenant_id = c.tenant_id and p.categoria = 'armazon' and p.id = any (p_productos[1:200]);
end $$;

-- Para que el panel arme las equivalencias. Sin costos ni proveedores.
create function public.tienda_marcos(p_secreto text, p_buscar text default null)
returns table (producto_id uuid, nombre text, color text, stock integer) language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare c tienda_interna.config := tienda_interna.abrir(p_secreto); v_buscar text := nullif(btrim(coalesce(p_buscar, '')), '');
begin
  return query select p.id, concat_ws(' ', nullif(p.marca, ''), p.nombre, nullif(p.modelo, '')), concat_ws(' ', nullif(p.color, ''), nullif(p.codigo_color, '')), coalesce(i.stock_actual, 0)
    from public.productos p left join public.inventario i on i.producto_id = p.id and i.sucursal_id = c.sucursal_id
   where p.tenant_id = c.tenant_id and p.categoria = 'armazon'
     and (v_buscar is null or position(lower(v_buscar) in lower(concat_ws(' ', p.marca, p.nombre, p.modelo, p.color, p.codigo_color, p.sku))) > 0)
   order by p.nombre, p.id limit 200;
end $$;

-- Aparta todo o nada. Repetir la llamada reemplaza la reserva del mismo pedido.
create function public.tienda_reservar(p_secreto text, p_pedido uuid, p_items jsonb, p_vence timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c tienda_interna.config := tienda_interna.abrir(p_secreto); r record; faltan jsonb := '[]'; libres integer;
begin
  if p_pedido is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 20
     or p_vence is null or p_vence > now() + interval '6 days' then raise exception 'datos_invalidos' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('tienda:' || p_pedido, 0));
  if exists (select 1 from tienda_interna.pedidos where pedido_id = p_pedido) then return jsonb_build_object('ok', true, 'vendido', true); end if;
  for r in select (x ->> 'product_id')::uuid producto, sum((x ->> 'quantity')::integer)::integer cantidad from jsonb_array_elements(p_items) x group by 1 order by 1 loop
    if r.cantidad is null or r.cantidad not between 1 and 50 then raise exception 'datos_invalidos' using errcode = '22023'; end if;
    perform 1 from public.inventario i join public.productos p on p.id = i.producto_id and p.categoria = 'armazon'
      where i.producto_id = r.producto and i.sucursal_id = c.sucursal_id and i.tenant_id = c.tenant_id for update of i;
    libres := coalesce(tienda_interna.libre(c, r.producto, p_pedido), 0);
    if libres < r.cantidad then faltan := faltan || jsonb_build_object('product_id', r.producto, 'libres', greatest(libres, 0)); end if;
  end loop;
  if jsonb_array_length(faltan) > 0 then return jsonb_build_object('ok', false, 'missing', faltan); end if;
  delete from tienda_interna.reservas where pedido_id = p_pedido;
  insert into tienda_interna.reservas(pedido_id, tenant_id, producto_id, cantidad, vence_en)
    select p_pedido, c.tenant_id, (x ->> 'product_id')::uuid, sum((x ->> 'quantity')::integer), p_vence from jsonb_array_elements(p_items) x group by 3;
  return jsonb_build_object('ok', true);
end $$;

create function public.tienda_liberar(p_secreto text, p_pedido uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c tienda_interna.config := tienda_interna.abrir(p_secreto);
begin
  delete from tienda_interna.reservas where pedido_id = p_pedido and tenant_id = c.tenant_id;
  return jsonb_build_object('ok', true);
end $$;

-- Venta, orden de trabajo, salida de stock y abono: todo o nada. Con el mismo pedido devuelve lo ya creado.
create function public.tienda_registrar_venta(p_secreto text, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c tienda_interna.config := tienda_interna.abrir(p_secreto);
  v_id uuid := (p ->> 'order_id')::uuid; v_ref text := left(p ->> 'ref', 12); v_total bigint := (p ->> 'total')::bigint; v_envio bigint := coalesce((p ->> 'shipping')::bigint, 0);
  v_fecha timestamptz := coalesce((p ->> 'paid_at')::timestamptz, now()); v_nombre text := btrim(coalesce(p #>> '{buyer,name}', '')); v_correo text := lower(btrim(coalesce(p #>> '{buyer,email}', '')));
  v_fono text := btrim(coalesce(p #>> '{buyer,phone}', '')); v_pago text := p #>> '{payment,id}'; v_monto bigint := (p #>> '{payment,amount}')::bigint; v_medio text := coalesce(p #>> '{payment,method}', 'otro');
  previo tienda_interna.pedidos; m public.mercadopago_pagos; it jsonb; prod public.productos; v_suma bigint := 0; v_paciente uuid; v_abono uuid; v_ot uuid; v_folio integer; v_folios integer[] := '{}';
  v_cant integer; v_precio bigint; v_marco text; v_trat text; v_prod uuid; n integer; faltan jsonb := '[]'; v_libre integer; v_resultado jsonb;
begin
  if v_id is null or v_total is null or v_total <= 0 or v_envio < 0 or char_length(v_nombre) not between 2 and 120 or jsonb_typeof(p -> 'items') is distinct from 'array'
     or jsonb_array_length(p -> 'items') not between 1 and 10 then raise exception 'datos_invalidos' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('tienda:' || v_id, 0));
  select * into previo from tienda_interna.pedidos where pedido_id = v_id;
  if found then
    if previo.tenant_id <> c.tenant_id or previo.total <> v_total then raise exception 'pedido_distinto' using errcode = '22023'; end if;
    return previo.resultado || '{"repetida": true}';
  end if;
  for it in select value from jsonb_array_elements(p -> 'items') loop
    if coalesce(it ->> 'quantity', '') !~ '^[1-5]$' or coalesce(it ->> 'unit_price', '') !~ '^[1-9][0-9]{0,7}$' or coalesce(it ->> 'kind', '') not in ('sol', 'sin_aumento', 'receta')
       or nullif(btrim(it ->> 'name'), '') is null then raise exception 'datos_invalidos' using errcode = '22023'; end if;
    v_suma := v_suma + (it ->> 'quantity')::bigint * (it ->> 'unit_price')::bigint;
  end loop;
  if v_suma + v_envio <> v_total then raise exception 'total_no_cuadra' using errcode = '22023'; end if;

  if v_pago is not null then
    if v_monto is distinct from v_total then raise exception 'pago_no_cuadra' using errcode = '22023'; end if;
    -- El pago se acepta solo si Lentia ya lo trajo de Mercado Pago por su cuenta (cada cinco minutos).
    select a.* into m from public.mercadopago_pagos a join public.mercadopago_sync s on s.tenant_id = a.tenant_id and s.collector_id = a.collector_id
      where a.tenant_id = c.tenant_id and a.pago_id = v_pago;
    if not found then raise exception 'pago_sin_archivo' using errcode = '55000'; end if;
    if m.monto <> v_monto or m.estado not in ('approved', 'refunded', 'charged_back', 'in_mediation') then raise exception 'pago_no_cuadra' using errcode = '22023'; end if;
    -- Devuelto antes de registrarse: no puede entrar como tarjeta vigente. Queda como otro medio digital y la devolución llega después.
    v_medio := case when m.estado = 'approved' and m.monto_devuelto = 0 then coalesce(m.medio_pago, 'otro') else 'otro' end;
  end if;

  -- Mismo correo y nombre de una compra en línea anterior: misma ficha. Con pacientes de operativos no se mezcla solo.
  select x.paciente_id into v_paciente from tienda_interna.pedidos x join public.pacientes f on f.id = x.paciente_id
    where x.tenant_id = c.tenant_id and v_correo <> '' and lower(f.email) = v_correo and lower(btrim(f.nombre)) = lower(v_nombre) order by x.creado_en desc limit 1;
  if v_paciente is null then
    insert into public.pacientes(tenant_id, nombre, telefono, email, notas) values (c.tenant_id, v_nombre, nullif(v_fono, ''), nullif(v_correo, ''),
      'Cliente de la tienda en línea.' || case when exists (select 1 from public.pacientes f where f.tenant_id = c.tenant_id and length(regexp_replace(v_fono, '\D', '', 'g')) >= 8
        and right(regexp_replace(coalesce(f.telefono, ''), '\D', '', 'g'), 8) = right(regexp_replace(v_fono, '\D', '', 'g'), 8)) then ' Ya hay una ficha con este teléfono: revisar si es la misma persona.' else '' end)
      returning id into v_paciente;
  end if;

  insert into public.ventas(id, tenant_id, paciente_id, sucursal_id, vendedor_id, fecha, total, estado_pago)
    values (v_id, c.tenant_id, v_paciente, c.sucursal_id, null, v_fecha, v_total, case when v_pago is null then 'pendiente' else 'pagada' end);
  for it in select value from jsonb_array_elements(p -> 'items') loop
    v_cant := (it ->> 'quantity')::integer; v_precio := (it ->> 'unit_price')::bigint; v_prod := (it ->> 'product_id')::uuid;
    v_marco := left(btrim(it ->> 'name') || coalesce(' · ' || nullif(btrim(it ->> 'color'), ''), ''), 120);
    if v_prod is not null then
      select * into prod from public.productos where id = v_prod and tenant_id = c.tenant_id and categoria = 'armazon';
      if not found then raise exception 'marco_no_existe' using errcode = '22023'; end if;
      perform 1 from public.inventario where producto_id = v_prod and sucursal_id = c.sucursal_id for update;
      v_libre := coalesce(tienda_interna.libre(c, v_prod, v_id), 0);
      if v_libre < v_cant then faltan := faltan || jsonb_build_object('product_id', v_prod, 'name', v_marco); end if;
    end if;
    insert into public.venta_items(tenant_id, venta_id, producto_id, descripcion, cantidad, precio_unitario)
      values (c.tenant_id, v_id, v_prod, 'Marco ' || v_marco || ' (tienda en línea)', v_cant, case when it ->> 'kind' = 'sol' then v_precio else 0 end);
    if v_prod is not null then
      insert into public.movimientos_inventario(tenant_id, producto_id, sucursal_id, tipo, cantidad, referencia) values (c.tenant_id, v_prod, c.sucursal_id, 'salida', v_cant, 'venta:' || v_id);
    end if;
    if it ->> 'kind' <> 'sol' then
      v_trat := case it ->> 'lens' when 'antirreflejo' then 'Orgánico Antirreflejo' when 'filtro-azul' then 'Orgánico Filtro Azul' when 'basico' then 'Cristal blanco' end;
      if v_trat is null then raise exception 'datos_invalidos' using errcode = '22023'; end if;
      for n in 1 .. v_cant loop
        insert into public.ordenes_trabajo(tenant_id, paciente_id, sucursal_id, estado, fecha_ingreso, armazon_producto_id, marco_descripcion, tipo_lente, tratamiento, posicion, notas)
          values (c.tenant_id, v_paciente, c.sucursal_id, 'recepcion', v_fecha, v_prod, case when v_prod is null then v_marco end, 'Monofocal', v_trat,
            case it ->> 'use' when 'lejos' then 'lejos' when 'cerca' then 'cerca' end,
            'Tienda en línea ' || v_ref || '. ' || case when it ->> 'kind' = 'receta' then 'Falta revisar la receta y anotar el costo antes de pedir.' else 'Sin aumento. Falta anotar el costo.' end)
          returning id, folio into v_ot, v_folio;
        v_folios := v_folios || v_folio;
        insert into public.venta_items(tenant_id, venta_id, ot_id, cristal_slot, descripcion, cantidad, precio_unitario)
          values (c.tenant_id, v_id, v_ot, 1, 'Cristales Monofocal ' || v_trat || ' (marco incluido)', 1, v_precio);
      end loop;
    end if;
  end loop;
  if v_envio > 0 then
    insert into public.venta_items(tenant_id, venta_id, descripcion, cantidad, precio_unitario) values (c.tenant_id, v_id, left('Despacho: ' || coalesce(p ->> 'shipping_label', 'tienda en línea'), 160), 1, v_envio);
  end if;
  if (select sum(cantidad * precio_unitario - descuento) from public.venta_items where venta_id = v_id) <> v_total then raise exception 'total_no_cuadra' using errcode = '22023'; end if;
  if v_pago is not null then
    insert into public.pagos_abonos(tenant_id, venta_id, monto, medio_pago, numero_voucher, fecha) values (c.tenant_id, v_id, v_total, v_medio, v_pago, m.fecha) returning id into v_abono;
  end if;
  delete from tienda_interna.reservas where pedido_id = v_id;
  v_resultado := jsonb_build_object('ok', true, 'folio', v_folios[1], 'folios', to_jsonb(v_folios), 'missing', faltan, 'repetida', false);
  insert into tienda_interna.pedidos(pedido_id, tenant_id, venta_id, paciente_id, abono_id, total, resultado) values (v_id, c.tenant_id, v_id, v_paciente, v_abono, v_total, v_resultado);
  return v_resultado;
end $$;

create function tienda_interna.anular(c tienda_interna.config, x tienda_interna.pedidos, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.ventas; r record;
begin
  select * into v from public.ventas where id = x.venta_id for update;
  if v.anulada then return; end if;
  for r in select * from public.stock_neto_de_venta(x.venta_id) where neto > 0 loop
    insert into public.movimientos_inventario(tenant_id, producto_id, sucursal_id, tipo, cantidad, referencia) values (c.tenant_id, r.producto_id, r.sucursal_id, 'entrada', r.neto, 'anulacion_venta:' || x.venta_id);
  end loop;
  update public.ordenes_trabajo set estado = 'cancelado' where estado <> 'entregado' and id in (select ot_id from public.venta_items where venta_id = x.venta_id and ot_id is not null);
  update public.ventas set anulada = true, anulada_motivo = p_motivo where id = x.venta_id;
  insert into public.ventas_cambios(tenant_id, venta_id, usuario_id, accion, motivo, antes, despues) values (c.tenant_id, x.venta_id, c.responsable_id, 'anulacion', p_motivo,
    jsonb_build_object('total', v.total, 'estado_pago', v.estado_pago), jsonb_build_object('anulada', true, 'origen', 'tienda_en_linea'));
end $$;

-- p.refunded es lo devuelto en total hasta ahora. Repetido o atrasado no resta dos veces.
create function public.tienda_registrar_devolucion(p_secreto text, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c tienda_interna.config := tienda_interna.abrir(p_secreto); x tienda_interna.pedidos; v_monto bigint := (p ->> 'refunded')::bigint; m public.mercadopago_pagos;
begin
  select * into x from tienda_interna.pedidos where pedido_id = (p ->> 'order_id')::uuid and tenant_id = c.tenant_id for update;
  if not found then raise exception 'pedido_no_existe' using errcode = '55000'; end if;
  if x.abono_id is null or v_monto is null or v_monto <= 0 or v_monto > x.total then raise exception 'datos_invalidos' using errcode = '22023'; end if;
  if v_monto <= x.devuelto then return jsonb_build_object('ok', true, 'repetida', true); end if;
  select * into m from public.mercadopago_pagos where tenant_id = c.tenant_id and pago_id = p ->> 'payment_id';
  if not found or not (m.monto_devuelto >= v_monto or (m.estado = 'refunded' and v_monto = x.total)) then raise exception 'pago_sin_archivo' using errcode = '55000'; end if;
  insert into public.devoluciones_venta(abono_id, tenant_id, venta_id, monto, caja, creado_por, devuelto_en, devuelto_por, referencia)
    values (x.abono_id, c.tenant_id, x.venta_id, v_monto, 'digital', c.responsable_id, now(), c.responsable_id, 'Tienda en línea: devolución de Mercado Pago ' || (p ->> 'payment_id'))
    on conflict (abono_id) do update set monto = excluded.monto, devuelto_en = excluded.devuelto_en, devuelto_por = excluded.devuelto_por, referencia = excluded.referencia;
  update tienda_interna.pedidos set devuelto = v_monto where pedido_id = x.pedido_id;
  if v_monto = x.total then perform tienda_interna.anular(c, x, 'Devolución completa de la tienda en línea'); end if;
  return jsonb_build_object('ok', true, 'repetida', false);
end $$;

-- Pedido cancelado: vuelve el stock y se cancelan las órdenes. Si estaba pagado y sin devolver, queda como devolución pendiente.
create function public.tienda_anular(p_secreto text, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c tienda_interna.config := tienda_interna.abrir(p_secreto); x tienda_interna.pedidos;
begin
  select * into x from tienda_interna.pedidos where pedido_id = (p ->> 'order_id')::uuid and tenant_id = c.tenant_id for update;
  if not found then raise exception 'pedido_no_existe' using errcode = '55000'; end if;
  perform tienda_interna.anular(c, x, 'Pedido cancelado en la tienda en línea');
  if x.abono_id is not null then
    insert into public.devoluciones_venta(abono_id, tenant_id, venta_id, monto, caja, creado_por) values (x.abono_id, c.tenant_id, x.venta_id, x.total, 'digital', c.responsable_id) on conflict (abono_id) do nothing;
  end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on all functions in schema tienda_interna from public, anon, authenticated, service_role;
do $$ declare f text; begin
  foreach f in array array['tienda_stock(text,uuid[])', 'tienda_marcos(text,text)', 'tienda_reservar(text,uuid,jsonb,timestamptz)', 'tienda_liberar(text,uuid)',
    'tienda_registrar_venta(text,jsonb)', 'tienda_registrar_devolucion(text,jsonb)', 'tienda_anular(text,jsonb)'] loop
    execute 'revoke all on function public.' || f || ' from public, authenticated, service_role';
    execute 'grant execute on function public.' || f || ' to anon';
  end loop;
end $$;
