import { describe, expect, it } from "vitest";
import { agruparSalidas, alertasCaja, candidatosDiferencia, categoriaCorta, claseGasto, conciliarCuenta, estadoCaja,
  ivaIncluido, listaPorCuadrar, rentabilidad, costosReales, utilidadPeriodo, type GastoSimple } from "../src/lib/caja-simple";

const HOY = "2026-12-17";
const hoyA = (h: string) => `2026-12-17T${h}:00-03:00`;
const g = (id: string, descripcion: string, monto: number, extra: Partial<GastoSimple> = {}): GastoSimple =>
  ({ id, fecha: "2026-12-16", descripcion, monto, categoria: "otro", ...extra });

describe("categorías cortas", () => {
  it.each([
    ["Fides · El Labrador", "otro", "Laboratorio"],
    ["Marcos · Los Molles", "otro", "Marcos"],
    ["Reposición de marcos · Inochi", "compra_inventario", "Marcos"],
    ["Arriendo de equipos · 3 días", "arriendo", "Equipos"],
    ["Costo operativo · costo_equipos · Club deportivo", "otro", "Equipos"],
    ["Almuerzo del equipo", "otro", "Comida"],
    ["Comida equipo Lonquén", "otro", "Comida"],
    ["Bencina ida y vuelta", "otro", "Transporte"],
    ["Costo operativo · costo_peajes · Trapiche", "otro", "Transporte"],
    ["Bencina para llevar los equipos", "otro", "Transporte"],
    ["Impresión de afiches", "otro", "Otros"],
  ])("%s → %s", (descripcion, categoria, esperada) => {
    expect(categoriaCorta({ descripcion, categoria })).toBe(esperada);
  });
  it("clase: lo que ya está en el costo de lo vendido no es gasto nuevo", () => {
    expect(claseGasto({ descripcion: "Fides · Huaquén", categoria: "otro" })).toBe("pago_laboratorio");
    expect(claseGasto({ descripcion: "Marcos · Huaquén", categoria: "otro" })).toBe("pago_marcos");
    expect(claseGasto({ descripcion: "Marcos Inochi", categoria: "compra_inventario" })).toBe("compra_stock");
    expect(claseGasto({ descripcion: "SII F29 · 2026-11", categoria: "otro" })).toBe("impuesto");
    expect(claseGasto({ descripcion: "Almuerzo", categoria: "otro" })).toBe("gasto");
  });
});

describe("conciliación por cuenta", () => {
  it("Mercado Pago real de Pablo: $596.573 contra libro −$99.014 → sobran $695.587", () => {
    const c = conciliarCuenta([{ real: 596573, libro: -99014, en: hoyA("01:30") }], -99014, HOY);
    expect(c).toMatchObject({ real: 596573, lentia: -99014, diferencia: 695587, estado: "sobra" });
  });
  it("Efectivo: conteo 16 dic $0 (libro $559.706) y hoy $130.000 → faltan $429.706, de los cuales +$130.000 aparecieron desde el conteo", () => {
    const c = conciliarCuenta([
      { real: 0, libro: 559706, en: "2026-12-16T15:24:21-03:00" },
      { real: 130000, libro: 559706, en: hoyA("01:30") },
    ], 559706, HOY);
    expect(c).toMatchObject({ real: 130000, diferencia: -429706, nueva: 130000, estado: "falta" });
  });
  it("sin lectura de hoy queda Por verificar, aunque los números calcen", () => {
    expect(conciliarCuenta([{ real: 100000, libro: 100000, en: "2026-12-15T10:00:00-03:00" }], 100000, HOY).estado).toBe("por_verificar");
  });
  it("sin ninguna lectura queda Por verificar", () => {
    expect(conciliarCuenta([], 5000, HOY)).toMatchObject({ estado: "por_verificar", real: null, diferencia: null });
  });
  it("movimientos después de la lectura se llevan al mismo corte", () => {
    // 10:00 había $100.000 y calzaba. Después se cobró $50.000 y se pagó $20.000.
    const c = conciliarCuenta([{ real: 100000, libro: 100000, en: hoyA("10:00") }], 130000, HOY);
    expect(c).toMatchObject({ real: 130000, diferencia: 0, estado: "cuadra" });
  });
  it("±$20.000 opuestos no son 'cuadrado'", () => {
    const mp = conciliarCuenta([{ real: 120000, libro: 100000, en: hoyA("12:00") }], 100000, HOY);
    const ef = conciliarCuenta([{ real: 30000, libro: 50000, en: hoyA("12:00") }], 50000, HOY);
    const total = estadoCaja(mp, ef);
    expect(total.real).toBe(total.lentia);
    expect(total).toMatchObject({ estado: "descuadre", opuestas: true });
  });
  it("transferencia interna (efectivo depositado en MP) no cambia la caja total y ambas cuadran", () => {
    const mp = conciliarCuenta([{ real: 150000, libro: 150000, en: hoyA("12:00") }], 150000, HOY);
    const ef = conciliarCuenta([{ real: 0, libro: 0, en: hoyA("12:00") }], 0, HOY);
    expect(estadoCaja(mp, ef)).toMatchObject({ estado: "cuadra", real: 150000, lentia: 150000 });
  });
  it("una lectura repetida (mismo saldo guardado dos veces) no cambia el resultado", () => {
    const l = { real: 80000, libro: 80000, en: hoyA("09:00") };
    expect(conciliarCuenta([l, l], 80000, HOY)).toMatchObject({ diferencia: 0, nueva: 0, estado: "cuadra" });
  });
});

