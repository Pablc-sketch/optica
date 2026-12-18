import Link from "next/link";
import { randomUUID } from "node:crypto";
import { clp } from "@/lib/clp";
import { inicioDelDia } from "@/lib/fechas";
import { cargarCuentas } from "@/lib/datos-caja-simple";
import { cierreMensual } from "@/lib/cierre-mensual";
import { disponibilidad } from "@/lib/balance-mensual";
import { provisionMensual, pagoMensual } from "@/lib/actions/cierre-mensual";
import CajaFormulario from "./caja-formulario";

const dinero = (v: number | null) => v == null ? "Sin confirmar" : clp(v);
const hora = (s?:string | null) => s ? new Date(s).toLocaleString("es-CL",{ timeZone:"America/Santiago",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit" }) : "Sin lectura";
const nombre = (mes:string) => new Date(mes+"-15T12:00Z").toLocaleDateString("es-CL",{month:"long",year:"numeric",timeZone:"UTC"});
const pct = (u:number,v:number) => v ? (100*u/v).toLocaleString("es-CL",{maximumFractionDigits:1})+" %" : "—";
const tarjeta = "space-y-3 rounded-2xl bg-white p-4 shadow-sm sm:p-5";
const campo = "w-full rounded-xl border bg-white p-2";
function Linea({texto,valor}:{texto:string;valor:number|null}) {
  return <div className="flex justify-between gap-3 py-1 text-sm"><span>{texto}</span><b className="shrink-0 tabular-nums">{dinero(valor)}</b></div>;
}
type DB = Parameters<typeof cargarCuentas>[0];
export async function PanelMensual({db,tenant,hoy,mes,vista}:{db:DB;tenant:string;hoy:string;mes:string;vista:string}) {
  const actual = hoy.slice(0,7);
  const [a,b] = actual.split("-").map(Number);
  const anterior = new Date(Date.UTC(a,b-2,1)).toISOString().slice(0,7);
  const meses = [...new Set([actual,anterior,mes])];
  const version = await db.rpc("version_caja_reparto");
  const [cuentas, cierres, mp, negativos, inicial, sueltas] = await Promise.all([
    cargarCuentas(db,tenant,hoy), Promise.all(meses.map(m => cierreMensual(db,tenant,hoy,m))),
    db.from("mercadopago_conciliacion").select("monto,conciliacion").eq("tenant_id",tenant).eq("estado","approved")
      .gte("fecha",inicioDelDia(anterior+"-01")).neq("conciliacion","confirmado").limit(1000),
    db.from("inventario").select("stock_actual").eq("tenant_id",tenant).lt("stock_actual",0).limit(1000),
    db.from("caja_conteos").select("esperado,contado,created_at").eq("tenant_id",tenant).lt("created_at",inicioDelDia(anterior+"-01"))
      .order("created_at",{ascending:false}).limit(1),
    db.from("ordenes_trabajo").select("folio,costo_laboratorio,costo_laboratorio_2,par_cancelado").eq("tenant_id",tenant)
      .is("operativo_id",null).neq("estado","cancelado").gte("fecha_ingreso",inicioDelDia(anterior+"-01")).limit(1000),
  ]);
  const final = await db.rpc("version_caja_reparto");
  const estable = !version.error && !final.error && version.data != null && version.data === final.data;
  const m = cierres.find(x => x.mes === mes)!;
  const recientes = cierres.slice(0,2);
  const total = (f:(c:typeof m)=>number) => recientes.reduce((s,c) => s+f(c),0);
  const metas = total(c => c.liquidacion.ahorro.falta);
  const obligaciones = total(c => c.obligaciones);
  const porRevisar = (mp.data ?? []).filter(p => ["sin_abono","confirmar_paciente","venta_anulada"].includes(p.conciliacion));
  const fuera = (sueltas.data ?? []).reduce((s,x) => s + (x.par_cancelado === 1 ? 0 : Number(x.costo_laboratorio)) + (x.par_cancelado === 2 ? 0 : Number(x.costo_laboratorio_2)),0);
  const valida = estable && cuentas?.total.estado === "cuadra" && !recientes.some(c => c.incompleto || c.exceso || c.revisar)
    && !mp.error && !porRevisar.length && !sueltas.error && !fuera && !negativos.error && !negativos.data?.length;
  const caja = disponibilidad(cuentas?.total.real ?? null, obligaciones, metas, total(c => c.socios), valida);
  const corte = cuentas?.reporteMP.saldo;
  const ef = cuentas?.efectivo;
  const base = inicial.data?.[0];
  const l = m.liquidacion;
  return <div className="space-y-4">
    {vista === "inicio" && <>
      <section className="rounded-2xl bg-slate-900 p-5 text-white">
        <div className="flex flex-wrap justify-between gap-3"><div><p className="text-sm text-slate-300">Retiro adicional sugerido · socios</p>
          <p className="text-3xl font-bold tabular-nums">{clp(caja.retirar)}</p></div>
          <div><p className="text-sm text-slate-300">Falta para obligaciones y reservas</p><p className="text-xl font-bold">{dinero(caja.brecha)}</p></div>
        </div>
        <p className="mt-3 text-sm text-slate-200">{valida ? "Límite según los compromisos registrados." : "Hay partidas sin conciliar. Verifica la cuenta, el efectivo y las reservas antes de retirar."} Los cobros pendientes no financian retiros.</p>
      </section>
      <div className="grid gap-4 md:grid-cols-2">
        <section className={tarjeta}><h2 className="text-lg font-bold">Dinero disponible</h2>
          <Linea texto="Mercado Pago" valor={cuentas?.mp.real ?? null}/>
          <p className="text-xs text-slate-600">{corte?.estado === "reporte" ? "Último reporte "+clp(corte.disponible)+" · "+hora(corte.hasta) : hora(cuentas?.mp.lecturaEn)} · {cuentas?.mp.motivo}</p>
          <Linea texto="Cuenta según libro" valor={cuentas?.mp.lentia ?? null}/>
          <Linea texto="Efectivo desde el conteo" valor={ef?.real ?? null}/>
          <p className="text-xs text-slate-600">{hora(ef?.lecturaEn)} · {ef?.motivo}</p>
          <Linea texto="Efectivo según libro" valor={ef?.lentia ?? null}/>
          <Linea texto="Diferencia de efectivo" valor={ef?.diferencia ?? null}/>
          {base && ef?.diferencia != null && <details className="text-sm"><summary className="cursor-pointer">Comparar con el conteo del {hora(base.created_at)}</summary>
            <Linea texto="Diferencia anterior" valor={base.contado-base.esperado}/>
            <Linea texto="Cambio desde ese conteo" valor={ef.diferencia-(base.contado-base.esperado)}/></details>}
          <Linea texto="Total de ambas cajas" valor={cuentas?.total.real ?? null}/>
          <div className="flex flex-wrap gap-3 text-sm font-semibold text-sky-800"><Link href="/caja?ver=cuadrar">Contar y cuadrar →</Link>
            <Link href="/caja/mercadopago">Revisar cobros MP ({mp.error ? "?" : porRevisar.length}) →</Link></div>
          <p className="text-xs text-slate-500">Archivo de cobros al {hora(cuentas?.ultimaSync)}. Los vouchers no se suman otra vez.</p>
        </section>
        <section className={tarjeta}><h2 className="text-lg font-bold">Compromisos recientes</h2>
          <p className="text-xs text-slate-600">{nombre(anterior)} y {nombre(actual)} · sin arrastrar sueldos entre meses</p>
          <Linea texto="Impuestos y contador pendientes" valor={total(c => c.faltaImpuesto+c.liquidacion.contadorPendiente)}/>
          <Linea texto="Comisiones por pagar" valor={total(c=>c.comisionPendiente)}/>
          <Linea texto="Fides pendiente o estimado" valor={total(c=>c.faltaFides)}/>
          <Linea texto="Fides por verificar, reservado" valor={total(c=>c.revisar)}/>
          <Linea texto="Reposición de marcos" valor={total(c=>c.marcos)}/>
          <Linea texto="Terreno, reintegros y abonos en exceso" valor={total(c=>c.otros+c.exceso)}/>
          <div className="border-t pt-2"><Linea texto="Total reservado antes de socios" valor={obligaciones}/></div>
          <Linea texto="Ahorro cubierto según saldos" valor={caja.cubierto}/>
          {recientes.some(c=>c.incompleto) && <p className="text-xs text-amber-800">Previsiones incompletas. Los totales son parciales.</p>}
          {fuera > 0 && <p className="text-xs text-amber-800">Fuera del total hay {clp(fuera)} en OT sin sede. Revisa si ya se facturaron. Folios {sueltas.data?.map(x=>x.folio).join(", ")}.</p>}
          <Link href="/cobros" className="block rounded-xl bg-teal-50 p-3 font-bold text-teal-900">Por cobrar {clp(total(c=>c.cobrar))} →</Link>
        </section>
      </div>
    </>}
    <section className={tarjeta}>
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-bold capitalize">{nombre(mes)}</h2>
        <form className="flex items-center gap-2"><input type="hidden" name="ver" value={vista}/><input type="month" aria-label="Mes de trabajo" name="mes" defaultValue={mes} max={actual} required className={campo}/>
          <button className="rounded-xl bg-slate-900 px-4 py-2 text-white">Ver</button></form></div>
      <div className="flex flex-wrap gap-2">{[anterior,actual].map(x=><Link key={x} href={"/caja?ver="+vista+"&mes="+x} className={"rounded-full px-3 py-1 text-sm capitalize "+(x===mes?"bg-teal-800 text-white":"bg-slate-100")}>{nombre(x)}</Link>)}</div>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">{[
        ["Vendido",clp(m.vendido)],["Cobrado",clp(m.cobrado)],["Por cobrar",clp(m.cobrar)],["Margen "+pct(l.utilidad,m.vendido),clp(l.utilidad)]
      ].map(([k,v])=><div key={k} className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-600">{k}</p><b className="text-lg tabular-nums">{v}</b></div>)}</div>
      {m.exceso>0 && <p className="text-sm text-amber-800">Abonos en exceso por {clp(m.exceso)}. Se mantienen aparte de la deuda de otros clientes.</p>}
      {m.incompleto && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{m.conflicto ? "Revisa porcentajes distintos, fechas entre meses o retiros sin asignar. Reparto suspendido." : "Resultado parcial antes de las previsiones que faltan. Completa el mes antes de repartir."}</p>}
      <details open={vista==="mes"}><summary className="cursor-pointer font-semibold">Resultado y rentabilidad por operativo</summary>
        <p className="my-2 text-xs text-slate-600">Por mes de inicio del chequeo. Los costos comunes e impuestos se distribuyen en proporción a las ventas. La comisión sigue la asistencia registrada en cada sede.</p>
        {m.sedes.filter(s=>s.vendido || s.resultado).map(s=><div key={s.id} className="border-t py-3 text-sm">
          <div className="flex justify-between gap-3"><Link href={"/operativos/"+s.id} className="font-semibold text-sky-800">{s.nombre} →</Link>
            <b className="shrink-0">{clp(s.resultado)} · {pct(s.resultado,s.vendido)}</b></div>
          <p className="mt-1 text-xs text-slate-600">Venta {clp(s.vendido)} · Comisión {clp(s.comision)} · Tarjetas {clp(s.tarjeta)} · Marcos {clp(s.marcos)}</p>
          {s.cobrar>0 && <Link className="font-semibold text-teal-800" href={"/cobros?ver=deben&op="+s.id}>Cobrar {clp(s.cobrar)} →</Link>}
        </div>)}
        <Linea texto="Gastos generales del mes" valor={m.generales}/>
        <Linea texto="Comisiones de venta" valor={m.comision}/>
      </details>
      <details open={m.incompleto && !m.conflicto}><summary className="cursor-pointer font-semibold">Impuestos y contador</summary>
        <Linea texto={m.declarado?"F29 declarado":"Previsión tributaria"} valor={m.impuesto}/>
        <Linea texto="Contador presupuestado" valor={m.contador}/>
        <Linea texto="Contador en gastos generales" valor={m.contadorPagado}/>
        <p className="my-2 text-xs text-slate-600">Presupuesta el total del mes. El F29 declarado reemplaza la previsión. Para reconocer el pago del contador, registra el gasto general del período con la palabra «contador».</p>
        <CajaFormulario guardar={provisionMensual} texto="Guardar previsiones">
          <input type="hidden" name="mes" value={mes}/>
          <div className="grid grid-cols-2 gap-2 text-sm"><label>Impuesto<input className={campo} name="impuesto" type="number" min="0" required readOnly={m.declarado} defaultValue={m.impuesto ?? ""}/></label>
            <label>Contador<input className={campo} name="contador" type="number" min="0" required defaultValue={m.contador ?? ""}/></label></div>
        </CajaFormulario><Link href="/impuestos" className="text-sm font-semibold text-sky-800">Ver F29 y pagos →</Link>
      </details>
    </section>
    <section className={tarjeta} id="sueldos"><h2 className="text-lg font-bold">Sueldos de {nombre(mes)}</h2>
      <p className="text-sm text-slate-600">Proyección al cobrar todo. El retiro registrado en otro mes se descuenta del período trabajado. Los apoyos por jornada van en gastos.</p>
      {!m.conflicto && <>{l.personas.map(p=><div key={p.persona} className="border-t pt-3">
        <div className="flex justify-between gap-3 font-bold"><span>{m.nombres[p.persona]} · {p.persona==="isadora"?"comisión":p.persona==="pablo"?"tecnólogo":"ventas"}</span>
          <span>{clp(p.total)}</span></div>
        <Linea texto="Ya retirado" valor={p.retirado}/>
        <p className={"rounded-lg p-2 text-sm "+(p.exceso?"bg-red-50 text-red-900":"bg-slate-50")}>{p.exceso?"Retiro sobre la proyección "+clp(p.exceso):"Saldo proyectado "+clp(p.falta)}</p>
        {estable && p.falta>0 && (!m.incompleto || p.persona==="isadora") && <details className="mt-2 text-sm"><summary className="cursor-pointer font-semibold text-sky-800">Registrar un pago ya realizado</summary>
          <CajaFormulario guardar={pagoMensual} texto="Registrar en el libro">
            <input type="hidden" name="mes" value={mes}/><input type="hidden" name="persona" value={p.persona}/>
            <input type="hidden" name="id" value={randomUUID()}/><input type="hidden" name="version" value={String(version.data)}/>
            <label>Origen del sueldo<select className={campo} name="origen" required>{m.grupos.filter(g=>g.n.vendido).map(g=><option value={g.chequeo.id} key={g.chequeo.id}>{g.chequeo.nombre}</option>)}</select></label>
            <label>Monto entregado<input name="monto" className={campo} type="number" min="1" max={p.falta} required /></label>
            <label>Medio<select name="caja" className={campo} required defaultValue=""><option value="" disabled>Seleccionar</option><option value="digital">Mercado Pago</option><option value="efectivo">Efectivo</option></select></label>
            <label><input name="confirma" type="checkbox" value="si" required/> Ya entregué el dinero y revisé que no figura en el historial.</label>
          </CajaFormulario></details>}
      </div>)}
      <div className="rounded-xl bg-teal-50 p-3 text-teal-950">
        <Linea texto={"Meta de ahorro · "+m.ahorroPct+" %"} valor={l.ahorro.total}/>
        <Linea texto="Apartado registrado" valor={l.ahorro.retirado}/>
        <p className="text-xs">La meta se calcula sobre la utilidad positiva. El saldo se divide en {100-m.parteMadrePct} % y {m.parteMadrePct} %. Verifica la caja antes de transferir.</p>
      </div></>}
      <Link href="/caja?ver=movimientos" className="text-sm font-semibold text-sky-800">Revisar movimientos →</Link>
    </section>
    <section className={tarjeta}><h2 className="text-lg font-bold">Fides y marcos · {nombre(mes)}</h2>
      <Linea texto="Cristales pendientes o estimados" valor={m.faltaFides}/>
      <Linea texto="Diferencia con OT por verificar" valor={m.revisar}/>
      <p className="text-xs text-slate-600">Se usa la factura registrada, en su defecto el pago, y si no existe ninguno, el costo de las OT. Un abono menor queda en revisión hasta confirmar la factura.</p>
      {m.sedes.filter(s=>s.cristales.length||s.fides.pagado).map(s=><details key={s.id} className="border-t pt-2 text-sm" open={s.fides.saldo>0}>
        <summary className="cursor-pointer font-semibold">{s.nombre} · {s.fides.saldo ? "Pendiente "+clp(s.fides.saldo) : "Pago "+clp(s.fides.pagado)}</summary>
        <p className="py-2 text-xs">{s.fides.origen} · Costo {clp(s.fides.costo)} · Pagado {clp(s.fides.pagado)} · Revisar {clp(s.fides.revisar+s.fides.exceso)}</p>
        {s.cristales.map((c,i)=><Linea key={i} texto={["OT "+c.folio,c.tipo,c.tratamiento].filter(Boolean).join(" · ")} valor={c.costo}/>)}
        <Link className="font-semibold text-sky-800" href={"/operativos/"+s.id+"/cierre#costos"}>Revisar factura y pagos →</Link>
      </details>)}
      <div className="border-t pt-2"><Linea texto="Costo de marcos vendidos" valor={m.sedes.reduce((s,x)=>s+x.marcos,0)}/>
        <Linea texto="Reserva adicional según compras vinculadas" valor={m.marcos}/>
        <p className="text-xs text-slate-600">Las compras reducen la caja. Solo el costo de lo vendido reduce el margen. La cobertura en pesos no acredita que se haya repuesto cada modelo.</p>
        <Link href="/inventario" className="text-sm font-semibold text-sky-800">{negativos.error?"Revisar stock":negativos.data?.length+" referencias con stock negativo"} →</Link></div>
    </section>
  </div>;
}
