import "server-only";
import { createClient } from "./supabase/server";
import { leerTodas } from "./leer-todas";
import { numerosDeOperativo } from "./cierre-operativo";
import { contarLentesYMarcos, type SedeChequeo, type VentaChequeo } from "./chequeos";
import { costosDeSede, pagosConAsignaciones, saldoCostos } from "./pagos-operativo";
import { aplicarCoberturasPorChequeo } from "./caja-chequeo";
import { hoyEnChile } from "./fechas";
import { resumirPorPagar, type OperativoPorPagar } from "./por-pagar";

// Incluye históricos y adelantos; los gastos no se presumen pagados por fecha.
export async function cargarPendientes(supabase: Awaited<ReturnType<typeof createClient>>) {
  const hoy = hoyEnChile();
  const [ops, ventas, retiros, gastos, tenant, asignaciones, mesesSii, pagosSii] = await Promise.all([
    leerTodas((a, b) => supabase.from("operativos").select("*").order("id").range(a, b)),
    leerTodas((a, b) => supabase.from("ventas").select(`id, operativo_id, total, pagos_abonos (monto, medio_pago),
      venta_items (producto_id, cantidad, precio_unitario, descuento, descripcion, cristal_slot,
        ordenes_trabajo:ot_id (costo_laboratorio, costo_laboratorio_2, tipo_lente, tratamiento, tipo_lente_2, tratamiento_2, marco_propio, marco_propio_2, armazon_producto_id, armazon_producto_id_2, marco_1:armazon_producto_id(costo), marco_2:armazon_producto_id_2(costo)),
        productos:producto_id (costo, categoria))`).eq("anulada", false).not("operativo_id", "is", null).order("id").range(a, b)),
    leerTodas((a, b) => supabase.from("retiros_sueldo").select("id, operativo_id, chequeo_id, monto").order("id").range(a, b)),
    leerTodas((a, b) => supabase.from("gastos_globales").select("id,operativo_id,chequeo_id,fecha,descripcion,monto,categoria,caja,nota,monto_estimado").lte("fecha", hoy).order("id").range(a, b)),
    supabase.from("tenants").select("comision_debito_pct, comision_credito_pct").single(),

    leerTodas((a,b) => supabase.from("gastos_asignaciones").select("id,gasto_id,operativo_id,clave,monto,anulado_en").order("id").range(a,b)),
    leerTodas((a,b) => supabase.from("impuestos_mensuales").select("periodo,total_declarado").order("periodo").range(a,b)),
    leerTodas((a,b) => supabase.from("impuestos_pagos").select("id,periodo,gastos_globales:gasto_id(monto)").is("anulado_en",null).order("id").range(a,b)),
  ]);
  const error = ops.error ?? ventas.error ?? retiros.error ?? gastos.error ?? tenant.error ?? asignaciones.error ?? mesesSii.error ?? pagosSii.error;
  const registrados = gastos.data ?? [];
  const vinculos = asignaciones.data ?? [];
  const porSede = (error ? [] : (ops.data ?? []) as SedeChequeo[])
    .filter(o => !o.pagos_saldados_en && o.estado !== "cancelado")
    .map(sede => {
      const ventasSede = (ventas.data ?? []).filter(v => v.operativo_id === sede.id) as unknown as VentaChequeo[];
      const conteo = ventasSede.map(v => contarLentesYMarcos(v.venta_items ?? [], sede.costo_marco_unitario ?? undefined));
      const n = numerosDeOperativo(sede, ventasSede,
        Number(tenant.data?.comision_debito_pct ?? 0), Number(tenant.data?.comision_credito_pct ?? 0),
        conteo.reduce((s, c) => s + c.marcos, 0), conteo.reduce((s, c) => s + c.costoMarcos, 0));
      const pagos = pagosConAsignaciones(registrados.filter(g => g.operativo_id === sede.id), vinculos, sede.id);
      const costos = costosDeSede(sede, { totalCristales: n.desglose.totalCristales,
        totalArmazones: n.desglose.totalArmazones + (sede.chequeo_id ? n.desglose.totalOtros : 0) }, pagos);
      return { sede, costos };
    });
  aplicarCoberturasPorChequeo(porSede, registrados, vinculos);
  const lista: OperativoPorPagar[] = porSede.map(({ sede, costos }) => {
    const [fides, marcos, ...terreno] = costos;
    return { operativoId: sede.id, nombre: sede.nombre, fecha: sede.fecha,
      sueldos: { isadora: 0, madre: 0, pablo: 0 },
      fides: fides.total, marcos: marcos.total, gastos: saldoCostos(terreno), ahorro: 0,
      pagado: { isadora: 0, madre: 0, pablo: 0, ahorro: 0, gastos: 0, fides: fides.pagado, marcos: marcos.pagado } };
  });
  const impuestosPendientes = (mesesSii.data ?? []).reduce((s,m) => {
    if(m.total_declarado === null) return s;
    const pagado=(pagosSii.data ?? []).filter(p=>p.periodo===m.periodo).reduce((v,p)=>{
      const g=Array.isArray(p.gastos_globales)?p.gastos_globales[0]:p.gastos_globales;
      return v+(g?.monto??0);
    },0);
    return s+Math.max(0,m.total_declarado-pagado);
  },0);
  return { impuestosPendientes, resumen: resumirPorPagar(lista), detalle: lista, error,
    sinAsignar: (retiros.data ?? []).some((r) => !r.operativo_id && !r.chequeo_id && r.monto !== 0) };
}
