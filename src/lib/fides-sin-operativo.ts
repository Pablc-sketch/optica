import { desglosarCostos, type ItemConCosto } from "./costo-venta";
import { diaEnChile } from "./fechas";
import { PREFIJO_FIDES, type PagoCosto } from "./pagos-operativo";

// Lo que se le debe a Fides por órdenes de ventas sin operativo (cortesías,
// ventas en la óptica). Antes Caja solo sumaba los cristales de ventas con
// operativo, así que estas órdenes nunca aparecían como deuda.
//
// Cada orden se paga por separado con un gasto "Fides · OT <folio>" sin
// operativo. Las órdenes ya entregadas cuya venta es de hasta el último pago
// a Fides registrado antes de este cambio (4-dic-2026) se dan por pagadas:
// entraron en pagos a Fides que no se anotaron por orden.
export const CORTE_SIN_OPERATIVO = "2026-12-04";
export const descripcionPagoFidesOT = (folio: number) => `${PREFIJO_FIDES}OT ${folio}`;

type FilaOT = { id: string; folio: number; estado: string; costo_laboratorio: number | null; costo_laboratorio_2: number | null };
export type VentaSinOperativo = {
  fecha: string;
  venta_items: (Omit<ItemConCosto, "ordenes_trabajo"> & { ordenes_trabajo: FilaOT | FilaOT[] | null })[] | null;
};
export type OTFidesPendiente = { otId: string; folio: number; estado: string; fecha: string; costo: number; pagado: number; pendiente: number };

const uno = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

export function fidesSinOperativo(ventas: VentaSinOperativo[], pagos: PagoCosto[]) {
  const porOT = new Map<string, { fila: FilaOT; fecha: string; items: ItemConCosto[] }>();
  for (const venta of ventas) {
    const fecha = diaEnChile(venta.fecha);
    for (const item of venta.venta_items ?? []) {
      const fila = uno(item.ordenes_trabajo);
      if (!fila) continue;
      const actual = porOT.get(fila.id) ?? { fila, fecha, items: [] };
      actual.items.push(item);
      porOT.set(fila.id, actual);
    }
  }
  const ots: OTFidesPendiente[] = [];
  for (const [otId, { fila, fecha, items }] of porOT) {
    if (fila.estado === "cancelado") continue;
    const costo = desglosarCostos(items).totalCristales;
    if (costo <= 0) continue;
    if (fila.estado === "entregado" && fecha <= CORTE_SIN_OPERATIVO) continue;
    const pagado = pagos.filter(p => p.descripcion === descripcionPagoFidesOT(fila.folio)).reduce((s, p) => s + p.monto, 0);
    const pendiente = Math.max(0, costo - pagado);
    if (pendiente > 0) ots.push({ otId, folio: fila.folio, estado: fila.estado, fecha, costo, pagado, pendiente });
  }
  ots.sort((a, b) => a.folio - b.folio);
  return { ots, total: ots.reduce((s, o) => s + o.pendiente, 0) };
}
