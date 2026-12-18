"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import ConfirmarEntrega from "@/components/confirmar-entrega";

// Botón "Entregar ✓" del tablero: pide confirmar con el nombre y el folio
// antes de pasar la OT a entregada.
export default function EntregarOT({ accion, otId, folio, nombre, texto }: {
  accion: (formData: FormData) => void | Promise<void>;
  otId: string;
  folio: number;
  nombre: string;
  texto: string;
}) {
  const [abierto, setAbierto] = useState(false);
  return (
    <form action={accion} className="flex-1">
      <input type="hidden" name="ot_id" value={otId} />
      <input type="hidden" name="estado_actual" value="listo" />
      <button type="button" onClick={() => setAbierto(true)}
        className="w-full rounded-lg bg-brand/10 px-2 py-1.5 text-xs font-semibold text-brand-dark transition hover:bg-brand hover:text-white">
        {texto}
      </button>
      {abierto && <Dialogo nombre={nombre} folio={folio} cerrar={() => setAbierto(false)} />}
    </form>
  );
}

function Dialogo({ nombre, folio, cerrar }: { nombre: string; folio: number; cerrar: () => void }) {
  const { pending } = useFormStatus();
  return <ConfirmarEntrega nombre={nombre} folios={[folio]} pendiente={pending} enviaFormulario onCancelar={cerrar} />;
}
