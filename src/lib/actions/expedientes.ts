"use server";

import { createHash } from "node:crypto";
import { requerirPerfil, SinPermiso } from "@/lib/autorizacion";
import { createAdminClient } from "@/lib/supabase/admin";
import { enviarPlantillaApi, ycloudActivo } from "@/lib/aviso-entrega-api";
import { telefonoParaWhatsapp } from "@/lib/formato";
import { CAMPOS_DOCUMENTO, type DocumentoPaciente } from "@/lib/documentos-paciente";

const ROLES = ["admin", "ventas"] as const;
const BUCKET = "documentos-pacientes";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function configuracionApi({ supabase, tenantId }: Awaited<ReturnType<typeof requerirPerfil>>) {
  const plantilla = process.env.WHATSAPP_PLANTILLA_DOCUMENTO?.trim();
  if (!plantilla) return null;
  if (ycloudActivo(tenantId)) return { plantilla, phoneId: null };
  if (!process.env.WHATSAPP_ACCESS_TOKEN) return null;
  const { data, error } = await supabase.from("whatsapp_numeros").select("phone_number_id, activo")
    .eq("tenant_id", tenantId).maybeSingle();
  if (error) throw new Error("No se pudo verificar la conexión con WhatsApp.");
  return data?.activo && /^\d{5,30}$/.test(data.phone_number_id ?? "")
    ? { plantilla, phoneId: data.phone_number_id as string } : null;
}

export async function datosExpediente(ventaId: string) {
  const perfil = await requerirPerfil({ roles: [...ROLES] });
  const { supabase, tenantId } = perfil;
  if (!UUID.test(ventaId)) return null;
  const { data: venta, error } = await supabase.from("ventas")
    .select("paciente_id, anulada, reembolso_entidad, pagos_abonos(id)")
    .eq("tenant_id", tenantId).eq("id", ventaId).maybeSingle();
  if (error) throw new Error("No se pudo cargar la compra.");
  if (!venta?.paciente_id || venta.anulada) return null;
  const { paciente_id: pacienteId, pagos_abonos: abonos } = venta;
  const documentos = supabase.from("documentos_paciente").select(CAMPOS_DOCUMENTO)
    .eq("tenant_id", tenantId).eq("paciente_id", pacienteId).in("tipo", ["expediente", "boleta", "voucher"])
    .order("creado_en", { ascending: false }).order("id", { ascending: false });
  const ids = (abonos ?? []).map(p => p.id);
  const [paciente, archivos, api] = await Promise.all([
    supabase.from("pacientes").select("nombre, telefono").eq("tenant_id", tenantId).eq("id", pacienteId).maybeSingle(),
    ids.length ? documentos.or(`venta_id.eq.${ventaId},abono_id.in.(${ids.join(",")})`) : documentos.eq("venta_id", ventaId),
    configuracionApi(perfil),
  ]);
  if (paciente.error || archivos.error) throw new Error("No se pudieron cargar los documentos guardados.");
  if (!paciente.data) return null;
  const docs = (archivos.data ?? []) as DocumentoPaciente[];
  return {
    pacienteId, nombre: paciente.data.nombre as string,
    telefono: telefonoParaWhatsapp(paciente.data.telefono),
    api: Boolean(api),
    fonasa: venta.reembolso_entidad === "fonasa",
    guardado: docs.find(d => d.tipo === "expediente" && d.venta_id === ventaId) ?? null,
    adjuntos: docs.filter(d => d.tipo === "boleta" || d.tipo === "voucher"),
  };
}

