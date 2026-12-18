"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { formatearTelefono } from "@/lib/formato";
import { requerirPerfil } from "@/lib/autorizacion";
import { RUTA_AGENDA, urlAgenda } from "@/lib/agenda";

const TIPOS_VENUE = [
  "condominio",
  "junta_vecinos",
  "apr",
  "colegio",
  "sala_cuna",
  "supermercado",
  "otro",
] as const;

// Mismo patrón que requerirAdmin() en configuracion.ts: el tenant y el rol
// se toman de la base, nunca del formulario, así que no se puede crear un
// operativo en otra óptica manipulando el HTML.
async function requerirAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: perfil } = await supabase.from("users").select("tenant_id, rol").eq("id", user.id).single();
  if (!perfil || perfil.rol !== "admin") {
    throw new Error("Solo el administrador de la óptica puede crear operativos");
  }
  return { supabase, tenantId: perfil.tenant_id as string };
}

// Si viene una fecha de término anterior a la de inicio (dato mal
// tipeado), se ignora en vez de guardar un rango invertido — mejor
// "sin fecha de término" que un rango que no tiene sentido.
function parsearFechaFin(valor: FormDataEntryValue | null, fechaInicio: string): string | null {
  const fechaFin = String(valor ?? "").trim();
  if (!fechaFin || fechaFin < fechaInicio) return null;
  return fechaFin;
}

// Hora del punto de atención ("10:00"). Vacío es válido y significa "sin
// hora todavía": el calendario lo muestra igual, solo que sin horario.
function parsearHora(valor: FormDataEntryValue | null): string | null {
  const hora = String(valor ?? "").trim();
  return /^\d{2}:\d{2}/.test(hora) ? hora : null;
}

export async function crearOperativo(formData: FormData) {
  const { supabase, tenantId } = await requerirAdmin();

  const nombre = String(formData.get("nombre") ?? "").trim();
  const fecha = String(formData.get("fecha") ?? "").trim();
  if (!nombre || !fecha) return;

  const tipoVenue = String(formData.get("tipo_venue") ?? "");

  // Mismo nombre y misma fecha = el mismo operativo enviado dos veces (la
  // app lenta, un segundo toque). No se crea otro.
  const { data: existentes } = await supabase.from("operativos").select("id, nombre").eq("fecha", fecha);
  const normal = (t: string) => t.trim().toLowerCase().replace(/\s+/g, " ");
  if ((existentes ?? []).some((o) => normal(o.nombre) === normal(nombre))) {
    revalidatePath("/operativos");
    return;
  }

  const { data: creado, error } = await supabase
    .from("operativos")
    .insert({
      tenant_id: tenantId,
      nombre,
      fecha,
      fecha_fin: parsearFechaFin(formData.get("fecha_fin"), fecha),
      hora_inicio: parsearHora(formData.get("hora_inicio")),
      hora_fin: parsearHora(formData.get("hora_fin")),
      tipo_venue: (TIPOS_VENUE as readonly string[]).includes(tipoVenue) ? tipoVenue : null,
      direccion: String(formData.get("direccion") ?? "").trim() || null,
      notas: String(formData.get("notas") ?? "").trim() || null,
      // Isadora ya no va a los operativos (Pablo, 18-12-2026): por defecto
      // no lleva comisión. Se marca en el operativo cuando sí fue.
      comision_vendedora_pct: 0,
      ...(tenantId === process.env.MERCADOPAGO_TENANT_ID ? { ahorro_pct: 20 } : {}),
    })
    .select("id")
    .single();
  if (error?.code === "23P01") redirect(urlAgenda(fecha, { error: "cruce" }));
  if (error) throw error;

  // Quien consiguió el lugar es el primer dirigente de su agenda. Se anota
  // acá, al crear, porque es el único momento en que ese dato está fresco
  // — después nadie vuelve a entrar a llenarlo.
  const contactoNombre = String(formData.get("contacto_nombre") ?? "").trim();
  if (creado && contactoNombre) {
    const { error: contactoError } = await supabase.from("contactos_operativo").insert({
      tenant_id: tenantId,
      operativo_id: creado.id,
      nombre: contactoNombre,
      cargo: String(formData.get("contacto_cargo") ?? "").trim() || null,
      telefono: formatearTelefono(String(formData.get("contacto_telefono") ?? "")) || null,
    });
    if (contactoError) throw contactoError;
  }

  revalidatePath("/operativos");
  revalidatePath("/operativos/calendario");
  revalidatePath(RUTA_AGENDA);
  revalidatePath("/");
  revalidatePath("/operativos/contactos");
}

