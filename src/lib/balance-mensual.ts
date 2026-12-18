import { calcularSueldos } from "./sueldos";

export function laboratorio(estimado: number, pagado: number, factura: number | null) {
  const costo = factura ?? (pagado || estimado);
  return {
    costo, pagado, saldo: Math.max(0, costo - pagado),
    revisar: factura === null && pagado > 0 ? Math.max(0, estimado - pagado) : 0,
    exceso: factura !== null ? Math.max(0, pagado - factura) : 0,
    origen: factura !== null ? "Factura" : pagado ? "Pago sin factura conciliada" : "Estimación OT",
  };
}

export function liquidarMes(e: {
  margen: number; generales: number; impuesto: number; contador: number; contadorPagado: number;
  comision: number; ahorroPct: number; parteMadrePct: number;
  retiros: { persona: string; monto: number }[];
}) {
  // El margen ya descuenta la comisión y los gastos del chequeo. Si se
  // pagó al contador ese gasto ya se descontó en generales o en el margen.
  const contadorPendiente = Math.max(0, e.contador - e.contadorPagado);
  const utilidad = e.margen - e.generales - e.impuesto - contadorPendiente;
  const s = calcularSueldos(0, utilidad, { comisionVendedoraBase: "venta_total", comisionVendedoraPct: 0,
    ahorroPct: e.ahorroPct, parteMadrePct: e.parteMadrePct });
  const fila = <P extends "madre" | "pablo" | "isadora" | "ahorro">(persona: P, total: number) => {
    const retirado = e.retiros.filter(r => r.persona === persona).reduce((a, r) => a + r.monto, 0);
    return { persona, total, retirado, falta: Math.max(0, total - retirado), exceso: Math.max(0, retirado - total) };
  };
  const personas = [fila("pablo", s.partePablo), fila("madre", s.parteMadre), fila("isadora", e.comision)]
    .filter(x => x.persona !== "isadora" || x.total || x.retirado);
  return { utilidad, contadorPendiente, personas, ahorro: fila("ahorro", s.ahorro) };
}

export function disponibilidad(caja: number | null, obligaciones: number, ahorro: number, socios: number, verificada: boolean) {
  if (caja === null) return { brecha: null, cubierto: null, retirar: 0 };
  const neto = caja - obligaciones;
  return { brecha: Math.max(0, -neto), cubierto: Math.min(ahorro, Math.max(0, neto)),
    retirar: verificada ? Math.min(Math.max(0, neto - ahorro), socios) : 0 };
}

// Redondeo acumulativo para que no se pierdan pesos al prorratear.
export function distribuir(monto: number, pesos: number[]) {
  const total = pesos.reduce((a, v) => a + v, 0);
  let base = 0, usado = 0;
  return pesos.map(v => {
    base += v;
    const hasta = total ? Math.round(monto * base / total) : 0;
    const parte = hasta - usado;
    usado = hasta;
    return parte;
  });
}
