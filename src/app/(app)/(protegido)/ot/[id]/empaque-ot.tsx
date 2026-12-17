"use client";

import { useActionState } from "react";
import { guardarEmpaqueOT } from "@/lib/actions/empaque";

type Par = {
  sufijo: "" | "_2";
  titulo: string;
  marco: string;
  micas: number | null;
  tipo: string | null;
  estuche: string | null;
};

const campo = "rounded-lg border border-tinta-suave/30 bg-white px-3 py-2 text-base outline-none focus:border-brand";

// Al empaquetar: qué micas y estuche van con cada marco, y el chequeo de
// que el paquete lleva marco, micas y estuche.
export default function EmpaqueOT({ otId, pares, marcoOk, micasOk, estucheOk, deducido, nota, revisadoEn }: {
  otId: string;
  pares: Par[];
  marcoOk: boolean;
  micasOk: boolean;
  estucheOk: boolean;
  deducido: boolean;
  nota: string | null;
  revisadoEn: string | null;
}) {
  const [estado, accion, pendiente] = useActionState(guardarEmpaqueOT, {});
  return <details id="empaque" open={!revisadoEn || undefined}
    className="scroll-mt-32 rounded-2xl bg-crema-claro p-4 shadow-sm print:hidden">
    <summary className="cursor-pointer font-semibold text-brand-dark">
      📦 Empaque: marco, micas y estuche{revisadoEn ? " · revisado ✓" : " · por revisar"}
    </summary>
    {deducido && <p className="mt-2 rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-950">
      <b>Dato deducido, por confirmar.</b> {nota ?? "Revisa el marco y corrige si no calza."}
    </p>}
    <form action={accion} className="mt-3 flex flex-col gap-3">
      <input type="hidden" name="ot_id" value={otId} />
      {pares.map(par => <fieldset key={par.sufijo} className="rounded-xl border border-tinta-suave/25 p-3">
        <legend className="px-1 text-sm font-bold">{par.titulo}</legend>
        <p className="mb-2 text-sm">{par.marco}</p>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Micas (cuántas)
            <input type="number" inputMode="numeric" min={0} max={20} name={`micas_cantidad${par.sufijo}`}
              defaultValue={par.micas ?? ""} placeholder="Sin micas" className={campo} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Tipo de micas
            <input type="text" maxLength={80} name={`micas_tipo${par.sufijo}`} defaultValue={par.tipo ?? ""}
              placeholder="Ej. sol magnéticas" className={campo} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Estuche
            <input type="text" maxLength={120} name={`estuche${par.sufijo}`} defaultValue={par.estuche ?? ""}
              placeholder="Ej. Silmo rígido negro" className={campo} />
          </label>
        </div>
      </fieldset>)}
      <fieldset className="rounded-xl border border-tinta-suave/25 p-3">
        <legend className="px-1 text-sm font-bold">Al empaquetar</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-base">
          <label className="flex items-center gap-2"><input type="checkbox" name="empaque_marco_ok" defaultChecked={marcoOk} className="h-5 w-5" /> Marco</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="empaque_micas_ok" defaultChecked={micasOk} className="h-5 w-5" /> Micas</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="empaque_estuche_ok" defaultChecked={estucheOk} className="h-5 w-5" /> Estuche</label>
        </div>
        <label className="mt-2 flex items-center gap-2 text-sm">
          <input type="checkbox" name="accesorios_deducido" defaultChecked={deducido} className="h-4 w-4" />
          Micas y estuche por confirmar (desmárcalo cuando lo veas en el marco)
        </label>
      </fieldset>
      <div className="flex items-center gap-3">
        <button disabled={pendiente} className="rounded-lg bg-brand px-4 py-2.5 font-semibold text-white hover:bg-brand-dark disabled:opacity-60">
          {pendiente ? "Guardando…" : "Guardar empaque"}
        </button>
        {estado.error && <p role="alert" className="text-sm font-semibold text-red-700">{estado.error}</p>}
        {estado.ok && !pendiente && <p className="text-sm font-semibold text-emerald-800">✓ Guardado</p>}
      </div>
    </form>
  </details>;
}
