"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { enviarExpedienteWhatsapp, prepararArchivoExpediente, prepararEnlaceExpediente } from "@/lib/actions/expedientes";

export default function EnviarExpediente({ id, nombre, telefono, pacienteId, api }: {
  id: string; nombre: string; telefono: string | null; pacienteId: string; api: boolean;
}) {
  const [pendiente, iniciar] = useTransition();
  const [mensaje, setMensaje] = useState("");
  const [archivo, setArchivo] = useState<File>();
  const [enlace, setEnlace] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const boton = "rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50";

  if (!telefono) return <p className="text-sm">Completa un <Link className="underline" href={`/pacientes/${pacienteId}`}>teléfono válido en la ficha del paciente</Link> para enviar por WhatsApp.</p>;
  const destino = telefono;

  function preparar() {
    iniciar(async () => {
      setMensaje("");
      try {
        if (typeof navigator.canShare === "function" && typeof navigator.share === "function") {
          const muestra = new File(["%PDF-"], "Expediente-reembolso.pdf", { type: "application/pdf" });
          if (navigator.canShare({ files: [muestra] })) {
            const archivoValidado = await prepararArchivoExpediente(id, destino, true);
            if (!archivoValidado.url) {
              setMensaje(archivoValidado.error ?? "No se pudo comprobar el PDF.");
              return;
            }
            const respuesta = await fetch(archivoValidado.url, { cache: "no-store" });
            if (!respuesta.ok) throw new Error("No se pudo cargar el PDF guardado.");
            const pdf = new File([await respuesta.blob()], muestra.name, { type: muestra.type });
            if (navigator.canShare({ files: [pdf] })) {
              setArchivo(pdf);
              return;
            }
          }
        }
        const resultado = await prepararArchivoExpediente(id, destino, false);
        if (resultado.listo) setEnlace(true);
        else setMensaje(resultado.error ?? "No se pudo preparar WhatsApp.");
      } catch {
        setMensaje("No se pudo preparar el PDF. Intenta de nuevo.");
      }
    });
  }

  async function compartir(pdf: File) {
    try {
      const validacion = await prepararArchivoExpediente(id, destino, false);
      if (!validacion.listo) {
        setMensaje(validacion.error ?? "No se pudo comprobar el PDF.");
        return;
      }
      await navigator.share({ files: [pdf], text: `Hola ${nombre}, te enviamos tu expediente de reembolso.` });
      setMensaje("PDF compartido. Confirma el envío en WhatsApp.");
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") setMensaje("Se canceló o cerró el menú para compartir.");
      else {
        setArchivo(undefined);
        iniciar(async () => {
          try {
            const resultado = await prepararArchivoExpediente(id, destino, false);
            if (resultado.listo) {
              setEnlace(true);
              setMensaje("El dispositivo no pudo adjuntar el PDF. Puedes enviar el enlace.");
            } else setMensaje(resultado.error ?? "No se pudo preparar WhatsApp.");
          } catch { setMensaje("No se pudo preparar el enlace. Intenta de nuevo."); }
        });
      }
    }
  }

  return <div className="space-y-2">
    <p className="text-sm text-tinta-suave">{api ? `Envío automático del PDF a +${destino}.`
      : enlace ? `WhatsApp abrirá el chat de +${destino} con un enlace válido por 7 días.`
      : archivo ? `Elige WhatsApp en el menú y verifica el destinatario +${destino}.`
      : "Se adjuntará el PDF desde el menú de compartir. Si tu dispositivo no lo permite, podrás enviar un enlace por WhatsApp."}</p>

    {api && confirmar ? <div className="flex flex-wrap gap-2">
      <button type="button" className={boton} disabled={pendiente} onClick={() => iniciar(async () => {
        setMensaje("");
        try {
          const r = await enviarExpedienteWhatsapp(id, destino, true);
          setMensaje(r.aceptado ? (r.duplicado ? "WhatsApp ya aceptó el envío de este PDF." : "WhatsApp aceptó el envío del PDF.") : (r.error ?? "No se pudo confirmar el envío."));
        } catch { setMensaje("No se pudo confirmar el envío. Revisa WhatsApp antes de reenviar."); }
        setConfirmar(false);
      })}>{pendiente ? "Enviando…" : "Confirmar envío del PDF"}</button>
      <button type="button" className={boton} disabled={pendiente} onClick={() => setConfirmar(false)}>Cancelar</button>
    </div> : enlace ? <button type="button" className={boton} disabled={pendiente} onClick={() => {
      const chat = window.open("", "_blank");
      if (chat) chat.opener = null;
      iniciar(async () => {
        try {
          const resultado = await prepararEnlaceExpediente(id, destino);
          if (resultado.url) {
            (chat ?? window).location.href = resultado.url;
            setMensaje("Pulsa Enviar en WhatsApp para compartir el enlace.");
          } else {
            chat?.close();
            setMensaje(resultado.error ?? "No se pudo abrir WhatsApp.");
          }
        } catch {
          chat?.close();
          setMensaje("No se pudo abrir WhatsApp. Intenta de nuevo.");
        }
      });
    }}>Abrir WhatsApp con enlace</button>
      : <button type="button" className={boton} disabled={pendiente} onClick={() => {
        if (api) { setMensaje(""); setConfirmar(true); }
        else if (archivo) { setMensaje(""); iniciar(() => compartir(archivo)); }
        else preparar();
      }}>{pendiente ? "Preparando…" : archivo ? "Compartir PDF adjunto" : "Enviar por WhatsApp"}</button>}
    {mensaje && <p role="status" className="text-sm">{mensaje}</p>}
  </div>;
}
