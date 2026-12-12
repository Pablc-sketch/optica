"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requerirPerfil } from "@/lib/autorizacion";

function parsearMonto(valor: FormDataEntryValue | null): number | null {
  const n = Math.round(Number(String(valor ?? "").replace(/\./g, "").replace(",", ".")));
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

// Costo (lo que cobra el laboratorio) y precio de venta de cada combinación
// tipo de lente x rango x tratamiento. El costo llega precargado desde una
// plantilla genérica al registrar la óptica (spec: sirve de punto de
// partida), pero cada óptica puede usar un laboratorio distinto — sin poder
// editarlo acá, la utilidad de los reportes queda calculada con el costo
// de otro laboratorio, no el real.
// RLS limita el update al tenant del usuario autenticado.
export async function actualizarCostoCristal(formData: FormData) {
  const supabase = await createClient();
  const id = String(formData.get("id"));
  const costo = parsearMonto(formData.get("costo"));
  const precio = parsearMonto(formData.get("precio"));
  if (costo === null || precio === null) return;

  // El costo de stock se deja vacío cuando el laboratorio no tiene ese
  // cristal hecho para esa receta: ahí no hay dos precios, hay uno solo
  // (el tallado a medida) y el punto de venta lo cobra igual aunque se
  // marque "de stock".
  const stockTexto = String(formData.get("costo_stock") ?? "").trim();
  const costoStock = stockTexto === "" ? null : parsearMonto(formData.get("costo_stock"));

  // El precio de venta de stock también se deja vacío cuando no aplica:
  // el punto de venta cae solo al precio de laboratorio si este rango
  // nunca sale de stock para este tratamiento (no tiene sentido inventar
  // un número que nunca se va a cobrar).
  const precioStockTexto = String(formData.get("precio_stock") ?? "").trim();
  const precioVentaStock = precioStockTexto === "" ? null : parsearMonto(formData.get("precio_stock"));

  const { error } = await supabase
    .from("costos_cristales")
    .update({ costo, costo_stock: costoStock, precio_venta: precio, precio_venta_stock: precioVentaStock })
    .eq("id", id);
  if (error) throw error;
  revalidatePath("/precios");
  revalidatePath("/ventas");
  revalidatePath("/operativos");
}

// Cómo pide el laboratorio este cristal en su catálogo (ej. Fides no
// entiende "Multifocal Filtro Azul", pide el nombre de su lista). El nombre
// no cambia según el rango de la receta — es el mismo producto en distinta
// potencia — así que se escribe una vez y se aplica a todos los rangos de
// ese tipo + tratamiento.
export async function actualizarNombreLaboratorio(formData: FormData) {
  const supabase = await createClient();
  const tipoLente = String(formData.get("tipo_lente") ?? "").trim();
  const tratamiento = String(formData.get("tratamiento") ?? "").trim();
  if (!tipoLente || !tratamiento) return;

  const nombre = String(formData.get("nombre_laboratorio") ?? "").trim() || null;

  const { error } = await supabase
    .from("costos_cristales")
    .update({ nombre_laboratorio: nombre })
    .eq("tipo_lente", tipoLente)
    .eq("tratamiento", tratamiento);
  if (error) throw error;

  revalidatePath("/precios");
  revalidatePath("/laboratorio");
}

export async function actualizarPrecioProducto(formData: FormData) {
  const supabase = await createClient();
  const id = String(formData.get("id"));
  const precio = parsearMonto(formData.get("precio"));
  if (precio === null) return;

  const { error } = await supabase.from("productos").update({ precio_venta: precio }).eq("id", id);
  if (error) throw error;
  revalidatePath("/precios");
  revalidatePath("/ventas");
}

// Filtro ámbar (lib/filtro-ambar.ts): costo y precio por par del extra.
// Los dos vacíos = la óptica no lo ofrece en la venta.
export async function actualizarFiltroAmbar(formData: FormData) {
  const { supabase, tenantId } = await requerirPerfil({ roles: ["admin"] });
  const leer = (campo: string) =>
    String(formData.get(campo) ?? "").trim() === "" ? null : parsearMonto(formData.get(campo));
  const costo = leer("costo");
  const precio = leer("precio");
  const { error } = await supabase
    .from("tenants")
    .update({ filtro_ambar_costo: costo, filtro_ambar_precio: precio })
    .eq("id", tenantId);
  if (error) throw error;
  revalidatePath("/precios");
  revalidatePath("/ventas");
}