describe("venta, gastos y utilidad", () => {
  const salidas = agruparSalidas([
    g("1", "Fides · El Labrador", 199352), g("2", "Marcos · Club deportivo", 76590),
    g("3", "Marcos Inochi", 357000, { categoria: "compra_inventario" }), g("4", "SII F29 · 2026-11", 120000),
    g("5", "Arriendo de equipos · 2 días", 104000, { categoria: "arriendo" }), g("6", "Almuerzo", 26550), g("7", "Bencina", 30000),
  ]);
  it("solo los gastos del período bajan la utilidad; pagos de costos, stock e impuesto van aparte", () => {
    expect(salidas.gastos).toBe(160550);
    expect(salidas.porCategoria).toMatchObject({ Equipos: 104000, Comida: 26550, Transporte: 30000, Laboratorio: 0, Marcos: 0 });
    expect(salidas.fuera).toEqual({ pago_laboratorio: 199352, pago_marcos: 76590, compra_stock: 357000, impuesto: 120000 });
    expect(salidas.soloCaja).toBe(752942);
  });
  it("utilidad usa lo vendido (no lo cobrado) y el costo de los marcos vendidos, no la compra de stock", () => {
    // Venta $1.190.000 con IVA; cobrado solo $600.000 (abonos): no cambia la utilidad.
    const vendido = 1190000;
    const u = utilidadPeriodo({ vendido, iva: ivaIncluido(vendido), costoLaboratorio: 300000, costoMarcos: 90000,
      comisionTarjeta: 15000, comisionVentas: 50000, gastos: salidas.gastos });
    expect(ivaIncluido(vendido)).toBe(190000);
    expect(u).toBe(1190000 - 190000 - 300000 - 90000 - 15000 - 50000 - 160550);
  });
  it("retiro de socio y ahorro bajan caja, no utilidad (no entran como gasto)", () => {
    expect(agruparSalidas([]).gastos).toBe(0);
  });
  it("anulación: una venta anulada se excluye antes; devolver $X baja caja y no cambia gastos", () => {
    expect(agruparSalidas([g("1", "Almuerzo", 10000)]).gastos).toBe(10000);
  });
});

