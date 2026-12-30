-- Compras de la tienda en línea (20261230120000_tienda_en_linea.sql) con datos ficticios, sobre lentia_test recién creada.
\set ON_ERROR_STOP 1
create schema if not exists prueba_tienda; grant usage on schema prueba_tienda to anon, authenticated;
create function prueba_tienda.eq(a text, b text, m text) returns void language plpgsql as $$ begin if a is distinct from b then raise exception 'FALLO % — se esperaba «%» y salió «%»', m, b, a; end if; raise notice 'OK  %', m; end $$;
create function prueba_tienda.falla(q text, e text, m text) returns void language plpgsql as $$ begin begin execute q; exception when others then
  if sqlerrm like '%' || e || '%' then raise notice 'OK  %', m; return; end if; raise exception 'FALLO % — [%]', m, sqlerrm; end; raise exception 'FALLO % — no falló', m; end $$;
insert into public.tenants(id, nombre_comercial) values ('0a000000-0000-4000-8000-000000000001', 'Óptica ficticia'), ('0a000000-0000-4000-8000-000000000002', 'Otra ficticia');
insert into auth.users(id, email) values ('0a000000-0000-4000-8000-00000000000a', 'tienda-admin@example.invalid');
insert into public.users(id, tenant_id, nombre, email, rol) values ('0a000000-0000-4000-8000-00000000000a', '0a000000-0000-4000-8000-000000000001', 'Admin', 'tienda-admin@example.invalid', 'admin');
insert into public.suscripciones(tenant_id, fecha_renovacion) values ('0a000000-0000-4000-8000-000000000001', current_date + 30) on conflict do nothing;
insert into public.sucursales(id, tenant_id, nombre) values ('0a000000-0000-4000-8000-0000000000b1', '0a000000-0000-4000-8000-000000000001', 'Casa');
insert into public.productos(id, tenant_id, categoria, nombre) values ('0a000000-0000-4000-8000-0000000000c1', '0a000000-0000-4000-8000-000000000001', 'armazon', 'Marco A'), ('0a000000-0000-4000-8000-0000000000c2', '0a000000-0000-4000-8000-000000000002', 'armazon', 'Marco ajeno');
insert into public.inventario(tenant_id, sucursal_id, producto_id, stock_actual) values ('0a000000-0000-4000-8000-000000000001', '0a000000-0000-4000-8000-0000000000b1', '0a000000-0000-4000-8000-0000000000c1', 2);
insert into public.mercadopago_sync(tenant_id, collector_id) values ('0a000000-0000-4000-8000-000000000001', '555');
insert into tienda_interna.config values ('0a000000-0000-4000-8000-000000000001', encode(sha256('llave-ficticia'), 'hex'), '0a000000-0000-4000-8000-0000000000b1', '0a000000-0000-4000-8000-00000000000a', false);
create function prueba_tienda.mp(p text, m bigint, e text default 'approved', d bigint default 0, medio text default 'debito') returns void language sql security definer as $$
  insert into public.mercadopago_pagos(tenant_id, pago_id, collector_id, fecha, actualizado_en_proveedor, monto, monto_devuelto, estado, medio_pago) values ('0a000000-0000-4000-8000-000000000001', p, '555', now(), clock_timestamp(), m, d, e, medio)
  on conflict (tenant_id, pago_id) do update set estado = excluded.estado, monto_devuelto = excluded.monto_devuelto, actualizado_en_proveedor = excluded.actualizado_en_proveedor $$;
create function prueba_tienda.pedido(o uuid, pago text, q integer default 1, medio text default 'debito') returns jsonb language sql as $$ select jsonb_build_object('order_id', o, 'ref', 'ABCD1234', 'paid_at', now(), 'total', 38000 * q + 4000, 'shipping', 4000, 'shipping_label', 'Despacho RM',
  'buyer', jsonb_build_object('name', 'Persona Ficticia', 'email', 'persona@example.invalid', 'phone', '+56 9 0000 0000'), 'items', jsonb_build_array(jsonb_build_object('product_id', '0a000000-0000-4000-8000-0000000000c1', 'name', 'Marco A', 'color', 'Negro',
  'kind', 'receta', 'lens', 'antirreflejo', 'use', 'lejos', 'quantity', q, 'unit_price', 38000)), 'payment', case when pago is not null then jsonb_build_object('id', pago, 'amount', 38000 * q + 4000, 'method', medio) end) $$;
create function prueba_tienda.stock() returns text language sql security definer as $$ select stock_actual::text from public.inventario where producto_id = '0a000000-0000-4000-8000-0000000000c1' $$;
create function prueba_tienda.caja() returns text language plpgsql security definer as $$ declare r record; begin
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"0a000000-0000-4000-8000-00000000000a"}', true);
  select entro_digital - salio_digital d, entro_efectivo - salio_efectivo e into r from public.caja_global(); perform set_config('request.jwt.claims', '{"role":"anon"}', true); return r.d || '/' || r.e; end $$;
grant execute on all functions in schema prueba_tienda to anon;

