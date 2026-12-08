import { describe, expect, it } from "vitest";
import { folioBoletaValido, respaldosPago } from "../src/lib/respaldos-pago";

const efectivo = { fecha: "2026-10-01", monto: 20000, medio_pago: "efectivo", boleta_folio: "00048" };
const tarjeta = { fecha: "2026-10-15", monto: 30000, medio_pago: "debito", numero_voucher: "00092" };

describe("respaldos por pago", () => {
  it("muestra el abono en efectivo y el pago posterior con tarjeta", () => {
    const { filas, totales, pasos } = respaldosPago(50000, [efectivo, tarjeta]);
    expect(filas.map(p => [p.fecha, p.monto, p.documento.texto])).toEqual([
      ["2026-10-01", 20000, "Boleta N° 00048"],
      ["2026-10-15", 30000, "Voucher N° 00092"],
    ]);
    expect(totales).toEqual({ voucher: 30000, boleta: 20000, sinRespaldo: 0, saldoPendiente: 0 });
    expect(pasos).toEqual([]);
  });

  it("asigna el documento por medio cuando la tarjeta se pagó primero", () => {
    const { filas } = respaldosPago(50000, [{ ...tarjeta, fecha: efectivo.fecha }, { ...efectivo, fecha: tarjeta.fecha }]);
    expect(filas.map(p => p.documento.texto)).toEqual(["Voucher N° 00092", "Boleta N° 00048"]);
  });

  it("usa boleta para transferencia y voucher para crédito", () => {
    const transferencia = { ...efectivo, medio_pago: "transferencia" };
    const credito = { ...tarjeta, medio_pago: "credito" };
    expect(respaldosPago(50000, [transferencia, credito]).filas.map(p => p.documento.tipo)).toEqual(["boleta", "voucher"]);
    const sinBoleta = respaldosPago(50000, [{ ...transferencia, boleta_folio: null }, credito]);
    expect(sinBoleta.filas[0].documento.texto).toBe("Boleta o comprobante en papel (corchetear)");
    expect(sinBoleta.totales.sinRespaldo).toBe(0);
    expect(sinBoleta.pasos).toEqual([]);
  });

  it("conserva una fila por pago de tarjeta", () => {
    const { filas, totales } = respaldosPago(60000, [tarjeta, { ...tarjeta, medio_pago: "credito", numero_voucher: "CR-0093" }]);
    expect(filas.map(p => p.documento.texto)).toEqual(["Voucher N° 00092", "Voucher N° CR-0093"]);
    expect(totales.voucher).toBe(60000);
  });

  it("usa la boleta de la venta para efectivo sin folio propio y prioriza el folio del abono", () => {
    const { filas } = respaldosPago(40000, [efectivo, { ...efectivo, boleta_folio: null }], "51");
    expect(filas.map(p => p.documento.texto)).toEqual(["Boleta N° 00048", "Boleta N° 51"]);
  });

  it("usa la boleta de la venta para efectivo y tarjeta sin documento propio", () => {
    const { filas, boletaVenta, totales, pasos } = respaldosPago(50000, [
      { ...efectivo, boleta_folio: null }, { ...tarjeta, numero_voucher: null },
    ], "51");
    expect(filas.map(p => p.documento.texto)).toEqual(["Boleta N° 51", "Boleta N° 51"]);
    expect(boletaVenta).toEqual({ folio: "51", monto: 50000 });
    expect(totales).toEqual({ voucher: 0, boleta: 50000, sinRespaldo: 0, saldoPendiente: 0 });
    expect(pasos).toEqual([]);
  });

  it("prioriza el voucher numerado sobre la boleta de la venta", () => {
    expect(respaldosPago(30000, [tarjeta], "51").filas[0].documento.texto).toBe("Voucher N° 00092");
  });

  it.each(["debito", "credito"])("usa el voucher en papel para %s sin número, adjunto ni boleta", medio_pago => {
    const { filas, totales, pasos } = respaldosPago(30000, [{ ...tarjeta, medio_pago, numero_voucher: null }]);
    expect(filas[0].documento).toEqual({ tipo: "voucher", texto: "Voucher en papel (corchetear)", papel: true });
    expect(totales).toEqual({ voucher: 30000, boleta: 0, sinRespaldo: 0, saldoPendiente: 0 });
    expect(pasos).toEqual([]);
  });

  it("distingue el saldo pendiente de un pago sin respaldo e ignora montos no positivos", () => {
    const { filas, totales, pasos } = respaldosPago(50000, [efectivo, { ...tarjeta, monto: 0 }, { ...tarjeta, monto: -1 }]);
    expect(filas).toHaveLength(1);
    expect(totales).toEqual({ voucher: 0, boleta: 20000, sinRespaldo: 0, saldoPendiente: 30000 });
    expect(pasos.join(" ")).toContain("Hay saldo pendiente");
  });

  it("usa la boleta de la venta para otro medio y pide revisión si falta", () => {
    const pago = { ...efectivo, medio_pago: "otro" };
    expect(respaldosPago(20000, [pago], "51").filas[0].documento.texto).toBe("Boleta N° 51");
    const { filas, totales } = respaldosPago(20000, [pago]);
    expect(filas[0].documento.tipo).toBe("revisarMedio");
    expect(totales.sinRespaldo).toBe(20000);
  });

  it("usa el adjunto de cada abono antes de la boleta de la venta", () => {
    const { filas, totales, pasos } = respaldosPago(50000, [
      { ...efectivo, boleta_folio: null, documentos_paciente: [{ tipo: "boleta" }] },
      { ...tarjeta, numero_voucher: null, documentos_paciente: [{ tipo: "voucher" }] },
    ], "51");
    expect(filas.map(p => [p.documento.texto, p.documento.adjunto])).toEqual([
      ["Boleta adjunta", true], ["Voucher adjunto", true],
    ]);
    expect(totales).toEqual({ voucher: 30000, boleta: 20000, sinRespaldo: 0, saldoPendiente: 0 });
    expect(pasos).toEqual([]);
  });

  it("prefiere los números anotados y omite adjuntos de otro tipo", () => {
    const { filas } = respaldosPago(70000, [
      { ...efectivo, boleta_folio: "1", documentos_paciente: [{ tipo: "voucher" }] },
      { ...tarjeta, numero_voucher: "123456789012", documentos_paciente: [{ tipo: "boleta" }] },
      { ...efectivo, boleta_folio: null, documentos_paciente: [{ tipo: "receta" }] },
    ]);
    expect(filas.map(p => p.documento.texto)).toEqual([
      "Boleta N° 1", "Voucher N° 123456789012", "Boleta o comprobante en papel (corchetear)",
    ]);
  });

  it.each(["1", "2", "3"])("acepta el folio correlativo %s sin ceros iniciales", folio => {
    expect(folioBoletaValido(folio)).toBe(true);
  });

  it("acepta solo folios de hasta 20 dígitos y conserva los ceros", () => {
    expect(folioBoletaValido("0001")).toBe(true);
    expect(folioBoletaValido("1".repeat(20))).toBe(true);
    for (const valor of ["", "12-A", "1".repeat(21), 123]) expect(folioBoletaValido(valor)).toBe(false);
  });

  it("usa el número de operación anotado en una transferencia sin boleta", () => {
    const transferencia = { fecha: "2026-11-23", monto: 160000, medio_pago: "transferencia", numero_voucher: "191185114038", boleta_folio: null };
    const { filas, totales, pasos } = respaldosPago(160000, [transferencia]);
    expect(filas[0].documento.texto).toBe("Voucher N° 191185114038");
    expect(totales.sinRespaldo).toBe(0);
    expect(pasos).toEqual([]);
    expect(respaldosPago(160000, [{ ...transferencia, boleta_folio: "7" }]).filas[0].documento.texto).toBe("Boleta N° 7");
  });
});
