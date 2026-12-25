import Link from 'next/link';
import {leerEstadoCuenta,type EstadoCuenta} from '@/lib/cuenta-mercadopago';
import { clp } from '@/lib/clp';
import { saldoMercadoPagoParaCuadre } from '@/lib/caja-verificada';
export default async function CuentaBancaria({ tenantId, obligaciones, registrado, cuenta, enlaceExterno = true }: { tenantId: string; obligaciones?: number; registrado?: { saldo: number; maquina: number; transferencias: number; salidas: number; comisiones: number }; cuenta?:EstadoCuenta; enlaceExterno?: boolean }) {
  const estado=cuenta??await leerEstadoCuenta(tenantId);
  const saldo=estado.saldo;
  const saldoDeComparacion = saldoMercadoPagoParaCuadre(saldo, saldo.estado === 'reporte' ? saldo.disponible : null);
  const limitado=estado.reporteError?.includes('_HTTP_429');
  return <section className="rounded-2xl bg-tinta p-5 text-white shadow-sm">
    <h2 className="font-bold">Disponible en Mercado Pago</h2>
    {saldo.estado !== 'disponible' && <p className="mt-2 font-semibold">Saldo en vivo por verificar</p>}
    {saldo.estado === 'disponible'||saldo.estado==='reporte' ? <><p className={`mt-2 font-bold tabular-nums ${saldo.estado==='disponible'?'text-4xl text-emerald-300':'text-xl text-white/85'}`}>{clp(saldo.disponible)}</p>
      <p className="mt-1 text-xs text-white/75">{saldo.estado==='reporte'?`Saldo al corte ${new Date(saldo.hasta).toLocaleString('es-CL',{timeZone:'America/Santiago',dateStyle:'short',timeStyle:'short'})} · reporte oficial · leído`:'Disponible · consultado'} {new Date(saldo.consultadoEn).toLocaleString('es-CL',{timeZone:'America/Santiago',dateStyle:'short',timeStyle:'short'})}</p>
      {saldo.estado==='reporte'&&<p className="mt-3 text-sm text-white/80">{saldo.reportesPausados?'Reportes pausados para evitar correos repetidos. Se conserva el último saldo verificado.':saldo.vigente?'Actualización automática mediante reportes; los movimientos posteriores al corte pueden cambiar el saldo.':'Este saldo es anterior. Se está solicitando un reporte nuevo.'}</p>}

      {obligaciones !== undefined && <p className="mt-3 border-t border-white/20 pt-3 text-sm">Saldo bancario menos todos los pendientes y ahorro: <b>{clp(saldo.disponible-obligaciones)}</b></p>}</>
      : <><p className="mt-2 font-semibold">Saldo bancario no disponible</p><p className="mt-1 text-sm text-white/80">{saldo.estado === 'no_configurado' ? 'Conecta la cuenta en Configuración → Integraciones.' : saldo.estado === 'no_habilitado' ? 'La consulta directa no está disponible. Se solicita el saldo mediante reportes oficiales.' : 'No se pudo verificar el saldo de la cuenta.'}</p></>}
    {estado.reporteEstado&&saldo.estado!=='disponible'&&estado.reporteError!=='AVISO_REPORTE_NO_DESACTIVADO'&&<p role="status" className="mt-3 text-sm text-white/80">{estado.reporteEstado==='preparando'?'Mercado Pago está preparando el saldo actualizado. Se importa automáticamente cuando esté listo.':estado.reporteEstado==='sin_permiso'?'Mercado Pago requiere habilitar el acceso a reportes para esta credencial.':estado.reporteEstado==='error'&&limitado?'Mercado Pago limitó la consulta de reportes. Volveremos a intentar más tarde.':estado.reporteEstado==='error'?`No se pudo actualizar el reporte de saldo (${estado.reporteError??'reintento pendiente'}).`:''}</p>}
    {registrado && <details className="mt-4 rounded-xl border border-white/20 p-3" ><summary className="cursor-pointer font-semibold">Libro de Lentia y diferencias</summary>
      {saldoDeComparacion !== null && <div className="mt-4 rounded-xl border border-white/25 p-3">
        <p className="text-sm font-semibold">Comparar con Lentia</p>
        <dl className="mt-2 grid gap-2 text-sm">
          <div className="flex justify-between gap-2"><dt>{saldo.estado === 'disponible' ? 'Total de Mercado Pago · incluye fondos por liberar' : 'Disponible de Mercado Pago al corte'}</dt><dd className="tabular-nums">{clp(saldoDeComparacion)}</dd></div>
          <div className="flex justify-between gap-2"><dt>Libro digital de toda la óptica</dt><dd className="tabular-nums">{clp(registrado.saldo)}</dd></div>
          <div className="flex justify-between gap-2 font-bold"><dt>Diferencia por revisar</dt><dd className="tabular-nums">{clp(saldoDeComparacion - registrado.saldo)}</dd></div>
        </dl>
        <p className="mt-2 text-xs text-white/75">
          El libro usa comisiones estimadas y puede incluir transferencias recibidas en otra cuenta.
          {saldo.estado === 'reporte' && ' El reporte muestra el saldo disponible a la hora indicada y puede dejar fuera fondos por liberar.'}
          {' '}Esta comparación no confirma por sí sola todos los movimientos.
        </p>
        <Link href="/caja?ver=movimientos" className="mt-3 inline-block text-sm font-semibold underline">Revisar movimientos →</Link>
      </div>}
      {saldo.estado!=='disponible'&&saldo.estado!=='reporte'&&<p className="mt-3 text-sm">Saldo del libro: {clp(registrado.saldo)}</p>}
      <dl className="mt-3 grid gap-2 text-sm"><div className="flex justify-between gap-2 text-emerald-300"><dt>Ingresos máquina (débito y crédito)</dt><dd>+{clp(registrado.maquina)}</dd></div><div className="flex justify-between gap-2 text-emerald-300"><dt>Transferencias recibidas</dt><dd>+{clp(registrado.transferencias)}</dd></div><div className="flex justify-between gap-2 text-red-300"><dt>Salidas netas registradas</dt><dd>{clp(registrado.salidas)}</dd></div><div className="flex justify-between gap-2 text-red-300"><dt>Comisiones estimadas</dt><dd>{clp(registrado.comisiones)}</dd></div></dl>
      <p className="mt-3 text-xs text-white/75">Incluye cobros registrados en Lentia. La máquina puede liquidar después; transferencias o gastos sin registrar pueden producir diferencias.</p>
    </details>}
    {estado.point&&<p className="mt-3 text-sm text-white/80">{estado.point==='integrado'?'Máquina Point lista para cobros desde Lentia.':estado.point==='requiere_pdv'?'Máquina detectada: falta activar el modo integrado PDV.':estado.point==='sin_terminal'?'Esta cuenta no presenta una máquina Point compatible con la integración.':'Mercado Pago no habilitó la consulta de máquinas Point para esta conexión.'}</p>}
    <p className="mt-3 text-sm text-white/80">{estado.ultimaCorrecta?`Última sincronización de cobros: ${new Date(estado.ultimaCorrecta).toLocaleString('es-CL',{timeZone:'America/Santiago'})}`:'Sin una sincronización de cobros completa.'}</p>
    {estado.estado==='error'&&<p role="status" className="mt-2 rounded-xl bg-white/10 p-3 text-sm">No se ha podido actualizar el archivo de cobros.{estado.errorCodigo?` Diagnóstico: ${estado.errorCodigo}.`:''} Los datos anteriores no son una confirmación actual.</p>}
    <div className="mt-4 flex flex-wrap gap-3 text-sm font-semibold">
      <Link href="/caja/mercadopago" className="rounded-xl border border-white/40 px-3 py-2">Cobros y vouchers →</Link>
      {enlaceExterno && saldo.estado !== 'disponible' && saldo.estado !== 'no_configurado' && <a href="https://www.mercadopago.cl/home" target="_blank" rel="noopener noreferrer" className="rounded-xl border border-white/40 px-3 py-2">Ver saldo en Mercado Pago ↗</a>}
    </div>
  </section>;
}
