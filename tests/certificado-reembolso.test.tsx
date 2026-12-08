import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const { query, exigirRolPagina } = vi.hoisted(() => {
  const query: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const m of ["select", "eq"]) query[m] = vi.fn(() => query);
  query.single = vi.fn();
  return { query, exigirRolPagina: vi.fn() };
});
vi.mock("@/lib/autorizacion", () => ({ exigirRolPagina }));
vi.mock("@/components/boton-imprimir", () => ({ default: () => <button>IMPRIMIR_PRUEBA</button> }));
import Certificado from "../src/app/(app)/(protegido)/ventas/[id]/certificado-fonasa/page";

function respuestas({ voucher = "000123", anulada = false, posicion = "cerca", cantidad = 2,
  estado = "listo", ocultarVoucher = false, boletaFolio = null as string | null,
  segundoPar = false, segundaPosicion = "", efectivo = false, folioAbono = null as string | null, saldo = 0 } = {}) {
  const total = (efectivo ? 150 : 100) + saldo;
  const subtotal = total - (segundoPar ? 20 : 0);
  const precio = Math.ceil(subtotal / cantidad);
  query.single.mockResolvedValueOnce({ data: { id: "venta", fecha: "2026-10-01T12:00:00Z", anulada, total,
    ocultar_voucher: ocultarVoucher, boleta_folio: boletaFolio,
    pacientes: { nombre: "Paciente de prueba", rut: "12.345.678-5", fecha_nacimiento: "1950-01-01" },
    venta_items: [{ cristal_slot: 1, cantidad, descripcion: "Cristales", precio_unitario: precio, descuento: precio * cantidad - subtotal, ordenes_trabajo: { tipo_lente: "Monofocal", posicion, estado } },
      ...(segundoPar ? [{ cristal_slot: 2, cantidad: 1, descripcion: "Cristales", precio_unitario: 20, descuento: 0, ordenes_trabajo: { tipo_lente_2: "Monofocal", posicion_2: segundaPosicion, estado: "montaje" } }] : [])],
    pagos_abonos: [
      { id: "tarjeta", venta_id: "venta", fecha: "2026-10-15T12:00:00Z", monto: 100, medio_pago: "debito", numero_voucher: voucher },
      ...(efectivo ? [{ id: "efectivo", venta_id: "venta", fecha: "2026-10-01T12:00:00Z", monto: 50, medio_pago: "efectivo", boleta_folio: folioAbono }] : []),
    ],
  }, error: null });
  query.single.mockResolvedValueOnce({ data: { nombre_comercial: "Prueba", razon_social: "Empresa prueba", rut_empresa: "76.000.000-0" }, error: null });
}
async function html() { return renderToStaticMarkup(await Certificado({ params: Promise.resolve({ id: "venta" }), searchParams: Promise.resolve({}) })); }

