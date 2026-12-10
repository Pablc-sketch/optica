import { calcularReparto, retirosPorPersona, type ReglasReparto, type RetiroReparto } from "./reparto";
import type { resumirChequeo } from "./chequeos";
import { COSTOS, costosDeSede, disponibleDeGasto, esPagoDeCosto, pagadoCosto, pagosConAsignaciones, type AsignacionCosto } from "./pagos-operativo";
import type { SedeChequeo } from "./chequeos";

export type GastoChequeo = {
  id: string; fecha: string; descripcion: string; monto: number; caja: string;
  categoria: string; operativo_id: string | null; chequeo_id: string | null;
  nota: string | null; monto_estimado: boolean;
};
type Devolucion = { gasto_id: string | null; monto: number };
type Resumen = ReturnType<typeof resumirChequeo>;
type GastoEquipos = Pick<GastoChequeo, "id" | "descripcion" | "monto" | "categoria" | "operativo_id" | "chequeo_id">;
type SedeEquipos = Pick<SedeChequeo, "id" | "costo_equipos" | "pagos_saldados_en">;

function gastosEquipoDeChequeo<T extends GastoEquipos>(gastos: T[], chequeoId: string) {
  return gastos.filter(g => g.chequeo_id === chequeoId && !g.operativo_id && esGastoEquipos(g) && !esPagoDeCosto(g.descripcion));
}

function equipoPendiente(sede: SedeEquipos, gastos: GastoEquipos[], asignaciones: AsignacionCosto[]) {
  if (sede.pagos_saldados_en) return 0;
  const pagos = pagosConAsignaciones(gastos.filter(g => g.operativo_id === sede.id), asignaciones, sede.id);
  return Math.max(0, (sede.costo_equipos ?? 0) - pagadoCosto(pagos, "costo_equipos"));
}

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

// El arriendo de equipos puede estar anotado por sede (costo por pagar de
// cada día) y pagarse después con un solo gasto del chequeo. Ese gasto
// primero salda lo pendiente de las sedes; solo el resto es un costo nuevo.
// Así el mismo arriendo nunca se descuenta dos veces.
export function coberturaEquipos(
  sedes: SedeEquipos[],
  gastos: GastoEquipos[], asignaciones: AsignacionCosto[], chequeoId: string,
) {
  const pendienteSedes = sedes.reduce((suma, sede) => suma + equipoPendiente(sede, gastos, asignaciones), 0);
  const gastoEquipos = gastosEquipoDeChequeo(gastos, chequeoId).reduce((suma, g) => suma + disponibleDeGasto(g, asignaciones), 0);
  return { gastoEquipos, cobertura: Math.min(pendienteSedes, gastoEquipos) };
}

export function coberturaEquiposPorSede(
  sedes: (SedeEquipos & { chequeo_id: string | null; fecha: string; estado: string })[],
  gastos: (GastoEquipos & { fecha: string })[], asignaciones: AsignacionCosto[],
) {
  const porSede = new Map<string, number>();
  const porGasto = new Map<string, number>();
  for (const chequeo of new Set(sedes.flatMap(s => s.chequeo_id ? [s.chequeo_id] : []))) {
    const grupo = sedes.filter(s => s.chequeo_id === chequeo && s.estado !== "cancelado")
      .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id.localeCompare(b.id));
    let saldo = coberturaEquipos(grupo, gastos, asignaciones, chequeo).cobertura;
    let porAsignar = saldo;
    for (const sede of grupo) {
      const pago = Math.min(saldo, equipoPendiente(sede, gastos, asignaciones));
      porSede.set(sede.id, pago);
      saldo -= pago;
    }
    for (const gasto of gastosEquipoDeChequeo(gastos, chequeo).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id.localeCompare(b.id))) {
      const pago = Math.min(porAsignar, disponibleDeGasto(gasto, asignaciones));
      porGasto.set(gasto.id, pago);
      porAsignar -= pago;
    }
  }
  return { porSede, porGasto };
}

export function asignarPagoEquipos<T extends { clave: string; total: number; pagado: number }>(costos: T[], monto: number) {
  const equipos = costos.find(c => c.clave === "costo_equipos");
  const usado = equipos ? Math.min(monto, Math.max(0, equipos.total - equipos.pagado)) : 0;
  return {
    costos: costos.map(c => c === equipos ? { ...c, pagado: c.pagado + usado } : c),
    saldo: monto - usado,
  };
}

