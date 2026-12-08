"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { actualizarBoletaAbono, actualizarVoucherAbono } from "@/lib/actions/ventas";
import { AYUDA_FOLIO_BOLETA } from "@/lib/respaldos-pago";
import CampoVoucher from "./campo-voucher";

export default function CompletarVoucher({ abonoId, folio }: { abonoId: string; folio?: string | null }) {
  const router = useRouter();
  const esBoleta = folio !== undefined;
  const [numero, setNumero] = useState(folio ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  return (
    <form action={(formData) => iniciar(async () => {
      setError(null);
      try {
        await (esBoleta ? actualizarBoletaAbono : actualizarVoucherAbono)(formData);
        router.refresh();
      }
      catch { setError("No se pudo guardar. Revisa el número e intenta de nuevo."); }
    })} className="mt-2 flex flex-col gap-2 rounded-xl bg-amber-50 p-3 print:hidden">
      <input type="hidden" name="abono_id" value={abonoId} />
      {esBoleta ? <label className="flex flex-col gap-1 text-sm font-semibold">
        Folio de boleta de este abono
        <input name="boleta_folio" inputMode="numeric" pattern="[0-9]{1,20}" maxLength={20}
          value={numero} onChange={e => setNumero(e.target.value)} disabled={pendiente}
          className="rounded-lg border bg-white px-3 py-2 text-base" />
        <span className="text-xs font-normal text-tinta-suave">{AYUDA_FOLIO_BOLETA}</span>
        {folio && <span className="text-xs font-normal">Borra el folio y guarda para quitarlo de este abono.</span>}
      </label> : <CampoVoucher value={numero} onChange={setNumero} disabled={pendiente} />}
      <button disabled={pendiente} className="self-start rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{pendiente ? "Guardando…" : esBoleta ? "Guardar folio" : "Guardar voucher de este abono"}</button>
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    </form>
  );
}
