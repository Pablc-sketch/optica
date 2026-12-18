import "server-only";
import { cargarMesCaja } from "./datos-caja-simple";
import { cargarSiiPeriodo } from "./datos-caja-chequeo";
import { claseGasto } from "./caja-simple";
import { distribuir, laboratorio, liquidarMes } from "./balance-mensual";
import { etiquetasReparto } from "./etiquetas-reparto";

type DB = Parameters<typeof cargarMesCaja>[0];
type Lente = { folio: number; estado: string; par_cancelado: number | null;
  tipo_lente: string; tratamiento: string; costo_laboratorio: number;
  tipo_lente_2: string; tratamiento_2: string; costo_laboratorio_2: number };

export async function cierreMensual(db: DB, tenant: string, hoy: string, mes: string) {
  const periodo = mes + "-01";
  const [d, sii, reserva] = await Promise.all([
    cargarMesCaja(db, tenant, hoy, mes), cargarSiiPeriodo(db, tenant, periodo, hoy),
    db.from("caja_provisiones").select("impuesto,contador").eq("tenant_id", tenant).eq("periodo", periodo).maybeSingle()
  ]);
  if (!d || !sii || reserva.error) throw new Error("No se pudo leer el cierre mensual");
  const grupos = d.filas.map(({chequeo, datos}) => {
    if (!datos) throw new Error("Faltan datos de una sede");
    const { n, caja, ventas } = datos;
    const prorrata = distribuir(n.gastosCompartidos, n.filas.map(f => f.vendido));
    const sedes = n.filas.map((f, i) => {
      const sede = f.sede;
      const lab = caja.costosPorSede.find(x => x.sede.id === sede.id)?.costos.find(x => x.clave === "fides");
      if (!lab) throw new Error("Falta detalle de laboratorio");
      const cristales = ventas.filter(v => v.operativo_id === sede.id).flatMap(v => (v.venta_items ?? []).flatMap(raw => {
        const item = raw as { ordenes_trabajo?: Lente | Lente[] | null; cristal_slot: number | null; cantidad: number };
        const ot = (Array.isArray(item.ordenes_trabajo) ? item.ordenes_trabajo[0] : item.ordenes_trabajo) as Lente | null;
        const dos = item.cristal_slot === 2;
        if (!ot || ot.estado === "cancelado" || ot.par_cancelado === (dos ? 2 : 1)) return [];
        return [{ folio: ot.folio, tipo: dos ? ot.tipo_lente_2 : ot.tipo_lente,
          tratamiento: dos ? ot.tratamiento_2 : ot.tratamiento,
          costo: Number(dos ? ot.costo_laboratorio_2 : ot.costo_laboratorio) * item.cantidad }];
      }));
      const fides = laboratorio(cristales.reduce((s,c) => s + c.costo, 0), lab.pagado, sede.costo_fides_real ?? null);
      const margen = f.utilidad + f.desglose.totalCristales - fides.costo;
      return { id: sede.id, nombre: sede.nombre, vendido: f.vendido, cobrar: f.porCobrar, cristales, fides,
        margen, resultado: margen - prorrata[i], comision: f.comisionVentas, tarjeta: f.comisionTarjeta,
        marcos: f.desglose.totalArmazones, cantidad: f.marcos };
    });
    const margen = sedes.reduce((s,x) => s+x.margen,0) - n.gastosCompartidos;
    return { chequeo, sedes, margen, n, caja, retiros: datos.retiros, sinAsignar: datos.retirosSinAsignar,
      etiquetas: datos.tenant?.reparto_etiquetas };
  });
  const sedes = grupos.flatMap(g => g.sedes);
  const suma = (fn: (g: typeof grupos[number]) => number) => grupos.reduce((s,g) => s + fn(g), 0);
  const general = d.generales.filter(g => claseGasto(g) === "gasto");
  const generales = general.reduce((s,g) => s + g.monto, 0);
  const contadorPagado = general.filter(g => /\b(contador[a]?|contabilidad|honorarios contables)\b/i.test(g.descripcion)).reduce((s,g) => s + g.monto, 0);
  const impuesto = sii.declarado ? sii.total : reserva.data?.impuesto ?? null;
  const contador = reserva.data?.contador ?? null;
  const retiros = grupos.flatMap(g => g.retiros);
  const activo = grupos.filter(g => g.n.vendido || g.margen || g.retiros.length);
  const regla = activo[0]?.chequeo;
  const ahorroPct = Number(regla?.ahorro_pct ?? 20), parteMadrePct = Number(regla?.reparto_pamela_pct ?? 50);
  const conflicto = activo.some(g => Number(g.chequeo.ahorro_pct) !== ahorroPct ||
    Number(g.chequeo.reparto_pamela_pct ?? 50) !== parteMadrePct || g.chequeo.hasta.slice(0,7) !== mes || g.sinAsignar);
  const comision = suma(g => g.n.comisionVentas);
  const liquidacion = liquidarMes({ margen: suma(g => g.margen), generales, impuesto: Number(impuesto ?? 0),
    contador: Number(contador ?? 0), contadorPagado, comision, ahorroPct, parteMadrePct, retiros });
  const faltaImpuesto = Math.max(0, Number(impuesto ?? 0) - sii.pagado);
  const pesos = sedes.map(x => x.vendido);
  const comun = distribuir(generales + Number(impuesto ?? 0) + liquidacion.contadorPendiente, pesos);
  const vendido = suma(g => g.n.vendido);
  const faltaFides = sedes.reduce((s,x) => s + x.fides.saldo,0);
  const revisar = sedes.reduce((s,x) => s + x.fides.revisar,0);
  const marcos = suma(g => g.caja.marcosPendientes);
  const otros = suma(g => g.caja.porReembolsar + g.caja.terrenoPendiente);
  const exceso = suma(g => g.n.cobrado + g.n.porCobrar - g.n.vendido);
  const comisionPendiente = liquidacion.personas.find(x => x.persona === "isadora")?.falta ?? 0;
  const obligaciones = faltaFides + revisar + marcos + otros + exceso + comisionPendiente + faltaImpuesto + liquidacion.contadorPendiente;
  const socios = liquidacion.personas.filter(x => x.persona !== "isadora").reduce((s,x) => s+x.falta,0);
  const incompleto = conflicto || (vendido > 0 && (impuesto === null || contador === null));
  return { mes, vendido, grupos, sedes: sedes.map((x,i) => ({...x, resultado:x.resultado - comun[i]})),
    cobrar: suma(g => g.n.porCobrar), cobrado: suma(g => g.n.cobrado), comision, generales, liquidacion,
    ahorroPct, parteMadrePct, impuesto, contador, contadorPagado, faltaImpuesto, declarado: sii.declarado,
    nombres: etiquetasReparto(grupos[0]?.etiquetas), faltaFides, revisar, marcos, otros, exceso,
    obligaciones, socios, incompleto, conflicto, comisionPendiente, retiros };
}
