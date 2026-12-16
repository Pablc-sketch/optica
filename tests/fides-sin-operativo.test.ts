import { describe, expect, it } from "vitest";
import { CORTE_SIN_OPERATIVO, descripcionPagoFidesOT, fidesSinOperativo } from "@/lib/fides-sin-operativo";

const ot = (id: string, folio: number, estado: string, costo: number, costo2: number | null = null) =>
  ({ id, folio, estado, costo_laboratorio: costo, costo_laboratorio_2: costo2 });
const venta = (fecha: string, ...items: { ordenes_trabajo: ReturnType<typeof ot> | null; cristal_slot?: number }[]) =>
  ({ fecha, venta_items: items.map(i => ({ cantidad: 1, ...i })) });

describe("fidesSinOperativo", () => {
  it("suma los cristales de órdenes sin operativo que no se han pagado", () => {
    const r = fidesSinOperativo([
      venta("2026-11-26T21:35:00Z", { ordenes_trabajo: ot("a", 159, "laboratorio", 7616) }),
      venta("2026-12-04T19:05:00Z", { ordenes_trabajo: ot("b", 188, "listo", 3975) }),
    ], []);
    expect(r.total).toBe(11591);
    expect(r.ots.map(o => o.folio)).toEqual([159, 188]);
  });

  it("cuenta los dos cristales de una orden con lejos y cerca", () => {
    const o = ot("a", 200, "recepcion", 3000, 4000);
    const r = fidesSinOperativo([venta("2026-12-10T12:00:00Z", { ordenes_trabajo: o, cristal_slot: 1 }, { ordenes_trabajo: o, cristal_slot: 2 })], []);
    expect(r.total).toBe(7000);
    expect(r.ots).toHaveLength(1);
  });

  it("da por pagadas las entregadas hasta el corte y omite canceladas y sin costo", () => {
    const r = fidesSinOperativo([
      venta(`${CORTE_SIN_OPERATIVO}T12:00:00Z`, { ordenes_trabajo: ot("a", 158, "entregado", 3975) }),
      venta("2026-12-10T12:00:00Z", { ordenes_trabajo: ot("b", 201, "entregado", 5000) }),
      venta("2026-12-10T12:00:00Z", { ordenes_trabajo: ot("c", 202, "cancelado", 5000) }),
      venta("2026-12-10T12:00:00Z", { ordenes_trabajo: ot("d", 203, "recepcion", 0) }, { ordenes_trabajo: null }),
    ], []);
    expect(r.ots.map(o => o.folio)).toEqual([201]);
  });

  it("descuenta los pagos anotados para esa orden", () => {
    const ventas = [venta("2026-12-10T12:00:00Z", { ordenes_trabajo: ot("a", 159, "laboratorio", 7616) })];
    expect(fidesSinOperativo(ventas, [{ descripcion: descripcionPagoFidesOT(159), monto: 7616 }]).total).toBe(0);
    const parcial = fidesSinOperativo(ventas, [{ descripcion: descripcionPagoFidesOT(159), monto: 2000 }, { descripcion: "Fides · Otra sede", monto: 9000 }]);
    expect(parcial.ots[0]).toMatchObject({ pagado: 2000, pendiente: 5616 });
  });
});
