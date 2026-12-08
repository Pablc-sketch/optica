"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requerirPerfil } from "@/lib/autorizacion";
import { createAdminClient } from "@/lib/supabase/admin";
import { CAMPOS_DOCUMENTO, MAX_DOCUMENTO, TIPOS_DOCUMENTO, type DocumentoPaciente } from "@/lib/documentos-paciente";
import { tipoAdjunto } from "@/lib/pdf-expediente";

const BUCKET = "documentos-pacientes";
const TEMPORALES = "documentos-pacientes-temporales";
const ROLES = ["admin", "ventas", "clinico"] as const;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

type DatosCarga = {
  pacienteId: string;
  ventaId?: string;
  abonoId?: string;
  tipo: string;
  nombre: string;
  bytes: number;
};

async function verificarCarga(datos: DatosCarga) {
  const perfil = await requerirPerfil({ roles: [...ROLES], suscripcion: true });
  const { supabase, tenantId, rol } = perfil;
  const { pacienteId, abonoId, tipo, bytes } = datos;
  let { ventaId } = datos;
  if (!UUID.test(pacienteId) || (ventaId && !UUID.test(ventaId)) || (abonoId && !UUID.test(abonoId))
    || !Object.hasOwn(TIPOS_DOCUMENTO, tipo) || !Number.isInteger(bytes) || bytes < 1 || bytes > MAX_DOCUMENTO) {
    throw new Error("Selecciona un tipo válido y un archivo de hasta 15 MB.");
  }
  if (rol === "clinico" && (tipo !== "receta" || ventaId || abonoId)) {
    throw new Error("El rol clínico puede guardar recetas en la carpeta.");
  }
  const paciente = await supabase.from("pacientes").select("id").eq("tenant_id", tenantId).eq("id", pacienteId).maybeSingle();
  if (!paciente.data) throw new Error("Paciente no disponible.");
  if (abonoId) {
    const abono = await supabase.from("pagos_abonos").select("venta_id").eq("tenant_id", tenantId).eq("id", abonoId).maybeSingle();
    if (!abono.data || (ventaId && ventaId !== abono.data.venta_id)) throw new Error("El abono no corresponde a la compra.");
    ventaId = abono.data.venta_id;
  }
  if (ventaId) {
    const venta = await supabase.from("ventas").select("id, anulada").eq("tenant_id", tenantId)
      .eq("id", ventaId).eq("paciente_id", pacienteId).maybeSingle();
    if (!venta.data || (tipo === "expediente" && venta.data.anulada)) throw new Error("Compra no disponible para este paciente.");
  }
  if (tipo === "expediente" && (!ventaId || abonoId)) throw new Error("Vincula el expediente a una compra vigente.");
  return { ...perfil, ventaId };
}

function rutaTemporal(tenantId: string, pacienteId: string, usuarioId: string, id: string) {
  return `${tenantId}/${pacienteId}/${usuarioId}/${id}`;
}

export async function iniciarCargaDocumento(datos: DatosCarga) {
  const { tenantId, user } = await verificarCarga(datos);
  const id = randomUUID();
  const ruta = rutaTemporal(tenantId, datos.pacienteId, user.id, id);
  const { data, error } = await createAdminClient().storage.from(TEMPORALES).createSignedUploadUrl(ruta);
  if (error) throw new Error("No se pudo preparar la subida.");
  return { id, url: data.signedUrl };
}

