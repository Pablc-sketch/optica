"use client";

import { useRef, useState, useTransition } from "react";
import { TIPOS_DOCUMENTO, type TipoDocumento } from "@/lib/documentos-paciente";
import { subirDocumentoPaciente } from "@/lib/subir-documento-paciente";

export default function SubirDocumento({ pacienteId, soloRecetas, compras }: {
  pacienteId: string;
  soloRecetas: boolean;
  compras: { id: string; etiqueta: string; abonos: { id: string; etiqueta: string }[] }[];
}) {
  const [pendiente, iniciar] = useTransition();
  const [mensaje, setMensaje] = useState("");
  const formulario = useRef<HTMLFormElement>(null);
  const campo = "mt-1 block w-full rounded-lg border bg-white p-2 text-base";
  return <details className="rounded-lg border border-tinta-suave/20 p-3">
    <summary className="cursor-pointer font-semibold">Subir documento</summary>
    <form ref={formulario} className="mt-3 space-y-3 text-sm" action={datos => iniciar(async () => {
      setMensaje("");
      const archivo = datos.get("archivo");
      if (!(archivo instanceof File)) return;
      const [relacion, id] = String(datos.get("vinculo") ?? "").split(":");
      try {
        await subirDocumentoPaciente(archivo, {
          pacienteId, tipo: String(datos.get("tipo")) as TipoDocumento,
          ventaId: relacion === "venta" ? id : undefined, abonoId: relacion === "abono" ? id : undefined,
        });
        formulario.current?.reset();
        setMensaje("Documento guardado en la carpeta.");
      } catch (error) {
        setMensaje(error instanceof Error && error.message !== "Failed to fetch"
          ? error.message : "No se pudo subir el documento. Intenta nuevamente.");
      }
    })}>
      <fieldset disabled={pendiente} className="space-y-3">
        <label className="block">Tipo de documento
          <select name="tipo" className={campo}>
            {Object.entries(TIPOS_DOCUMENTO).filter(([tipo]) => tipo !== "expediente" && (!soloRecetas || tipo === "receta")).map(([tipo, etiqueta]) =>
              <option key={tipo} value={tipo}>{etiqueta}</option>)}
          </select>
        </label>
        {!soloRecetas && <label className="block">Compra o abono (opcional)
          <select name="vinculo" className={campo}>
            <option value="">Sin vínculo</option>
            {compras.map(compra => <optgroup key={compra.id} label={compra.etiqueta}>
              <option value={`venta:${compra.id}`}>Compra · {compra.etiqueta}</option>
              {compra.abonos.map(abono => <option key={abono.id} value={`abono:${abono.id}`}>{abono.etiqueta}</option>)}
            </optgroup>)}
          </select>
        </label>}
        <label className="block">Archivo (PNG, JPG o PDF, hasta 15 MB)
          <input required name="archivo" type="file" accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf" className={campo} />
        </label>
        <button className="rounded-lg bg-brand px-4 py-2 font-semibold text-white disabled:opacity-50">
          {pendiente ? "Subiendo…" : "Guardar documento"}
        </button>
      </fieldset>
      {mensaje && <p role="status">{mensaje}</p>}
    </form>
  </details>;
}
