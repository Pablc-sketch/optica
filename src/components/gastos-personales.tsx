import {randomUUID} from 'node:crypto';
import {clp} from '@/lib/clp';
import {fechaLegible} from '@/lib/fechas';
import {anularRegistroReintegro,confirmarImportePersonal,guardarNotaGasto} from '@/lib/actions/caja';
import CajaFormulario from '@/components/caja-formulario';
import BotonEnviar from '@/components/boton-enviar';

export type RegistroReintegro = {
  id: string; fecha: string; monto: number; caja: string; anulado_en: string | null; motivo_anulacion: string | null;
};
export type GastoPersonal={id:string;fecha:string;descripcion:string;monto:number;nota?:string|null;monto_estimado?:boolean;pendiente:number;reintegros?: RegistroReintegro[]};
const campo='mt-1 w-full rounded-xl border bg-white px-3 py-3 text-base';
export default function GastosPersonales({gastos,hoy,cajaChequeoId}:{gastos:GastoPersonal[];hoy:string;cajaChequeoId?:string}){
 if(!gastos.length)return null;
 const pendiente=gastos.reduce((s,g)=>s+g.pendiente,0);
 return <section aria-label="Dinero personal por devolver" className="overflow-hidden rounded-2xl border-2 border-red-200 bg-white">
  <header className="border-b border-red-200 bg-red-50 p-5 sm:p-6">
   <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-bold text-tinta sm:text-2xl">Dinero personal por devolver</h2><span className="rounded-full border border-red-300 bg-white px-3 py-1 text-sm font-semibold text-red-900">Prioridad de pago</span></div>
   <p className="mt-4 text-sm font-semibold text-red-900">Pendiente de devolución</p><p className="mt-1 text-4xl font-bold tracking-tight text-red-900 tabular-nums sm:text-5xl">{clp(-pendiente)}</p>
   <p className="mt-3 text-base leading-relaxed text-tinta">La óptica debe devolver este dinero antes de repartir sueldos y ahorro.</p>
  </header>
  <ul className="divide-y divide-tinta/15">{gastos.map(g=><li key={g.id} className="p-5 sm:p-6">
   <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-lg font-bold text-tinta">{g.descripcion}</h3><p className="mt-1 text-sm text-tinta-suave">{fechaLegible(g.fecha)} · Pagado de bolsillo</p></div><strong className="text-2xl font-bold text-red-900 tabular-nums">{clp(-g.pendiente)}</strong></div>
   {g.nota&&<div className="mt-4 rounded-xl border border-tinta/15 bg-crema p-4"><p className="text-sm font-bold text-tinta">Nota de la compra</p><p className="mt-1 whitespace-pre-wrap break-words text-base leading-relaxed text-tinta">{g.nota}</p></div>}
   <dl className="mt-4 grid grid-cols-2 gap-4 text-sm"><div><dt className="text-tinta-suave">Pagado personalmente</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{clp(g.monto)}</dd></div><div><dt className="text-tinta-suave">Ya devuelto</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{clp(g.monto-g.pendiente)}</dd></div></dl>
   {!!g.reintegros?.length && <details className="mt-4 rounded-xl border border-tinta/20 p-3">
    <summary className="cursor-pointer font-semibold">Historial de reintegros</summary>
    <ul className="mt-2 divide-y divide-tinta/15">
     {g.reintegros.map(r => <li key={r.id} className="space-y-2 py-3 text-sm">
      <p><b>{clp(r.monto)}</b> · {fechaLegible(r.fecha)} · {r.caja === 'digital' ? 'Cuenta' : 'Efectivo'}</p>
      {r.anulado_en ? <p className="text-tinta-suave">Registro anulado · {r.motivo_anulacion}</p> : <details>
       <summary className="cursor-pointer font-medium underline">Corregir pago registrado por error</summary>
       <div className="mt-2">
        <CajaFormulario guardar={anularRegistroReintegro} texto="Anular registro de pago">
         <input type="hidden" name="movimiento_id" value={r.id}/>
         <p className="text-tinta-suave">Si el dinero todavía no salió, esta corrección vuelve a dejar el monto pendiente y lo repone en el saldo registrado.</p>
         <label className="block">Motivo<input name="motivo" minLength={3} maxLength={250} required className={campo}/></label>
        </CajaFormulario>
       </div>
      </details>}
     </li>)}
    </ul>
   </details>}
   <div className="mt-4 flex flex-col gap-3">
    <details className="rounded-xl border border-tinta/20 p-3"><summary className="min-h-7 cursor-pointer text-base font-semibold">Editar nota</summary><form action={guardarNotaGasto} className="mt-3 space-y-3"><input type="hidden" name="gasto_id" value={g.id}/><label className="block text-sm font-semibold">Qué se compró y para qué<textarea name="nota" rows={4} maxLength={1000} defaultValue={g.nota??''} className={campo}/></label><BotonEnviar className="min-h-11 rounded-xl bg-tinta px-4 py-3 font-semibold text-white">Guardar nota</BotonEnviar></form></details>
    {g.pendiente > 0 && (g.monto_estimado?<details className="rounded-xl border border-amber-300 bg-amber-50 p-3"><summary className="cursor-pointer font-semibold text-amber-950">Importe aproximado: confirmar antes de devolver</summary><form action={confirmarImportePersonal} className="mt-3 space-y-3"><input type="hidden" name="gasto_id" value={g.id}/><input type="hidden" name="volver_gastos" value="1"/><label className="block text-sm">Total exacto del comprobante<input type="number" name="monto" min={1} step={1} defaultValue={g.monto} required className={campo}/></label><BotonEnviar className="min-h-11 rounded-xl bg-tinta px-4 py-3 font-semibold text-white">Confirmar importe</BotonEnviar></form></details>:<details className="rounded-xl border border-tinta/20 p-3"><summary className="min-h-7 cursor-pointer text-base font-semibold">Registrar una devolución</summary><p className="my-3 text-sm leading-relaxed text-tinta-suave">Registra el reintegro después de entregar el dinero. Se actualizan la deuda y el saldo de la caja de origen.</p><CajaFormulario texto="Guardar devolución realizada"><input type="hidden" name="id" value={randomUUID()}/><input type="hidden" name="tipo" value="devolucion"/>{cajaChequeoId ? <input type="hidden" name="volver_chequeo" value={cajaChequeoId}/> : <input type="hidden" name="volver_gastos" value="1"/>}<input type="hidden" name="gasto_id" value={g.id}/><input type="hidden" name="descripcion" value={`Devolución personal: ${g.descripcion}`.slice(0,250)}/><label className="block text-sm">Monto devuelto<input type="number" name="monto" min={1} max={g.pendiente} step={1} required className={campo}/></label><label className="block text-sm">Fecha<input type="date" name="fecha" defaultValue={hoy} min={g.fecha} max={hoy} required className={campo}/></label><label className="block text-sm">Salió desde<select name="caja" className={campo}><option value="digital">Cuenta Mercado Pago</option><option value="efectivo">Efectivo</option></select></label></CajaFormulario></details>)}
   </div>
  </li>)}</ul>
 </section>;
}
