import { requiereVoucher, validarVoucher } from "./voucher";

export type AdjuntoPago = { tipo: string };

type Pago = {
  fecha: string;
  monto: number;
  medio_pago: string;
  numero_voucher?: string | null;
  boleta_folio?: string | null;
  documentos_paciente?: readonly AdjuntoPago[] | null;
};

export function requiereBoleta(medio: string): boolean {
  return medio === "efectivo" || medio === "transferencia";
}

export const AYUDA_FOLIO_BOLETA = "Usa el folio correlativo del SII (1, 2, 3…), sin agregar ceros.";

export function folioBoletaValido(valor: unknown): valor is string {
  return typeof valor === "string" && /^[0-9]{1,20}$/.test(valor);
}

function documentoPago(pago: Pago, folioVenta?: string) {
  const esTarjeta = requiereVoucher(pago.medio_pago, pago.monto);
  const usaFolioPorAbono = requiereBoleta(pago.medio_pago);

  if (esTarjeta) {
    const { numero } = validarVoucher(pago.medio_pago, pago.monto, pago.numero_voucher);
    if (numero) return { tipo: "voucher" as const, texto: `Voucher N° ${numero}` };
  }

  const folio = usaFolioPorAbono ? pago.boleta_folio?.trim() : undefined;
  if (folio) return { tipo: "boleta" as const, texto: `Boleta N° ${folio}` };
  const adjunto = pago.documentos_paciente?.find(doc => doc.tipo === (esTarjeta ? "voucher" : "boleta"))
    ?? pago.documentos_paciente?.find(doc => doc.tipo === "voucher" || doc.tipo === "boleta");
  if (adjunto?.tipo === "voucher") return { tipo: "voucher" as const, texto: "Voucher adjunto", adjunto: true };
  if (adjunto?.tipo === "boleta") return { tipo: "boleta" as const, texto: "Boleta adjunta", adjunto: true };
  if (folioVenta) return { tipo: "boleta" as const, texto: `Boleta N° ${folioVenta}` };
  if (esTarjeta) return { tipo: "faltaVoucher" as const, texto: "Falta el N° de voucher" };
  if (usaFolioPorAbono) return { tipo: "faltaBoleta" as const, texto: "Falta emitir/anotar la boleta" };
  return { tipo: "revisarMedio" as const, texto: "Revisa el medio de pago y su respaldo" };
}

export function respaldosPago<T extends Pago>(total: number, pagos: readonly T[], folioVenta?: string | null) {
  const folio = folioVenta?.trim();
  const boletaVenta = folio ? { folio, monto: total } : null;
  const filas = pagos.filter(pago => pago.monto > 0).map(pago => ({
    ...pago,
    documento: documentoPago(pago, folio),
  }));
  const pagado = filas.reduce((suma, fila) => suma + fila.monto, 0);
  const voucher = filas.filter(f => f.documento.tipo === "voucher").reduce((suma, f) => suma + f.monto, 0);
  const boleta = filas.filter(f => f.documento.tipo === "boleta").reduce((suma, f) => suma + f.monto, 0);
  const saldoPendiente = Math.max(0, total - pagado);
  const pasos = [];
  if (filas.some(f => f.documento.tipo === "faltaVoucher")) pasos.push("Copia el número de cada voucher desde el original.");
  if (filas.some(f => f.documento.tipo === "faltaBoleta")) pasos.push("Emite la boleta electrónica si falta y anota su folio.");
  if (filas.some(f => f.documento.tipo === "revisarMedio")) pasos.push("Revisa el medio de pago registrado y confirma su respaldo.");
  if (saldoPendiente > 0) pasos.push("Hay saldo pendiente. Indica cuánto se pagó y cuánto falta.");
  if (pagado > total) pasos.push("Los pagos superan el total. Revisa la conciliación antes de presentar los documentos.");
  return { filas, boletaVenta, totales: { voucher, boleta, sinRespaldo: pagado - voucher - boleta, saldoPendiente }, pasos };
}
