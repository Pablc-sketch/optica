import { createHash } from "node:crypto";
import { pagosDeCompra } from "./reembolso-listo";
import type { CompraReembolso } from "./reembolso";

function ordenar<T>(valores: readonly T[]): T[] {
  return [...valores].sort((a, b) => {
    const izquierda = JSON.stringify(a);
    const derecha = JSON.stringify(b);
    return izquierda < derecha ? -1 : izquierda > derecha ? 1 : 0;
  });
}

export function huellaReembolso(compra: CompraReembolso) {
  const respaldos = (documentos: CompraReembolso["documentos_paciente"] | null) =>
    ordenar((documentos ?? []).filter(doc => doc.tipo === "boleta" || doc.tipo === "voucher")
      .map(doc => [doc.id, doc.tipo, doc.abono_id]));
  const datos = [
    "reembolso-v1", compra.id, compra.anulada, compra.total, compra.fecha,
    compra.fecha_documentos, compra.reembolso_entidad, compra.boleta_folio, compra.ocultar_voucher,
    compra.paciente_id,
    compra.paciente && [compra.paciente.nombre, compra.paciente.rut, compra.paciente.telefono, compra.paciente.fecha_nacimiento],
    compra.optica && [compra.optica.razon_social, compra.optica.rut_empresa, compra.optica.nombre_comercial],
    ordenar(pagosDeCompra(compra).map(pago => [
      pago.id, pago.fecha, pago.medio_pago, pago.monto, pago.numero_voucher, pago.boleta_folio,
      respaldos(pago.documentos_paciente),
    ])),
    respaldos(compra.documentos_paciente),
    ordenar(compra.items.map(item => [
      item.descripcion, item.cantidad, item.precio_unitario, item.descuento, item.cristal_slot, item.ot_id,
      item.ordenes_trabajo,
    ])),
  ];
  return createHash("sha256").update(JSON.stringify(datos)).digest("hex");
}
