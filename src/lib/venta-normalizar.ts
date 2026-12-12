import {esNivelMarco,type NivelMarco} from "./niveles-marco";
// Validación y normalización de lo que manda el punto de venta, ANTES de
// guardar. Es código puro (sin base de datos) para poder probarlo caso a
// caso.
//
// El caso que lo motivó (F01, folio 62): la vendedora llenó solo el
// "Lente 2". El ítem de venta quedó con cristal_slot=2, pero la orden de
// trabajo guardó ese cristal en su PRIMER cupo, porque la lista de
// cristales viajaba sin número y se asignaba por posición. Resultado: el
// ítem apuntaba a un cupo vacío y su costo se contaba como $0. Lo mismo
// pasaba con los marcos (iban por posición, no por lente).
//
// Ahora cada cristal y cada marco viajan con su cupo explícito, y acá se
// compactan de forma consistente: si solo vino el Lente 2, pasa a ser el
// cupo 1 de la orden, y su ítem y su marco se renumeran igual.

// Número de par dentro de la venta (1, 2, 3…). Cada orden de trabajo
// tiene dos cupos de cristal: los pares 1 y 2 van en la primera orden, el
// 3 y el 4 en la segunda, y así. Una venta de uno o dos pares queda igual
// que siempre, en una sola orden.
export type Cupo = number;
export const MAX_PARES = 6;

export function ubicacionDeCupo(cupo: Cupo): { orden: number; slot: 1 | 2 } {
  return { orden: Math.ceil(cupo / 2) - 1, slot: cupo % 2 === 1 ? 1 : 2 };
}

export type CristalPedido = {
  slot: Cupo;
  tipoLente: string;
  rangoReceta: string;
  tratamiento: string;
  posicion?: "lejos" | "cerca" | null;
  // Extra que se suma al cristal sin cambiar su tratamiento (lib/filtro-ambar.ts).
  filtroAmbar?: boolean;
};

// Un marco es del inventario (productoId), del paciente (marcoPropio) o
// descrito en palabras ("acetato rojo"), sin cargarlo al inventario.
export type ArmazonPedido = { slot: Cupo; productoId: string | null; marcoPropio: boolean; descripcion?: string | null; codigo?: string | null; nivelMarco?: NivelMarco; recargoEditado?: boolean };

export type ItemPedido = {
  productoId?: string | null;
  descripcion: string;
  cantidad: number;
  precioUnitario: number;
  descuento?: number;
  cristalSlot?: Cupo | null;
  marcoSlot?: Cupo | null;
  armazonSlot?: Cupo | null;
  // Lente regalado: puede ir en $0 aunque su tarifa esté por cotizar.
  esCortesia?: boolean;
};

export type VentaNormalizada = {
  cristales: (CristalPedido & { cupo: Cupo })[];
  marcoDeCupo: Partial<Record<Cupo, ArmazonPedido>>;
  items: ItemPedido[];
};

const esEnteroNoNegativo = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

