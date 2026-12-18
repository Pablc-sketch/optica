// Cuánto falta pagarle a Fides, operativo por operativo, para Inicio.
// Fides cobra los cristales de cada operativo en una factura. Lo que calcula
// Lentia desde las OT es solo una estimación (suele salir más alto), así que:
//  - con el total real de Fides anotado: falta lo real menos lo pagado;
//  - con un pago a Fides anotado y sin total real: se da por pagado;
//  - sin nada pagado: falta lo que estima Lentia.
// Cada operativo sale de la lista apenas se anota su pago.
export type OperativoFides = {
  operativoId: string; nombre: string; fecha: string;
  estimado: number; real: number | null; pagado: number;
};
export type FidesPendiente = { operativoId: string; nombre: string; fecha: string; monto: number; estimado: boolean };

export function fidesPorPagar(ops: OperativoFides[], sinOperativo = 0) {
  const filas: FidesPendiente[] = ops.flatMap(o => {
    const monto = o.real !== null ? Math.max(0, o.real - o.pagado) : o.pagado > 0 ? 0 : Math.max(0, o.estimado);
    return monto > 0 ? [{ operativoId: o.operativoId, nombre: o.nombre, fecha: o.fecha, monto, estimado: o.real === null }] : [];
  }).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.nombre.localeCompare(b.nombre));
  const total = filas.reduce((s, f) => s + f.monto, 0) + Math.max(0, sinOperativo);
  return { filas, sinOperativo: Math.max(0, sinOperativo), total };
}
