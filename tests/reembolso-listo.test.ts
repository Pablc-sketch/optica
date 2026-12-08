import { describe, expect, it } from "vitest";
import { huellaReembolso } from "../src/lib/huella-reembolso";
import type { CompraReembolso, PagoReembolso } from "../src/lib/reembolso";
import { revisarReembolso, VENTA_ANULADA } from "../src/lib/reembolso-listo";

const tarjeta: PagoReembolso = {
  id: "tarjeta", venta_id: "vigente", fecha: "2026-10-01", monto: 10000,
  medio_pago: "debito", numero_voucher: "123456789012",
};
const efectivo: PagoReembolso = {
  id: "efectivo", venta_id: "vigente", fecha: "2026-10-02", monto: 10000,
  medio_pago: "efectivo", numero_voucher: null,
};
const compra: CompraReembolso = {
  id: "vigente", fecha: "2026-10-01", total: 10000, anulada: false,
  paciente_id: "ficticio", paciente: { nombre: "Paciente ficticio", rut: "11.111.111-1" },
  optica: { nombre_comercial: "Óptica de prueba", razon_social: "Óptica ficticia", rut_empresa: "76.000.000-0" },
  items: [{
    descripcion: "Cristales", cantidad: 1, precio_unitario: 10000, descuento: 0, cristal_slot: 1,
    ordenes_trabajo: { tipo_lente: "Monofocal", posicion: "lejos", tipo_lente_2: null, posicion_2: null },
  }],
  pagos: [tarjeta],
};

describe("revisión del reembolso", () => {
  it("bloquea la venta anulada y descarta sus abonos", () => {
    const revision = revisarReembolso({ ...compra, anulada: true });
    expect(revision.bloqueo).toBe(VENTA_ANULADA);
    expect(revision.pagado).toBe(0);
    expect(revision.respaldos.filas).toEqual([]);
  });

  it("no usa el abono de la compra anulada del mismo paciente", () => {
    const anulada = { ...compra, id: "anulada", anulada: true, pagos: [{ ...tarjeta, id: "viejo", venta_id: "anulada" }] };
    const vigente = { ...compra, pagos: [...anulada.pagos, { ...tarjeta, monto: 4000 }] };
    const revision = revisarReembolso(vigente);
    expect(revision.pagado).toBe(4000);
    expect(revision.bloqueo).toContain("Saldo pendiente");
    expect(revision.respaldos.filas.map(p => p.id)).toEqual(["tarjeta"]);
  });

  it("bloquea una venta en $0", () => {
    const revision = revisarReembolso({ ...compra, total: 0, pagos: [] });
    expect(revision.bloqueo).toBe("Venta en $0: confirma el precio real.");
  });

  it.each([
    [7000, "Saldo pendiente", "$3.000"],
    [12000, "Pagado de más", "$2.000"],
  ])("bloquea el descuadre con $%s pagados", (monto, motivo, diferencia) => {
    const revision = revisarReembolso({ ...compra, pagos: [{ ...tarjeta, monto }] });
    expect(revision.listo).toBe(false);
    expect(revision.bloqueo).toContain(motivo);
    expect(revision.bloqueo).toContain(diferencia);
  });

  it("acepta efectivo sin boleta como comprobante en papel", () => {
    const revision = revisarReembolso({ ...compra, pagos: [efectivo] });
    expect(revision.faltantes).toEqual([]);
    expect(revision.respaldos.filas[0].documento.texto).toBe("Boleta o comprobante en papel (corchetear)");
    expect(revision.listo).toBe(true);
  });

  it("acepta efectivo con una boleta adjunta", () => {
    const pago = { ...efectivo, documentos_paciente: [{ id: "adjunto", tipo: "boleta", abono_id: efectivo.id }] };
    expect(revisarReembolso({ ...compra, pagos: [pago] }).listo).toBe(true);
  });

  it("acepta el pago con tarjeta y su voucher", () => {
    expect(revisarReembolso(compra).listo).toBe(true);
  });

  it("deja listo el pago con tarjeta sin número de voucher ni boleta", () => {
    const revision = revisarReembolso({ ...compra, pagos: [{ ...tarjeta, numero_voucher: null }] });
    expect(revision.listo).toBe(true);
    expect(revision.faltantes).toEqual([]);
    expect(revision.respaldos.filas[0].documento.texto).toBe("Voucher en papel (corchetear)");
  });

  it("revisa por separado la tarjeta y el efectivo posterior", () => {
    const pagos = [{ ...tarjeta, monto: 4000 }, { ...efectivo, monto: 6000, boleta_folio: "1" }];
    expect(revisarReembolso({ ...compra, pagos }).listo).toBe(true);
    const sinFolio = revisarReembolso({ ...compra, pagos: [pagos[0], { ...pagos[1], boleta_folio: null }] });
    expect(sinFolio.listo).toBe(true);
    expect(sinFolio.respaldos.filas[1].documento.texto).toBe("Boleta o comprobante en papel (corchetear)");
  });

  it("requiere la prestación del segundo par aunque el primero esté completo", () => {
    const item = { ...compra.items[0], precio_unitario: 5000 };
    const revision = revisarReembolso({ ...compra, items: [item, { ...item, cristal_slot: 2 }] });
    expect(revision.listo).toBe(false);
    expect(revision.sinPrestacion).toHaveLength(1);
  });
});

describe("huella del expediente", () => {
  it("cambia al modificar un abono conservando el total pagado", () => {
    const original = { ...compra, pagos: [tarjeta] };
    expect(huellaReembolso({ ...original, pagos: [{ ...tarjeta, numero_voucher: "123456789013" }] }))
      .not.toBe(huellaReembolso(original));
  });

  it("ignora el orden y los pagos de otra venta", () => {
    const original = { ...compra, pagos: [tarjeta, efectivo] };
    expect(huellaReembolso({ ...original, pagos: [efectivo, { ...tarjeta, venta_id: "otra" }, tarjeta] }))
      .toBe(huellaReembolso(original));
  });

  it("cambia si se reemplaza el documento de un abono", () => {
    const conAdjunto = (id: string) => ({ ...compra, pagos: [{ ...efectivo, documentos_paciente: [{ id, tipo: "boleta" }] }] });
    expect(huellaReembolso(conAdjunto("nuevo"))).not.toBe(huellaReembolso(conAdjunto("original")));
  });
});
