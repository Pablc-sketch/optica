"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { registrarPagoFidesSinOperativo } from "@/lib/actions/cierre";
import { hoyEnChile, fechaLegible } from "@/lib/fechas";
import { clp } from "@/lib/clp";
import type { OTFidesPendiente } from "@/lib/fides-sin-operativo";

// Una orden sin operativo con cristales por pagar a Fides.
export default function PagoFidesSinOperativo({ ot, hoy = hoyEnChile() }: { ot: OTFidesPendiente; hoy?: string }) {
  const [fecha, setFecha] = useState(hoy);
  const [caja, setCaja] = useState<"digital" | "efectivo" | "personal">("digital");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const router = useRouter();
  return <li className="mt-3 rounded-xl border p-3">
    <div className="flex flex-wrap justify-between gap-2"><b>OT {ot.folio}</b><b className="tabular-nums">{clp(ot.pendiente)}</b></div>
    <p className="text-xs text-tinta-suave">Venta del {fechaLegible(ot.fecha)} · {ot.estado}{ot.pagado > 0 ? ` · pagado ${clp(ot.pagado)} de ${clp(ot.costo)}` : ""}</p>
    <div className="mt-2 flex flex-wrap items-end gap-2">
      <select disabled={pendiente} aria-label={`Caja: OT ${ot.folio}`} value={caja} onChange={(e) => setCaja(e.target.value as typeof caja)} className="rounded-xl border bg-white p-3">
        <option value="digital">Cuenta bancaria (Mercado Pago)</option><option value="efectivo">Efectivo</option><option value="personal">Dinero personal de Pablo</option>
      </select>
      <label className="text-sm">Fecha real del pago<input type="date" aria-label={`Fecha del pago: OT ${ot.folio}`} max={hoy} required value={fecha} onChange={e => setFecha(e.target.value)} className="block rounded-xl border p-3" /></label>
      <button disabled={pendiente || !fecha} className="rounded-xl bg-emerald-800 px-4 py-3 font-semibold text-white disabled:opacity-40"
        onClick={() => iniciar(async () => {
          setError(null);
          try {
            const r = await registrarPagoFidesSinOperativo({ otId: ot.otId, monto: ot.pendiente, caja, pagadoEsperado: ot.pagado, fecha });
            if (!r.ok) setError(r.error ?? "No se pudo registrar");
            else router.refresh();
          } catch { setError("No se pudo confirmar. Recarga y revisa antes de reintentar."); }
        })}>{pendiente ? "Guardando…" : "Pagado a Fides"}</button>
    </div>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
  </li>;
}
