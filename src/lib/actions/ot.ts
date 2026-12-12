"use server";

import { revalidatePath } from "next/cache";
import { requerirPerfil, SinPermiso } from "@/lib/autorizacion";
import { revalidarOperacionVenta } from "@/lib/revalidar-venta";
import { cargarCatalogoParaCotizar } from "@/lib/catalogo-laboratorio";
import { cotizarCambioCristal, leerClaveCristal, posicionDelCambio, precioCobradoCambio } from "@/lib/cambio-cristal";
import { leerFiltroAmbar } from "@/lib/filtro-ambar";
import { diaEnChile } from "@/lib/fechas";
import { esNivelMarco, leerRecargosMarcos, nivelesMarcoDisponibles, nombreNivelMarco } from "@/lib/niveles-marco";
import { precioListaMarco } from "@/lib/recargos-venta";

const SIGUIENTE: Record<string, string> = {
  recepcion: "laboratorio",
  laboratorio: "montaje",
  montaje: "listo",
  listo: "entregado",
};

const ANTERIOR: Record<string, string> = {
  laboratorio: "recepcion",
  montaje: "laboratorio",
  listo: "montaje",
  entregado: "listo",
};

// El cambio se aplica solo si la OT sigue en el estado que se vio en
// pantalla: si otra persona ya la avanzó, no se salta una etapa ni se
// deshace su cambio con un formulario viejo (A05).
async function moverOT(formData: FormData, direccion: "avanzar" | "retroceder") {
  const { supabase } = await requerirPerfil({ roles: ["admin", "clinico", "ventas", "bodega"], suscripcion: true });
  const otId = String(formData.get("ot_id"));
  const estadoVisto = String(formData.get("estado_actual"));
  const destino = direccion === "avanzar" ? SIGUIENTE[estadoVisto] : ANTERIOR[estadoVisto];
  if (!destino) return;

  const cambios: Record<string, unknown> = { estado: destino };
  if (destino === "entregado") cambios.fecha_entrega_real = new Date().toISOString();
  if (direccion === "retroceder" && estadoVisto === "entregado") cambios.fecha_entrega_real = null;

  const { data, error } = await supabase
    .from("ordenes_trabajo")
    .update(cambios)
    .eq("id", otId)
    .eq("estado", estadoVisto)
    .select("id");
  if (error) throw error;
  if (!data || data.length === 0) {
    throw new Error("Esta orden cambió de estado mientras la tenías abierta. Recarga la página.");
  }

  revalidatePath(`/ot/${otId}`);
  revalidatePath("/laboratorio");
  revalidatePath("/avisos");
  revalidarOperacionVenta();
}

export async function avanzarOT(formData: FormData) {
  await moverOT(formData, "avanzar");
}

// Deshacer un "avanzar" apretado por error (pasa harto en un operativo con
// apuro, atendiendo a muchas personas seguidas) — vuelve una columna atrás
// sin tener que borrar la OT ni pedirle ayuda a nadie.
export async function retrocederOT(formData: FormData) {
  await moverOT(formData, "retroceder");
}

export async function cambiarParOT(_estado: { error?: string }, formData: FormData) {
  let perfil;
  try {
    perfil = await requerirPerfil({ roles: ["admin", "clinico"], suscripcion: true });
  } catch (e) {
    if (e instanceof SinPermiso) return { error: e.message };
    throw e;
  }
  const id = String(formData.get("ot_id") ?? "");
  const revision = String(formData.get("revision") ?? "");
  const par = Number(formData.get("par"));
  const operacion = formData.get("operacion");
  const marco = String(formData.get("marco_venta") ?? "") || null;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ||
      !Number.isFinite(Date.parse(revision)) || (par !== 1 && par !== 2) ||
      (operacion !== "cancelar" && operacion !== "reactivar")) {
    return { error: "La solicitud de cambio de par no es válida." };
  }

  const { error } = await perfil.supabase.rpc("ajustar_par_ot", {
    p_ot: id, p_par: par, p_reactivar: operacion === "reactivar", p_revision: revision, p_marco: marco,
  });
  if (error) return { error: error.message };

  revalidatePath(`/ot/${id}`);
  revalidatePath("/laboratorio");
  revalidatePath("/avisos");
  revalidatePath("/caja");
  revalidarOperacionVenta();
  return {};
}

// Solo "lejos" o "cerca" son válidos; cualquier otra cosa (incluido vacío)
// queda como null = sin definir, que es lo correcto para Bifocal/Multifocal
// (un solo cristal cubre las dos distancias).
function parsearPosicion(valor: FormDataEntryValue | null): "lejos" | "cerca" | null {
  const v = String(valor ?? "").trim();
  return v === "lejos" || v === "cerca" ? v : null;
}

