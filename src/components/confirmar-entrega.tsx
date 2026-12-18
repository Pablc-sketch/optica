"use client";

import { useEffect } from "react";

// Marcar una entrega con un toque en una lista que se reordena (la tarjeta
// entregada se va al final y la siguiente sube a su lugar) puede dejar
// entregada a otra persona. Antes de marcar, se muestra el nombre y los
// folios en una ventana fija encima de la lista, que no se mueve aunque la
// lista cambie por detrás.
export function textoFoliosEntrega(folios: number[]) {
  const unicos = [...new Set(folios)].sort((a, b) => a - b);
  if (unicos.length === 0) return "";
  return `${unicos.length === 1 ? "OT" : "OTs"} ${unicos.map(f => `#${f}`).join(", ")}`;
}

export default function ConfirmarEntrega({
  nombre,
  folios,
  pendiente = false,
  enviaFormulario = false,
  onConfirmar,
  onCancelar,
}: {
  nombre: string;
  folios: number[];
  pendiente?: boolean;
  // true: el botón de confirmar envía el formulario que contiene la ventana.
  enviaFormulario?: boolean;
  onConfirmar?: () => void;
  onCancelar: () => void;
}) {
  useEffect(() => {
    function alApretar(e: KeyboardEvent) {
      if (e.key === "Escape" && !pendiente) onCancelar();
    }
    window.addEventListener("keydown", alApretar);
    return () => window.removeEventListener("keydown", alApretar);
  }, [onCancelar, pendiente]);

  const folioTexto = textoFoliosEntrega(folios);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
      onClick={e => { if (e.target === e.currentTarget && !pendiente) onCancelar(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="confirmar-entrega-titulo"
        className="w-full max-w-sm rounded-2xl bg-white p-5 text-left shadow-xl">
        <p id="confirmar-entrega-titulo" className="text-sm font-semibold text-tinta-suave">¿Entregar los lentes de</p>
        <p className="mt-1 break-words text-xl font-bold text-tinta">{nombre}?</p>
        {folioTexto && <p className="mt-1 text-base font-semibold tabular-nums text-brand-dark">{folioTexto}</p>}
        <p className="mt-2 text-sm text-tinta-suave">Revisa que sea la persona que tienes enfrente.</p>
        <div className="mt-4 flex gap-2">
          <button type="button" autoFocus disabled={pendiente} onClick={onCancelar}
            className="flex-1 rounded-xl border-2 border-tinta/20 px-4 py-3 text-base font-semibold hover:bg-crema disabled:opacity-50">
            Cancelar
          </button>
          <button type={enviaFormulario ? "submit" : "button"} disabled={pendiente}
            onClick={enviaFormulario ? undefined : onConfirmar}
            className="flex-1 rounded-xl bg-emerald-800 px-4 py-3 text-base font-semibold text-white hover:bg-emerald-900 disabled:opacity-50">
            {pendiente ? "Marcando…" : "Sí, entregar"}
          </button>
        </div>
      </div>
    </div>
  );
}
