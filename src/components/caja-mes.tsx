import Link from "next/link";
import { clp } from "@/lib/clp";
import { agruparSalidas, CATEGORIAS } from "@/lib/caja-simple";
import type { cargarMesCaja } from "@/lib/datos-caja-simple";

type Datos = NonNullable<Awaited<ReturnType<typeof cargarMesCaja>>>;
const nombreMes = (m: string) => new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-15T12:00:00Z`));
const mover = (m: string, d: number) => { const [a, n] = m.split("-").map(Number); const t = new Date(Date.UTC(a, n - 1 + d, 1)); return t.toISOString().slice(0, 7); };

export default function CajaMes({ datos, hoy }: { datos: Datos; hoy: string }) {
  const con = datos.filas.filter(f => f.venta);
  const suma = (k: "vendido" | "cobrado" | "laboratorio" | "marcos" | "iva" | "comisiones" | "gastos" | "utilidad") => con.reduce((s, f) => s + f.venta![k], 0);
  const generales = agruparSalidas(datos.generales);
  const utilidad = suma("utilidad") - generales.gastos;
  const filas: [string, number][] = [
    ["Venta", suma("vendido")], ["Cobrado", suma("cobrado")],
    ["Laboratorio (Fides)", -suma("laboratorio")], ["Marcos vendidos", -suma("marcos")], ["IVA", -suma("iva")],
    ["Comisiones", -suma("comisiones")], ["Gastos de operativos", -suma("gastos")], ["Gastos generales", -generales.gastos],
  ];
  return <div className="flex flex-col gap-4">
    <nav className="flex items-center justify-between gap-2">
      <Link className="rounded-full bg-white px-3 py-1 shadow-sm" href={`/caja?ver=mes&mes=${mover(datos.mes, -1)}`}>← Anterior</Link>
      <h2 className="text-lg font-bold capitalize">{nombreMes(datos.mes)}</h2>
      {datos.mes < hoy.slice(0, 7) ? <Link className="rounded-full bg-white px-3 py-1 shadow-sm" href={`/caja?ver=mes&mes=${mover(datos.mes, 1)}`}>Siguiente →</Link> : <span />}
    </nav>
    <div className="rounded-2xl bg-white p-4 shadow-sm">
      <dl className="flex flex-col gap-1.5 text-sm">
        {filas.map(([t, v]) => <div key={t} className="flex justify-between gap-3"><dt>{t}</dt><dd className="tabular-nums">{clp(v)}</dd></div>)}
        <div className="mt-1 flex justify-between gap-3 border-t pt-2 text-base font-bold"><dt>Utilidad del mes</dt>
          <dd className={`tabular-nums ${utilidad < 0 ? "text-red-700" : "text-emerald-700"}`}>{clp(utilidad)}</dd></div>
      </dl>
      <p className="mt-3 text-xs text-slate-600">Cobrado no suma a la utilidad: es plata que ya entró de lo vendido. {con.some(f => !f.ivaDeclarado) && <>El IVA está estimado; <Link className="underline" href="/impuestos">anota el F29</Link> para usar el real.</>}</p>
    </div>
    <div className="rounded-2xl bg-white p-4 shadow-sm">
      <h3 className="font-semibold">Chequeos y operativos del mes</h3>
      {datos.filas.length ? <ul className="mt-2 flex flex-col gap-1.5 text-sm">{datos.filas.map(f => <li key={f.chequeo.id}>
        <Link href={`/caja?ver=resumen&${f.chequeo.independiente ? "operativo" : "chequeo"}=${f.chequeo.id}`} className="flex justify-between gap-3 hover:underline">
          <span>{f.chequeo.nombre}</span>
          <span className="tabular-nums">{f.venta ? `Venta ${clp(f.venta.vendido)} · Utilidad ${clp(f.venta.utilidad)}` : "Sin datos"}</span>
        </Link></li>)}</ul> : <p className="mt-2 text-sm">No hubo operativos este mes.</p>}
    </div>
    <div className="rounded-2xl bg-white p-4 shadow-sm">
      <h3 className="font-semibold">Gastos generales del mes</h3>
      <p className="mt-1 text-sm">{CATEGORIAS.filter(c => generales.porCategoria[c]).map(c => `${c} ${clp(generales.porCategoria[c])}`).join(" · ") || "Ninguno."}</p>
      {generales.soloCaja > 0 && <p className="mt-2 text-xs text-slate-600">Además salieron de caja {clp(generales.soloCaja)} en pagos a Fides, marcos, compras de stock o impuestos que no son gasto nuevo (ya están en el costo de lo vendido).</p>}
    </div>
  </div>;
}
