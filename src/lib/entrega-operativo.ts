import { esVentaDeConsulta } from "@/lib/consulta";
import { paresOT, type EstadoOTEntrega } from "@/lib/entregas";

// Entrega de un operativo: todas las personas que compraron lentes en esa
// sede, con lo que deben y si su lente está listo. Lo que deben sale de la
// venta (total menos los abonos registrados), nunca de un campo guardado,
// para que el número sea el mismo que en la caja.

type Relacion<T> = T | T[] | null | undefined;

export type OrdenEntrega = EstadoOTEntrega & { id: string; folio: number };

export type VentaEntrega = {
  id: string;
  total: number;
  anulada: boolean;
  pacientes: Relacion<{ nombre: string | null; telefono: string | null }>;
  pagos_abonos: { monto: number; fecha?: string | null }[] | null;
  venta_items: { descripcion?: string | null; ot_id: string | null; ordenes_trabajo: Relacion<OrdenEntrega> }[] | null;
  devoluciones?: number;
};

export type PersonaEntrega = {
  ventaId: string;
  nombre: string;
  telefono: string | null;
  total: number;
  pagado: number;
  saldo: number;
  saldoAFavor: number;
  listos: number;
  enProceso: number;
  entregados: number;
  ordenes: { id: string; folio: number; pares: number; estado: string }[];
  paraEntregar: { id: string; folio: number }[];
};

export type AnuladaConPago = { ventaId: string; nombre: string; pagado: number; devuelto: number };

export type ResumenEntrega = {
  personas: PersonaEntrega[];
  anuladasConPago: AnuladaConPago[];
  totales: {
    personas: number;
    pares: number;
    paresListos: number;
    paresEntregados: number;
    paresEnProceso: number;
    porCobrar: number;
    deudores: number;
    vendido: number;
    pagado: number;
  };
};

const ETIQUETA: Record<string, string> = {
  recepcion: "Recepción",
  laboratorio: "Laboratorio",
  montaje: "Montaje",
  listo: "Listo",
  entregado: "Entregado",
};

function uno<T>(relacion: Relacion<T>): T | null {
  return Array.isArray(relacion) ? (relacion[0] ?? null) : (relacion ?? null);
}

function sumaPagos(venta: VentaEntrega) {
  return (venta.pagos_abonos ?? []).reduce((total, pago) => total + Number(pago.monto), 0);
}

export function armarEntrega(ventas: VentaEntrega[]): ResumenEntrega {
  const personas: PersonaEntrega[] = [];
  const anuladasConPago: AnuladaConPago[] = [];

  for (const venta of ventas) {
    const persona = uno(venta.pacientes);
    const nombre = persona?.nombre?.trim() || "Sin paciente";
    const pagado = sumaPagos(venta);
    if (venta.anulada) {
      const devuelto = Number(venta.devoluciones ?? 0);
      if (pagado - devuelto > 0) anuladasConPago.push({ ventaId: venta.id, nombre, pagado, devuelto });
      continue;
    }
    // Una venta de solo consultas no lleva lentes que entregar.
    if (esVentaDeConsulta(venta.venta_items)) continue;

    const ordenes = new Map<string, OrdenEntrega>();
    for (const item of venta.venta_items ?? []) {
      const ot = uno(item.ordenes_trabajo);
      if (ot && ot.estado !== "cancelado") ordenes.set(ot.id, ot);
    }
    const lista = [...ordenes.values()].sort((a, b) => a.folio - b.folio);
    const pares = (filtro: (ot: OrdenEntrega) => boolean) =>
      lista.filter(filtro).reduce((total, ot) => total + paresOT(ot), 0);
    const total = Number(venta.total);
    personas.push({
      ventaId: venta.id,
      nombre,
      telefono: persona?.telefono ?? null,
      total,
      pagado,
      saldo: Math.max(0, total - pagado),
      saldoAFavor: Math.max(0, pagado - total),
      listos: pares(ot => ot.estado === "listo"),
      enProceso: pares(ot => ot.estado !== "listo" && ot.estado !== "entregado"),
      entregados: pares(ot => ot.estado === "entregado"),
      ordenes: lista.map(ot => ({ id: ot.id, folio: ot.folio, pares: paresOT(ot), estado: ETIQUETA[ot.estado] ?? ot.estado })),
      paraEntregar: lista.filter(ot => ot.estado === "listo").map(ot => ({ id: ot.id, folio: ot.folio })),
    });
  }

  // Orden fijo por nombre: al entregar o cobrar, nadie cambia de lugar, así
  // un segundo toque no cae en otra persona.
  personas.sort((a, b) => a.nombre.localeCompare(b.nombre, "es") || a.ventaId.localeCompare(b.ventaId));
  anuladasConPago.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

  const totales = personas.reduce((t, p) => ({
    personas: t.personas + 1,
    pares: t.pares + p.listos + p.enProceso + p.entregados,
    paresListos: t.paresListos + p.listos,
    paresEntregados: t.paresEntregados + p.entregados,
    paresEnProceso: t.paresEnProceso + p.enProceso,
    porCobrar: t.porCobrar + p.saldo,
    deudores: t.deudores + (p.saldo > 0 ? 1 : 0),
    vendido: t.vendido + p.total,
    pagado: t.pagado + p.pagado,
  }), { personas: 0, pares: 0, paresListos: 0, paresEntregados: 0, paresEnProceso: 0, porCobrar: 0, deudores: 0, vendido: 0, pagado: 0 });

  return { personas, anuladasConPago, totales };
}

// Lo cobrado hoy en esta entrega: abonos de estas ventas con fecha de hoy.
export function cobradoEnDia(ventas: VentaEntrega[], dia: string, diaDe: (instante: string) => string) {
  return ventas.filter(v => !v.anulada).flatMap(v => v.pagos_abonos ?? [])
    .filter(p => p.fecha && diaDe(p.fecha) === dia)
    .reduce((total, p) => total + Number(p.monto), 0);
}