// Corregir un error de tipeo sin tener que anular y rehacer toda la venta:
// marco, si el cristal es de lejos o de cerca, origen (stock/laboratorio),
// laboratorio, fecha estimada y notas. El tipo de lente/tratamiento/costo no
// se tocan acá — están ligados al precio cobrado en la venta, así que un
// cambio de lente pasa por anular y rehacer (o "Editar" en la venta, para
// ajustar solo el monto).
function parsearOrigen(valor: FormDataEntryValue | null): "stock" | "laboratorio" {
  return String(valor ?? "") === "stock" ? "stock" : "laboratorio";
}

export async function actualizarOT(formData: FormData) {
  const { supabase, tenantId, rol } = await requerirPerfil({ roles: ["admin", "clinico", "ventas", "bodega"], suscripcion: true });
  const otId = String(formData.get("ot_id"));

  // Si el paciente trae su propio marco, no importa lo que haya quedado
  // seleccionado en el desplegable — ese cristal no lleva ningún producto
  // de nuestro stock.
  const marcoPropio = formData.get("marco_propio") === "on";
  const marcoPropio2 = formData.get("marco_propio_2") === "on";

  // Si la orden ya tiene venta, el marco es parte de lo vendido: cambiarlo
  // acá dejaba el ítem de venta y el stock con el marco anterior (A06). En
  // ese caso los marcos no se tocan desde la OT; se corrigen anulando y
  // rehaciendo la venta.
  const { count: itemsVenta, error: errorVenta } = await supabase
    .from("venta_items")
    .select("id", { count: "exact", head: true })
    .eq("ot_id", otId)
    .eq("tenant_id", tenantId);
  if (errorVenta) throw errorVenta;
  const marcos =
    rol === "bodega" || (itemsVenta ?? 0) > 0
      ? {}
      : {
          ...(formData.has("armazon_producto_id") ? {
            armazon_producto_id: marcoPropio ? null : String(formData.get("armazon_producto_id") ?? "").trim() || null,
            marco_propio: marcoPropio,
          } : {}),
          ...(formData.has("armazon_producto_id_2") ? {
            armazon_producto_id_2: marcoPropio2 ? null : String(formData.get("armazon_producto_id_2") ?? "").trim() || null,
            marco_propio_2: marcoPropio2,
          } : {}),
        };

  const { error } = await supabase
    .from("ordenes_trabajo")
    .update({
      ...marcos,
      // El código impreso y la descripción son datos de la OT.
      ...(formData.has("marco_codigo") ? { marco_codigo: String(formData.get("marco_codigo") ?? "").trim().slice(0, 80) || null } : {}),
      ...(formData.has("marco_codigo_2") ? { marco_codigo_2: String(formData.get("marco_codigo_2") ?? "").trim().slice(0, 80) || null } : {}),
      marco_descripcion: String(formData.get("marco_descripcion") ?? "").trim().slice(0, 120) || null,
      marco_descripcion_2: String(formData.get("marco_descripcion_2") ?? "").trim().slice(0, 120) || null,
      posicion: parsearPosicion(formData.get("posicion")),
      posicion_2: parsearPosicion(formData.get("posicion_2")),
      origen_cristal: parsearOrigen(formData.get("origen_cristal")),
      // El segundo cristal puede salir de otro lado que el primero (lejos de
      // stock, cerca tallado): se corrige por separado, y solo si la orden
      // tiene segundo cristal — si no, el formulario no lo manda y no se toca.
      ...(formData.has("origen_cristal_2") ? { origen_cristal_2: parsearOrigen(formData.get("origen_cristal_2")) } : {}),
      proveedor_lab_id: String(formData.get("proveedor_lab_id") ?? "").trim() || null,
      fecha_entrega_estimada: String(formData.get("fecha_entrega_estimada") ?? "").trim() || null,
      notas: String(formData.get("notas") ?? "").trim() || null,
    })
    .eq("id", otId)
    .eq("tenant_id", tenantId)
    .select("id")
    .single();
  if (error) throw error;

  revalidatePath(`/ot/${otId}`);
  revalidatePath("/ot");
  revalidatePath("/inventario/compras");
  revalidatePath("/laboratorio");
  revalidatePath("/");
}

