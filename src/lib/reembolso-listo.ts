import { clp } from "./clp";
import { rutReembolso, type CompraReembolso, type ItemReembolso } from "./reembolso";
import { respaldosPago } from "./respaldos-pago";

export const VENTA_ANULADA = "Esta venta está anulada y no se puede reembolsar.";
export const EXPEDIENTE_DESACTUALIZADO = "Los pagos cambiaron desde que se generó este documento: vuelve a generarlo";

export function pagosDeCompra(compra: Pick<CompraReembolso, "id" | "pagos">) {
  return compra.pagos.filter(pago => pago.venta_id === compra.id);
}

export function prestacionDelPar(item: ItemReembolso) {
  const relacion = item.ordenes_trabajo;
  const orden = Array.isArray(relacion) ? relacion[0] : relacion;
  if (!orden) return [];
  const tipo = item.cristal_slot === 2 ? orden.tipo_lente_2 : orden.tipo_lente;
  const posicion = item.cristal_slot === 2 ? orden.posicion_2 : orden.posicion;
  if (tipo === "Bifocal") return ["Bifocales"];
  if (tipo === "Multifocal") return ["Lejos", "Cerca"];
  if (posicion === "cerca") return ["Cerca"];
  if (posicion === "lejos") return ["Lejos"];
  return [];
}

export function revisarReembolso(compra: CompraReembolso) {
  const pagos = compra.anulada ? [] : pagosDeCompra(compra);
  const respaldos = respaldosPago(compra.total, pagos, compra.boleta_folio);
  const pagado = respaldos.filas.reduce((suma, pago) => suma + pago.monto, 0);
  const base = `/ventas/${compra.id}`;
  const cristales = compra.items.filter(item => item.cristal_slot != null);
  const sinPrestacion = cristales.filter(item => !prestacionDelPar(item).length);
  const faltantes = respaldos.filas.filter(pago => !["boleta", "voucher"].includes(pago.documento.tipo));
  const diferencia = compra.total - pagado;
  const totalCorrecto = compra.total > 0 && compra.items.length > 0
    && compra.items.every(item => item.descripcion?.trim() && item.cantidad > 0 && item.precio_unitario >= 0
      && item.descuento >= 0 && item.cantidad * item.precio_unitario >= item.descuento)
    && compra.items.reduce((suma, item) => suma + item.cantidad * item.precio_unitario - item.descuento, 0) === compra.total;
  const comprobaciones = [
    { id: "total", titulo: "Total de la venta", ok: totalCorrecto,
      mensaje: compra.total === 0 ? "Venta en $0: confirma el precio real." : "Revisa los artículos y el total de la venta.", href: base },
    { id: "saldo", titulo: "Pagos completos", ok: diferencia === 0,
      mensaje: `${diferencia > 0 ? "Saldo pendiente" : "Pagado de más"}: ${clp(Math.abs(diferencia))}. Pagado ${clp(pagado)} de ${clp(compra.total)}.`, href: base },
    { id: "respaldos", titulo: "Respaldo de cada pago", ok: faltantes.length === 0,
      mensaje: "Agrega un respaldo a cada pago indicado.", href: `${base}/comprobante#pagos-y-documentos` },
    { id: "paciente", titulo: "Nombre y RUT del paciente", ok: Boolean(compra.paciente?.nombre.trim() && rutReembolso(compra.paciente.rut)),
      mensaje: "Completa el nombre y el RUT del paciente.", href: compra.paciente_id ? `/pacientes/${compra.paciente_id}` : base },
    { id: "optica", titulo: "Razón social y RUT de la óptica", ok: Boolean(compra.optica?.razon_social?.trim() && rutReembolso(compra.optica.rut_empresa)),
      mensaje: "Completa la razón social y el RUT de la óptica.", href: "/configuracion" },
    { id: "prestacion", titulo: "Tipo de lente de cada par", ok: cristales.length > 0 && sinPrestacion.length === 0,
      mensaje: cristales.length ? "Completa el tipo de lente en cada orden indicada." : "Esta venta no tiene pares de lentes registrados.", href: base },
  ];
  const bloqueo = compra.anulada ? VENTA_ANULADA : comprobaciones.find(paso => !paso.ok)?.mensaje ?? null;
  return { listo: bloqueo === null, bloqueo, comprobaciones, respaldos, faltantes, sinPrestacion, pagado };
}