export async function guardarDocumentoPaciente(id: string, datos: DatosCarga): Promise<DocumentoPaciente> {
  if (!UUID.test(id)) throw new Error("Carga no válida.");
  const { tenantId, user, ventaId } = await verificarCarga(datos);
  const { pacienteId, abonoId, tipo } = datos;
  const db = createAdminClient();
  const consulta = () => db.from("documentos_paciente").select(CAMPOS_DOCUMENTO)
    .eq("tenant_id", tenantId).eq("paciente_id", pacienteId).eq("creado_por", user.id).eq("id", id).maybeSingle();
  const previo = await consulta();
  if (previo.data) return previo.data as DocumentoPaciente;
  if (previo.error) throw new Error("No se pudo verificar la carga.");

  const temporal = db.storage.from(TEMPORALES);
  const rutaCarga = rutaTemporal(tenantId, pacienteId, user.id, id);
  const { data: archivo, error } = await temporal.download(rutaCarga);
  if (error || !archivo) throw new Error("No se pudo leer el archivo subido.");
  try {
    if (archivo.size !== datos.bytes || archivo.size > MAX_DOCUMENTO) throw new Error("El tamaño del archivo no coincide.");
    const contenido = new Uint8Array(await archivo.arrayBuffer());
    const ext = tipoAdjunto(contenido);
    if (tipo === "expediente" && ext !== "pdf") throw new Error("El expediente debe ser un PDF.");
    const contentType = { png: "image/png", jpg: "image/jpeg", pdf: "application/pdf" }[ext];
    const ruta = `${tenantId}/${pacienteId}/${id}.${ext}`;
    const nombre = datos.nombre.replace(/[\u0000-\u001f\u007f/\\]/g, "").trim().slice(0, 180) || `Documento.${ext}`;
    const bucket = db.storage.from(BUCKET);
    const subida = await bucket.upload(ruta, contenido, { contentType, cacheControl: "0" });
    if (subida.error) {
      const guardado = await consulta();
      if (guardado.data) return guardado.data as DocumentoPaciente;
      throw new Error("No se pudo guardar el archivo. Vuelve a intentar la carga.");
    }
    const registro = await db.from("documentos_paciente").insert({
      id, tenant_id: tenantId, paciente_id: pacienteId, venta_id: ventaId || null, abono_id: abonoId || null,
      tipo, nombre, ruta, bytes: archivo.size, creado_por: user.id,
    }).select(CAMPOS_DOCUMENTO).single();
    if (registro.error) {
      const guardado = await consulta();
      if (guardado.data) return guardado.data as DocumentoPaciente;
      if (!guardado.error) await bucket.remove([ruta]);
      throw new Error("No se pudo registrar el documento.");
    }
    invalidarDocumentos(pacienteId, ventaId);
    return registro.data as DocumentoPaciente;
  } finally {
    await temporal.remove([rutaCarga]);
  }
}

function invalidarDocumentos(pacienteId: string, ventaId?: string | null) {
  revalidatePath(`/pacientes/${pacienteId}`);
  if (ventaId) revalidatePath(`/ventas/${ventaId}`, "layout");
}

export async function enlaceDocumentoPaciente(id: string, descargar = false) {
  const { supabase, tenantId } = await requerirPerfil({ roles: [...ROLES] });
  if (!UUID.test(id)) throw new Error("Documento no válido.");
  const { data } = await supabase.from("documentos_paciente").select("ruta, nombre")
    .eq("tenant_id", tenantId).eq("id", id).maybeSingle();
  if (!data) throw new Error("Documento no disponible.");
  const firma = await createAdminClient().storage.from(BUCKET).createSignedUrl(data.ruta, 600,
    descargar ? { download: data.nombre } : undefined);
  if (firma.error) throw new Error("No se pudo abrir el documento.");
  return firma.data.signedUrl;
}

export async function eliminarDocumentoPaciente(id: string) {
  const { supabase, tenantId } = await requerirPerfil({ roles: ["admin"], suscripcion: true });
  if (!UUID.test(id)) throw new Error("Documento no válido.");
  const { data } = await supabase.from("documentos_paciente").select("ruta, paciente_id, venta_id")
    .eq("tenant_id", tenantId).eq("id", id).maybeSingle();
  if (!data) throw new Error("Documento no disponible.");
  const db = createAdminClient();
  const archivo = await db.storage.from(BUCKET).remove([data.ruta]);
  if (archivo.error) throw new Error("No se pudo eliminar el archivo.");
  const registro = await db.from("documentos_paciente").delete().eq("tenant_id", tenantId).eq("id", id);
  if (registro.error) throw new Error("No se pudo quitar el registro. Intenta eliminarlo de nuevo.");
  invalidarDocumentos(data.paciente_id, data.venta_id);
}
