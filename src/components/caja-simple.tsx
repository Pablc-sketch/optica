import Link from "next/link";
import { clp } from "@/lib/clp";
import { rentabilidad, type CostoComparado, type CuentaConciliada, type PorCuadrar } from "@/lib/caja-simple";
import type { cargarCajaSimple } from "@/lib/datos-caja-simple";
import CajaFormulario from "@/components/caja-formulario";
import { anotarPagoSueldo } from "@/lib/actions/pago-sueldo";

type Datos = Awaited<ReturnType<typeof cargarCajaSimple>>;
const hora = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const signo = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + clp(Math.abs(n));
const pct = (n: number) => `${n.toLocaleString("es-CL", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const colorNivel = { perdida: "text-red-700", baja: "text-amber-700", justa: "text-sky-800", buena: "text-emerald-700" };
const fondoNivel = { perdida: "bg-red-500", baja: "bg-amber-500", justa: "bg-sky-500", buena: "bg-emerald-500" };
const nombreNivel = { perdida: "Pérdida", baja: "Baja", justa: "Justa", buena: "Buena" };

function Cuenta({ nombre, c, nota }: { nombre: string; c: CuentaConciliada; nota?: string }) {
  const descuadre = c.real !== null && c.estado !== "cuadra" && c.estado !== "por_verificar" && c.diferencia !== null && c.diferencia !== 0;
  return <div className="min-w-0 rounded-2xl bg-white/90 p-4 shadow-sm">
    <p className="text-sm font-semibold text-slate-600">{nombre}</p>
    <p className="mt-1 text-2xl font-bold tabular-nums">{c.real === null ? "Sin anotar" : clp(c.real)}</p>
    {descuadre ? <a href="#por-cuadrar" className={`mt-2 inline-block rounded-full px-2.5 py-1 text-xs font-semibold ${c.diferencia! < 0 ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900"}`}>
      Descuadre {signo(c.diferencia!)} · Lentia esperaba {clp(c.lentia)} →</a>
      : c.estado === "cuadra" ? <span className="mt-2 inline-block rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-900">Cuadra con Lentia</span>
      : <Link href="/caja?ver=cuadrar" className="mt-2 inline-block rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">Por verificar: {c.motivo.toLowerCase()} →</Link>}
    <p className="mt-1.5 text-xs text-slate-500">{c.lecturaEn ? `Leído ${hora(c.lecturaEn)}` : ""}{c.lecturaEn && nota ? " · " : ""}{nota ?? ""}</p>
  </div>;
}

// Efectivo simple: lo que dice Lentia, lo contado, y un botón para anotar el conteo.
function Efectivo({ c }: { c: CuentaConciliada }) {
  return <div className="min-w-0 rounded-2xl bg-white/90 p-4 shadow-sm">
    <p className="text-sm font-semibold text-slate-600">Efectivo contado</p>
    <p className="mt-1 text-2xl font-bold tabular-nums">{c.real === null ? "Sin contar" : clp(c.real)}</p>
    <p className="mt-1 text-xs text-slate-500">Lentia dice {clp(c.lentia)}{c.lecturaEn ? ` · contado ${hora(c.lecturaEn)}` : ""}</p>
    <details className="mt-2">
      <summary className="inline-block cursor-pointer rounded-full bg-sky-700 px-3 py-1.5 text-sm font-semibold text-white">Contar efectivo</summary>
      <div className="mt-3"><CajaFormulario texto="Actualizar efectivo">
        <input type="hidden" name="id" value={crypto.randomUUID()} /><input type="hidden" name="tipo" value="conteo" />
        <label className="text-sm">¿Cuánto contaste?<input name="monto" type="number" min="0" step="1" required inputMode="numeric"
          className="mt-1 w-full rounded-xl border px-3 py-2 text-lg tabular-nums" /></label>
      </CajaFormulario></div>
    </details>
  </div>;
}

// Lo anotado manda; lo de Lentia solo para comparar.
function CostoReal({ f }: { f: CostoComparado }) {
  const dif = f.real === null ? null : f.real - f.lentia;
  return <li className="py-2.5">
    <Link href={f.href} className="grid grid-cols-[1fr_auto] items-baseline gap-x-3 hover:bg-sky-50">
      <span className="font-medium">{f.titulo}</span>
      <span className="text-right text-lg font-bold tabular-nums">{f.real === null ? <span className="text-sm font-semibold text-amber-800">Falta anotar →</span> : clp(f.real)}</span>
      <span className="text-xs text-slate-500">Lentia calcula {clp(f.lentia)}{dif ? ` · el real es ${clp(Math.abs(dif))} ${dif > 0 ? "más" : "menos"}` : ""}</span>
      <span />
    </Link>
    {f.real !== null && f.faltan.length > 0 && <p className="mt-0.5 text-xs text-amber-800">Falta anotar en {f.faltan.join(", ")}.</p>}
  </li>;
}

