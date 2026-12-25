// Réplica del Chequeo 1 de Óptica Global (28-11-2026) con sus totales reales,
// sin datos de pacientes. Los valores esperados se calcularon a mano, fuera
// del código de la app, y la pantalla debe dar exactamente lo mismo.
import { describe, expect, it } from "vitest";
import { resumirChequeo, type SedeChequeo, type VentaChequeo } from "@/lib/chequeos";
import { coberturaEquipos, coberturaEquiposPorSede, esGastoEquipos, gastoDeResultado, resumirCajaChequeo, type GastoChequeo } from "@/lib/caja-chequeo";
import { impuestoDeMes, ivaDelChequeo } from "@/lib/impuestos";
import { cuentasDelChequeo } from "@/lib/resumen-chequeo";

const reglas = { ahorroPct: 20, parteMadrePct: 50 };
const sede = (id: string, fecha: string) => ({
  id, nombre: id, fecha, fecha_fin: null, estado: "realizado", direccion: null, chequeo_id: "c1",
  costo_transporte: 0, costo_arriendo: 0, costo_viaticos: 0, costo_otros: 0, costo_ayudante: 0, costo_equipos: 52_000,
  costo_hospedaje: 0, costo_comida: 0, costo_peajes: 0, comision_vendedora_pct: 10, comision_vendedora_base: "venta_total", ahorro_pct: 20,
}) as SedeChequeo;
const sedes = ["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-27", "2026-11-28"].map((f, i) => sede(`s${i}`, f));
const ventas = [{ operativo_id: "s0", total: 4_536_820, pagos_abonos: [
  { monto: 930_975, medio_pago: "debito" }, { monto: 316_980, medio_pago: "credito" },
  { monto: 705_980, medio_pago: "efectivo" }, { monto: 991_965, medio_pago: "transferencia" }],
  venta_items: [
    { cantidad: 1, cristal_slot: 1, descripcion: "Lentes", producto_id: null, precio_unitario: 4_526_820,
      ordenes_trabajo: { estado: "laboratorio", costo_laboratorio: 858_207, costo_laboratorio_2: null, marco_propio: false, marco_propio_2: false,
        armazon_producto_id: "m", armazon_producto_id_2: null, marco_1: { costo: 460_740 } } },
    { cantidad: 1, cristal_slot: null, descripcion: "Consulta / receta", producto_id: null, precio_unitario: 10_000 },
  ] }] as unknown as VentaChequeo[];
const gasto = (id: string, descripcion: string, monto: number, caja: string, categoria = "otro"): GastoChequeo =>
  ({ id, fecha: "2026-11-28", descripcion, monto, caja, categoria, operativo_id: null, chequeo_id: "c1", nota: null, monto_estimado: false });
const gastosReales = [
  gasto("g1", "Gasto de Pablo para la óptica", 340_000, "personal", "compra_inventario"),
  gasto("g2", "Viáticos chequeo 1", 164_000, "digital"),
  gasto("g3", "Bencina club atlético", 30_000, "digital"),
  gasto("g4", "Compra de marcos Mercavisión", 380_000, "digital", "compra_inventario"),
  gasto("g5", "Viáticos chequeo 1 · efectivo", 20_000, "efectivo"),
  gasto("g6", "Comida · Almuerzo del equipo", 42_570, "digital"),
];

function pantalla(gastos: GastoChequeo[]) {
  const mes = impuestoDeMes({ periodo: "2026-11-01", ventas_afectas: null, credito_fiscal: 0, ppm: 0, otros: 0, recargos: 0,
    total_declarado: null, vence_el: null, nota: "", version: -1 } as never, 4_622_820, 0, "2026-11-28");
  const iva = ivaDelChequeo(4_536_820, { ...mes, registradas: 4_622_820, afectas: 4_622_820 });
  const equipos = coberturaEquipos(sedes, gastos, [], "c1");
  const compartidos = gastos.reduce((s, g) => s + gastoDeResultado(g, []), 0) - equipos.cobertura;
  const n = resumirChequeo(sedes, [], ventas, compartidos, 2.13, 2.96, 10, 0, iva);
  const caja = resumirCajaChequeo(n, "c1", gastos, [], [], [], new Set(), reglas, equipos.cobertura);
  const gastosEquipos = gastos.filter(esGastoEquipos).reduce((s, g) => s + g.monto, 0);
  const datos = { n: { ...n, reparto: caja.reparto }, caja, ventas, sii: { saldo: iva, siguiente: "2026-12-01", venceEl: null },
    ivaSinCredito: true, retirosSinAsignar: false, tenant: null, gastosEquipos } as never;
  const saldos = { efectivo: 685_980, efectivoVerificado: false, saldoConfirmado: null, deudaPersonal: 340_000, devoluciones: 0,
    bancoRegistrado: null, cuenta: { estado: "error" } } as never;
  return cuentasDelChequeo(datos, saldos, { comision_isadora_pct: 10, ahorro_pct: 20 });
}

