import { calcularReparto, retirosPorPersona, type ReglasReparto, type RetiroReparto } from "./reparto";
import type { resumirChequeo } from "./chequeos";
import { COSTOS, costosDeSede, disponibleDeGasto, pagadoCosto, pagosConAsignaciones, type AsignacionCosto } from "./pagos-operativo";
import type { SedeChequeo } from "./chequeos";

export type GastoChequeo = {
  id: string; fecha: string; descripcion: string; monto: number; caja: string;
  categoria: string; operativo_id: string | null; chequeo_id: string | null;
  nota: string | null; monto_estimado: boolean;
};
type Devolucion = { gasto_id: string | null; monto: number };
type Resumen = ReturnType<typeof resumirChequeo>;

export function gastoDeResultado(gasto: GastoChequeo, asignaciones: AsignacionCosto[]) {
  return gasto.categoria === "compra_inventario" ? 0 : disponibleDeGasto(gasto, asignaciones);
}

// Arriendo de equipos: lo registrado con esa opción ("Arriendo de equipos ·
// …") o un arriendo cuya descripción nombre los equipos. Una comida "del
// equipo" no es arriendo de equipos.
export function esGastoEquipos(gasto: { descripcion: string; categoria: string }) {
  return /^arriendo de equipos?\b/i.test(gasto.descripcion.trim())
    || (gasto.categoria === "arriendo" && /\bequipos?\b/i.test(gasto.descripcion));
}

function pagosEquiposDelChequeo(gastos: GastoChequeo[], asignaciones: AsignacionCosto[], chequeoId: string) {
  return gastos.filter(g => g.chequeo_id === chequeoId && !g.operativo_id && esGastoEquipos(g))
    .map(g => ({ id: g.id, fecha: g.fecha, monto: disponibleDeGasto(g, asignaciones) }))
    .filter(g => g.monto > 0);
}

// El arriendo de equipos puede estar anotado por sede (costo por pagar de
// cada día) y pagarse después con un solo gasto del chequeo. Ese gasto
// primero salda lo pendiente de las sedes; solo el resto es un costo nuevo.
// Así el mismo arriendo nunca se descuenta dos veces.
export function coberturaEquipos(
  sedes: SedeChequeo[], gastos: GastoChequeo[], asignaciones: AsignacionCosto[], chequeoId: string,
) {
  const pendienteSedes = sedes.reduce((suma, sede) => {
    if (sede.pagos_saldados_en) return suma;
    const pagos = pagosConAsignaciones(gastos.filter(g => g.operativo_id === sede.id), asignaciones, sede.id);
    return suma + Math.max(0, (sede.costo_equipos ?? 0) - pagadoCosto(pagos, "costo_equipos"));
  }, 0);
  const gastoEquipos = pagosEquiposDelChequeo(gastos, asignaciones, chequeoId).reduce((suma, g) => suma + g.monto, 0);
  return { gastoEquipos, cobertura: Math.min(pendienteSedes, gastoEquipos) };
}

type CostosSede = ReturnType<typeof costosDeSede>;

function aplicarCoberturaCostos(filas: { costos: CostosSede }[], clave: "marcos" | "costo_equipos", monto: number) {
  let resto = monto;
  for (const fila of filas) {
    const costo = fila.costos.find(c => c.clave === clave);
    if (!costo || resto <= 0) continue;
    const aplicado = Math.min(resto, Math.max(0, costo.total - costo.pagado));
    costo.pagado += aplicado;
    resto -= aplicado;
  }
}

function reposicionDelChequeo(gastos: GastoChequeo[], asignaciones: AsignacionCosto[], chequeoId: string, sedes: Set<string>) {
  return gastos.filter(g => g.categoria === "compra_inventario" && !g.monto_estimado
    && (g.chequeo_id === chequeoId || (g.operativo_id !== null && sedes.has(g.operativo_id))))
    .reduce((suma, g) => suma + disponibleDeGasto(g, asignaciones), 0);
}

export function aplicarCoberturasPorChequeo(
  filas: { sede: SedeChequeo; costos: CostosSede }[], gastos: GastoChequeo[], asignaciones: AsignacionCosto[],
) {
  const grupos = new Map<string, typeof filas>();
  const equiposCubiertosPorGasto = new Map<string, number>();
  for (const fila of filas) {
    const grupo = fila.sede.chequeo_id;
    if (!grupo || fila.sede.estado === "cancelado") continue;
    const previas = grupos.get(grupo) ?? [];
    previas.push(fila);
    grupos.set(grupo, previas);
  }
  for (const [chequeo, sedes] of grupos) {
    const ordenadas = sedes.toSorted((a, b) => a.sede.fecha.localeCompare(b.sede.fecha) || a.sede.id.localeCompare(b.sede.id));
    const integrantes = ordenadas.map(f => f.sede);
    const reemplazos = reposicionDelChequeo(gastos, asignaciones, chequeo, new Set(integrantes.map(s => s.id)));
    aplicarCoberturaCostos(ordenadas, "marcos", reemplazos);
    const { cobertura } = coberturaEquipos(integrantes, gastos, asignaciones, chequeo);
    aplicarCoberturaCostos(ordenadas, "costo_equipos", cobertura);
    let porAsignar = cobertura;
    const pagos = pagosEquiposDelChequeo(gastos, asignaciones, chequeo)
      .toSorted((a, b) => a.fecha.localeCompare(b.fecha) || a.id.localeCompare(b.id));
    for (const pago of pagos) {
      const cubierto = Math.min(pago.monto, porAsignar);
      equiposCubiertosPorGasto.set(pago.id, cubierto);
      porAsignar -= cubierto;
    }
  }
  return equiposCubiertosPorGasto;
}

