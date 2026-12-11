"use client";

import { useState } from "react";
import { formatearTelefono, telefonoParaWhatsapp } from "@/lib/formato";

export default function ListaCompradores({ sede, compradores }: { sede: string; compradores: { nombre: string; telefono: string | null }[] }) {
  const [estado, setEstado] = useState("");
  const texto = ["Lista de compradores — " + sede, "Total: " + compradores.length + " personas", "", ...compradores.map((p, i) => (i + 1) + ". " + p.nombre + " — " + (telefonoParaWhatsapp(p.telefono) ? formatearTelefono(p.telefono) : "Sin teléfono válido"))].join("\n");
  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      setEstado("Lista copiada. Pégala en WhatsApp.");
    } catch {
      setEstado("Selecciona el texto y cópialo manualmente.");
    }
  }
  async function compartir() {
    if (!navigator.share) { await copiar(); return; }
    try { await navigator.share({ text: texto }); }
    catch (error) { if (!(error instanceof Error && error.name === "AbortError")) await copiar(); }
  }
  return <details className="rounded-2xl border border-sky-100 bg-white p-4 shadow-sm">
    <summary className="cursor-pointer font-semibold text-sky-800">Lista de compradores ({compradores.length})</summary>
    <p className="mt-2 text-sm text-tinta-suave">Para coordinar con la persona encargada de la sede. Nombres y teléfonos de contacto, sin datos clínicos ni financieros. Compártela únicamente con quien esté autorizado.</p>
    {compradores.length > 0 ? <>
      <textarea aria-label="Lista de compradores" className="mt-3 w-full rounded-xl border p-3 text-sm" rows={Math.min(compradores.length + 3, 14)} readOnly value={texto}/>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={copiar} className="rounded-lg border px-3 py-2 text-sm font-semibold">Copiar lista</button>
        <button type="button" onClick={compartir} className="rounded-lg bg-green-700 px-3 py-2 text-sm font-semibold text-white">Compartir lista</button>
      </div>
      <p role="status" className="mt-2 text-sm">{estado}</p>
    </> : <p className="mt-3 text-sm">No hay compradores registrados.</p>}
  </details>;
}