export function normalizarVenta(
  cristales: CristalPedido[],
  armazones: ArmazonPedido[],
  items: ItemPedido[]
): { ok: true; venta: VentaNormalizada } | { ok: false; error: string } {
  if (items.length === 0) return { ok: false, error: "La venta no tiene ítems." };
  for (const i of items) {
    if (!esEnteroNoNegativo(i.cantidad) || i.cantidad === 0) {
      return { ok: false, error: `Cantidad inválida en "${i.descripcion}".` };
    }
    if (!esEnteroNoNegativo(i.precioUnitario) || !Number.isSafeInteger(i.cantidad * i.precioUnitario)) {
      return { ok: false, error: `Precio inválido en "${i.descripcion}".` };
    }
    if (i.descuento !== undefined && (!esEnteroNoNegativo(i.descuento) || i.descuento > i.cantidad * i.precioUnitario)) {
      return { ok: false, error: `Descuento inválido en "${i.descripcion}".` };
    }
  }

  if (cristales.some((c) => c.filtroAmbar !== undefined && typeof c.filtroAmbar !== "boolean")) {
    return { ok: false, error: "El filtro ámbar viene con un valor inválido." };
  }
  if (cristales.length > MAX_PARES) {
    return { ok: false, error: `Una venta lleva como máximo ${MAX_PARES} pares de cristales.` };
  }
  const slots = cristales.map((c) => c.slot);
  if (new Set(slots).size !== slots.length || slots.some((s) => !Number.isInteger(s) || s < 1 || s > MAX_PARES)) {
    return { ok: false, error: "Los cristales vienen con cupos repetidos o inválidos." };
  }

  // Cada cristal tiene exactamente un ítem que lo cobra, y ningún ítem
  // apunta a un cristal que no viene.
  for (const c of cristales) {
    const cobran = items.filter((i) => i.cristalSlot === c.slot).length;
    if (cobran !== 1) return { ok: false, error: `El Lente ${c.slot} no tiene exactamente un ítem de cobro.` };
  }
  if (items.some((i) => i.cristalSlot && !slots.includes(i.cristalSlot))) {
    return { ok: false, error: "Hay un ítem de cristal sin su cristal." };
  }

  const ordenados = [...cristales].sort((a, b) => a.slot - b.slot);
  const cupoNuevo = new Map<Cupo, Cupo>(ordenados.map((c, i) => [c.slot, i + 1]));

  if(armazones.some(a=>a.nivelMarco!==undefined&&!esNivelMarco(a.nivelMarco)))return {ok:false,error:"Línea de marco inválida."};
  if(armazones.some(a=>a.marcoPropio&&a.nivelMarco&&a.nivelMarco!=="esencial"))return {ok:false,error:"Un marco del paciente no lleva recargo de línea."};
  if(new Set(armazones.map(a=>a.slot)).size!==armazones.length)return {ok:false,error:"Hay dos marcos asignados al mismo par."};
  if(items.some(i=>i.marcoSlot!=null&&(!Number.isInteger(i.marcoSlot)||!slots.includes(i.marcoSlot)||i.cristalSlot!=null)))return {ok:false,error:"Recargo de marco sin su par."};
  const marcoDeCupo: Partial<Record<Cupo, ArmazonPedido>> = {};
  for (const a of armazones) {
    const cupo = cupoNuevo.get(a.slot);
    // Un marco sin su lente igual se vende (es un ítem más), pero no se
    // ata a ningún cupo de la orden.
    if (cupo) marcoDeCupo[cupo] = { ...a, slot: cupo };
  }

  const fisicos = items.filter(i => i.armazonSlot != null);
  if (fisicos.some(i => i.cantidad !== 1 || i.marcoSlot != null || i.cristalSlot != null ||
    !slots.includes(i.armazonSlot!) ||
    (i.productoId ?? null) !== (marcoDeCupo[cupoNuevo.get(i.armazonSlot!)!]?.productoId ?? null)) ||
    new Set(fisicos.map(i => i.armazonSlot)).size !== fisicos.length) {
    return { ok: false, error: "Revisa el marco de inventario de cada par." };
  }
  if (armazones.some(a => a.codigo != null && (typeof a.codigo !== "string" || a.codigo.length > 80 ||
    !fisicos.some(i => i.armazonSlot === a.slot)))) {
    return { ok: false, error: "Revisa el código del marco antes de guardar." };
  }

  return {
    ok: true,
    venta: {
      cristales: ordenados.map((c) => ({ ...c, cupo: cupoNuevo.get(c.slot)! })),
      marcoDeCupo,
      items: items.map(i => ({
        ...i,
        cristalSlot: i.cristalSlot ? cupoNuevo.get(i.cristalSlot)! : null,
        ...(i.marcoSlot ? { marcoSlot: cupoNuevo.get(i.marcoSlot)! } : {}),
        ...(i.armazonSlot ? { armazonSlot: cupoNuevo.get(i.armazonSlot)! } : {}),
      })),
    },
  };
}
