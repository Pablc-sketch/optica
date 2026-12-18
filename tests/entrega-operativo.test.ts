import { describe, expect, it } from "vitest";
import { armarEntrega, cobradoEnDia, type VentaEntrega } from "../src/lib/entrega-operativo";

let n = 0;
const ot = (folio: number, estado = "listo", extra: Partial<{ tipo_lente: string | null; tipo_lente_2: string | null; par_cancelado: number | null }> = {}) =>
  ({ id: `ot-${folio}`, folio, estado, tipo_lente: "Monofocal", tipo_lente_2: null, par_cancelado: null, ...extra });
const venta = (nombre: string, total: number, abonos: number[], ots: ReturnType<typeof ot>[], extra: Partial<VentaEntrega> = {}): VentaEntrega => ({
  id: `v-${++n}`, total, anulada: false,
  pacientes: { nombre, telefono: null },
  pagos_abonos: abonos.map(monto => ({ monto, fecha: "2026-11-27T15:00:00-03:00" })),
  venta_items: [
    ...ots.map(o => ({ descripcion: "Cristales", ot_id: o.id, ordenes_trabajo: o })),
    ...ots.map(o => ({ descripcion: "Marco", ot_id: o.id, ordenes_trabajo: [o] })),
  ],
  ...extra,
});

// Un operativo de ejemplo con los mismos montos que uno real (nombres ficticios).
const club = (): VentaEntrega[] => [
  venta("Paciente J", 38000, [19000], [ot(171)]),
  venta("Paciente A", 70000, [35000], [ot(170)]),
  venta("Paciente B", 38000, [10000], [ot(164)]),
  venta("Paciente C", 38000, [10000], [ot(163)]),
  venta("Paciente D", 48000, [24000], [ot(167)]),
  venta("Paciente E", 76000, [20000], [ot(161, "listo", { tipo_lente_2: "Monofocal" })]),
  venta("Paciente F", 221990, [221990], [ot(168, "listo", { tipo_lente: "Multifocal" })]),
  venta("Paciente G", 107990, [40000], [ot(169, "listo", { tipo_lente_2: "Monofocal" })]),
  venta("Paciente H", 48000, [48000], [ot(166, "listo", { tipo_lente: "Multifocal", tipo_lente_2: "Monofocal" })]),
  venta("Paciente I", 38000, [10000], [ot(162)]),
  venta("Paciente K", 95000, [16000], [ot(160, "cancelado")], { anulada: true }),
];

describe("armarEntrega", () => {
  it("da el saldo exacto de cada persona del operativo", () => {
    const { personas, totales, anuladasConPago } = armarEntrega(club());
    const saldos = Object.fromEntries(personas.map(p => [p.nombre, p.saldo]));
    expect(saldos).toEqual({
      "Paciente A": 35000, "Paciente B": 28000, "Paciente C": 28000, "Paciente D": 24000,
      "Paciente E": 56000, "Paciente F": 0, "Paciente G": 67990, "Paciente H": 0,
      "Paciente I": 28000, "Paciente J": 19000,
    });
    expect(totales.porCobrar).toBe(285990);
    expect(totales.deudores).toBe(8);
    expect(totales.personas).toBe(10);
    expect(totales.vendido - totales.pagado).toBe(285990);
    expect(anuladasConPago).toEqual([{ ventaId: expect.any(String), nombre: "Paciente K", pagado: 16000, devuelto: 0 }]);
  });

  it("cuenta los pares sin duplicar la OT que aparece en varios ítems", () => {
    const { personas, totales } = armarEntrega(club());
    expect(totales.pares).toBe(13);
    expect(totales.paresListos).toBe(13);
    const jose = personas.find(p => p.nombre === "Paciente E")!;
    expect(jose.ordenes).toEqual([{ id: "ot-161", folio: 161, pares: 2, estado: "Listo" }]);
    expect(jose.paraEntregar).toEqual([{ id: "ot-161", folio: 161 }]);
  });

  it("mantiene orden alfabético fijo aunque cambie el estado", () => {
    const ventas = club();
    const antes = armarEntrega(ventas).personas.map(p => p.nombre);
    const anais = ventas.find(v => (v.pacientes as { nombre: string }).nombre === "Paciente A")!;
    (anais.venta_items![0].ordenes_trabajo as { estado: string }).estado = "entregado";
    anais.pagos_abonos!.push({ monto: 35000, fecha: "2026-12-18T17:10:00-03:00" });
    const despues = armarEntrega(ventas);
    expect(despues.personas.map(p => p.nombre)).toEqual(antes);
    const a = despues.personas.find(p => p.nombre === "Paciente A")!;
    expect(a).toMatchObject({ saldo: 0, listos: 0, entregados: 1, paraEntregar: [] });
    expect(despues.totales.paresEntregados).toBe(1);
    expect(despues.totales.porCobrar).toBe(250990);
    expect(cobradoEnDia(ventas, "2026-12-18", f => f.slice(0, 10))).toBe(35000);
  });

  it("respeta el par anulado, ignora consultas y no da saldo negativo", () => {
    const { personas, anuladasConPago } = armarEntrega([
      venta("Paciente L", 38000, [40000], [ot(184, "listo", { tipo_lente_2: "Monofocal", par_cancelado: 2 })]),
      { ...venta("Consulta", 5000, [5000], []), venta_items: [{ descripcion: "Consulta / receta", ot_id: null, ordenes_trabajo: null }] },
      venta("Devuelta", 50000, [10000], [], { anulada: true, devoluciones: 10000 }),
    ]);
    expect(personas).toHaveLength(1);
    expect(personas[0]).toMatchObject({ saldo: 0, saldoAFavor: 2000, listos: 1 });
    expect(anuladasConPago).toEqual([]);
  });
});
