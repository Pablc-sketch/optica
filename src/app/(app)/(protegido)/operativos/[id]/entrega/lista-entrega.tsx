"use client";

import { useMemo, useState } from "react";
import TarjetaCobro from "../../../cobros/tarjeta-cobro";
import type { PersonaEntrega } from "@/lib/entrega-operativo";

type Filtro = "todos" | "entregar" | "deben" | "listos";

const FILTROS: { valor: Filtro; titulo: string }[] = [
  { valor: "todos", titulo: "Todos" },
  { valor: "entregar", titulo: "Por entregar" },
  { valor: "deben", titulo: "Deben" },
  { valor: "listos", titulo: "Entregados" },
];

function normalizar(texto: string) {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

// La lista mantiene el orden por nombre: entregar o cobrar a alguien no lo
// mueve de lugar.
export default function ListaEntrega({ personas, mercadoPago }: { personas: PersonaEntrega[]; mercadoPago: boolean }) {
  const [busqueda, setBusqueda] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");

  const visibles = useMemo(() => {
    const q = normalizar(busqueda.trim());
    return personas.filter(p => {
      if (q && !normalizar(p.nombre).includes(q)) return false;
      if (filtro === "entregar") return p.listos > 0;
      if (filtro === "deben") return p.saldo > 0;
      if (filtro === "listos") return p.entregados > 0 && p.listos === 0 && p.enProceso === 0;
      return true;
    });
  }, [personas, busqueda, filtro]);

  const cuenta = (f: Filtro) => personas.filter(p =>
    f === "entregar" ? p.listos > 0 : f === "deben" ? p.saldo > 0
      : f === "listos" ? p.entregados > 0 && p.listos === 0 && p.enProceso === 0 : true).length;

  return (
    <div className="flex flex-col gap-3">
      <input
        type="search"
        value={busqueda}
        onChange={e => setBusqueda(e.target.value)}
        placeholder="Buscar por nombre"
        aria-label="Buscar paciente por nombre"
        className="w-full rounded-xl border bg-white px-4 py-3 text-base outline-none focus:border-emerald-700"
      />
      <div className="flex flex-wrap gap-1.5">
        {FILTROS.map(f => (
          <button key={f.valor} type="button" onClick={() => setFiltro(f.valor)} aria-pressed={filtro === f.valor}
            className={`rounded-full px-3.5 py-2 text-sm font-semibold ${filtro === f.valor ? "bg-brand text-white" : "bg-white text-tinta shadow-sm hover:bg-crema"}`}>
            {f.titulo} ({cuenta(f.valor)})
          </button>
        ))}
      </div>
      {visibles.length === 0
        ? <p className="rounded-2xl bg-white p-6 text-center text-sm text-tinta-suave shadow-sm">Nadie en este filtro.</p>
        : <ul className="flex flex-col gap-3">
          {visibles.map(p => <TarjetaCobro key={p.ventaId} mercadoPago={mercadoPago} fila={{
            ventaId: p.ventaId, nombre: p.nombre, telefono: p.telefono, total: p.total, pagado: p.pagado,
            saldo: p.saldo, listos: p.listos, enProceso: p.enProceso, entregados: p.entregados,
            ordenes: p.ordenes, paraEntregar: p.paraEntregar,
          }} />)}
        </ul>}
    </div>
  );
}
