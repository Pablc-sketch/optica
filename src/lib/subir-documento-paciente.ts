import { guardarDocumentoPaciente, iniciarCargaDocumento } from "@/lib/actions/documentos-paciente";
import { MAX_DOCUMENTO, type TipoDocumento } from "@/lib/documentos-paciente";

export async function subirDocumentoPaciente(archivo: File, datos: {
  pacienteId: string;
  ventaId?: string;
  abonoId?: string;
  tipo: TipoDocumento;
}) {
  if (!archivo.size || archivo.size > MAX_DOCUMENTO) throw new Error("El archivo debe pesar entre 1 byte y 15 MB.");
  const carga = { ...datos, nombre: archivo.name, bytes: archivo.size };
  const { id, url } = await iniciarCargaDocumento(carga);
  const form = new FormData();
  form.append("cacheControl", "0");
  form.append("", archivo);
  const respuesta = await fetch(url, { method: "PUT", body: form, headers: { "x-upsert": "false" } });
  if (!respuesta.ok) throw new Error("No se pudo subir el archivo. Intenta nuevamente.");
  return guardarDocumentoPaciente(id, carga);
}