async function contextoEnvio(id: string, telefonoConfirmado: string) {
  const perfil = await requerirPerfil({ roles: [...ROLES], suscripcion: true });
  const { supabase, tenantId } = perfil;
  if (!UUID.test(id)) throw new Error("Expediente no válido.");
  const { data: doc } = await supabase.from("documentos_paciente").select("ruta, nombre, paciente_id, venta_id")
    .eq("tenant_id", tenantId).eq("id", id).eq("tipo", "expediente").maybeSingle();
  if (!doc?.venta_id) throw new Error("No se encontró un expediente asociado a una compra.");
  const [paciente, venta, api] = await Promise.all([
    supabase.from("pacientes").select("nombre, telefono").eq("tenant_id", tenantId).eq("id", doc.paciente_id).maybeSingle(),
    supabase.from("ventas").select("id").eq("tenant_id", tenantId).eq("id", doc.venta_id)
      .eq("paciente_id", doc.paciente_id).eq("anulada", false).maybeSingle(),
    configuracionApi(perfil),
  ]);
  if (!venta.data || !paciente.data) throw new Error("La compra o el paciente ya no están disponibles.");
  const telefono = telefonoParaWhatsapp(paciente.data.telefono);
  if (!telefono || telefono !== telefonoConfirmado) throw new Error("El teléfono cambió. Revisa la ficha y recarga la página.");
  return { tenantId, api, doc, telefono, nombre: String(paciente.data.nombre).replace(/\s+/g, " ").trim() };
}

export async function prepararEnlaceExpediente(id: string, telefonoConfirmado: string) {
  try {
    const { api, doc, telefono, nombre } = await contextoEnvio(id, telefonoConfirmado);
    if (api) return { error: "Ahora está disponible el envío automático. Recarga para usarlo." };
    const { data, error } = await createAdminClient().storage.from(BUCKET)
      .createSignedUrl(doc.ruta, 7 * 86400, { download: doc.nombre });
    if (error) return { error: "No se pudo preparar el enlace del PDF." };
    const texto = encodeURIComponent(`Hola ${nombre}, te enviamos tu expediente de reembolso. Puedes descargarlo durante 7 días: ${data.signedUrl}`);
    return { url: `https://wa.me/${telefono}?text=${texto}` };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "No se pudo preparar el enlace." };
  }
}

export async function enviarExpedienteWhatsapp(id: string, telefonoConfirmado: string, confirmado: boolean) {
  if (confirmado !== true) return { error: "Confirma el envío antes de continuar." };
  try {
    const { tenantId, api, doc, telefono, nombre } = await contextoEnvio(id, telefonoConfirmado);
    if (!api) return { error: "El envío automático ya no está disponible. Recarga para ver las otras opciones." };
    if (!nombre || nombre.length > 200) return { error: "Revisa el nombre del paciente en su ficha." };

    const db = createAdminClient();
    const firma = await db.storage.from(BUCKET).createSignedUrl(doc.ruta, 86400);
    if (firma.error) return { error: "No se pudo preparar el PDF para WhatsApp." };

    const clave = {
      tenant_id: tenantId, documento_id: id,
      destinatario_hash: createHash("sha256").update(telefono).digest("hex"),
    };
    const registro = db.from("documentos_envios");
    const insercion = await registro.insert({ ...clave, estado: "procesando" });
    if (insercion.error) {
      if (insercion.error.code !== "23505") return { error: "No se pudo registrar el envío." };
      const anterior = await registro.select("estado").match(clave).maybeSingle();
      if (anterior.data?.estado === "aceptado") return { aceptado: true, duplicado: true };
      if (anterior.data?.estado !== "rechazado") return { error: "Envío previo pendiente o incierto. Revisa WhatsApp antes de reenviar." };
      const reintento = await registro.update({ estado: "procesando" }).match(clave).eq("estado", "rechazado").select("estado").maybeSingle();
      if (!reintento.data) return { error: "El envío ya se está procesando." };
    }
    const resultado = await enviarPlantillaApi(tenantId, api.phoneId, telefono, api.plantilla, [nombre], {
      link: firma.data.signedUrl, filename: "Expediente-reembolso.pdf",
    });
    const estado = resultado.id ? "aceptado" : resultado.incierto ? "incierto" : "rechazado";
    const guardado = await registro.update({ estado, proveedor_id: resultado.id ?? null }).match(clave).select("estado").maybeSingle();
    if (!guardado.data) return { error: "No se pudo guardar el resultado. Revisa WhatsApp antes de reenviar." };
    return resultado.id ? { aceptado: true } : { error: resultado.error };
  } catch (error) {
    return { error: error instanceof SinPermiso ? error.message : "No se pudo confirmar el envío. Revisa el teléfono de la ficha y WhatsApp antes de reenviar." };
  }
}