describe("réplica del Chequeo 1", () => {
  it("da exactamente las cifras calculadas a mano", () => {
    const c = pantalla(gastosReales);
    expect(c).toMatchObject({ vendido: 4_536_820, cobrado: 2_945_900, porCobrar: 1_590_920,
      cobradoEfectivo: 705_980, cobradoDigital: 2_239_920, resultado: 1_947_725 });
    const fila = (clave: string) => c.gastos.filas.find(f => f.clave === clave)?.monto;
    expect({ cristales: fila("cristales"), marcos: fila("marcos"), iva: fila("iva"), viaticos: fila("viaticos"),
      equipos: fila("equipos"), tarjetas: fila("tarjetas"), ajustes: fila("ajustes") })
      .toEqual({ cristales: 858_207, marcos: 460_740, iva: 724_366, viaticos: 256_570, equipos: 260_000, tarjetas: 29_212, ajustes: undefined });
    expect(c.gastos.total).toBe(2_589_095);
    expect(c.compraStock).toBe(720_000 - 460_740);
    expect(Object.fromEntries(c.sueldos.personas.map(p => [p.persona, p.total])))
      .toEqual({ isadora: 452_682, madre: 598_017, pablo: 598_017, ahorro: 299_009 });
    expect(c.sueldos.total).toBe(c.resultado);
    // Hoy solo se puede pagar la comisión: primero se devuelven los $340.000 de Pablo.
    expect(c.hoyPagable).toBeNull();
  });

  it("resta una compra de stock de la caja y del líquido sin volver a cargarla a la utilidad", () => {
    const antes = pantalla(gastosReales);
    const despues = pantalla([...gastosReales, gasto("stock", "Compra adicional de marcos", 80_000, "digital", "compra_inventario")]);
    expect(despues.resultado).toBe(antes.resultado);
    expect(despues.compraStock).toBe(antes.compraStock + 80_000);
    expect(despues.gastos.porPagar).toBe(antes.gastos.porPagar);
    expect(despues.cajaRegistrada).toBe(antes.cajaRegistrada - 80_000);
    expect(despues.liquidoRegistrado).toBe(antes.liquidoRegistrado - 80_000);
  });

  it("mantiene el reintegro pendiente en los compromisos y lo descuenta de caja solo al pagarlo", () => {
    const resumen = resumirChequeo(sedes.map(s => ({ ...s, costo_equipos: 0 })), [],
      [{ ...ventas[0], total: 500_000, pagos_abonos: [{ monto: 500_000, medio_pago: "efectivo" }], venta_items: [] }],
      0, 0, 0, 0, 0, 0);
    const adelanto = gasto("p", "Adelanto personal", 300_000, "personal");
    const calcular = (monto: number) => resumirCajaChequeo(resumen, "c1", [adelanto], [],
      monto ? [{ gasto_id: adelanto.id, monto }] : [], [], new Set(), reglas);
    expect(calcular(0)).toMatchObject({ cajaRegistrada: 500_000, porReembolsar: 300_000, liquidoRegistrado: 200_000 });
    expect(calcular(100_000)).toMatchObject({ cajaRegistrada: 400_000, porReembolsar: 200_000, liquidoRegistrado: 200_000 });
    expect(calcular(300_000)).toMatchObject({ cajaRegistrada: 200_000, porReembolsar: 0, liquidoRegistrado: 200_000 });
  });

  it("distribuye el pago registrado de equipos entre las sedes en orden de fecha", () => {
    const pago = gasto("eq", "Arriendo equipos", 60_000, "digital", "arriendo");
    const cobertura = coberturaEquiposPorSede([...sedes].reverse(), [pago], []);
    expect([...cobertura.porSede]).toEqual([["s0", 52_000], ["s1", 8_000], ["s2", 0], ["s3", 0], ["s4", 0]]);
    expect(cobertura.porGasto.get(pago.id)).toBe(60_000);
  });

  it("pagar los equipos con un gasto del chequeo no los cuenta dos veces", () => {
    const antes = pantalla(gastosReales);
    const despues = pantalla([...gastosReales, gasto("g7", "Arriendo de equipos · 5 días", 260_000, "digital", "arriendo")]);
    const fila = (c: typeof antes, clave: string) => c.gastos.filas.find(f => f.clave === clave);
    expect(fila(despues, "equipos")?.monto).toBe(260_000);
    expect(fila(despues, "viaticos")?.monto).toBe(256_570);
    expect(despues.resultado).toBe(antes.resultado);
    expect(despues.sueldos.total).toBe(antes.sueldos.total);
    expect(despues.gastos.porPagar).toBe(antes.gastos.porPagar - 260_000);
    expect(fila(despues, "equipos")?.nota).toContain("pagado $260.000");
  });
});

it("solo cuenta como arriendo de equipos lo que de verdad lo es", () => {
  const g = (descripcion: string, categoria = "otro") => ({ descripcion, categoria });
  expect(esGastoEquipos(g("Arriendo de equipos · 5 días", "arriendo"))).toBe(true);
  expect(esGastoEquipos(g("Arriendo equipo autorrefractómetro", "arriendo"))).toBe(true);
  expect(esGastoEquipos(g("Comida · Almuerzo del equipo"))).toBe(false);
  expect(esGastoEquipos(g("Arriendo salón", "arriendo"))).toBe(false);
});