set role anon; select set_config('request.jwt.claims', '{"role":"anon"}', false);
select prueba_tienda.falla($$select public.tienda_registrar_venta('llave-ficticia', prueba_tienda.pedido(gen_random_uuid(), null))$$, 'tienda_inactiva', 'apagada por defecto');
reset role; update tienda_interna.config set activo = true; set role anon;
select prueba_tienda.falla($$select public.tienda_registrar_venta('otra', prueba_tienda.pedido(gen_random_uuid(), null))$$, 'no_autorizado', 'sin la llave no entra');
select prueba_tienda.falla('select * from public.pacientes', 'permission denied', 'la tienda no lee pacientes') where not has_table_privilege('anon', 'public.pacientes', 'select');
select prueba_tienda.eq((select count(*)::text from public.pacientes), '0', 'aunque tenga permiso, no ve filas de pacientes') where has_table_privilege('anon', 'public.pacientes', 'select');
select prueba_tienda.falla('select * from tienda_interna.config', 'permission denied', 'la llave no se puede leer');

select prueba_tienda.eq((select disponible::text from public.tienda_stock('llave-ficticia', array['0a000000-0000-4000-8000-0000000000c1']::uuid[])), '2', 'stock leído de Lentia');
select prueba_tienda.eq((select count(*)::text from public.tienda_stock('llave-ficticia', array['0a000000-0000-4000-8000-0000000000c2']::uuid[])), '0', 'no ve marcos de otra óptica');
select prueba_tienda.eq(public.tienda_reservar('llave-ficticia', '0b000000-0000-4000-8000-000000000001', '[{"product_id":"0a000000-0000-4000-8000-0000000000c1","quantity":2}]', now() + interval '30 min') ->> 'ok', 'true', 'aparta');
select prueba_tienda.eq(public.tienda_reservar('llave-ficticia', '0b000000-0000-4000-8000-000000000002', '[{"product_id":"0a000000-0000-4000-8000-0000000000c1","quantity":1}]', now() + interval '30 min') ->> 'ok', 'false', 'lo apartado no se vende a otro');
select prueba_tienda.eq(public.tienda_reservar('llave-ficticia', '0b000000-0000-4000-8000-000000000003', '[{"product_id":"0a000000-0000-4000-8000-0000000000c2","quantity":1}]', now() + interval '30 min') ->> 'ok', 'false', 'no aparta marcos de otra óptica');
select prueba_tienda.eq(prueba_tienda.stock(), '2', 'apartar no cambia el saldo');

select prueba_tienda.falla($$select public.tienda_registrar_venta('llave-ficticia', prueba_tienda.pedido('0b000000-0000-4000-8000-000000000001', '70000001', 2))$$, 'pago_sin_archivo', 'espera a que Lentia vea el pago por su cuenta');
select prueba_tienda.eq(prueba_tienda.stock(), '2', 'mientras espera no deja nada a medias');
select prueba_tienda.mp('70000001', 79999);
select prueba_tienda.falla($$select public.tienda_registrar_venta('llave-ficticia', prueba_tienda.pedido('0b000000-0000-4000-8000-000000000001', '70000001', 2))$$, 'pago_no_cuadra', 'pago por otro monto');
select prueba_tienda.mp('70000002', 80000);
select prueba_tienda.falla($$select public.tienda_registrar_venta('llave-ficticia', prueba_tienda.pedido('0b000000-0000-4000-8000-000000000001', '70000002', 2) || '{"total": 80001}')$$, 'total_no_cuadra', 'total que no suma');
select prueba_tienda.falla($$select public.tienda_registrar_venta('llave-ficticia', jsonb_set(prueba_tienda.pedido('0b000000-0000-4000-8000-000000000001', '70000002', 2), '{items,0,product_id}', '"0a000000-0000-4000-8000-0000000000c2"'))$$, 'marco_no_existe', 'marco de otra óptica');
select prueba_tienda.eq(public.tienda_registrar_venta('llave-ficticia', prueba_tienda.pedido('0b000000-0000-4000-8000-000000000001', '70000002', 2)) ->> 'ok', 'true', 'registra venta, órdenes, stock y pago');
select prueba_tienda.eq(public.tienda_registrar_venta('llave-ficticia', prueba_tienda.pedido('0b000000-0000-4000-8000-000000000001', '70000002', 2)) ->> 'repetida', 'true', 'repetir no duplica');
select prueba_tienda.eq(prueba_tienda.stock(), '0', 'descuenta una vez');
select prueba_tienda.eq(prueba_tienda.caja(), '80000/0', 'caja: entra lo cobrado, en la cuenta y no en efectivo');
reset role;
select prueba_tienda.eq((select count(*)::text from public.ordenes_trabajo where tenant_id = '0a000000-0000-4000-8000-000000000001'), '2', 'una orden por par');
select prueba_tienda.eq((select total || ' ' || estado_pago from public.ventas where id = '0b000000-0000-4000-8000-000000000001'), '80000 pagada', 'venta pagada y exacta');
select prueba_tienda.eq((select sum(cantidad * precio_unitario - descuento)::text from public.venta_items where venta_id = '0b000000-0000-4000-8000-000000000001'), '80000', 'detalle suma el total');
select prueba_tienda.eq((select count(*)::text from public.pacientes where tenant_id = '0a000000-0000-4000-8000-000000000001'), '1', 'una ficha de cliente');
set role anon;

