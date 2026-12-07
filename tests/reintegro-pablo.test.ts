// Reintegro de los $340.000 que Pablo adelantó con su dinero para comprar
// marcos (Chequeo 1). Totales reales del chequeo, sin datos de pacientes.
import { describe, expect, it } from "vitest";
import { resumirChequeo, type SedeChequeo, type VentaChequeo } from "@/lib/chequeos";
import { coberturaEquipos, gastoDeResultado, resumirCajaChequeo, type GastoChequeo } from "@/lib/caja-chequeo";
import { cuentasDelChequeo } from "@/lib/resumen-chequeo";

const reglas = { ahorroPct: 20, parteMadrePct: 50 };
const sedes = ["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-27", "2026-11-28"].map((fecha, i) => ({
  id: `s${i}`, nombre: `s${i}`, fecha, fecha_fin: null, estado: "realizado", direccion: null, chequeo_id: "c1",
  costo_transporte: 0, costo_arriendo: 0, costo_viaticos: 0, costo_otros: 0, costo_ayudante: 0, costo_equipos: 52_000,
  costo_hospedaje: 0, costo_comida: 0, costo_peajes: 0, comision_vendedora_pct: 10, comision_vendedora_base: "venta_total", ahorro_pct: 20,
})) as SedeChequeo[];
const ventas = [{ operativo_id: "s0", total: 4_536_820, pagos_abonos: [
  { monto: 930_975, medio_pago: "debito" }, { monto: 316_980, medio_pago: "credito" },
  { monto: 705_980, medio_pago: "efectivo" }, { monto: 991_965, medio_pago: "transferencia" }],
  venta_items: [
    { cantidad: 1, cristal_slot: 1, descripcion: "Lentes", producto_id: null, precio_unitario: 4_526_820,
      ordenes_trabajo: { estado: "laboratorio", costo_laboratorio: 858_207, costo_laboratorio_2: null, marco_propio: false, marco_propio_2: false,
        armazon_producto_id: "m", armazon_producto_id_2: null, marco_1: { costo: 460_740 } } },
    { cantidad: 1, cristal_slot: null, descripcion: "Consulta / receta", producto_id: null, precio_unitario: 10_000 },
  ] }] as unknown as VentaChequeo[];
const g = (id: string, descripcion: string, monto: number, caja: string, categoria = "otro"): GastoChequeo =>
  ({ id, fecha: "2026-11-28", descripcion, monto, caja, categoria, operativo_id: null, chequeo_id: "c1", nota: null, monto_estimado: false });
const gastos = [
  { ...g("pablo", "Gasto de Pablo para la óptica", 340_000, "personal", "compra_inventario"), fecha: "2026-11-19" },
  g("g2", "Viáticos chequeo 1", 164_000, "digital"), g("g3", "Bencina club atlético", 30_000, "digital"),
  g("g4", "Compra de marcos Mercavisión", 380_000, "digital", "compra_inventario"),
  g("g5", "Viáticos chequeo 1 · efectivo", 20_000, "efectivo"), g("g6", "Comida · Almuerzo del equipo", 42_570, "digital"),
];

// devuelto: lo registrado como reintegro de ese gasto (caja_movimientos tipo devolucion).
function calcular(devuelto: number) {
  const iva = 724_366;
  const equipos = coberturaEquipos(sedes, gastos, [], "c1");
  const compartidos = gastos.reduce((s, x) => s + gastoDeResultado(x, []), 0) - equipos.cobertura;
  const n = resumirChequeo(sedes, [], ventas, compartidos, 2.13, 2.96, 10, 0, iva);
  const caja = resumirCajaChequeo(n, "c1", gastos, [], devuelto ? [{ gasto_id: "pablo", monto: devuelto }] : [], [],
    new Set(), reglas, equipos.cobertura);
  const datos = { n: { ...n, reparto: caja.reparto }, caja, ventas, sii: { saldo: iva, siguiente: "2026-12-01", venceEl: null },
    ivaSinCredito: true, retirosSinAsignar: false, tenant: null, gastosEquipos: 0 } as never;
  // Saldos verificados y holgados para ver qué se deja pagar.
  const saldos = { efectivo: 685_980, efectivoVerificado: true, saldoConfirmado: 5_000_000 - devuelto, deudaPersonal: 340_000 - devuelto,
    devoluciones: 0, bancoRegistrado: null, cuenta: { estado: "error" } } as never;
  return { caja, resumen: cuentasDelChequeo(datos, saldos, { comision_isadora_pct: 10, ahorro_pct: 20 }) };
}

describe("reintegro de $340.000 a Pablo", () => {
  const antes = calcular(0);
  const despues = calcular(340_000);
  const parcial = calcular(140_000);

  it("los $340.000 cuentan como reposición de marcos, no como un costo aparte", () => {
    expect(antes.caja).toMatchObject({ marcos: 460_740, coberturaMarcos: 460_740, compraStock: 720_000 - 460_740, porReembolsar: 340_000 });
    expect(antes.resumen.gastos.filas.find(f => f.clave === "marcos")?.monto).toBe(460_740);
  });

  it("devolverlo no cambia los sueldos ni el resultado: solo mueve plata", () => {
    expect(despues.resumen.resultado).toBe(antes.resumen.resultado);
    expect(despues.caja.reparto).toEqual(antes.caja.reparto);
    expect(despues.caja.saldoTrasPagos).toBe(antes.caja.saldoTrasPagos);
    expect(despues.caja).toMatchObject({ porReembolsar: 0, reintegrosPagados: 340_000 });
    expect(despues.caja.salidas - antes.caja.salidas).toBe(340_000);
  });

  it("un reintegro parcial deja pendiente exactamente lo que falta", () => {
    expect(parcial.caja).toMatchObject({ porReembolsar: 200_000, reintegrosPagados: 140_000 });
    expect(parcial.caja.reparto).toEqual(antes.caja.reparto);
  });

  it("mientras se le debe a Pablo no se paga ningún sueldo; ya devuelto, solo la comisión que alcanza", () => {
    // Regla de la base (trigger priorizar_reintegro_personal): primero se devuelve el gasto personal.
    expect(antes.resumen.hoyPagable).toBe(0);
    // Con #61 los $259.260 que quedaron en marcos de stock ya no cuentan como plata para pagar hoy:
    // a Isadora le alcanza su comisión menos el faltante (−$95.877) y menos ese stock.
    expect(despues.caja.saldoTrasPagos).toBe(-95_877);
    expect(despues.caja.compraStock).toBe(259_260);
    expect(despues.resumen.hoyPagable).toBe(452_682 - 95_877 - 259_260);
  });
});