// La OT nace siempre junto con la venta que la generó (registrarVenta las
// crea en el mismo paso), así que borrar solo la fila de la OT chocaría con
// la referencia desde venta_items (23503) o dejaría la venta con un ítem
// fantasma. Si ya se cobró algo (hay pagos_abonos) no se toca nada: es
// plata real y hay que conservar el comprobante, igual que con pacientes.
// Si no se ha cobrado nada, se puede deshacer todo el error: se revierte el
// stock que salió con esa venta, se borra la venta completa y la OT.
export async function eliminarOT(formData: FormData) {
  let supabase;
  try {
    ({ supabase } = await requerirPerfil({ roles: ["admin"], suscripcion: true }));
  } catch (e) {
    if (e instanceof SinPermiso) return { ok: false as const, error: e.message };
    throw e;
  }
  const otId = String(formData.get("ot_id"));

  // Una transacción: devuelve el stock neto (venta + ediciones) y borra
  // OT, ítems y venta juntos; con pagos registrados se niega (A06).
  const { error } = await supabase.rpc("eliminar_venta_de_ot", { p_ot_id: otId });
  if (error) return { ok: false as const, error: error.message };

  revalidatePath("/ot");
  revalidatePath("/ventas");
  revalidatePath("/laboratorio");
  revalidatePath("/reportes");
  revalidatePath("/");
  return { ok: true as const };
}

// Cambiar el cristal de un par ya vendido (otro tratamiento, uno más caro,
// sumar o quitar filtro ámbar) sin anular la venta ni crear otra OT. Se
// cotiza igual que en el punto de venta, con la receta de la orden; el
// precio cobrado es el de lista salvo que se escriba otro. La base cambia
// OT e ítem de venta juntos y recalcula total y saldo.
function conAmbarElegido(formData: FormData): boolean {
  return formData.get("filtro_ambar") === "on";
}

export async function cambiarCristalOT(_estado: { error?: string }, formData: FormData): Promise<{ error?: string }> {
  let perfil;
  try {
    perfil = await requerirPerfil({ roles: ["admin", "ventas"], suscripcion: true });
  } catch (e) {
    if (e instanceof SinPermiso) return { error: e.message };
    throw e;
  }
  const { supabase, tenantId } = perfil;
  const id = String(formData.get("ot_id") ?? "");
  const revision = String(formData.get("revision") ?? "");
  const par = Number(formData.get("par"));
  const cristal = leerClaveCristal(String(formData.get("cristal") ?? ""));
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ||
      !Number.isFinite(Date.parse(revision)) || (par !== 1 && par !== 2)) {
    return { error: "La solicitud de cambio de cristal no es válida." };
  }
  if (!cristal) return { error: "Elige el cristal nuevo." };

  const { data: ot, error: errorOT } = await supabase
    .from("ordenes_trabajo")
    .select(`id, posicion, posicion_2, rango_receta, rango_receta_2, tipo_lente, tipo_lente_2,
      tratamiento, tratamiento_2, filtro_ambar, filtro_ambar_2,
      recetas:receta_id (od_esfera, od_cilindro, od_add, oi_esfera, oi_cilindro, oi_add)`)
    .eq("id", id)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (errorOT) return { error: "No se pudo cargar la orden. Intenta de nuevo." };
  if (!ot) return { error: "No se encontró la orden." };

  let cotizar;
  try {
    cotizar = await cargarCatalogoParaCotizar(supabase);
  } catch {
    return { error: "No se pudo leer el catálogo de precios. Revisa la conexión e intenta de nuevo." };
  }
  const { data: tenant } = await supabase
    .from("tenants")
    .select("factor_venta_cristales, filtro_ambar_costo, filtro_ambar_precio")
    .eq("id", tenantId)
    .single();

  const receta = ot.recetas as unknown as {
    od_esfera: number | null; od_cilindro: number | null; od_add: number | null;
    oi_esfera: number | null; oi_cilindro: number | null; oi_add: number | null;
  } | null;
  const posicion = posicionDelCambio(
    cristal.tipoLente,
    String(formData.get("posicion") ?? "") || null,
    par === 1 ? ot.posicion : ot.posicion_2,
  );
  const cotizacion = cotizarCambioCristal({
    filas: cotizar.filas,
    catalogo: cotizar.catalogo,
    cristal,
    posicion,
    potencias: receta,
    rangoActual: par === 1 ? ot.rango_receta : ot.rango_receta_2,
    filtroAmbar: conAmbarElegido(formData),
    ambar: leerFiltroAmbar(tenant?.filtro_ambar_costo, tenant?.filtro_ambar_precio),
    factorVenta: Number(tenant?.factor_venta_cristales ?? 0),
    hoy: diaEnChile(new Date().toISOString()),
  });
  if ("error" in cotizacion) return { error: cotizacion.error };
  // Mismo cristal y solo se suma o quita el ámbar: se respeta el precio
  // que se cobró (con su rebaja, si la tuvo) y se le suma o resta el ámbar.
  const conAmbar = formData.get("filtro_ambar") === "on";
  const mismoCristal = cristal.tipoLente === (par === 1 ? ot.tipo_lente : ot.tipo_lente_2)
    && cristal.tratamiento === (par === 1 ? ot.tratamiento : ot.tratamiento_2)
    && posicion === (cristal.tipoLente === "Monofocal" ? ((par === 1 ? ot.posicion : ot.posicion_2) ?? "lejos") : null);
  let base = cotizacion.precioLista;
  if (mismoCristal) {
    const { data: item } = await supabase
      .from("venta_items")
      .select("precio_unitario, ventas:venta_id!inner(anulada)")
      .eq("ot_id", id).eq("cristal_slot", par).eq("ventas.anulada", false)
      .maybeSingle();
    if (item) {
      const antes = (par === 1 ? ot.filtro_ambar : ot.filtro_ambar_2) === true;
      const precioAmbar = leerFiltroAmbar(tenant?.filtro_ambar_costo, tenant?.filtro_ambar_precio)?.precio ?? 0;
      base = Math.max(0, item.precio_unitario + (conAmbar === antes ? 0 : conAmbar ? precioAmbar : -precioAmbar));
    }
  }
  const precio = precioCobradoCambio(String(formData.get("precio") ?? ""), base);
  if (typeof precio !== "number") return { error: precio.error };

  const { error } = await supabase.rpc("cambiar_cristal_ot", {
    p_ot: id,
    p_par: par,
    p_revision: revision,
    p_cristal: {
      tipo_lente: cristal.tipoLente,
      tratamiento: cristal.tratamiento,
      rango_receta: cotizacion.rangoReceta,
      posicion: cotizacion.posicion,
      origen: cotizacion.origen,
      diseno: cotizacion.diseno,
      costo: String(cotizacion.costo),
      precio: String(precio),
      precio_lista: cotizacion.precioLista === null ? null : String(cotizacion.precioLista),
      filtro_ambar: conAmbar,
      descripcion: cotizacion.descripcion,
    },
    p_motivo: String(formData.get("motivo") ?? "").trim().slice(0, 200) || null,
  });
  if (error) return { error: error.message };

  revalidatePath(`/ot/${id}`);
  revalidatePath("/ot");
  revalidatePath("/laboratorio");
  revalidatePath("/ventas");
  revalidatePath("/caja");
  revalidatePath("/reportes");
  revalidarOperacionVenta();
  return {};
}

