"use client";

import { useState, useTransition } from "react";
import { eliminarDocumentoPaciente, enlaceDocumentoPaciente } from "@/lib/actions/documentos-paciente";
import { TIPOS_DOCUMENTO, type DocumentoPaciente } from "@/lib/documentos-paciente";
import { diaEnChile, fechaLegible } from "@/lib/fechas";

export default function ArchivoPaciente({ documento, puedeEliminar = false }: {
  documento: DocumentoPaciente;
  puedeEliminar?: boolean;
}) {
  const [pendiente, iniciar] = useTransition();
  const [mensaje, setMensaje] = useState("");
  function abrir(descargar: boolean) {
    const pestaña = descargar ? null : window.open("", "_blank");
    if (pestaña) pestaña.opener = null;
    iniciar(async () => {
      setMensaje("");
      try {
        const url = await enlaceDocumentoPaciente(documento.id, descargar);
        (pestaña ?? window).location.href = url;
      } catch {
        pestaña?.close();
        setMensaje("No se pudo abrir el documento. Intenta de nuevo.");
      }
    });
  }
  return <div className="space-y-1 rounded-lg border border-tinta-suave/20 p-3 text-sm">
    <p className="font-semibold [overflow-wrap:anywhere]">{documento.nombre}</p>
    <p className="text-tinta-suave">{TIPOS_DOCUMENTO[documento.tipo]} · {fechaLegible(diaEnChile(documento.creado_en))}</p>
    <div className="flex flex-wrap gap-x-4">
      <button type="button" disabled={pendiente} onClick={() => abrir(false)} className="py-2 underline">Ver</button>
      <button type="button" disabled={pendiente} onClick={() => abrir(true)} className="py-2 underline">Descargar</button>
      {puedeEliminar && <button type="button" disabled={pendiente} className="py-2 text-red-800 underline" onClick={() => {
        if (!window.confirm("¿Eliminar este documento de la carpeta?")) return;
        iniciar(async () => {
          setMensaje("");
          try { await eliminarDocumentoPaciente(documento.id); }
          catch { setMensaje("No se pudo eliminar el documento. Intenta de nuevo."); }
        });
      }}>Eliminar</button>}
    </div>
    {mensaje && <p role="alert">{mensaje}</p>}
  </div>;
}
