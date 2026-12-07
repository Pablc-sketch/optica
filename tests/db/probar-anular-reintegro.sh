#!/usr/bin/env bash
# Corrección de un reintegro registrado por error (PR #61), con datos ficticios
# en el Postgres local de pruebas (tests/db/rehacer.sh primero).
set -uo pipefail
PUERTO="${1:-54329}"; CARPETA="${2:-/var/tmp/pgtest}"
P="psql -h $CARPETA -p $PUERTO -U postgres -d lentia_test -At -q"
T=11111111-0000-0000-0000-0000000000f2; A=22222222-0000-0000-0000-0000000000f2; V=33333333-0000-0000-0000-0000000000f2
T2=11111111-0000-0000-0000-0000000000f3; A2=22222222-0000-0000-0000-0000000000f3
G=aaaaaaaa-0000-0000-0000-0000000000f2; R1=bbbbbbbb-0000-0000-0000-0000000000a1; R2=bbbbbbbb-0000-0000-0000-0000000000a2
$P >/dev/null <<SQL
insert into public.tenants(id,nombre_comercial) values ('$T','Óptica A'),('$T2','Óptica B') on conflict do nothing;
insert into auth.users(id,email) values ('$A','a@example.invalid'),('$V','v@example.invalid'),('$A2','b@example.invalid') on conflict do nothing;
insert into public.users(id,tenant_id,nombre,email,rol) values ('$A','$T','Admin','a@example.invalid','admin'),
 ('$V','$T','Vendedora','v@example.invalid','ventas'),('$A2','$T2','Admin B','b@example.invalid','admin') on conflict do nothing;
insert into public.suscripciones(tenant_id,fecha_renovacion) values ('$T',current_date+30),('$T2',current_date+30) on conflict do nothing;
SQL
como() { echo "select set_config('request.jwt.claims','{\"role\":\"authenticated\",\"sub\":\"$1\"}',true); set local role authenticated;"; }
q() { echo "begin; $(como ${2:-$A}) $1; commit;" | $P 2>&1 | grep -v '^{' ; }
falla=0; ok() { if [ "$2" = "$3" ]; then echo "OK   $1"; else echo "FALLO $1 (esperado: $3 · quedó: $2)"; falla=1; fi; }
estado() { q "select (entro_digital-salio_digital)||' '||public.deuda_personal_pendiente() from public.caja_global()"; }
q "insert into public.gastos_globales(id,tenant_id,fecha,descripcion,monto,categoria,caja) values ('$G','$T',current_date-3,'Marcos pagados por Pablo',340000,'compra_inventario','personal')" >/dev/null
q "insert into public.caja_movimientos(id,tenant_id,tipo,caja,fecha,monto,descripcion,gasto_id) values ('$R1','$T','devolucion','digital',current_date,340000,'Reintegro','$G')" >/dev/null
ok "Reintegro registrado: cuenta −340.000 y deuda 0" "$(estado)" "-340000 0"
q "select public.anular_registro_reintegro('$R1','Prueba sin permiso')" $V | grep -q "Solo administración" && r=bloqueado || r=permitido
ok "Una vendedora no puede anular" "$r" "bloqueado"
q "select public.anular_registro_reintegro('$R1','Otra óptica')" $A2 | grep -q "no disponible" && r=bloqueado || r=permitido
ok "Otra óptica no puede anular este reintegro" "$r" "bloqueado"
q "update public.caja_movimientos set anulado_en=now(),anulado_por='$A',motivo_anulacion='directo' where id='$R1'" >/dev/null
ok "No se puede anular editando la tabla directamente" "$(q "select coalesce(anulado_en::text,'vigente') from public.caja_movimientos where id='$R1'")" "vigente"
q "select public.anular_registro_reintegro('$R1','ab')" | grep -q "motivo" && r=exige || r=no
ok "Exige un motivo (mínimo 3 letras)" "$r" "exige"
# Anular y registrar el reintegro correcto al mismo tiempo: nunca deben quedar dos vigentes.
echo "begin; $(como $A) select public.anular_registro_reintegro('$R1','Se registró antes de pagar'); select pg_sleep(1.5); commit;" | $P >/dev/null 2>&1 &
sleep 0.4
q "insert into public.caja_movimientos(id,tenant_id,tipo,caja,fecha,monto,descripcion,gasto_id) values ('$R2','$T','devolucion','efectivo',current_date,340000,'Reintegro correcto','$G')" >/dev/null; wait
ok "Anular y volver a registrar a la vez: queda uno solo vigente" "$(q "select count(*)||' '||sum(monto) from public.caja_movimientos where gasto_id='$G' and anulado_en is null")" "1 340000"
ok "La cuenta vuelve a cuadrar y la deuda queda en 0" "$(estado)" "0 0"
q "select public.anular_registro_reintegro('$R1','Segundo intento')" >/dev/null
ok "Anular dos veces no cambia el motivo original" "$(q "select motivo_anulacion from public.caja_movimientos where id='$R1'")" "Se registró antes de pagar"
q "insert into public.caja_movimientos(id,tenant_id,tipo,caja,fecha,monto,descripcion,gasto_id) values (gen_random_uuid(),'$T','devolucion','digital',current_date,1,'De más','$G')" | grep -q "saldo pendiente" && r=bloqueado || r=permitido
ok "Tras corregir, no se puede devolver de más" "$r" "bloqueado"
exit $falla