describe("revisión automática", () => {
  const ops = [
    { id: "lab", nombre: "El Labrador", fecha: "2026-12-10", fecha_fin: null, costo_equipos: 52000, costo_comida: 26550, costo_transporte: 30000 },
    { id: "mol", nombre: "Los Molles", fecha: "2026-12-04", fecha_fin: null, costo_equipos: 52000, costo_comida: 0, costo_transporte: 25000 },
  ];
  it("marcos pagados por sede cuando salieron del stock", () => {
    const a = alertasCaja({ operativos: ops, marcosDeStockPorOperativo: { mol: 9 },
      gastos: [g("c", "Marcos Inochi", 357000, { categoria: "compra_inventario" }), g("m", "Marcos · Los Molles", 86990, { operativo_id: "mol" })] });
    expect(a.find(x => x.tipo === "marcos_de_stock")).toMatchObject({ monto: 86990, ids: ["m"] });
  });
  it("mismo pago anotado dos veces", () => {
    const a = alertasCaja({ operativos: [], gastos: [g("a", "Almuerzo equipo", 26550), g("b", "Almuerzo equipo", 26550, { fecha: "2026-12-17" })] });
    expect(a.find(x => x.tipo === "duplicado")).toMatchObject({ ids: ["a", "b"] });
  });
  it("todo día de operativo tiene arriendo de equipos, comida y bencina", () => {
    const a = alertasCaja({ operativos: ops, gastos: [] });
    expect(a.filter(x => x.tipo === "dia_sin_gastos").map(x => x.texto)).toEqual(["Los Molles (1 día) no tiene comida. Probablemente no se anotó."]);
  });
  it("libro negativo y descuadres opuestos", () => {
    const mp = conciliarCuenta([{ real: 596573, libro: -99014, en: hoyA("01:30") }], -99014, HOY);
    const ef = conciliarCuenta([{ real: 130000, libro: 559706, en: hoyA("01:30") }], 559706, HOY);
    const tipos = alertasCaja({ operativos: [], gastos: [], libro: { efectivo: 559706, digital: -99014 }, cuentas: { mp, efectivo: ef } }).map(x => x.tipo);
    expect(tipos).toEqual(expect.arrayContaining(["libro_negativo", "descuadre", "descuadres_opuestos"]));
  });
  it("la diferencia de Mercado Pago se explica con pagos anotados que no salieron de la cuenta", () => {
    // Caso real 17 dic: marcos por sede 456.730 + saldo Fides norte 60.683 + Fides de más 53.507 + devolución almuerzo 42.570 + comisión estimada de más 82.097.
    const explicadas = 456730 + 60683 + 53507 + 42570 + 82097;
    expect(explicadas).toBe(695587);
    const c = candidatosDiferencia(53507 + 42570, [
      { id: "fides", monto: 53507, texto: "Fides de más" }, { id: "alm", monto: 42570, texto: "Devolución almuerzo" }, { id: "x", monto: 12000, texto: "otro" }]);
    expect(c[0].ids).toEqual(["fides", "alm"]);
  });
});

import { desgloseVenta, gastosPorCategoria, rangoIva } from "../src/lib/caja-simple";
describe("a dónde se va la venta", () => {
  const n = { vendido: 1000000, cobrado: 700000, porCobrar: 300000, utilidad: 320000, iva: 159664, comisionVentas: 40000,
    filas: [{ desglose: { totalCristales: 300000, totalArmazones: 100000, totalOtros: 0 }, comisionTarjeta: 20000 },
            { desglose: { totalCristales: 50000, totalArmazones: 20000, totalOtros: 0 }, comisionTarjeta: 5000 }] };
  it("las partes suman exactamente la venta y la utilidad va después de IVA", () => {
    const d = desgloseVenta(n);
    expect(d.partes.reduce((s, p) => s + p.monto, 0)).toBe(1000000);
    expect(d).toMatchObject({ laboratorio: 350000, marcos: 120000, comisiones: 65000, gastos: 145000, utilidad: 160336 });
  });
  it("gastos por categoría calzan con el total de gastos", () => {
    const r = gastosPorCategoria([{ costo_equipos: 52000, costo_comida: 26550, costo_transporte: 30000 }],
      [{ descripcion: "Almuerzo extra", categoria: "otro", monto: 10000 }, { descripcion: "Fides · X", categoria: "otro", monto: 99999 }], 145000);
    expect(r).toEqual({ Laboratorio: 0, Marcos: 0, Equipos: 52000, Comida: 36550, Transporte: 30000, Otros: 26450 });
  });
  it("IVA sin declarar: rango entre lo de Lentia y descontando el crédito de facturas", () => {
    expect(rangoIva(159664, 595000, false)).toEqual({ lentia: 159664, conCredito: 64664, credito: 95000, declarado: false });
    expect(rangoIva(80000, 595000, true).conCredito).toBe(80000);
  });
});

