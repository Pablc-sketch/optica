import Link from "next/link";
import { clp } from "@/lib/clp";
import { CATEGORIAS, type CuentaConciliada } from "@/lib/caja-simple";
import type { cargarCajaSimple } from "@/lib/datos-caja-simple";

type Datos = Awaited<ReturnType<typeof cargarCajaSimple>>;
const hora = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const signo = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + clp(Math.abs(n));
const tono = { cuadra: "bg-emerald-50 text-emerald-900", sobra: "bg-amber-50 text-amber-900", falta: "bg-red-50 text-red-900", por_verificar: "bg-slate-100 text-slate-700" };
const etiqueta = { cuadra: "Cuadra", sobra: "Sobra", falta: "Falta", por_verificar: "Por verificar" };

function Cuenta({ nombre, c, nota }: { nombre: string; c: CuentaConciliada; nota?: string }) {
  return <div className="min-w-0 rounded-2xl bg-white p-4 shadow-sm">
    <div className="flex items-center justify-between gap-2">
      <h3 className="font-semibold">{nombre}</h3>
      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tono[c.estado]}`}>{etiqueta[c.estado]}</span>
    </div>
    <p className="mt-2 text-2xl font-bold tabular-nums">{c.real === null ? "Sin anotar" : clp(c.real)}</p>
    {c.real !== null && c.estado !== "cuadra" && c.diferencia !== null && c.diferencia !== 0
      ? <p className="mt-1 text-sm tabular-nums"><span className="font-semibold">Descuadre {signo(c.diferencia)}</span> · Lentia esperaba {clp(c.lentia)}</p>
      : c.real === null ? <p className="text-sm text-slate-600">Lentia esperaba {clp(c.lentia)}</p> : null}
    <p className="mt-1 text-xs text-slate-500">{c.lecturaEn ? `Leído ${hora(c.lecturaEn)}` : c.motivo}{nota ? ` · ${nota}` : ""}</p>
  </div>;
}

function Alerta({ a }: { a: Datos["alertas"][number] }) {
  return <li className={`rounded-xl p-2.5 ${a.gravedad === "alta" ? "bg-red-50" : "bg-amber-50"}`}>{a.texto}</li>;
}

export default function CajaSimple({ d, hoy }: { d: Datos; hoy: string }) {
  const { cuentas, venta, chequeo } = d;
  const resumen = chequeo ? `/caja?ver=resumen&${chequeo.independiente ? "operativo" : "chequeo"}=${chequeo.id}` : "/caja?ver=resumen";
  return <div className="flex flex-col gap-5">
    <section aria-labelledby="caja-hoy" className="rounded-2xl bg-sky-50 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="caja-hoy" className="text-lg font-bold">Caja real hoy</h2>
        <Link href="/caja?ver=cuadrar" className="text-sm font-semibold text-sky-800 underline">Anotar saldo o conteo</Link>
      </div>
      {cuentas ? <>
        <p className="mt-1 text-3xl font-bold tabular-nums">{cuentas.total.real === null ? "Por verificar" : clp(cuentas.total.real)}</p>
        <p className="text-sm">{cuentas.total.estado === "cuadra" ? "Las dos cuentas calzan con Lentia."
          : cuentas.total.estado === "por_verificar" ? "Según la última lectura; falta una de hoy para confirmar."
          : cuentas.total.opuestas ? "Lo que hay de verdad. Una cuenta tiene de más y la otra de menos según Lentia: no se compensan."
          : "Lo que hay de verdad. Hay descuadre con lo anotado en Lentia."}</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Cuenta nombre="Mercado Pago" c={cuentas.mp} nota={cuentas.origenMP === "mercadopago" ? "saldo enviado por Mercado Pago" : cuentas.origenMP === "reporte" ? "reporte de Mercado Pago" : cuentas.origenMP === "anotado" ? "anotado a mano" : undefined} />
          <Cuenta nombre="Efectivo" c={cuentas.efectivo} nota="conteo del sobre" />
        </div>
      </> : <p role="alert" className="mt-2">No se pudo leer la caja. Recarga para reintentar.</p>}
    </section>

    <section aria-labelledby="periodo" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="periodo" className="text-lg font-bold">{chequeo ? chequeo.nombre : "Sin chequeo"}</h2>
        <nav className="flex flex-wrap gap-2 text-sm">
          {d.chequeos.filter(c => c.desde <= hoy).slice(0, 4).map(c => <Link key={c.id} href={`/caja?chequeo=${c.id}&ver=inicio`}
            aria-current={c.id === chequeo?.id ? "page" : undefined}
            className={`rounded-full px-3 py-1 ${c.id === chequeo?.id ? "bg-sidebar-active text-white" : "bg-white shadow-sm"}`}>{c.nombre}</Link>)}
          <Link href="/caja?ver=mes" className="rounded-full bg-white px-3 py-1 shadow-sm">Por mes</Link>
        </nav>
      </div>
      {venta ? <>
        <Link href={resumen} className="grid grid-cols-3 gap-3">
          {[["Venta", venta.vendido, `Cobrado ${clp(venta.cobrado)}`], ["Gastos", venta.gastos, "Del operativo"], ["Utilidad", venta.utilidad, "Después de IVA"]].map(([t, v, s]) =>
            <div key={t as string} className="min-w-0 rounded-2xl bg-white p-3 shadow-sm hover:bg-sky-50">
              <p className="text-sm font-semibold">{t}</p>
              <p className={`mt-1 break-words text-xl font-bold tabular-nums ${t === "Utilidad" && (v as number) < 0 ? "text-red-700" : ""}`}>{clp(v as number)}</p>
              <p className="text-xs text-slate-500">{s}</p>
            </div>)}
        </Link>
        <div className="rounded-2xl bg-white p-4 shadow-sm">
          <h3 className="font-semibold">De cada $100 vendidos</h3>
          <ul className="mt-2 flex flex-col gap-1.5 text-sm">
            {venta.partes.map(p => <li key={p.clave} className="grid grid-cols-[1fr_auto_auto] items-center gap-3">
              <span>{p.titulo}</span>
              <span className="tabular-nums text-slate-500">{clp(p.monto)}</span>
              <b className={`w-16 text-right tabular-nums ${p.clave === "utilidad" ? (p.monto < 0 ? "text-red-700" : "text-emerald-700") : ""}`}>${p.pct.toLocaleString("es-CL")}</b>
            </li>)}
          </ul>
          {d.categorias && <p className="mt-3 text-xs text-slate-600">Gastos: {CATEGORIAS.filter(c => d.categorias![c] !== 0).map(c => `${c} ${clp(d.categorias![c])}`).join(" · ")}</p>}
          <p className="mt-2 text-xs text-slate-600">
            {d.iva && !d.iva.declarado ? <>IVA estimado descontando las facturas de Fides y marcos (Lentia diría {clp(d.iva.lentia)}). <Link className="underline" href="/impuestos">Anotar el F29</Link>. </> : null}
            {d.fidesSinConfirmar.length ? <>Laboratorio según las OT en {d.fidesSinConfirmar.length} sede{d.fidesSinConfirmar.length > 1 ? "s" : ""}; {d.sedes.filter(s => s.costo_fides_real == null).slice(0, 3).map((s, i) => <span key={s.id}>{i ? ", " : ""}<Link className="underline" href={`/operativos/${s.id}/cierre`}>confirmar {s.nombre}</Link></span>)}.</> : null}
          </p>
        </div>
        {d.sedesResultado.length > 1 && <div className="rounded-2xl bg-white p-4 shadow-sm">
          <h3 className="font-semibold">Por sede</h3>
          {(() => { const malas = d.sedesResultado.filter(x => x.utilidad < 0).length;
            return malas ? <p className="text-sm text-red-800">{malas} de {d.sedesResultado.length} sedes dejaron pérdida.</p> : null; })()}
          <ul className="mt-2 flex flex-col divide-y text-sm">
            {d.sedesResultado.map(x => <li key={x.id} className="py-2">
              <div className="flex items-baseline justify-between gap-3">
                <Link href={`/operativos/${x.id}/cierre`} className="min-w-0 truncate font-medium underline-offset-2 hover:underline">{x.nombre}</Link>
                <b className={`tabular-nums ${x.utilidad < 0 ? "text-red-700" : "text-emerald-700"}`}>{signo(x.utilidad)}</b>
              </div>
              <p className="text-xs text-slate-500">{x.pacientes} pacientes · {x.ventas} compraron{x.compran !== null ? ` (${x.compran}%)` : ""} · vendió {clp(x.vendido)}</p>
            </li>)}
          </ul>
          {d.compartidos > 0 && <p className="mt-1 text-xs text-slate-600">Gastos compartidos del chequeo: −{clp(d.compartidos)}</p>}
        </div>}
      </> : <p className="rounded-2xl bg-white p-4 shadow-sm">No hay un chequeo con ventas para mostrar.</p>}
    </section>

    {d.alertas.length > 0 && <section aria-labelledby="revisar" className="rounded-2xl bg-white p-4 shadow-sm">
      <h2 id="revisar" className="text-lg font-bold">Para revisar</h2>
      <p className="text-xs text-slate-500">Lo marca la revisión automática. No cambia nada: tú decides.</p>
      <ul className="mt-2 flex flex-col gap-2 text-sm">
        {d.alertas.slice(0, 4).map((a, i) => <Alerta key={i} a={a} />)}
      </ul>
      {d.alertas.length > 4 && <details className="mt-2 text-sm">
        <summary className="cursor-pointer font-semibold text-sky-800">Ver {d.alertas.length - 4} más</summary>
        <ul className="mt-2 flex flex-col gap-2">{d.alertas.slice(4).map((a, i) => <Alerta key={i} a={a} />)}</ul>
      </details>}
    </section>}
  </div>;
}
