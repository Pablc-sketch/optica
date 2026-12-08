'use client';
import Link from 'next/link';
import { useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { GUIAS_REEMBOLSO, pendientesCompra, type CompraReembolso } from '@/lib/reembolso';
import { fechaDocumentos } from '@/lib/fecha-documentos';
import { guardarReembolso } from '@/lib/actions/seguros';
import { formatearRut } from '@/lib/rut';
import { clp } from '@/lib/clp';
import { diaEnChile, fechaLegible } from '@/lib/fechas';
import { respaldosPago } from '@/lib/respaldos-pago';
import CabeceraPagina from '@/components/cabecera-pagina';
import AdjuntarBoleta from '@/components/adjuntar-boleta';
import type { datosExpediente } from '@/lib/actions/expedientes';

export default function RevisionReembolso({ compra, expediente, children }: {
  compra: CompraReembolso;
  expediente: Awaited<ReturnType<typeof datosExpediente>>;
  children?: ReactNode;
}) {
  const [entidad, setEntidad] = useState(compra.reembolso_entidad ?? 'fonasa');
  const [fecha, setFecha] = useState(fechaDocumentos(compra.fecha,compra.pagos,compra.fecha_documentos));
  const [mensaje, setMensaje] = useState('');
  const [ocupado, iniciar] = useTransition();
  const router = useRouter();
  const pendientes = pendientesCompra(compra);
  const { filas, totales } = respaldosPago(compra.total, compra.pagos, compra.boleta_folio);
  const medios: Record<string, string> = {
    efectivo: 'Efectivo', transferencia: 'Transferencia', debito: 'Débito', credito: 'Crédito', otro: 'Otro',
  };
  const cambios = fecha !== fechaDocumentos(compra.fecha,compra.pagos,compra.fecha_documentos) || entidad !== (compra.reembolso_entidad ?? 'fonasa');
  function guardar(destino?: string) {
    iniciar(async () => {
      try {
        const r = await guardarReembolso(compra.id,fecha,entidad);
        if (!r.ok) { setMensaje(r.error ?? 'No se pudo guardar.'); return; }
        setMensaje('Guardado');
        if (destino) router.push(`/ventas/${compra.id}/${destino}`); else router.refresh();
      } catch { setMensaje('No se pudo guardar. Intenta de nuevo.'); }
    });
  }
  const boton = 'rounded-xl border bg-white px-4 py-3 text-sm font-semibold disabled:opacity-50';
  return <div className="mx-auto flex max-w-2xl flex-col gap-4">
    <CabeceraPagina seccion="Documentos de venta" titulo="Reembolso" acciones={
      <Link href={`/ventas/${compra.id}`} className={boton}>← Ver compra</Link>
    } />
    <form onSubmit={e => { e.preventDefault(); guardar(); }} className="space-y-4 rounded-2xl bg-white p-4 shadow-sm">
      <div>
        <p className="font-semibold">{compra.paciente?.nombre} · {clp(compra.total)}</p>
        <p className="text-sm text-tinta-suave">{formatearRut(compra.paciente?.rut)}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm font-semibold">Presentar en
          <select value={entidad} disabled={ocupado} onChange={e => { setEntidad(e.target.value as typeof entidad); setMensaje(''); }} className="rounded-lg border bg-white p-3 text-base">
            <option value="fonasa">Fonasa</option><option value="banmedica">Banmédica</option><option value="complementario">Seguro complementario</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">Fecha del certificado y comprobante
          <input type="date" value={fecha} required disabled={ocupado} onChange={e => { setFecha(e.target.value); setMensaje(''); }} className="rounded-lg border bg-white p-3 text-base" />
        </label>
      </div>
      <div className="flex items-center gap-3"><button disabled={ocupado || !fecha || compra.anulada} className={boton}>{ocupado ? 'Guardando…' : 'Guardar cambios'}</button>
        <span role="status" className="text-sm">{mensaje || (cambios ? 'Cambios sin guardar' : 'Datos guardados')}</span>
      </div>
    </form>
    <section className="min-w-0 space-y-3 rounded-2xl bg-white p-4 shadow-sm">
      <h2 className="font-semibold">Pagos y documentos</h2>
      {filas.length ? <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr>{['Fecha', 'Medio', 'Monto', 'Documento'].map(titulo =>
              <th key={titulo} scope="col" className="px-1 pb-2 font-semibold">{titulo}</th>
            )}</tr>
          </thead>
          <tbody>
            {filas.map(pago => <tr key={pago.id} className="border-t align-top">
              <td className="px-1 py-2">{fechaLegible(diaEnChile(pago.fecha))}</td>
              <td className="px-1 py-2 [overflow-wrap:anywhere]">{medios[pago.medio_pago] ?? pago.medio_pago}</td>
              <td className="whitespace-nowrap px-1 py-2">{clp(pago.monto)}</td>
              <td className="px-1 py-2 [overflow-wrap:anywhere]">{pago.documento.texto}</td>
            </tr>)}
          </tbody>
        </table>
      </div> : <p className="text-sm">Todavía no hay pagos registrados.</p>}
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <div><dt>Con voucher</dt><dd className="font-semibold">{clp(totales.voucher)}</dd></div>
        <div><dt>Con boleta</dt><dd className="font-semibold">{clp(totales.boleta)}</dd></div>
        <div><dt>Sin respaldo</dt><dd className="font-semibold">{clp(totales.sinRespaldo)}</dd></div>
        <div><dt>Saldo pendiente</dt><dd className="font-semibold">{clp(totales.saldoPendiente)}</dd></div>
      </dl>
      {!compra.anulada && totales.sinRespaldo > 0 && <div className="flex flex-wrap gap-3 text-sm font-semibold">
        {filas.some(p => p.documento.tipo === 'faltaVoucher' || p.documento.tipo === 'faltaBoleta') &&
          <Link href={`/ventas/${compra.id}/comprobante#pagos-y-documentos`} className="underline">Completar vouchers y boletas</Link>}
        {filas.some(p => p.documento.tipo === 'revisarMedio') &&
          <Link href={`/ventas/${compra.id}`} className="underline">Revisar medio de pago</Link>}
      </div>}
      {entidad === 'fonasa' && <p className="text-sm text-tinta-suave">Confirma con Fonasa qué fecha cuenta, el plazo y el monto aplicable.</p>}
    </section>
    <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
      <h2 className="font-semibold">Documentos</h2>
      <div className="flex flex-wrap gap-2">
        {expediente && !cambios && <Link href={`/ventas/${compra.id}/expediente`} className={boton}>Vista previa del expediente</Link>}
        {entidad === 'fonasa' && <button disabled={ocupado || !fecha || compra.anulada} onClick={() => guardar('certificado-fonasa')} className={boton}>Ver certificado</button>}
        <button disabled={ocupado || !fecha || compra.anulada} onClick={() => guardar('comprobante')} className={boton}>Ver comprobante</button>
      </div>
    </section>
    {expediente && <AdjuntarBoleta ventaId={compra.id} datos={expediente} deshabilitado={ocupado || cambios}>
      {children}
    </AdjuntarBoleta>}
    {!compra.anulada && !expediente && <p className="text-sm">Asocia un paciente a la compra para guardar el expediente.</p>}
    {pendientes.length > 0 && <details className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
      <summary className="cursor-pointer font-semibold">Revisar datos ({pendientes.length})</summary>
      <ul className="mt-2 list-inside list-disc space-y-1">{pendientes.map(p => <li key={p}>{p}</li>)}</ul>
      <Link href={`/ventas/${compra.id}`} className="mt-2 inline-block underline">Editar compra y abonos</Link>
    </details>}
    <a href={GUIAS_REEMBOLSO[entidad].url} target="_blank" rel="noopener noreferrer" className="text-sm text-tinta-suave underline">Requisitos de {GUIAS_REEMBOLSO[entidad].nombre} ↗</a>
  </div>;
}