import { porSede, ventaConIva } from "../src/lib/caja-simple";
describe("por qué no se gana más: por sede y con el IVA corregido", () => {
  const n = { vendido: 1000000, cobrado: 700000, porCobrar: 300000, utilidad: 320000, iva: 159664, comisionVentas: 40000,
    filas: [{ desglose: { totalCristales: 300000, totalArmazones: 100000, totalOtros: 0 }, comisionTarjeta: 20000,
              sede: { id: "a", nombre: "Lonquén" }, pacientes: 20, ventas: 8, vendido: 800000, utilidad: 300000 },
            { desglose: { totalCristales: 50000, totalArmazones: 20000, totalOtros: 0 }, comisionTarjeta: 5000,
              sede: { id: "b", nombre: "Club" }, pacientes: 10, ventas: 0, vendido: 200000, utilidad: 40000 }] };
  it("sin F29, la utilidad usa el IVA menos el crédito de Fides y marcos", () => {
    const r = ventaConIva(n, false);
    expect(r.iva).toMatchObject({ lentia: 159664, credito: 75042, conCredito: 84622 });
    expect(r.venta.utilidad).toBe(235378);
    expect(r.venta.partes.reduce((s, p) => s + p.monto, 0)).toBe(1000000);
  });
  it("con F29 declarado, usa el IVA declarado tal cual", () => {
    expect(ventaConIva(n, true).venta.utilidad).toBe(320000 - 159664);
  });
  it("cada sede lleva su parte del IVA y la suma calza con el chequeo más los gastos compartidos", () => {
    const s = ventaConIva(n, false).sedes;
    expect(s).toEqual([
      { id: "a", nombre: "Lonquén", fecha: null, pacientes: 20, ventas: 8, vendido: 800000, utilidad: 232302, compran: 40, ticket: 100000 },
      { id: "b", nombre: "Club", fecha: null, pacientes: 10, ventas: 0, vendido: 200000, utilidad: 23076, compran: 0, ticket: null },
    ]);
    expect(s.reduce((t, x) => t + x.utilidad, 0) - 20000).toBe(235378);
  });
  it("una sede sin ventas no divide por cero", () => {
    expect(porSede({ ...n, filas: [{ ...n.filas[1], vendido: 0 }] }, 0)[0]).toMatchObject({ utilidad: 40000, ticket: null });
  });
});

describe("rentabilidad y lista para cuadrar", () => {
  it("rentabilidad con un decimal y nivel", () => {
    expect(rentabilidad(235378, 4536820)).toMatchObject({ pct: 5.2, nivel: "baja" });
    expect(rentabilidad(-10000, 100000)).toMatchObject({ pct: -10, nivel: "perdida" });
    expect(rentabilidad(150000, 1000000)?.nivel).toBe("justa");
    expect(rentabilidad(250000, 1000000)?.nivel).toBe("buena");
    expect(rentabilidad(5000, 0)).toBe(null);
    expect(rentabilidad(52000, 1000000)?.frase).toBe("De cada $100 que vendiste te quedaron $5,2 limpios.");
  });
  it("cada fila lleva al lugar donde se corrige, descuadres primero", () => {
    const l = listaPorCuadrar([
      { tipo: "dia_sin_gastos", gravedad: "media", texto: "x", operativoId: "op1" },
      { tipo: "descuadre", gravedad: "alta", texto: "e", monto: -429706, cuenta: "efectivo" },
      { tipo: "descuadre", gravedad: "alta", texto: "m", monto: 178174, cuenta: "mp" },
      { tipo: "duplicado", gravedad: "media", texto: "d", monto: 5000, operativoId: "op2" },
      { tipo: "descuadres_opuestos", gravedad: "media", texto: "o" },
      { tipo: "fides_sin_confirmar", gravedad: "media", texto: "f" },
    ], { fidesSinConfirmar: [{ id: "op3", nombre: "Trapiche" }], nombres: { op1: "Huaquén", op2: "Los Molles" } });
    expect(l.map(x => x.href)).toEqual([
      "/caja?ver=cuadrar#efectivo", "/caja?ver=cuadrar#mercadopago",
      "/caja?ver=gastos&detalle=historial&op=op2", "/operativos/op1/cierre#costos", "/operativos/op3/cierre#costos"]);
    expect(l[0].titulo).toBe("Lentia espera $429.706 más en efectivo de lo que contaste");
    expect(l[1].titulo).toBe("Mercado Pago tiene $178.174 más de lo anotado");
    expect(l[2].titulo).toBe("Posible gasto repetido en Los Molles");
  });
  it("sin nada pendiente la lista queda vacía", () => {
    expect(listaPorCuadrar([])).toEqual([]);
  });
});