export function resumirCajaChequeo(
  resumen: Resumen, chequeoId: string, gastos: GastoChequeo[], asignaciones: AsignacionCosto[],
  devoluciones: Devolucion[], retiros: RetiroReparto[], gastosSii: ReadonlySet<string>,
  reglas: ReglasReparto, coberturaEquiposChequeo = 0,
) {
  const sedes = new Set(resumen.filas.map(f => f.sede.id));
  const costosPorSede = resumen.filas.map(f => {
    const pagos = gastos.filter(g => g.operativo_id === f.sede.id);
    // Marcos y otros productos vendidos (lentes de contacto, accesorios) se
    // reponen igual: los dos entran en la reserva de reposición.
    const costos = costosDeSede(f.sede, { totalCristales: f.desglose.totalCristales,
      totalArmazones: f.desglose.totalArmazones + f.desglose.totalOtros }, pagosConAsignaciones(pagos, asignaciones, f.sede.id));
    return { sede: f.sede, costos: f.sede.pagos_saldados_en ? costos.map(c => ({ ...c, pagado: Math.max(c.total, c.pagado) })) : costos };
  });
  const costos = costosPorSede.flatMap(f => f.costos);
  const montoCostos = (clave: string) => costos.filter(c => c.clave === clave).reduce((total, c) => total + c.total, 0);
  const saldoCosto = (clave: string) => costos.filter(c => c.clave === clave)
    .reduce((total, c) => total + Math.max(0, c.total - c.pagado), 0);
  const fidesPendiente = saldoCosto("fides");
  const reservaMarcosInicial = saldoCosto("marcos");
  const reposicionMarcos = reposicionDelChequeo(gastos, asignaciones, chequeoId, sedes);
  const coberturaMarcos = Math.min(reservaMarcosInicial, reposicionMarcos);
  aplicarCoberturaCostos(costosPorSede, "marcos", coberturaMarcos);
  aplicarCoberturaCostos(costosPorSede, "costo_equipos", coberturaEquiposChequeo);
  let gastosPagados = 0;
  let reintegrosPagados = 0;
  let porReembolsar = 0;
  let comidaCompartida = 0;
  let pagosSiiEnCaja = 0;
  const adelantos = [];
  const pagados = [];
  for (const gasto of gastos) {
    const propia = gasto.chequeo_id === chequeoId || (gasto.operativo_id !== null && sedes.has(gasto.operativo_id));
    const repartos = asignaciones.filter(a => a.gasto_id === gasto.id && !a.anulado_en);
    const asignado = repartos.filter(a => sedes.has(a.operativo_id)).reduce((total, a) => total + a.monto, 0);
    const asignadoTotal = repartos.reduce((total, a) => total + a.monto, 0);
    const libre = propia ? Math.max(0, gasto.monto - asignadoTotal) : 0;
    const importe = asignado + libre;
    if (importe <= 0) continue;
    if (gasto.chequeo_id === chequeoId && /^Comida · /i.test(gasto.descripcion)) comidaCompartida += libre;
    if (gasto.caja === "personal") {
      const devuelto = devoluciones.filter(d => d.gasto_id === gasto.id).reduce((total, d) => total + d.monto, 0);
      const reintegro = Math.min(importe, Math.round(devuelto * importe / gasto.monto));
      const saldo = importe - reintegro;
      reintegrosPagados += reintegro;
      if (gastosSii.has(gasto.id)) pagosSiiEnCaja += reintegro;
      porReembolsar += saldo;
      if (saldo > 0) adelantos.push({ gasto, saldo, saldoReal: Math.max(0, gasto.monto - devuelto) });
    } else {
      gastosPagados += importe;
      if (gastosSii.has(gasto.id)) pagosSiiEnCaja += importe;
      pagados.push({ gasto, importe });
    }
  }
  const otrosPendientes = COSTOS.map(({ clave, titulo }) => ({ etiqueta: titulo, valor: saldoCosto(clave) }))
    .filter(c => c.valor > 0);
  const terrenoPendiente = otrosPendientes.reduce((total, c) => total + c.valor, 0);
  const salidas = gastosPagados + reintegrosPagados;
  const retirosNetos = retiros.reduce((total, r) => total + r.monto, 0);
  const comisionTarjeta = resumen.filas.reduce((total, f) => total + f.comisionTarjeta, 0);
  const retirado = retirosPorPersona(retiros);
  const comisionPendiente = Math.max(0, resumen.comisionVentas - retirado.isadora);
  const cajaRegistrada = resumen.cobrado - comisionTarjeta - salidas - retirosNetos;
  const ivaPendienteCaja = Math.max(0, resumen.iva - pagosSiiEnCaja);
  const marcosPendientes = saldoCosto("marcos");
  const compraStock = reposicionMarcos - coberturaMarcos;
  const saldoTrasPagos = cajaRegistrada - fidesPendiente - marcosPendientes - terrenoPendiente
    - porReembolsar - comisionPendiente - ivaPendienteCaja + compraStock;
  const reparto = calcularReparto(saldoTrasPagos, resumen.porCobrar, comisionPendiente, retirado, reglas);
  return {
    ...reparto, costosPorSede, reposicionMarcos, coberturaMarcos, compraStock, coberturaEquipos: coberturaEquiposChequeo,
    cristales: montoCostos("fides"), marcos: montoCostos("marcos"), comida: montoCostos("costo_comida") + comidaCompartida,
    fidesPendiente, marcosPendientes, ivaPendienteCaja, terrenoPendiente, otrosPendientes, salidas, gastosPagados, reintegrosPagados, retirosNetos,
    comisionTarjeta, comisionPendiente, porReembolsar, adelantos, pagados, cajaRegistrada, saldoTrasPagos,
  };
}
