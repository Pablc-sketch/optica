import { guardarDocumentoPaciente, iniciarCargaDocumento } from "@/lib/actions/documentos-paciente";
import { MAX_DOCUMENTO, type TipoDocumento } from "@/lib/documentos-paciente";

export async function subirDocumentoPaciente(archivo: File, datos: {
  pacienteId: string;
  ventaId?: string;
  abonoId?: string;
  tipo: TipoDocumento;
  huella?: string;
}) {
  if (!archivo.size || archivo.size > MAX_DOCUMENTO) throw new Error("El archivo debe pesar entre 1 byte y 15 MB.");
  const carga = { ...datos, nombre: archivo.name, bytes: archivo.size };
  const inicio = await iniciarCargaDocumento(carga);
  if (!inicio.datos) throw new Error(inicio.error);
  const { id, url } = inicio.datos;
  const respuesta = await fetch(url, {
    method: "PUT",
    body: archivo,
    headers: { "Content-Type": "application/octet-stream", "x-upsert": "false" },
  });
  if (!respuesta.ok) throw new Error("No se pudo subir el archivo. Intenta nuevamente.");
  const registro = await guardarDocumentoPaciente(id, carga);
  if (!registro.datos) throw new Error(registro.error);
  return registro.datos;
}