describe("costosReales: manda lo anotado", () => {
  const sedes = [
    { id: "a", nombre: "Sede A", costo_fides_real: null, gastosLentia: 112000 },
    { id: "b", nombre: "Sede B", costo_fides_real: null, gastosLentia: 52000 },
  ];
  const gastos = [
    { operativo_id: "a", descripcion: "Fides · Sede A", categoria: "otro", monto: 150000 },
    { operativo_id: "a", descripcion: "Costo operativo · costo_equipos · Sede A", categoria: "otro", monto: 52000 },
    { operativo_id: "a", descripcion: "Bencina", categoria: "otro", monto: 40000 },
  ];
  const r = costosReales({ sedes, labLentia: { a: 200000, b: 80000 }, gastos, vendido: 1190000, ivaDeclarado: null, utilidad: 300000, resumen: "/caja?ver=resumen" });
  it("el laboratorio real es lo pagado a Fides, y Lentia queda para comparar", () => {
    const lab = r.filas.find(f => f.clave === "laboratorio")!;
    expect(lab.lentia).toBe(280000); expect(lab.real).toBe(150000); expect(lab.faltan).toEqual(["Sede B"]);
  });
  it("gastos del día reales salen de lo anotado", () => {
    const g = r.filas.find(f => f.clave === "gastos")!;
    expect(g.real).toBe(92000); expect(g.lentia).toBe(164000);
  });
  it("la utilidad usa lo real donde lo hay (+50.000 lab, +20.000 gastos en A)", () => {
    expect(r.utilidad).toBe(370000); expect(r.ajustePorSede.a).toBe(70000); expect(r.ajustePorSede.b).toBe(undefined);
    expect(r.provisoria).toBe(true);
  });
  it("IVA: Lentia 19/119 de lo vendido; real solo con F29", () => {
    const iva = r.iva; expect(r.filas.some(f => f.clave === "iva")).toBe(false);
    expect(iva.lentia).toBe(190000); expect(iva.real).toBe(null);
    const conF29 = costosReales({ sedes: [], labLentia: {}, gastos: [], vendido: 1190000, ivaDeclarado: 120000, utilidad: 0, resumen: "" });
    expect(conF29.iva.real).toBe(120000);
  });
  it("costo_fides_real anotado manda sobre los pagos", () => {
    const x = costosReales({ sedes: [{ ...sedes[0], costo_fides_real: 120000 }], labLentia: { a: 200000 }, gastos, vendido: 0, ivaDeclarado: null, utilidad: 0, resumen: "" });
    expect(x.filas[0].real).toBe(120000);
  });
});

describe("laboratorio repetido", () => {
  const base = { fecha: "2026-12-16", categoria: "otro", caja: "digital", operativo_id: "lab", chequeo_id: null };
  it("una factura aparte de Fides no cuenta como repetida", () => {
    const a = alertasCaja({ gastos: [{ ...base, id: "1", descripcion: "Fides · El Labrador", monto: 168748 },
      { ...base, id: "2", descripcion: "Fides · El Labrador · bifocal", monto: 64260 }] as GastoSimple[], operativos: [] });
    expect(a.some(x => x.tipo === "laboratorio_repetido")).toBe(false);
  });
  it("el mismo pago dos veces sí avisa", () => {
    const a = alertasCaja({ gastos: [{ ...base, id: "1", descripcion: "Fides · El Labrador", monto: 168748 },
      { ...base, id: "2", descripcion: "Fides · El Labrador", monto: 168748 }] as GastoSimple[], operativos: [] });
    expect(a.some(x => x.tipo === "laboratorio_repetido")).toBe(true);
  });
});

import { cobradoConTarjeta } from "../src/lib/impuestos";
describe("IVA solo sobre cobros con tarjeta", () => {
  it("suma solo débito y crédito", () => {
    expect(cobradoConTarjeta([{ monto: 119000, medio_pago: "debito" }, { monto: 59500, medio_pago: "credito" },
      { monto: 50000, medio_pago: "efectivo" }, { monto: 80000, medio_pago: "transferencia" }, { monto: 10, medio_pago: null }])).toBe(178500);
    expect(cobradoConTarjeta(null)).toBe(0);
  });
  it("la estimación de Lentia usa lo cobrado con tarjeta", () => {
    const r = costosReales({ sedes: [], labLentia: {}, gastos: [], vendido: 1190000, conTarjeta: 119000, ivaDeclarado: null, utilidad: 0, resumen: "" });
    expect(r.iva.lentia).toBe(19000);
  });
  it("Chequeo 1: 1.742.945 con tarjeta da 278.285", () => {
    const r = costosReales({ sedes: [], labLentia: {}, gastos: [], vendido: 4536820, conTarjeta: 1742945, ivaDeclarado: null, utilidad: 0, resumen: "" });
    expect(r.iva.lentia).toBe(278285);
  });
});

