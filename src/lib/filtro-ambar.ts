// Filtro ámbar: un extra que se suma a cualquier cristal (monofocal,
// bifocal, multifocal…) sin tocar su tratamiento. Pedido de Pablo
// (12-12-2026): el bifocal antirreflejo sigue siendo el mismo cristal, y
// el ámbar va aparte, con su propio costo y precio por par, y tiene que
// salir escrito en el pedido de cristales.
//
// Cada óptica fija el costo y el precio en /precios. Si los dos quedan
// vacíos, el extra no se ofrece en la venta.
export type FiltroAmbar = { costo: number; precio: number };

export const NOMBRE_FILTRO_AMBAR = "Filtro ámbar";
export const INDICACION_FILTRO_AMBAR = "CON FILTRO ÁMBAR";

const monto = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null);

export function leerFiltroAmbar(costo: unknown, precio: unknown): FiltroAmbar | null {
  const c = monto(costo);
  const p = monto(precio);
  if (c === null && p === null) return null;
  return { costo: c ?? 0, precio: p ?? 0 };
}

export function descripcionCristal(base: string, filtroAmbar: boolean | undefined): string {
  return filtroAmbar ? `${base} + ${NOMBRE_FILTRO_AMBAR}` : base;
}
