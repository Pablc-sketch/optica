import { NIVELES_MARCO, nombreNivelMarco, type NivelMarco } from "./niveles-marco";

// Cambiar la línea del marco (Esencial, Selección, Premium, Colección
// Especial) de una orden ya vendida. La línea vive al inicio de la
// descripción del marco en la OT ("Premium · acetato negro · cód. X") y su
// cobro es el ítem "Marco Premium (par 1)" de la venta.

const PREFIJO = /^(Esencial|Selección|Premium|Colección Especial)(\s*·\s*|$)/;

export function lineaDeDescripcion(descripcion: string | null): NivelMarco | null {
  const m = (descripcion ?? "").match(PREFIJO);
  return m ? NIVELES_MARCO.find((n) => n.nombre === m[1])!.id : null;
}

// Igual que en la base: cambia solo el nombre de la línea y deja el resto.
export function descripcionConLinea(nivel: NivelMarco, descripcion: string | null): string {
  const resto = (descripcion ?? "").replace(PREFIJO, "").trim();
  return `${nombreNivelMarco(nivel)}${resto ? ` · ${resto}` : ""}`.slice(0, 120);
}