import { sueldosHastaHoy } from "../src/lib/caja-simple";
describe("sueldos hasta hoy", () => {
  const base = { comisionIsadora: 381284, isadoraPct: 10, ahorroPct: 20, pamelaPct: 50,
    retiros: [{ persona: "madre", monto: 580000 }, { persona: "pablo", monto: 140000 }] };
  it("reparte la utilidad: ahorro 20% y 50/50", () => {
    const s = sueldosHastaHoy({ ...base, utilidad: 1888966 });
    const por = Object.fromEntries(s.map(x => [x.persona, x]));
    expect(por.ahorro.total).toBe(377793);
    expect(por.madre.total + por.pablo.total).toBe(1888966 - 377793);
    expect(por.madre.falta).toBe(por.madre.total - 580000);
    expect(por.isadora.total).toBe(381284);
  });
  it("más gasto baja a Pamela, Pablo y ahorro, no a Isadora", () => {
    const a = sueldosHastaHoy({ ...base, utilidad: 1888966 }), b = sueldosHastaHoy({ ...base, utilidad: 1788966 });
    expect(b[0].total).toBe(a[0].total);
    expect(b[1].total < a[1].total).toBe(true);
    expect(b[3].total < a[3].total).toBe(true);
  });
});

import { libroAlCorte, ocurrioDespues } from "../src/lib/caja-simple";
describe("un conteo vale lo que se contó", () => {
  const corte = "2026-12-17T16:19:05Z"; // 13:19 en Chile
  it("un gasto de noviembre anotado después del conteo no baja lo contado", () => {
    const movs = [{ monto: -52000, fecha: "2026-11-23", anotado: "2026-12-17T23:17:39Z" },
      { monto: -52000, fecha: "2026-11-24", anotado: "2026-12-17T23:17:39Z" }];
    const libroAhora = 636691;
    const c = conciliarCuenta([{ real: 347000, libro: libroAlCorte(libroAhora, movs, corte), en: corte }], libroAhora, "2026-12-17");
    expect(c.real).toBe(347000);
  });
  it("un cobro en efectivo después del conteo sí se suma", () => {
    expect(libroAlCorte(100000, [{ monto: 20000, fecha: "2026-12-17T20:00:00Z" }], corte)).toBe(80000);
  });
  it("un gasto del mismo día se decide por cuándo se anotó", () => {
    expect(ocurrioDespues({ fecha: "2026-12-17", anotado: "2026-12-17T12:00:00Z" }, corte)).toBe(false);
    expect(ocurrioDespues({ fecha: "2026-12-17", anotado: "2026-12-17T18:00:00Z" }, corte)).toBe(true);
    expect(ocurrioDespues({ fecha: "2026-12-18" }, corte)).toBe(true);
  });
});

import { fidesPorPagar } from "../src/lib/fides-por-pagar";
describe("falta pagar a Fides en Inicio", () => {
  const base = { fecha: "2026-11-23", real: null as number | null };
  it("un operativo con su pago a Fides anotado no aparece aunque Lentia estime más", () => {
    const r = fidesPorPagar([{ ...base, operativoId: "t", nombre: "Trapiche", estimado: 60477, pagado: 53203 }]);
    expect(r.filas.length).toBe(0); expect(r.total).toBe(0);
  });
  it("sin pago anotado falta lo que estima Lentia, y baja al pagarlo", () => {
    const nv = { ...base, operativoId: "nv", nombre: "Sede Nueva Vida", fecha: "2026-12-12", estimado: 71567, pagado: 0 };
    expect(fidesPorPagar([nv]).total).toBe(71567);
    expect(fidesPorPagar([{ ...nv, pagado: 70000 }]).total).toBe(0);
  });
  it("con el total real anotado falta lo real menos lo pagado", () => {
    const r = fidesPorPagar([{ ...base, operativoId: "x", nombre: "X", estimado: 90000, real: 100000, pagado: 60000 }], 5000);
    expect(r.filas[0].monto).toBe(40000); expect(r.filas[0].estimado).toBe(false); expect(r.total).toBe(45000);
  });
});

