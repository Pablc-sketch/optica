import type { CatalogoLaboratorio } from "./costo-fides";
import { nombreCristal, rangoParaPosicion } from "./cristales";
import { descripcionCristal, type FiltroAmbar } from "./filtro-ambar";
import { costoRealCristal, precioVentaCristal, type FilaCristal, type PotenciasReceta } from "./precio-venta";

// Cambiar el cristal de una orden ya vendida (el paciente pide otro
// tratamiento, uno más caro, o sumarle filtro ámbar) sin anular la venta
// ni crear otra OT. El cristal nuevo se cotiza igual que en el punto de
// venta: mismo catálogo, misma receta, mismo cálculo de costo y origen.

export type CristalElegido = { tipoLente: string; tratamiento: string };

const SEPARADOR = "|||";

export function claveCristal(c: CristalElegido): string {
  return `${c.tipoLente}${SEPARADOR}${c.tratamiento}`;
}

export function leerClaveCristal(valor: string): CristalElegido | null {
  const [tipoLente, tratamiento, ...resto] = valor.split(SEPARADOR);
  if (resto.length || !tipoLente?.trim() || !tratamiento?.trim()) return null;
  return { tipoLente, tratamiento };
}

// Monofocal se talla para lejos o para cerca; Bifocal/Multifocal no
// eligen (el mismo cristal trae las dos distancias).
export function posicionDelCambio(tipoLente: string, elegida: string | null, actual: string | null): "lejos" | "cerca" | null {
  if (tipoLente !== "Monofocal") return null;
  if (elegida === "lejos" || elegida === "cerca") return elegida;
  return actual === "cerca" ? "cerca" : "lejos";
}

export type CotizacionCambio = {
  fila: FilaCristal;
  rangoReceta: string;
  posicion: "lejos" | "cerca" | null;
  origen: "stock" | "laboratorio";
  diseno: string | null;
  // Costo del par con el ámbar incluido.
  costo: number;
  // Precio de lista con el ámbar incluido; null = cristal por cotizar.
  precioLista: number | null;
  descripcion: string;
};

export function cotizarCambioCristal(args: {
  filas: FilaCristal[];
  catalogo: CatalogoLaboratorio;
  cristal: CristalElegido;
  posicion: "lejos" | "cerca" | null;
  potencias: PotenciasReceta | null;
  // Rango con que se vendió el par: se usa solo cuando no hay receta.
  rangoActual: string | null;
  filtroAmbar: boolean;
  ambar: FiltroAmbar | null;
  factorVenta: number;
  hoy: string;
}): CotizacionCambio | { error: string } {
  const { cristal, potencias } = args;
  const posicionCalculo = args.posicion ?? "lejos";
  const rangoReceta = potencias
    ? rangoParaPosicion(
        [potencias.od_esfera, potencias.oi_esfera],
        [potencias.od_cilindro, potencias.oi_cilindro],
        [potencias.od_add, potencias.oi_add],
        posicionCalculo
      )
    : args.rangoActual;
  if (!rangoReceta) return { error: "La orden no tiene receta ni rango guardado para cotizar el cristal nuevo." };
  const fila = args.filas.find(
    (f) => f.tipo_lente === cristal.tipoLente && f.tratamiento === cristal.tratamiento && f.rango_receta === rangoReceta
  );
  if (!fila) return { error: `El cristal ${cristal.tipoLente} ${cristal.tratamiento} (${rangoReceta}) no está en el catálogo.` };
  const costo = costoRealCristal(fila, potencias, posicionCalculo, args.catalogo, args.hoy);
  if (!costo) {
    return { error: `Falta la equivalencia con el laboratorio para ${cristal.tipoLente} ${cristal.tratamiento}. Revísala en Precios.` };
  }
  if (args.filtroAmbar && !args.ambar) {
    return { error: "El filtro ámbar no está habilitado. Ingresa su costo y precio en Precios." };
  }
  const ambar = args.filtroAmbar && args.ambar ? args.ambar : { costo: 0, precio: 0 };
  const base = precioVentaCristal(fila, costo.origen, args.factorVenta);
  return {
    fila,
    rangoReceta,
    posicion: args.posicion,
    origen: costo.origen,
    diseno: costo.diseno,
    costo: costo.costo + ambar.costo,
    precioLista: base > 0 ? base + ambar.precio : null,
    descripcion: descripcionCristal(`Cristales ${nombreCristal(cristal.tipoLente, cristal.tratamiento)}`, args.filtroAmbar),
  };
}

// El precio que se cobra: lo escrito, o el de lista si se dejó vacío.
// Un cristal por cotizar (sin precio de lista) necesita que se escriba.
export function precioCobradoCambio(texto: string, precioLista: number | null): number | { error: string } {
  const limpio = texto.replace(/[.\s$]/g, "");
  if (limpio === "") {
    return precioLista ?? { error: "Este cristal no tiene precio de lista. Escribe el precio que se le cobra." };
  }
  if (!/^[0-9]+$/.test(limpio)) return { error: "El precio tiene que ser un monto entero, sin negativos." };
  const n = Number(limpio);
  return Number.isSafeInteger(n) ? n : { error: "El precio no es válido." };
}
