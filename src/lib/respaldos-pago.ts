import { requiereVoucher, validarVoucher } from "./voucher";

type Pago = {
  fecha: string;
  monto: number;
  medio_pago: string;
  numero_voucher?: string | null;
  boleta_folio?: string | null;
};

export function requiereBoleta(medio: string): boolean {
  return medio === "efectivo" || medio === "transferencia";
}

export function folioBoletaValido(valor: unknown): valor is string {
  return typeof valor === "string" && /^[0-9]{1,20}$/.test(valor);
}

function documentoPago(pago: Pago, folioVenta?: string | null) {
  if (requiereVoucher(pago.medio_pago, pago.monto)) {
    const { numero } = validarVoucher(pago.medio_pago, pago.monto, pago.numero_voucher);
    return numero
      ? { tipo: "voucher" as const, texto: `Voucher N° ${numero}` }
      : { tipo: "faltaVoucher" as const, texto: "Falta el N° de voucher" };
  }
  if (requiereBoleta(pago.medio_pago)) {
    const folio = pago.boleta_folio?.trim() || folioVenta?.trim();
    return folio
      ? { tipo: "boleta" as const, texto: `Boleta N° ${folio}` }
      : { tipo: "faltaBoleta" as const, texto: "Falta emitir/anotar la boleta" };
  }
  return { tipo: "revisarMedio" as const, texto: "Revisa el medio de pago y su respaldo" };
}

export function respaldosPago<T extends Pago>(total: number, pagos: readonly T[], folioVenta?: string | null) {
  const filas = pagos.filter(pago => pago.monto > 0).map(pago => ({
    ...pago,
    documento: documentoPago(pago, folioVenta),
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
  return { filas, totales: { voucher, boleta, sinRespaldo: pagado - voucher - boleta, saldoPendiente }, pasos };
}
