#!/usr/bin/env bash
# Reintegro de un gasto personal (caso: $340.000 que Pablo adelantó en marcos),
# con datos ficticios en el Postgres local de pruebas. Requiere la base ya
# rehecha con tests/db/rehacer.sh. Comprueba: no cambia la caja al registrar el
# gasto personal; el reintegro baja la caja elegida; dos reintegros simultáneos
# no superan la deuda; repetir el mismo id no duplica; no se puede devolver de
# más ni borrar o cambiar el gasto ya devuelto.
set -euo pipefail
PUERTO="${1:-54329}"; CARPETA="${2:-/var/tmp/pgtest}"
P="psql -h $CARPETA -p $PUERTO -U postgres -d lentia_test -At -q"
T=11111111-0000-0000-0000-0000000000f1; A=22222222-0000-0000-0000-0000000000f1; G=aaaaaaaa-0000-0000-0000-0000000000f1
como="select set_config('request.jwt.claims','{\"role\":\"authenticated\",\"sub\":\"$A\"}',true); set local role authenticated;"
$P <<SQL >/dev/null
insert into public.tenants(id,nombre_comercial) values ('$T','Óptica Reintegro') on conflict do nothing;
insert into auth.users(id,email) values ('$A','reintegro@example.invalid') on conflict do nothing;
insert into public.users(id,tenant_id,nombre,email,rol) values ('$A','$T','Admin','reintegro@example.invalid','admin') on conflict do nothing;
insert into public.suscripciones(tenant_id,fecha_renovacion) values ('$T',current_date+30) on conflict do nothing;
delete from public.caja_movimientos where tenant_id='$T'; delete from public.gastos_globales where tenant_id='$T';
SQL
q() { echo "begin; $como $1; commit;" | $P 2>&1 | grep -v "^{" || true; }
caja() { q "select (entro_efectivo-salio_efectivo)||' '||(entro_digital-salio_digital)||' '||public.deuda_personal_pendiente() from public.caja_global()"; }
falla=0; ok() { if [ "$2" = "$3" ]; then echo "OK   $1"; else echo "FALLO $1 (esperado $3, quedó $2)"; falla=1; fi; }
q "insert into public.gastos_globales(id,tenant_id,fecha,descripcion,monto,categoria,caja) values ('$G','$T',current_date-3,'Gasto de Pablo para la óptica',340000,'compra_inventario','personal')" >/dev/null
ok "El gasto personal no mueve la caja de la óptica y queda como deuda" "$(caja)" "0 0 340000"
dev() { echo "begin; $como insert into public.caja_movimientos(id,tenant_id,tipo,caja,fecha,monto,descripcion,gasto_id) values ('$1','$T','devolucion','$2',current_date,$3,'Reintegro a Pablo','$G'); select pg_sleep($4); commit;"; }
dev bbbbbbbb-0000-0000-0000-0000000000f1 digital 200000 2 | $P >/dev/null 2>&1 &
sleep 0.5; dev bbbbbbbb-0000-0000-0000-0000000000f2 efectivo 200000 0 | $P >/dev/null 2>&1 || true; wait
ok "Dos reintegros simultáneos de \$200.000: entra uno" "$(caja)" "0 -200000 140000"
dev bbbbbbbb-0000-0000-0000-0000000000f1 digital 200000 0 | $P >/dev/null 2>&1 || true
ok "Repetir el mismo reintegro no lo duplica" "$(caja)" "0 -200000 140000"
dev bbbbbbbb-0000-0000-0000-0000000000f3 efectivo 140001 0 | $P >/dev/null 2>&1 || true
ok "No se puede devolver más de lo que se debe" "$(caja)" "0 -200000 140000"
dev bbbbbbbb-0000-0000-0000-0000000000f4 efectivo 140000 0 | $P >/dev/null 2>&1
ok "El saldo restante sale del efectivo y la deuda queda en \$0" "$(caja)" "-140000 -200000 0"
q "delete from public.gastos_globales where id='$G'" >/dev/null 2>&1 || true
q "update public.gastos_globales set monto=300000 where id='$G'" >/dev/null 2>&1 || true
ok "El gasto ya devuelto no se puede borrar ni cambiar" "$(q "select monto from public.gastos_globales where id='$G'")" "340000"
exit $falla