// Corregir nombre, fechas o lugar después de creado (ej. "OPV Departamento
// Pudahuel" que en verdad dura varios días, o se cambió la dirección) — sin
// esto había que borrar y crear todo de nuevo. Los dirigentes ya no se
// editan acá: viven en su propia agenda, porque son varios por lugar.
export async function actualizarOperativo(formData: FormData) {
  const { supabase } = await requerirAdmin();
  const id = String(formData.get("id") ?? "");
  const nombre = String(formData.get("nombre") ?? "").trim();
  const fecha = String(formData.get("fecha") ?? "").trim();
  if (!id || !nombre || !fecha) return;

  const tipoVenue = String(formData.get("tipo_venue") ?? "");

  const { error } = await supabase
    .from("operativos")
    .update({
      nombre,
      fecha,
      fecha_fin: parsearFechaFin(formData.get("fecha_fin"), fecha),
      hora_inicio: parsearHora(formData.get("hora_inicio")),
      hora_fin: parsearHora(formData.get("hora_fin")),
      // La fecha de entrega NO se escribe acá (F02): solo la cambia
      // actualizarEntregaOperativo. Así editar el nombre no la borra.
      tipo_venue: (TIPOS_VENUE as readonly string[]).includes(tipoVenue) ? tipoVenue : null,
      direccion: String(formData.get("direccion") ?? "").trim() || null,
      notas: String(formData.get("notas") ?? "").trim() || null,
    })
    .eq("id", id);
  if (error?.code === "23P01") redirect(urlAgenda(fecha, { error: "cruce" }));
  if (error) throw error;

  revalidatePath(`/operativos/${id}`);
  revalidatePath("/operativos");
  revalidatePath("/operativos/calendario");
  revalidatePath(RUTA_AGENDA);
  revalidatePath("/");
  revalidatePath("/ventas");
  revalidatePath("/entregas");
  revalidatePath("/ot");
}

export async function cambiarEstadoOperativo(formData: FormData) {
  const { supabase } = await requerirAdmin();
  const id = String(formData.get("id") ?? "");
  const estado = String(formData.get("estado") ?? "");
  if (!id || !["planificado", "realizado", "cancelado"].includes(estado)) return;

  const { error } = await supabase.from("operativos").update({ estado }).eq("id", id);
  if (error?.code === "23P01") redirect(RUTA_AGENDA + "?error=cruce");
  if (error) throw error;

  revalidatePath("/operativos");
  revalidatePath("/operativos/calendario");
  revalidatePath(RUTA_AGENDA);
  revalidatePath("/");
  revalidatePath("/entregas");
  revalidatePath("/ot");
}

