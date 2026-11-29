// Réplica del Chequeo 1 de Óptica Global (28-11-2026) con sus totales reales,
// sin datos de pacientes. Los valores esperados se calcularon a mano, fuera
// del código de la app, y la pantalla debe dar exactamente lo mismo.
import { describe, expect, it } from "vitest";
import { numerosDeOperativo } from "@/lib/cierre-operativo";
import { resumirChequeo, type SedeChequeo, type VentaChequeo } from "@/lib/chequeos";
import { coberturaEquipos, esGastoEquipos, gastoDeResultado, resumirCajaChequeo, type GastoChequeo } from "@/lib/caja-chequeo";
import { impuestoDeMes, ivaDelChequeo } from "@/lib/impuestos";
import { cuentasDelChequeo } from "@/lib/resumen-chequeo";

const reglas = { ahorroPct: 20, parteMadrePct: 50 };
const sede = (id: string, fecha: string) => ({
  id, nombre: id, fecha, fecha_fin: null, estado: "realizado", direccion: null, chequeo_id: "c1",
  costo_transporte: 0, costo_arriendo: 0, costo_viaticos: 0, costo_otros: 0, costo_ayudante: 0, costo_equipos: 52_000,
  costo_hospedaje: 0, costo_comida: 0, costo_peajes: 0, comision_vendedora_pct: 10, comision_vendedora_base: "venta_total", ahorro_pct: 20,
}) as SedeChequeo;
// Agrupa únicamente dentro de cada sede. Conserva los pesos del repartidor
// original sin copiar personas, identificadores de venta ni recetas.
const cifras = [
  // Fecha, vendido, débito, crédito, efectivo, transferencia, Fides, marcos, equipo, consultas
  ["2026-11-23", 301_990, 38_000, 0, 0, 121_995, 60_477, 36_000, 0, 0],
  ["2026-11-23", 933_970, 138_995, 0, 80_000, 454_980, 160_140, 86_990, 52_000, 10_000],
  ["2026-11-24", 622_990, 188_995, 0, 110_000, 38_000, 93_168, 71_150, 0, 0],
  ["2026-11-24", 670_960, 309_990, 0, 137_990, 174_990, 123_678, 60_070, 52_000, 0],
  ["2026-11-25", 320_990, 75_000, 0, 58_000, 60_000, 67_237, 35_970, 52_000, 0],
  ["2026-11-27", 723_980, 19_000, 256_990, 20_000, 142_000, 154_155, 76_590, 52_000, 0],
  ["2026-11-28", 961_940, 160_995, 59_990, 299_990, 0, 199_352, 93_970, 52_000, 0],
] as const;
const sedes = cifras.map(([fecha, , , , , , , , costo_equipos], i) => ({
  ...sede(`s${i}`, fecha), costo_equipos,
}));
const ventas = cifras.map(([, total, debito, credito, efectivo, transferencia, costo_laboratorio, marco, , consulta], i) => ({
  operativo_id: `s${i}`, total,
  pagos_abonos: [{ monto: debito, medio_pago: "debito" }, { monto: credito, medio_pago: "credito" },
    { monto: efectivo, medio_pago: "efectivo" }, { monto: transferencia, medio_pago: "transferencia" }],
  venta_items: [
    { cantidad: 1, cristal_slot: 1, descripcion: "Lentes", producto_id: null, precio_unitario: total - consulta,
      ordenes_trabajo: { estado: "laboratorio", costo_laboratorio, costo_laboratorio_2: null, marco_propio: false, marco_propio_2: false,
        armazon_producto_id: "m", armazon_producto_id_2: null, marco_1: { costo: marco } } },
    ...(consulta ? [{ cantidad: 1, cristal_slot: null, descripcion: "Consulta / receta", producto_id: null, precio_unitario: consulta }] : []),
  ],
})) as unknown as VentaChequeo[];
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
    ivaSinCredito: true, retirosSinAsignar: false, tenant: null, gastosEquipos, ivaMensualPendiente: mes.saldo } as never;
  const saldos = { efectivo: 710_980, efectivoVerificado: false, saldoConfirmado: null, deudaPersonal: 340_000, devoluciones: 45_000,
    bancoRegistrado: 1_586_237, cuenta: { estado: "reporte", disponible: 1_645_458 } } as never;
  return cuentasDelChequeo(datos, saldos, { comision_isadora_pct: 10, ahorro_pct: 20 });
}

describe("réplica del Chequeo 1", () => {
  it("da exactamente las cifras calculadas a mano", () => {
    const anterior = sedes.reduce((s, sede) => s + numerosDeOperativo(sede, ventas.filter(v => v.operativo_id === sede.id), 2.13, 2.96).cierre.comisionTarjeta, 0);
    expect(anterior).toBe(29_214);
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

  it("reproduce los dos gastos de $20.000 vigentes y la caja estimada de producción", () => {
    const c = pantalla([...gastosReales, gasto("g8", "Comida opv Talagante", 20_000, "efectivo")]);
    expect(c.gastos.total).toBe(2_609_095);
    expect(c.resultado).toBe(1_927_725);
    expect(Object.fromEntries(c.sueldos.personas.map(p => [p.persona, p.total])))
      .toEqual({ isadora: 452_682, madre: 590_017, pablo: 590_017, ahorro: 295_009 });
    expect(c.proyeccionCaja).toMatchObject({ total: 2_356_438, verificado: false, iva: 738_097,
      proveedores: 1_118_207, reintegros: 340_000, devoluciones: 45_000, compromisos: 2_241_304,
      libreHoy: 115_134, libreAlCobrar: 1_706_054 });
    expect(c.diferenciaCuenta).toBe(59_221);
    expect(c.hoyPagable).toBeNull();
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