export function resumirCajaChequeo(
  resumen: Resumen, chequeoId: string, gastos: GastoChequeo[], asignaciones: AsignacionCosto[],
  devoluciones: Devolucion[], retiros: RetiroReparto[], gastosSii: ReadonlySet<string>,
  reglas: ReglasReparto, coberturaEquiposChequeo = 0,
) {
  const sedes = new Set(resumen.filas.map(f => f.sede.id));
  let saldoEquipos = coberturaEquiposChequeo;
  const costosPorSede = resumen.filas.map(f => {
    const pagos = gastos.filter(g => g.operativo_id === f.sede.id);
    // Marcos y otros productos vendidos (lentes de contacto, accesorios) se
    // reponen igual: los dos entran en la reserva de reposición.
    const costos = costosDeSede(f.sede, { totalCristales: f.desglose.totalCristales,
      totalArmazones: f.desglose.totalArmazones + f.desglose.totalOtros }, pagosConAsignaciones(pagos, asignaciones, f.sede.id));
    if (f.sede.pagos_saldados_en) return { sede: f.sede, costos: costos.map(c => ({ ...c, pagado: Math.max(c.total, c.pagado) })) };
    const cubiertos = asignarPagoEquipos(costos, saldoEquipos);
    saldoEquipos = cubiertos.saldo;
    return { sede: f.sede, costos: cubiertos.costos };
  });
  const costos = costosPorSede.flatMap(f => f.costos);
  const montoCostos = (clave: string) => costos.filter(c => c.clave === clave).reduce((total, c) => total + c.total, 0);
  const saldoCosto = (clave: string) => costos.filter(c => c.clave === clave)
    .reduce((total, c) => total + Math.max(0, c.total - c.pagado), 0);
  const fidesPendiente = saldoCosto("fides");
  const reservaMarcosInicial = saldoCosto("marcos");
  let reposicionMarcos = 0;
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
    // Toda compra de stock del chequeo (marcos, inventario) repone primero los
    // marcos vendidos. El resto es stock para próximos chequeos: sale de la
    // caja, pero no se descuenta de los sueldos de este chequeo.
    if (gasto.categoria === "compra_inventario" && !gasto.monto_estimado && !esPagoDeCosto(gasto.descripcion)) reposicionMarcos += libre;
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
  const otrosPendientes = COSTOS.map(({ clave, titulo }) => ({ etiqueta: titulo, valor: saldoCosto(clave) })).filter(c => c.valor > 0);
  const terrenoPendiente = otrosPendientes.reduce((total, c) => total + c.valor, 0);
  const salidas = gastosPagados + reintegrosPagados;
  const retirosNetos = retiros.reduce((total, r) => total + r.monto, 0);
  const comisionTarjeta = resumen.filas.reduce((total, f) => total + f.comisionTarjeta, 0);
  const retirado = retirosPorPersona(retiros);
  const comisionPendiente = Math.max(0, resumen.comisionVentas - retirado.isadora);
  const cajaRegistrada = resumen.cobrado - comisionTarjeta - salidas - retirosNetos;
  const ivaPendienteCaja = Math.max(0, resumen.iva - pagosSiiEnCaja);
  const coberturaMarcos = Math.min(reservaMarcosInicial, reposicionMarcos);
  const marcosPendientes = reservaMarcosInicial - coberturaMarcos;
  const compraStock = reposicionMarcos - coberturaMarcos;
  const saldosAFavor = Math.max(0, resumen.cobrado + resumen.porCobrar - resumen.vendido);
  const liquidoRegistrado = cajaRegistrada - fidesPendiente - marcosPendientes - terrenoPendiente
    - porReembolsar - ivaPendienteCaja - saldosAFavor;
  const saldoTrasPagos = liquidoRegistrado - comisionPendiente + compraStock;
  const reparto = calcularReparto(saldoTrasPagos, resumen.porCobrar, comisionPendiente, retirado, reglas);
  return {
    ...reparto, costosPorSede, reposicionMarcos, coberturaMarcos, compraStock, coberturaEquipos: coberturaEquiposChequeo,
    cristales: montoCostos("fides"), marcos: montoCostos("marcos"), comida: montoCostos("costo_comida") + comidaCompartida,
    fidesPendiente, marcosPendientes, ivaPendienteCaja, terrenoPendiente, otrosPendientes, salidas, gastosPagados, reintegrosPagados, retirosNetos,
    comisionTarjeta, comisionPendiente, porReembolsar, adelantos, pagados, cajaRegistrada, liquidoRegistrado, saldosAFavor, saldoTrasPagos,
  };
}