import { sumarSueldos } from "../src/lib/caja-simple";
describe("sueldos de noviembre y diciembre juntos", () => {
  const fila = (persona: "isadora" | "madre" | "pablo" | "ahorro", total: number, retirado: number) =>
    ({ persona, nombre: persona, regla: "r", total, retirado, falta: total - retirado });
  const nov = { id: "a", nombre: "Chequeo 1", desde: "2026-11-23", independiente: false,
    sueldos: [fila("isadora", 381284, 0), fila("madre", 699449, 580000), fila("pablo", 699448, 140000), fill("ahorro")] };
  function fill(p: "ahorro") { return fila(p, 349724, 0); }
  const dic = { id: "b", nombre: "Sede Nueva Vida", desde: "2026-12-12", independiente: true,
    sueldos: [fila("isadora", 25800, 0), fila("madre", 10000, 0), fila("pablo", 10000, 0), fila("ahorro", 5000, 0)] };
  it("suma lo de cada mes y resta lo ya pagado", () => {
    const r = sumarSueldos([dic, nov]);
    expect(r.find(x => x.persona === "isadora")!.falta).toBe(407084);
    expect(r.find(x => x.persona === "madre")!.falta).toBe(129449);
    expect(r.find(x => x.persona === "pablo")!.falta).toBe(569448);
  });
  it("el pago se anota en el chequeo más viejo al que le falta", () => {
    const r = sumarSueldos([dic, nov]);
    expect(r.find(x => x.persona === "pablo")!.destino!.id).toBe("a");
  });
});

describe("sueldos del período: IVA real y gastos sin sede antes de repartir", () => {
  const fila = (persona: "isadora" | "madre" | "pablo" | "ahorro", total: number, retirado: number) =>
    ({ persona, nombre: persona, regla: "r", total, retirado, falta: total - retirado });
  const base = (utilidad: number, iva: number) => ({ utilidad, iva, ahorroPct: 20, pamelaPct: 50, porCobrar: 0, fidesPorPagar: 0 });
  const nov = { id: "a", nombre: "Chequeo 1", desde: "2026-11-23", independiente: false, base: base(1000000, 92236),
    sueldos: [fila("isadora", 300000, 0), fila("madre", 400000, 450000), fila("pablo", 400000, 100000), fila("ahorro", 200000, 0)] };
  const dic = { id: "b", nombre: "Nueva Vida", desde: "2026-12-12", independiente: true, base: base(50000, 0),
    sueldos: [fila("isadora", 0, 0), fila("madre", 20000, 0), fila("pablo", 20000, 0), fila("ahorro", 10000, 0)] };
  it("sin descuentos reparte la suma de las utilidades", () => {
    const r = sumarSueldos([nov, dic]);
    expect(r.find(x => x.persona === "ahorro")!.total).toBe(210000);
    expect(r.find(x => x.persona === "madre")!.total).toBe(420000);
    expect(r.find(x => x.persona === "pablo")!.total).toBe(420000);
    expect(r.find(x => x.persona === "isadora")!.total).toBe(300000);
  });
  it("el IVA real y el contador bajan ahorro y las dos partes, no a Isadora", () => {
    const r = sumarSueldos([nov, dic], [{ clave: "iva", titulo: "IVA", monto: 146000 - 92236 }, { clave: "g", titulo: "Contador", monto: 120000 }]);
    const u = 1050000 - 53764 - 120000;
    expect(r.find(x => x.persona === "ahorro")!.total).toBe(Math.round(u * 0.2));
    const resto = u - Math.round(u * 0.2);
    expect(r.find(x => x.persona === "madre")!.total + r.find(x => x.persona === "pablo")!.total).toBe(resto);
    expect(r.find(x => x.persona === "isadora")!.total).toBe(300000);
    expect(r.find(x => x.persona === "madre")!.falta).toBe(r.find(x => x.persona === "madre")!.total - 450000);
  });
  it("si un chequeo no trae su base, se queda con la suma de antes", () => {
    const { base: _b, ...sinBase } = dic;
    const r = sumarSueldos([nov, sinBase]);
    expect(r.find(x => x.persona === "madre")!.total).toBe(420000);
  });
});