function Fila({ p, n }: { p: PorCuadrar; n: number }) {
  return <li><Link href={p.href} className="group grid grid-cols-[auto_1fr_auto] items-start gap-3 rounded-2xl p-3 hover:bg-sky-50">
    <span className={`mt-0.5 flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${p.gravedad === "alta" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-900"}`}>{n}</span>
    <span className="min-w-0">
      <span className="block font-semibold">{p.titulo}</span>
      <span className="mt-0.5 block text-xs text-slate-600">{p.detalle}</span>
    </span>
    <span className="text-right">
      {p.monto !== undefined && <span className="block text-sm font-semibold tabular-nums">{clp(Math.abs(p.monto))}</span>}
      <span className="text-sm font-semibold text-sky-800 group-hover:underline">Ir →</span>
    </span>
  </Link></li>;
}

export default function CajaSimple({ d, hoy }: { d: Datos; hoy: string }) {
  const { cuentas, venta, chequeo, rentab, porCuadrar } = d;
  const resumen = chequeo ? `/caja?ver=resumen&${chequeo.independiente ? "operativo" : "chequeo"}=${chequeo.id}` : "/caja?ver=resumen";
  return <div className="flex flex-col gap-5">
    {/* 1. Lo que hay de verdad */}
    <section aria-labelledby="caja-hoy" className="rounded-3xl bg-gradient-to-br from-sky-100 to-sky-50 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="caja-hoy" className="text-sm font-semibold uppercase tracking-wide text-sky-900">Caja real hoy</h2>
        <Link href="/caja?ver=cuadrar" className="rounded-full bg-white px-3 py-1.5 text-sm font-semibold text-sky-800 shadow-sm">Anotar saldo o conteo</Link>
      </div>
      {cuentas ? <>
        <p className="mt-1 text-4xl font-bold tabular-nums">{cuentas.total.real === null ? "Por verificar" : clp(cuentas.total.real)}</p>
        <p className="text-sm text-slate-700">{cuentas.total.estado === "cuadra" ? "Lo que hay en Mercado Pago y en efectivo. Calza con Lentia."
          : cuentas.total.estado === "por_verificar" ? "Según la última lectura; falta una de hoy para confirmar."
          : "Lo que hay en Mercado Pago y en efectivo. Lo que no calza con Lentia está abajo, en Falta cuadrar."}</p>
        {d.reservaMarcos && d.reservaMarcos.costo > 0 && chequeo && <p className="mt-2 rounded-xl bg-white/80 px-3 py-2 text-sm text-slate-700">
          {d.reservaMarcos.pendiente > 0
            ? <>Apartado para reponer marcos de {chequeo.nombre}: <b className="tabular-nums">{clp(d.reservaMarcos.pendiente)}</b>. No se reparte hasta que compres marcos. Lo que alcanza para sueldos está abajo, en Sueldos por pagar.</>
            : <>Marcos de {chequeo.nombre} ya repuestos: costaron {clp(d.reservaMarcos.costo)} y las compras de marcos anotadas en el chequeo lo cubren. No queda plata por apartar.</>}
        </p>}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Cuenta nombre="Mercado Pago" c={cuentas.mp} nota={cuentas.origenMP === "mercadopago" ? "saldo de Mercado Pago" : cuentas.origenMP === "reporte" ? "reporte de Mercado Pago" : cuentas.origenMP === "anotado" ? "anotado a mano" : undefined} />
          <Efectivo c={cuentas.efectivo} />
        </div>
      </> : <p role="alert" className="mt-2">No se pudo leer la caja. Recarga para reintentar.</p>}
    </section>

    {/* 2. ¿Fue rentable? */}
    <section aria-labelledby="periodo" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="periodo" className="text-lg font-bold">{chequeo ? `¿Fue rentable ${chequeo.nombre}?` : "Sin chequeo"}</h2>
        <nav className="flex flex-wrap gap-2 text-sm">
          {d.chequeos.filter(c => c.desde <= hoy).slice(0, 4).map(c => <Link key={c.id} href={`/caja?chequeo=${c.id}&ver=inicio`}
            aria-current={c.id === chequeo?.id ? "page" : undefined}
            className={`rounded-full px-3 py-1 ${c.id === chequeo?.id ? "bg-sidebar-active text-white" : "bg-white shadow-sm"}`}>{c.nombre}</Link>)}
          <Link href="/caja?ver=mes" className="rounded-full bg-white px-3 py-1 shadow-sm">Por mes</Link>
        </nav>
      </div>
      {venta && rentab ? <>
        <div className="rounded-3xl bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-slate-600">Rentabilidad</p>
              <p className={`text-5xl font-bold tabular-nums ${colorNivel[rentab.nivel]}`}>{pct(rentab.pct)}</p>
            </div>
            <span className={`rounded-full px-3 py-1 text-sm font-semibold text-white ${fondoNivel[rentab.nivel]}`}>{nombreNivel[rentab.nivel]}</span>
          </div>
          <p className="mt-2 font-medium">{rentab.frase}</p>
          <div className="relative mt-3 h-3 rounded-full bg-slate-100" aria-hidden>
            <div className={`h-3 rounded-full ${fondoNivel[rentab.nivel]}`} style={{ width: `${Math.max(2, Math.min(100, rentab.pct / 30 * 100))}%` }} />
            <span className="absolute left-1/3 top-0 h-3 w-px bg-slate-400" /><span className="absolute left-2/3 top-0 h-3 w-px bg-slate-400" />
          </div>
          <div className="mt-1 flex justify-between text-[11px] text-slate-500"><span>0%</span><span>10%</span><span>20%</span><span>30%</span></div>
          <p className="mt-2 text-sm text-slate-600">{rentab.texto} Bajo 10% es poco; sobre 20% es bueno.</p>

          {d.costos?.provisoria && <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">Provisoria: falta anotar algún gasto real (abajo).</p>}
        </div>

        <Link href={resumen} className="grid grid-cols-3 gap-3">
          {[["Venta", venta.vendido, `Cobrado ${clp(venta.cobrado)}`], ["Gastos", venta.gastos, "Del día, reales"], ["Utilidad", venta.utilidad, "Después de IVA"]].map(([t, v, s]) =>
            <div key={t as string} className="min-w-0 rounded-2xl bg-white p-3 shadow-sm hover:bg-sky-50">
              <p className="text-sm font-semibold text-slate-600">{t}</p>
              <p className={`mt-1 break-words text-xl font-bold tabular-nums ${t === "Utilidad" && (v as number) < 0 ? "text-red-700" : ""}`}>{clp(v as number)}</p>
              <p className="text-xs text-slate-500">{s}</p>
            </div>)}
        </Link>
        {d.costos && <div className="rounded-3xl bg-white p-5 shadow-sm">
          <h3 className="font-semibold">Gasto real</h3>
          <p className="text-xs text-slate-500">Cuenta lo que ustedes anotaron. Lo que calcula Lentia sale al lado solo para comparar.</p>
          <ul className="mt-1 flex flex-col divide-y text-sm">{d.costos.filas.map(f => <CostoReal key={f.clave} f={f} />)}</ul>
          <Link href="/impuestos" className="mt-2 flex items-baseline justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600 hover:bg-sky-50">
            <span>El IVA no se anota por operativo: se anota por mes, cuando lo pagan.</span>
            <span className="shrink-0 font-semibold text-sky-800">IVA por mes →</span>
          </Link>
        </div>}

        <SueldosPorPagar d={d} />

        {d.sedesResultado.length > 1 && <div className="rounded-3xl bg-white p-5 shadow-sm">
          <h3 className="font-semibold">Rentabilidad por sede</h3>
          {(() => { const malas = d.sedesResultado.filter(x => x.utilidad < 0).length;
            return malas ? <p className="text-sm text-red-800">{malas} de {d.sedesResultado.length} sedes dejaron pérdida.</p> : null; })()}
          <ul className="mt-2 flex flex-col divide-y text-sm">
            {d.sedesResultado.map(x => { const r = rentabilidad(x.utilidad, x.vendido);
              return <li key={x.id}><Link href={`/operativos/${x.id}/cierre`} className="block py-2.5 hover:bg-sky-50">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate font-medium">{x.nombre}</span>
                  <span className="shrink-0 tabular-nums"><b className={r ? colorNivel[r.nivel] : "text-slate-500"}>{r ? pct(r.pct) : "sin ventas"}</b>
                    <span className={`ml-2 ${x.utilidad < 0 ? "text-red-700" : "text-slate-600"}`}>{signo(x.utilidad)}</span></span>
                </div>
                {r && <div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className={`h-1.5 rounded-full ${fondoNivel[r.nivel]}`} style={{ width: `${Math.max(2, Math.min(100, r.pct / 30 * 100))}%` }} /></div>}
                <p className="mt-1 text-xs text-slate-500">{x.pacientes} pacientes · {x.ventas} compraron{x.compran !== null ? ` (${x.compran}%)` : ""} · vendió {clp(x.vendido)}</p>
              </Link></li>; })}
          </ul>
          {d.compartidos > 0 && <p className="mt-1 text-xs text-slate-600">Gastos compartidos del chequeo, fuera de las sedes: −{clp(d.compartidos)}</p>}
        </div>}
      </> : <p className="rounded-2xl bg-white p-4 shadow-sm">No hay un chequeo con ventas para mostrar.</p>}
    </section>

    {/* 3. Lo que falta cuadrar */}
    <section id="por-cuadrar" aria-labelledby="falta" className="scroll-mt-20 rounded-3xl bg-white p-5 shadow-sm">
      <h2 id="falta" className="text-lg font-bold">Falta cuadrar{porCuadrar.length ? ` (${porCuadrar.length})` : ""}</h2>
      <p className="text-xs text-slate-500">La revisión automática lo arma cada vez que abres Caja. Toca una fila para ir donde se corrige. No cambia nada por sí sola.</p>
      {porCuadrar.length ? <>
        <ol className="mt-2 flex flex-col">{porCuadrar.slice(0, 6).map((p, i) => <Fila key={p.clave} p={p} n={i + 1} />)}</ol>
        {porCuadrar.length > 6 && <details className="mt-1">
          <summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-sky-800">Ver {porCuadrar.length - 6} más</summary>
          <ol className="flex flex-col">{porCuadrar.slice(6).map((p, i) => <Fila key={p.clave} p={p} n={i + 7} />)}</ol>
        </details>}
      </> : <p className="mt-3 rounded-2xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-900">Todo cuadra.</p>}
    </section>
  </div>;
}

// Sueldos por pagar con las reglas de Pablo, sumando desde el mes pasado.
// Primero Isadora, después se descuenta lo del mes (IVA real, gastos sin
// sede), 20% al ahorro y el resto mitad y mitad.
export function SueldosPorPagar({ d }: { d: Datos }) {
  const { chequeo, cuentas } = d;
  const p = d.sueldosPeriodo;
  const sueldosVista = p?.total ?? d.sueldos?.map(x => ({ ...x, destino: chequeo ? { id: chequeo.id, independiente: Boolean(chequeo.independiente) } : null })) ?? null;
  if (!sueldosVista) return null;
  const faltaSueldos = sueldosVista.filter(x => x.persona !== "ahorro").reduce((t, x) => t + Math.max(0, x.falta), 0);
  const ahorro = sueldosVista.find(x => x.persona === "ahorro")?.total ?? 0;
  const caja = cuentas?.total.real ?? null;
  const queda = p && caja !== null ? caja + p.porCobrar - faltaSueldos - p.ivaPorPagar - p.fidesPorPagar : null;
  return <div id="sueldos" className="scroll-mt-20 rounded-3xl bg-white p-5 shadow-sm">
          <h3 className="font-semibold">Sueldos por pagar{p && p.grupos.length > 1 ? ` · ${p.grupos.map(g => g.nombre).join(" + ")}` : ""}</h3>
          <p className="text-xs text-slate-500">Primero va Isadora. Después se descuentan el IVA del mes y los gastos sin sede, va el ahorro y el resto se reparte. Diego no va aquí: lo que se le paga es gasto de ayudante.</p>
          {p && p.utilidad !== null && <details className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-sm">
            <summary className="cursor-pointer font-medium">Cómo sale: para repartir {clp(p.utilidad)}</summary>
            <ul className="mt-1.5 flex flex-col gap-1 text-xs">
              {p.grupos.map(g => g.base && <li key={g.id} className="flex justify-between gap-3"><span>Utilidad de {g.nombre} (ya sin Isadora ni el IVA que estima Lentia)</span><b className="tabular-nums">{clp(g.base.utilidad)}</b></li>)}
              {p.descuentos.map(x => <li key={x.clave}><div className="flex justify-between gap-3"><span>{x.titulo}</span><b className="tabular-nums">{signo(-x.monto)}</b></div>
                {x.detalle && <p className="text-slate-500">{x.detalle.join(" · ")}</p>}</li>)}
              <li className="flex justify-between gap-3 border-t pt-1 font-semibold"><span>Para repartir</span><span className="tabular-nums">{clp(p.utilidad)}</span></li>
            </ul>
          </details>}
          {p?.avisos.map(a => <Link key={a.texto} href={a.href} className="mt-2 block rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">{a.texto} →</Link>)}
          <ul className="mt-1 flex flex-col divide-y text-sm">{sueldosVista.map(x => <li key={x.persona} className="py-2.5">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-medium">{x.nombre}</span>
              <span className="tabular-nums"><b>{clp(x.total)}</b></span>
            </div>
            <p className="text-xs text-slate-500">{x.regla}</p>
            <div className="mt-1.5 grid grid-cols-2 gap-2 text-xs">
              <span className="rounded-lg bg-slate-50 px-2 py-1">Pagado <b className="tabular-nums">{clp(x.retirado)}</b></span>
              <span className={`rounded-lg px-2 py-1 ${x.falta > 0 ? "bg-amber-50 text-amber-900" : x.falta < 0 ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-900"}`}>
                {x.falta > 0 ? <>Falta <b className="tabular-nums">{clp(x.falta)}</b></> : x.falta < 0 ? <>De más <b className="tabular-nums">{clp(-x.falta)}</b></> : "Al día"}</span>
            </div>
            {x.persona !== "ahorro" && x.destino && <details className="mt-1.5">
              <summary className="inline-block cursor-pointer rounded-full bg-sky-700 px-3 py-1 text-xs font-semibold text-white">Anotar pago</summary>
              <div className="mt-2"><CajaFormulario texto={`Anotar pago a ${x.nombre}`} guardar={anotarPagoSueldo}>
                <input type="hidden" name="id" value={crypto.randomUUID()} /><input type="hidden" name="persona" value={x.persona} />
                <input type="hidden" name={x.destino.independiente ? "operativo" : "chequeo"} value={x.destino.id} />
                <label className="text-sm">Monto<input name="monto" type="number" min="1" step="1" required inputMode="numeric" defaultValue={x.falta > 0 ? x.falta : undefined}
                  className="mt-1 w-full rounded-xl border px-3 py-2 text-lg tabular-nums" /></label>
                <label className="text-sm">Sale de<select name="caja" required defaultValue="digital" className="mt-1 w-full rounded-xl border px-3 py-2">
                  <option value="digital">Mercado Pago (transferencia)</option><option value="efectivo">Efectivo</option></select></label>
              </CajaFormulario></div>
            </details>}
            {x.persona === "isadora" && p && p.grupos.length > 1 && <p className="mt-1 text-xs text-slate-500">{p.grupos.map(g => {
              const y = g.sueldos.find(z => z.persona === x.persona); return y ? `${g.nombre}: ${clp(y.total)}` : null; }).filter(Boolean).join(" · ")}</p>}
          </li>)}</ul>
          {p && caja !== null && queda !== null ? <div className={`mt-2 rounded-xl px-3 py-2 text-sm ${queda >= ahorro ? "bg-emerald-50 text-emerald-950" : "bg-amber-50 text-amber-950"}`}>
            <p className="font-semibold">¿Alcanza?</p>
            <ul className="mt-1 flex flex-col gap-0.5 text-xs">
              <li className="flex justify-between gap-3"><span>Hay en caja (Mercado Pago + efectivo contado){cuentas?.total.estado === "por_verificar" ? ", por verificar" : ""}</span><b className="tabular-nums">{clp(caja)}</b></li>
              <li className="flex justify-between gap-3"><span>Por cobrar de estos operativos</span><b className="tabular-nums">+{clp(p.porCobrar)}</b></li>
              <li className="flex justify-between gap-3"><span>Sueldos que faltan pagar</span><b className="tabular-nums">−{clp(faltaSueldos)}</b></li>
              <li className="flex justify-between gap-3"><span>IVA por pagar</span><b className="tabular-nums">−{clp(p.ivaPorPagar)}</b></li>
              {p.fidesPorPagar > 0 && <li className="flex justify-between gap-3"><span>Fides por pagar (lo que estima Lentia)</span><b className="tabular-nums">−{clp(p.fidesPorPagar)}</b></li>}
              <li className="flex justify-between gap-3 border-t pt-1 font-semibold"><span>Queda</span><span className="tabular-nums">{clp(queda)}</span></li>
            </ul>
            <p className="mt-1 text-xs">{queda >= ahorro ? <>Alcanza para el ahorro de {clp(ahorro)}.</> : <>El ahorro debería ser {clp(ahorro)}: faltan {clp(ahorro - queda)}.</>} Cada pago anotado baja la caja de donde sale.</p>
          </div> : caja !== null && <p className="mt-2 rounded-xl bg-sky-50 px-3 py-2 text-sm text-sky-900">Hay en caja <b className="tabular-nums">{clp(caja)}</b>. Falta pagar <b className="tabular-nums">{clp(faltaSueldos)}</b> en sueldos.</p>}
        </div>;
}