// Cambiar la línea del marco de un par ya vendido (por ejemplo de Esencial
// a Premium o Colección Especial). El cobro del marco en la venta se ajusta
// al precio de lista de esa línea, o al que se escriba; lo abonado se
// mantiene y el saldo se recalcula.
export async function cambiarMarcoOT(_estado: { error?: string }, formData: FormData): Promise<{ error?: string }> {
  let perfil;
  try {
    perfil = await requerirPerfil({ roles: ["admin", "ventas"], suscripcion: true });
  } catch (e) {
    if (e instanceof SinPermiso) return { error: e.message };
    throw e;
  }
  const { supabase, tenantId } = perfil;
  const id = String(formData.get("ot_id") ?? "");
  const revision = String(formData.get("revision") ?? "");
  const par = Number(formData.get("par"));
  const nivel = String(formData.get("nivel") ?? "");
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ||
      !Number.isFinite(Date.parse(revision)) || (par !== 1 && par !== 2)) {
    return { error: "La solicitud de cambio de marco no es válida." };
  }
  if (!esNivelMarco(nivel)) return { error: "Elige la línea del marco." };

  const { data: tenant, error: errorTenant } = await supabase
    .from("tenants").select("recargos_marcos").eq("id", tenantId).single();
  if (errorTenant) return { error: "No se pudieron leer los precios de los marcos. Intenta de nuevo." };
  const tarifas = leerRecargosMarcos(tenant?.recargos_marcos);
  if (!nivelesMarcoDisponibles(tarifas).some((n) => n.id === nivel)) {
    return { error: "Esa línea de marco no está habilitada en Precios." };
  }
  const precioLista = precioListaMarco(nivel, tarifas);
  const precio = precioCobradoCambio(String(formData.get("precio") ?? ""), precioLista);
  if (typeof precio !== "number") return { error: precio.error };

  const { error } = await supabase.rpc("cambiar_marco_ot", {
    p_ot: id,
    p_par: par,
    p_revision: revision,
    p_marco: { linea: nombreNivelMarco(nivel), precio: String(precio), precio_lista: String(precioLista) },
    p_motivo: String(formData.get("motivo") ?? "").trim().slice(0, 200) || null,
  });
  if (error) return { error: error.message };

  revalidatePath(`/ot/${id}`);
  revalidatePath("/ot");
  revalidatePath("/laboratorio");
  revalidatePath("/ventas");
  revalidatePath("/cobros");
  revalidatePath("/caja");
  revalidatePath("/reportes");
  revalidarOperacionVenta();
  return {};
}