function parsearMonto(valor: FormDataEntryValue | null): number {
  const n = Math.round(Number(String(valor ?? "").replace(/\./g, "")));
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

// Vacío = sin meta (no se muestra barra de progreso), a diferencia de los
// costos donde vacío es 0.
function parsearMetaOpcional(valor: FormDataEntryValue | null): number | null {
  const texto = String(valor ?? "").replace(/\./g, "").trim();
  if (!texto) return null;
  const n = Math.round(Number(texto));
  return Number.isFinite(n) && n > 0 ? n : null;
}

// Costos reales del operativo (para ver utilidad neta), metas del día
// (examenes/monto, opcionales) y los datos de la entrega — se editan
// juntos desde el detalle porque todo esto es "planificación" del
// operativo, no algo que se cargue al crear.
export async function actualizarDetallesOperativo(formData: FormData) {
  const { supabase } = await requerirAdmin();
  const id = String(formData.get("id") ?? "");
  if (!id) return;

  const { error } = await supabase
    .from("operativos")
    .update({
      costo_transporte: parsearMonto(formData.get("costo_transporte")),
      costo_arriendo: parsearMonto(formData.get("costo_arriendo")),
      costo_equipos: parsearMonto(formData.get("costo_equipos")),
      costo_viaticos: parsearMonto(formData.get("costo_viaticos")),
      costo_otros: parsearMonto(formData.get("costo_otros")),
      meta_examenes: parsearMetaOpcional(formData.get("meta_examenes")),
      meta_ventas: parsearMetaOpcional(formData.get("meta_ventas")),
      meta_utilidad: parsearMetaOpcional(formData.get("meta_utilidad")),
      // Hora y lugar de la entrega ya no van acá: se editan solo en el
      // recuadro del aviso (actualizarEntregaOperativo).
    })
    .eq("id", id);
  if (error) throw error;

  revalidatePath(`/operativos/${id}`);
  revalidatePath("/operativos");
  revalidatePath("/operativos/calendario");
  revalidatePath("/operativos/comparar");
}

const BASES_COMISION = ["venta_total", "utilidad_neta"] as const;

function parsearPorcentaje(valor: FormDataEntryValue | null, porDefecto: number): number {
  const n = Number(String(valor ?? "").replace(",", "."));
  if (!Number.isFinite(n) || n < 0 || n > 100) return porDefecto;
  return n;
}

// Cómo se reparte la plata de este operativo entre Isadora (comisión),
// ahorro del negocio y el resto dividido entre la mamá y Pablo. Vive en
// el operativo (no en un ajuste global) para que cambiar el criterio hacia
// adelante no le mueva el piso a lo ya repartido en operativos pasados.
export async function actualizarSueldosOperativo(formData: FormData) {
  const { supabase } = await requerirAdmin();
  const id = String(formData.get("id") ?? "");
  if (!id) return;

  const base = String(formData.get("comision_vendedora_base") ?? "");

  const { error } = await supabase
    .from("operativos")
    .update({
      comision_vendedora_pct: parsearPorcentaje(formData.get("comision_vendedora_pct"), 10),
      comision_vendedora_base: (BASES_COMISION as readonly string[]).includes(base) ? base : "venta_total",
      ahorro_pct: parsearPorcentaje(formData.get("ahorro_pct"), 20),
    })
    .eq("id", id);
  if (error) throw error;

  revalidatePath(`/operativos/${id}`);
  revalidatePath("/reportes");
}

// La agenda de dirigentes de cada operativo: con quién hay que hablar
// para volver a ese lugar. Son varios por lugar (presidente,
// administradora, la señora que abre la sede) y cambian de cargo entre un
// operativo y el siguiente, así que cada uno es su propia ficha en vez de
// un campo único que haya que pisar.
export async function crearContactoOperativo(formData: FormData) {
  const { supabase, tenantId } = await requerirAdmin();
  const operativoId = String(formData.get("operativo_id") ?? "");
  const nombre = String(formData.get("nombre") ?? "").trim();
  if (!operativoId || !nombre) return;

  const { error } = await supabase.from("contactos_operativo").insert({
    tenant_id: tenantId,
    operativo_id: operativoId,
    nombre,
    cargo: String(formData.get("cargo") ?? "").trim() || null,
    telefono: formatearTelefono(String(formData.get("telefono") ?? "")) || null,
    email: String(formData.get("email") ?? "").trim() || null,
    notas: String(formData.get("notas") ?? "").trim() || null,
  });
  if (error) throw error;

  revalidatePath(`/operativos/${operativoId}`);
  revalidatePath("/operativos/contactos");
}

export async function actualizarContactoOperativo(formData: FormData) {
  const { supabase } = await requerirAdmin();
  const id = String(formData.get("id") ?? "");
  const operativoId = String(formData.get("operativo_id") ?? "");
  const nombre = String(formData.get("nombre") ?? "").trim();
  if (!id || !nombre) return;

  const { error } = await supabase
    .from("contactos_operativo")
    .update({
      nombre,
      cargo: String(formData.get("cargo") ?? "").trim() || null,
      telefono: formatearTelefono(String(formData.get("telefono") ?? "")) || null,
      email: String(formData.get("email") ?? "").trim() || null,
      notas: String(formData.get("notas") ?? "").trim() || null,
    })
    .eq("id", id);
  if (error) throw error;

  if (operativoId) revalidatePath(`/operativos/${operativoId}`);
  revalidatePath("/operativos/contactos");
}

export async function eliminarContactoOperativo(formData: FormData) {
  const { supabase } = await requerirAdmin();
  const id = String(formData.get("id") ?? "");
  const operativoId = String(formData.get("operativo_id") ?? "");
  if (!id) return;

  const { error } = await supabase.from("contactos_operativo").delete().eq("id", id);
  if (error) throw error;

  if (operativoId) revalidatePath(`/operativos/${operativoId}`);
  revalidatePath("/operativos/contactos");
}

// Cada cuántos meses conviene volver a este lugar. Se guarda aparte de los
// demás datos del operativo porque se ajusta desde la agenda de contactos
// —donde se está pensando en volver— y no al corregir la fecha o la
// dirección.
export async function actualizarCadenciaOperativo(formData: FormData) {
  const { supabase } = await requerirAdmin();
  const id = String(formData.get("id") ?? "");
  const meses = Math.round(Number(String(formData.get("volver_en_meses") ?? "")));
  if (!id || !Number.isFinite(meses) || meses < 1 || meses > 60) return;

  const { error } = await supabase.from("operativos").update({ volver_en_meses: meses }).eq("id", id);
  if (error) throw error;

  revalidatePath(`/operativos/${id}`);
  revalidatePath("/operativos/contactos");
}

export async function archivarOperativo(formData: FormData) {
  const { supabase, tenantId } = await requerirPerfil({ roles: ["admin"], suscripcion: true });
  const id = String(formData.get("id") ?? "");
  const archivar = formData.get("archivar") === "1";
  const query = supabase.from("operativos")
    .update({ archivado_en: archivar ? new Date().toISOString() : null })
    .eq("id", id).eq("tenant_id", tenantId);
  const { error } = await (archivar ? query.eq("estado", "realizado") : query);
  if (error) throw error;
  for (const path of ["/operativos", "/ventas", "/pacientes", "/caja"]) revalidatePath(path);
}

// Borrar un operativo creado por error (por ejemplo, el mismo guardado dos
// veces con la app lenta). Solo si está vacío: sin recetas, ventas,
// órdenes ni retiros. Uno con datos no se borra nunca desde acá.
export async function eliminarOperativoVacio(id: string): Promise<{ ok: boolean; error?: string }> {
  const { supabase } = await requerirAdmin();
  const contar = async (tabla: string) => {
    const { count, error } = await supabase.from(tabla).select("id", { count: "exact", head: true }).eq("operativo_id", id);
    if (error) throw error;
    return count ?? 0;
  };
  const usados = await Promise.all(["ventas", "recetas", "ordenes_trabajo", "retiros_sueldo"].map(contar));
  if (usados.some((n) => n > 0)) {
    return { ok: false, error: "Este operativo tiene recetas, ventas u órdenes: no se puede borrar." };
  }
  const { error } = await supabase.from("operativos").delete().eq("id", id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/operativos");
  revalidatePath("/operativos/calendario");
  redirect("/operativos");
}

// Fecha, hora y lugar de la entrega, editados desde el mismo recuadro del
// aviso por WhatsApp (sin tener que ir a "Editar datos del operativo").
export async function actualizarEntregaOperativo(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  const { supabase } = await requerirPerfil({ roles: ["admin", "ventas"], suscripcion: true });
  const id = String(formData.get("id") ?? "");
  const fecha = String(formData.get("fecha_entrega_estimada") ?? "").trim();
  if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { ok: false, error: "Fecha inválida." };
  const { data, error } = await supabase
    .from("operativos")
    .update({
      fecha_entrega_estimada: fecha || null,
      hora_entrega: String(formData.get("hora_entrega") ?? "").trim().slice(0, 60) || null,
      lugar_entrega: String(formData.get("lugar_entrega") ?? "").trim().slice(0, 120) || null,
    })
    .eq("id", id)
    .select("id");
  if (error) return { ok: false, error: error.message };
  // Sin error pero sin filas = no se guardó nada (sin permiso o no existe).
  // No decir "guardado" en ese caso.
  if (!data || data.length === 0) return { ok: false, error: "No se guardó: el operativo no existe o no tienes permiso." };
  revalidatePath(`/operativos/${id}`);
  revalidatePath("/operativos/calendario");
  revalidatePath("/avisos");
  revalidatePath("/entregas");
  revalidatePath("/ot");
  return { ok: true };
}

// Isadora va a los operativos solo por excepción (Pablo, 18-12-2026). Este
// interruptor marca si fue: 10% de la venta de ese operativo, o nada.
export async function marcarIsadoraOperativo(formData: FormData) {
  const { supabase } = await requerirAdmin();
  const id = String(formData.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  const fue = String(formData.get("fue") ?? "") === "1";
  const { error } = await supabase.from("operativos").update({ comision_vendedora_pct: fue ? 10 : 0 }).eq("id", id);
  if (error) throw error;
  for (const ruta of [`/operativos/${id}`, "/caja", "/", "/reportes"]) revalidatePath(ruta);
}

export async function guardarApoyoDiario(formData: FormData) {
  const { supabase, tenantId } = await requerirAdmin();
  const id = String(formData.get("id") ?? "");
  const dias = Number(formData.get("dias")), anterior = Number(formData.get("anterior"));
  if (tenantId !== process.env.MERCADOPAGO_TENANT_ID || !/^[0-9a-f-]{36}$/i.test(id)
    || !formData.has("dias") || !Number.isInteger(dias) || dias < 0 || dias > 31 || anterior % 60000 !== 0) return;
  const [pagos, asignaciones] = await Promise.all([
    supabase.from("gastos_globales").select("monto").eq("tenant_id", tenantId).eq("operativo_id", id)
      .like("descripcion", "Costo operativo · costo_ayudante · %"),
    supabase.from("gastos_asignaciones").select("monto").eq("tenant_id", tenantId).eq("operativo_id", id)
      .eq("clave","costo_ayudante").is("anulado_en",null)
  ]);
  if (pagos.error || asignaciones.error || [...pagos.data, ...asignaciones.data].reduce((s,p)=>s+Number(p.monto),0) > dias*60000)
    throw new Error("Verifica los pagos de ayudante antes de cambiar las jornadas.");
  const r = await supabase.from("operativos").update({ costo_ayudante:dias*60000, comision_vendedora_pct:0 })
    .eq("id",id).eq("tenant_id",tenantId).gte("fecha","2026-12-18").eq("costo_ayudante",anterior)
    .is("cierre_financiero_en",null).is("pagos_saldados_en",null).select("id").single();
  if (r.error) throw new Error("Revisa si el operativo cambió o está cerrado.");
  for (const ruta of ["/operativos/"+id, "/caja", "/", "/reportes", "/gastos"]) revalidatePath(ruta);
}
