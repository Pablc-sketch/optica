"use server";

import { createHash } from "node:crypto";
import { requerirPerfil, SinPermiso } from "@/lib/autorizacion";
import { createAdminClient } from "@/lib/supabase/admin";
import { enviarPlantillaApi, ycloudActivo } from "@/lib/aviso-entrega-api";
import { consultarCompraReembolso } from "@/lib/consulta-reembolso";
import { huellaReembolso } from "@/lib/huella-reembolso";
import { EXPEDIENTE_DESACTUALIZADO, pagosDeCompra, revisarReembolso } from "@/lib/reembolso-listo";
import { telefonoParaWhatsapp } from "@/lib/formato";
import { CAMPOS_DOCUMENTO, type DocumentoPaciente } from "@/lib/documentos-paciente";

const ROLES = ["admin", "ventas"] as const;
const BUCKET = "documentos-pacientes";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function configuracionApi(tenantId: string) {
  const plantilla = process.env.WHATSAPP_PLANTILLA_DOCUMENTO?.trim();
  if (!plantilla) return null;
  if (ycloudActivo(tenantId)) return { plantilla, phoneId: null };
  if (!process.env.WHATSAPP_ACCESS_TOKEN) return null;
  const { data, error } = await createAdminClient().from("whatsapp_numeros").select("phone_number_id, activo")
    .eq("tenant_id", tenantId).maybeSingle();
  if (error) throw new Error("No se pudo verificar la conexión con WhatsApp.");
  return data?.activo && /^\d{5,30}$/.test(data.phone_number_id ?? "")
    ? { plantilla, phoneId: data.phone_number_id as string } : null;
}

export async function datosExpediente(ventaId: string) {
  const { supabase, tenantId } = await requerirPerfil({ roles: [...ROLES] });
  const compra = await consultarCompraReembolso(supabase, tenantId, ventaId);
  if (!compra) return null;
  const revision = revisarReembolso(compra);
  const { paciente_id: pacienteId, paciente } = compra;
  if (compra.anulada || !pacienteId || !paciente) return { compra, revision, expediente: null };
  const [ultimo, api] = await Promise.all([
    supabase.from("documentos_paciente").select(CAMPOS_DOCUMENTO)
      .eq("tenant_id", tenantId).eq("paciente_id", pacienteId).eq("venta_id", ventaId).eq("tipo", "expediente")
      .order("creado_en", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle(),
    configuracionApi(tenantId),
  ]);
  if (ultimo.error) throw new Error("No se pudo cargar el expediente guardado.");
  const guardado = ultimo.data as DocumentoPaciente | null;
  const huella = huellaReembolso(compra);
  const adjuntos = new Map<string, { id: string; nombre: string }>();
  for (const doc of [...(compra.documentos_paciente ?? []), ...pagosDeCompra(compra).flatMap(p => p.documentos_paciente ?? [])]) {
    if (doc.id && doc.nombre && (doc.tipo === "boleta" || doc.tipo === "voucher")) {
      adjuntos.set(doc.id, { id: doc.id, nombre: doc.nombre });
    }
  }
  return { compra, revision, expediente: {
    pacienteId, nombre: paciente.nombre,
    telefono: telefonoParaWhatsapp(paciente.telefono),
    api: Boolean(api),
    fonasa: (compra.reembolso_entidad ?? "fonasa") === "fonasa",
    guardado, huella,
    desactualizado: Boolean(guardado && guardado.huella_reembolso !== huella),
    adjuntos: [...adjuntos.values()],
  } };
}

class EnvioBloqueado extends Error {}

async function contextoEnvio(id: string, telefonoConfirmado: string) {
  const perfil = await requerirPerfil({ roles: [...ROLES], suscripcion: true });
  const { supabase, tenantId } = perfil;
  if (!UUID.test(id)) throw new Error("Expediente no válido.");
  const { data: doc } = await supabase.from("documentos_paciente").select("ruta, nombre, paciente_id, venta_id, huella_reembolso")
    .eq("tenant_id", tenantId).eq("id", id).eq("tipo", "expediente").maybeSingle();
  if (!doc?.venta_id) throw new EnvioBloqueado("No se encontró un expediente asociado a una compra.");
  const compra = await consultarCompraReembolso(supabase, tenantId, doc.venta_id);
  if (!compra?.paciente || compra.paciente_id !== doc.paciente_id) {
    throw new EnvioBloqueado("La compra o el paciente ya no están disponibles.");
  }
  const revision = revisarReembolso(compra);
  if (compra.anulada) throw new EnvioBloqueado(revision.bloqueo!);
  if (doc.huella_reembolso !== huellaReembolso(compra)) throw new EnvioBloqueado(EXPEDIENTE_DESACTUALIZADO);
  if (revision.bloqueo) throw new EnvioBloqueado(revision.bloqueo);
  const telefono = telefonoParaWhatsapp(compra.paciente.telefono);
  if (!telefono || telefono !== telefonoConfirmado) throw new EnvioBloqueado("Revisa el teléfono del paciente y recarga la página.");
  return { tenantId, doc, telefono, nombre: compra.paciente.nombre.replace(/\s+/g, " ").trim() };
}

export async function prepararArchivoExpediente(id: string, telefonoConfirmado: string, firmar: boolean) {
  try {
    const { tenantId, doc } = await contextoEnvio(id, telefonoConfirmado);
    if (await configuracionApi(tenantId)) return { error: "Ya está disponible el envío automático. Recarga la página." };
    if (!firmar) return { listo: true };
    const { data, error } = await createAdminClient().storage.from(BUCKET).createSignedUrl(doc.ruta, 600);
    return error ? { error: "No se pudo preparar el PDF." } : { url: data.signedUrl };
  } catch (error) {
    return { error: error instanceof EnvioBloqueado || error instanceof SinPermiso ? error.message : "No se pudo comprobar el expediente." };
  }
}

export async function prepararEnlaceExpediente(id: string, telefonoConfirmado: string) {
  try {
    const { tenantId, doc, telefono, nombre } = await contextoEnvio(id, telefonoConfirmado);
    if (await configuracionApi(tenantId)) return { error: "Ahora está disponible el envío automático. Recarga para usarlo." };
    const { data, error } = await createAdminClient().storage.from(BUCKET)
      .createSignedUrl(doc.ruta, 7 * 86400, { download: doc.nombre });
    if (error) return { error: "No se pudo preparar el enlace del PDF." };
    const texto = encodeURIComponent(`Hola ${nombre}, te enviamos tu expediente de reembolso. Puedes descargarlo durante 7 días: ${data.signedUrl}`);
    return { url: `https://wa.me/${telefono}?text=${texto}` };
  } catch (error) {
    return { error: error instanceof EnvioBloqueado || error instanceof SinPermiso ? error.message : "No se pudo preparar el enlace." };
  }
}

export async function enviarExpedienteWhatsapp(id: string, telefonoConfirmado: string, confirmado: boolean) {
  if (confirmado !== true) return { error: "Confirma el envío antes de continuar." };
  try {
    const { tenantId, doc, telefono, nombre } = await contextoEnvio(id, telefonoConfirmado);
    const api = await configuracionApi(tenantId);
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
    return { error: error instanceof EnvioBloqueado || error instanceof SinPermiso ? error.message : "No se pudo confirmar el envío. Revisa el teléfono de la ficha y WhatsApp antes de reenviar." };
  }
}