-- Devolución parcial, repetida y total
select prueba_tienda.falla($$select public.tienda_registrar_devolucion('llave-ficticia', '{"order_id":"0b000000-0000-4000-8000-000000000001","payment_id":"70000002","refunded":10000}')$$, 'pago_sin_archivo', 'la devolución también se comprueba en Mercado Pago');
select prueba_tienda.mp('70000002', 80000, 'approved', 10000);
select public.tienda_registrar_devolucion('llave-ficticia', '{"order_id":"0b000000-0000-4000-8000-000000000001","payment_id":"70000002","refunded":10000}');
select prueba_tienda.eq(public.tienda_registrar_devolucion('llave-ficticia', '{"order_id":"0b000000-0000-4000-8000-000000000001","payment_id":"70000002","refunded":10000}') ->> 'repetida', 'true', 'devolución repetida no resta dos veces');
select prueba_tienda.eq(prueba_tienda.caja(), '70000/0', 'caja tras devolución parcial');
select prueba_tienda.eq(prueba_tienda.stock(), '0', 'parcial no mueve stock');
select prueba_tienda.mp('70000002', 80000, 'refunded', 80000);
select public.tienda_registrar_devolucion('llave-ficticia', '{"order_id":"0b000000-0000-4000-8000-000000000001","payment_id":"70000002","refunded":80000}');
select prueba_tienda.eq(prueba_tienda.caja(), '0/0', 'caja en cero tras devolver todo');
select prueba_tienda.eq(prueba_tienda.stock(), '2', 'vuelve el stock');
select public.tienda_anular('llave-ficticia', '{"order_id":"0b000000-0000-4000-8000-000000000001"}');
select prueba_tienda.eq(prueba_tienda.stock(), '2', 'anular después no lo suma otra vez');

-- Cancelado y pagado: la plata sigue adentro hasta devolverla
select prueba_tienda.mp('70000003', 42000, 'approved', 0, null);
select public.tienda_registrar_venta('llave-ficticia', prueba_tienda.pedido('0b000000-0000-4000-8000-000000000004', '70000003', 1, 'otro'));
select public.tienda_anular('llave-ficticia', '{"order_id":"0b000000-0000-4000-8000-000000000004"}');
select prueba_tienda.eq(prueba_tienda.caja(), '42000/0', 'cancelado sin devolver: la plata sigue en la cuenta');
reset role;
select prueba_tienda.eq((select count(*)::text from public.devoluciones_venta where venta_id = '0b000000-0000-4000-8000-000000000004' and devuelto_en is null), '1', 'queda como devolución pendiente');
select prueba_tienda.eq((select count(*)::text from public.pacientes where tenant_id = '0a000000-0000-4000-8000-000000000001'), '1', 'misma persona, misma ficha');
set role anon;
select prueba_tienda.mp('70000003', 42000, 'refunded', 42000, null);
select public.tienda_registrar_devolucion('llave-ficticia', '{"order_id":"0b000000-0000-4000-8000-000000000004","payment_id":"70000003","refunded":42000}');
select prueba_tienda.eq(prueba_tienda.caja(), '0/0', 'y sale al devolverla');
-- Devuelto antes de llegar a Lentia
select prueba_tienda.mp('70000004', 42000, 'refunded', 42000);
select prueba_tienda.eq(public.tienda_registrar_venta('llave-ficticia', prueba_tienda.pedido('0b000000-0000-4000-8000-000000000005', '70000004')) ->> 'ok', 'true', 'pago ya devuelto se registra igual');
select public.tienda_registrar_devolucion('llave-ficticia', '{"order_id":"0b000000-0000-4000-8000-000000000005","payment_id":"70000004","refunded":42000}');
select prueba_tienda.eq(prueba_tienda.caja(), '0/0', 'y cuadra en cero');
-- Sin stock: se registra, queda a la vista y avisa
select public.tienda_reservar('llave-ficticia', '0b000000-0000-4000-8000-000000000006', '[{"product_id":"0a000000-0000-4000-8000-0000000000c1","quantity":2}]', now() + interval '30 min');
select prueba_tienda.mp('70000005', 42000);
select prueba_tienda.eq(jsonb_array_length(public.tienda_registrar_venta('llave-ficticia', prueba_tienda.pedido('0b000000-0000-4000-8000-000000000007', '70000005')) -> 'missing')::text, '1', 'pagado sin stock: avisa');
select public.tienda_liberar('llave-ficticia', '0b000000-0000-4000-8000-000000000006');
select prueba_tienda.eq((select disponible::text from public.tienda_stock('llave-ficticia', array['0a000000-0000-4000-8000-0000000000c1']::uuid[])), '1', 'liberar devuelve lo apartado');
reset role;
do $$ begin raise notice 'OK  TIENDA_COMPLETA'; end $$;