beforeEach(() => {
  vi.clearAllMocks();
  exigirRolPagina.mockResolvedValue({ tenantId: "optica-prueba", supabase: { from: vi.fn(() => query) } });
});
describe("certificado fiel a la venta", () => {
  it("muestra todos los cristales y conserva ceros del voucher sin inventar una boleta", async () => {
    respuestas();
    const documento = await html();
    expect(documento).toContain("4 lentes ópticos");
    expect(documento).toContain("Voucher N° 000123");
    expect(documento).toContain("$100");
    expect(documento).not.toContain("Boleta N°");
    expect(documento).toContain("[X] Cerca");
    expect(documento).not.toContain("[X] Lejos");
    expect(documento).toContain("IMPRIMIR_PRUEBA");
    expect(exigirRolPagina).toHaveBeenCalledWith(["admin", "ventas"]);
    expect(query.eq).toHaveBeenCalledWith("tenant_id", "optica-prueba");
    expect(query.eq).toHaveBeenCalledWith("id", "optica-prueba");
  });
  it("no presume lejos cuando la orden no indica posición", async () => {
    respuestas({ posicion: "" });
    expect(await html()).not.toContain("[X] Lejos");
  });
  it("permite imprimir con voucher en papel cuando falta el número", async () => {
    respuestas({ voucher: "" });
    const documento = await html();
    expect(documento).toContain("IMPRIMIR_PRUEBA");
    expect(documento).toMatch(/Voucher en papel \(corchetear\).*?\$100/);
    expect(documento).not.toContain("Voucher N°");
  });
  it("no ofrece imprimir un certificado de venta anulada", async () => {
    respuestas({ anulada: true });
    expect(await html()).not.toContain("IMPRIMIR_PRUEBA");
  });
  it("solo certifica entrega cuando todas las órdenes del certificado están entregadas", async () => {
    respuestas({ estado: "listo" });
    expect(await html()).not.toContain("ENTREGADO");
    respuestas({ estado: "entregado" });
    expect(await html()).toContain("ENTREGADO");
    respuestas({ estado: "entregado", segundoPar: true, segundaPosicion: "lejos" });
    expect(await html()).not.toContain("ENTREGADO");
  });
  it("lista la boleta y el voucher con los montos de sus abonos", async () => {
    respuestas({ efectivo: true, folioAbono: "123" });
    const documento = await html();
    expect(documento).toMatch(/Boleta N° 123.*?\$50/);
    expect(documento).toMatch(/Voucher N° 000123.*?\$100/);
    expect(documento).toContain("IMPRIMIR_PRUEBA");
  });
  it("la boleta de la venta se muestra una vez por el total y permite imprimir sin voucher", async () => {
    for (const voucher of ["", "000123"]) {
      respuestas({ efectivo: true, folioAbono: "456", voucher, boletaFolio: "123" });
      const documento = await html();
      expect(documento).toContain("IMPRIMIR_PRUEBA");
      expect(documento).toMatch(/Boleta N° 123.*?\$150/);
      expect(documento.match(/Boleta N° 123/g)).toHaveLength(1);
      expect(documento).not.toContain("Boleta N° 456");
      expect(documento).not.toContain("Voucher N°");
    }
  });
  it("respeta ocultar el voucher si no hay boleta de la venta", async () => {
    respuestas({ ocultarVoucher: true });
    const documento = await html();
    expect(documento).toContain("IMPRIMIR_PRUEBA");
    expect(documento).not.toContain("Voucher N°");
  });
  it("el voucher no permite imprimir si falta la boleta del efectivo", async () => {
    respuestas({ efectivo: true });
    const documento = await html();
    expect(documento).not.toContain("IMPRIMIR_PRUEBA");
    expect(documento).toContain("Agrega un respaldo a cada pago");
  });
  it("indica el saldo y bloquea la impresión aunque los abonos tengan respaldo", async () => {
    respuestas({ saldo: 50 });
    const documento = await html();
    expect(documento).toMatch(/Saldo pendiente:.*?\$50/);
    expect(documento).not.toContain("IMPRIMIR_PRUEBA");
  });
  it("un par completo no encubre la prestación incompleta del segundo", async () => {
    respuestas({ segundoPar: true });
    const documento = await html();
    expect(documento).not.toContain("IMPRIMIR_PRUEBA");
    expect(documento).toContain("Completa el tipo de lente");
  });
  it("bloquea la impresión manual si falta la prestación", async () => {
    respuestas({ segundoPar: true });
    const documento = renderToStaticMarkup(await Certificado({ params: Promise.resolve({ id: "venta" }), searchParams: Promise.resolve({ prestacion: "mano" }) }));
    expect(documento).not.toContain("IMPRIMIR_PRUEBA");
  });
  it("permite marcar a mano cuando todas las prestaciones están registradas", async () => {
    respuestas({ segundoPar: true, segundaPosicion: "lejos" });
    const documento = renderToStaticMarkup(await Certificado({ params: Promise.resolve({ id: "venta" }), searchParams: Promise.resolve({ prestacion: "mano" }) }));
    expect(documento).toContain("IMPRIMIR_PRUEBA");
    expect(documento).not.toContain("[X]");
  });
});
