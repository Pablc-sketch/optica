"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { enviarCobranzaWhatsapp, previsualizarCobranza, type Previa } from "@/lib/actions/cobranza-whatsapp";
import type { ResultadoAgenda } from "@/lib/actions/agenda-terreno";

// Cobranza por WhatsApp de UNA sede: se escribe su fecha, lugar y horario de
// entrega, se revisa el mensaje exacto de cada persona y se envía todo junto.
export default function EnviarCobranza({ operativoId, deudores }: { operativoId: string; deudores: number }) {
  const [entrega, setEntrega] = useState("");
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [estado, setEstado] = useState<ResultadoAgenda>({});
  const [pendiente, iniciar] = useTransition();
  const router = useRouter();

  if (deudores === 0) return null;

  const datos = () => {
    const d = new FormData();
    d.set("operativo_id", operativoId);
    d.set("entrega", entrega);
    return d;
  };
  const ver = () => {
    setEstado({});
    iniciar(async () => {
      try {
        setPrevia(await previsualizarCobranza(datos()));
      } catch {
        setPrevia({ error: "No se pudo armar la vista previa. Revisa la conexión." });
      }
    });
  };
  const enviar = () => {
    iniciar(async () => {
      try {
        setEstado(await enviarCobranzaWhatsapp(datos()));
        setPrevia(null);
        router.refresh();
      } catch {
        setEstado({ error: "No se pudo enviar. Revisa la conexión e intenta de nuevo." });
      }
    });
  };
  const porEnviar = previa?.mensajes?.filter((m) => !m.yaEnviado).length ?? 0;

  return (
    <section className="rounded-2xl bg-white p-4 shadow-sm">
      <h2 className="font-semibold">Cobranza por WhatsApp de esta sede</h2>
      <label className="mt-3 block text-sm">
        Fecha, lugar y horario de entrega
        <input
          value={entrega}
          onChange={(e) => { setEntrega(e.target.value); setPrevia(null); }}
          maxLength={200}
          placeholder="martes 8 de diciembre, de 10:00 a 12:00, en la sede social"
          className="mt-1 w-full rounded-xl border px-3 py-2.5"
        />
      </label>
      <p className="mt-1 text-xs text-tinta-suave">Se agrega al mensaje de quienes tienen el lente listo. El resto del texto es la plantilla aprobada por Meta.</p>

      {!previa && (
        <button onClick={ver} disabled={pendiente} className="mt-3 rounded-xl bg-brand px-4 py-2.5 font-semibold text-white disabled:opacity-60">
          {pendiente ? "Armando…" : "Ver mensajes"}
        </button>
      )}

      {previa?.error && <p role="alert" className="mt-2 text-sm text-red-800">{previa.error}</p>}
      {previa?.mensajes && (
        <div className="mt-3 flex flex-col gap-2">
          {previa.mensajes.map((m, i) => (
            <div key={i} className={`rounded-xl border p-3 text-sm ${m.yaEnviado ? "opacity-50" : ""}`}>
              <p className="font-semibold">{m.nombre} · {m.telefono}{m.yaEnviado ? " · ya enviado" : ""}</p>
              <p className="mt-1 whitespace-pre-line text-tinta-suave">{m.texto}</p>
            </div>
          ))}
          {(previa.omitidas?.length ?? 0) > 0 && (
            <p className="text-sm text-amber-900">Sin enviar: {previa.omitidas!.map((o) => `${o.nombre} (${o.motivo})`).join(", ")}</p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button onClick={enviar} disabled={pendiente || porEnviar === 0} className="rounded-xl bg-emerald-700 px-4 py-2.5 font-semibold text-white disabled:opacity-60">
              {pendiente ? "Enviando…" : porEnviar === 0 ? "Nada nuevo que enviar" : `Enviar ${porEnviar} ${porEnviar === 1 ? "mensaje" : "mensajes"}`}
            </button>
            <button onClick={() => setPrevia(null)} disabled={pendiente} className="text-sm underline">Cambiar texto</button>
          </div>
        </div>
      )}
      {estado.error && <p role="alert" className="mt-2 text-sm text-red-800">{estado.error}</p>}
      {estado.mensaje && <p role="status" className="mt-2 text-sm text-emerald-800">{estado.mensaje}</p>}
    </section>
  );
}
