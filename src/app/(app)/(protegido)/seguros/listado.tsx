"use client";

import Link from "next/link";
import { useState } from "react";
import { filtrarReembolsos, type EstadoReembolso, type SedeReembolso } from "@/lib/agrupar-reembolsos";
import { clp } from "@/lib/clp";
import { formatearRut } from "@/lib/rut";

const ESTADOS = [
  { id: "todos", nombre: "Todos" },
  { id: "listos", nombre: "Listos" },
  { id: "faltantes", nombre: "Les falta algo" },
] as const;

function nombreOperativo(op: { nombre: string; fecha: string | null }) {
  return op.fecha ? `${op.nombre} · ${op.fecha.split("-").reverse().join("-")}` : op.nombre;
}

export default function ListadoReembolsos({ sedes, limitado }: { sedes: SedeReembolso[]; limitado: boolean }) {
  const [sedeId, setSedeId] = useState("");
  const [operativoId, setOperativoId] = useState("");
  const [estado, setEstado] = useState<EstadoReembolso>("todos");
  const operativos = sedes.filter(sede => !sedeId || sede.id === sedeId).flatMap(sede => sede.operativos);
  const visibles = filtrarReembolsos(sedes, sedeId, operativoId, estado);

  return (
    <section aria-labelledby="reembolsos-por-sede" className="mx-auto max-w-2xl space-y-3 text-tinta">
      <h2 id="reembolsos-por-sede" className="text-lg font-bold">Reembolsos por sede</h2>
      {limitado && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
        Se muestran las ventas más recientes. Usa el buscador de arriba para encontrar ventas anteriores.
      </p>}
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid min-w-0 gap-1 text-sm font-semibold">
          Sede
          <select value={sedeId} onChange={e => { setSedeId(e.target.value); setOperativoId(""); }}
            className="min-w-0 rounded-xl border border-tinta-suave/30 bg-white px-3 py-2 text-base">
            <option value="">Todas las sedes</option>
            {sedes.map(sede => <option key={sede.id} value={sede.id}>{sede.nombre}</option>)}
          </select>
        </label>
        <label className="grid min-w-0 gap-1 text-sm font-semibold">
          Operativo
          <select value={operativoId} onChange={e => setOperativoId(e.target.value)}
            className="min-w-0 rounded-xl border border-tinta-suave/30 bg-white px-3 py-2 text-base">
            <option value="">Todos los operativos</option>
            {operativos.map(op => <option key={op.id} value={op.id}>{nombreOperativo(op)}</option>)}
          </select>
        </label>
      </div>
      <div role="group" aria-label="Estado del reembolso" className="flex flex-wrap gap-2">
        {ESTADOS.map(opcion => (
          <button key={opcion.id} type="button" aria-pressed={estado === opcion.id} onClick={() => setEstado(opcion.id)}
            className="rounded-full border border-tinta-suave/30 bg-white px-3 py-2 text-sm font-semibold aria-pressed:bg-accent-dark aria-pressed:text-white">
            {opcion.nombre}
          </button>
        ))}
      </div>
      {visibles.length === 0 && <p className="rounded-xl bg-white p-4 text-sm">No hay ventas para estos filtros.</p>}
      {visibles.map(sede => (
        <details key={sede.id} open className="rounded-xl bg-white p-3 shadow-sm">
          <summary className="cursor-pointer py-2 font-bold">
            {sede.nombre} <span className="text-sm font-normal text-tinta-suave">· {sede.listos} listos de {sede.total}</span>
          </summary>
          <div className="space-y-2">
            {sede.operativos.map(op => (
              <details key={op.id} open className="rounded-xl border border-tinta-suave/20 p-2">
                <summary className="cursor-pointer px-1 py-2 font-semibold">
                  {nombreOperativo(op)} <span className="text-sm font-normal text-tinta-suave">· {op.listos} listos de {op.total}</span>
                </summary>
                {op.lugar && <p className="px-1 pb-1 text-sm text-tinta-suave">{op.lugar}</p>}
                <ul className="divide-y divide-tinta-suave/20">
                  {op.ventas.map(venta => (
                    <li key={venta.id} className="flex flex-wrap items-center justify-between gap-2 px-1 py-3">
                      <div className="min-w-0 flex-1 basis-48">
                        <p className="break-words font-semibold">{venta.nombre.trim() || "Paciente sin nombre"}</p>
                        <p className="text-sm text-tinta-suave">
                          {venta.rut && `${formatearRut(venta.rut)} · `}{clp(venta.total)}
                        </p>
                        <div className="mt-1 flex flex-wrap gap-1 text-xs font-semibold">
                          <span className={`rounded-lg px-2 py-1 ${venta.listo ? "bg-green-50 text-green-800" : "bg-amber-50 text-amber-900"}`}>
                            {venta.listo ? "Listo para reembolso" : `Falta: ${venta.bloqueo}`}
                          </span>
                          {venta.documentoGenerado && <span className="rounded-lg bg-crema px-2 py-1">Documento generado</span>}
                        </div>
                      </div>
                      <Link href={`/ventas/${venta.id}/reembolso`} prefetch={false}
                        className="shrink-0 rounded-xl bg-accent-dark px-3 py-2.5 text-sm font-semibold text-white">
                        Reembolso
                      </Link>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </div>
        </details>
      ))}
    </section>
  );
}
