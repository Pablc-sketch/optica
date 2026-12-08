"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import CabeceraPagina from "@/components/cabecera-pagina";
import AdjuntarBoleta from "@/components/adjuntar-boleta";
import type { datosExpediente } from "@/lib/actions/expedientes";
import { guardarReembolso } from "@/lib/actions/seguros";
import { clp } from "@/lib/clp";
import { fechaDocumentos } from "@/lib/fecha-documentos";
import { diaEnChile, fechaLegible } from "@/lib/fechas";
import type { CompraReembolso } from "@/lib/reembolso";
import type { revisarReembolso } from "@/lib/reembolso-listo";

const tarjeta = "space-y-3 rounded-xl border bg-white p-4";
const boton = "rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50";

export default function RevisionReembolso({ compra, expediente, revision, children }: {
  compra: CompraReembolso;
  expediente: NonNullable<Awaited<ReturnType<typeof datosExpediente>>>["expediente"];
  revision: ReturnType<typeof revisarReembolso>;
  children?: ReactNode;
}) {
  const fechaGuardada = fechaDocumentos(compra.fecha, compra.pagos, compra.fecha_documentos);
  const entidadGuardada = compra.reembolso_entidad ?? "fonasa";
  const [fecha, setFecha] = useState(fechaGuardada);
  const [entidad, setEntidad] = useState(entidadGuardada);
  const [mensaje, setMensaje] = useState("");
  const [ocupado, iniciar] = useTransition();
  const router = useRouter();
  const cambios = fecha !== fechaGuardada || entidad !== entidadGuardada;
  const respaldosVisibles = revision.respaldos.filas.filter(pago => pago.documento.papel || revision.faltantes.some(falta => falta.id === pago.id));
  const bloqueo = revision.bloqueo ?? (cambios || ocupado ? "Guarda los cambios de fecha y destino." : null);

  return <div className="mx-auto flex max-w-2xl flex-col gap-4">
    <CabeceraPagina seccion="Documentos de venta" titulo="Reembolso"
      acciones={<Link href={`/ventas/${compra.id}`} className={boton}>← Ver compra</Link>} />
    <section className={tarjeta}>
      <h2 className="font-bold">1. Revisar</h2>
      <p className="text-sm font-medium">{compra.paciente?.nombre ?? "Sin paciente"} · {clp(compra.total)}</p>
      {entidadGuardada === "fonasa" && !cambios && <Link href={`/ventas/${compra.id}/certificado-fonasa`} className="inline-block py-2 font-semibold underline">Revisar certificado de compra</Link>}
      <ul className="divide-y divide-tinta-suave/20 text-sm">
        {revision.comprobaciones.map(paso => <li key={paso.id} className="space-y-1 py-2">
          <p className="font-semibold">{paso.ok ? <><span className="text-green-800">✓</span> {paso.titulo}</> : paso.mensaje}</p>
          {paso.id === "respaldos" && respaldosVisibles.length > 0 && <ul className="space-y-1">
            {respaldosVisibles.map(pago => <li key={pago.id}>
              {fechaLegible(diaEnChile(pago.fecha))} · {clp(pago.monto)} · {pago.documento.texto}
            </li>)}
          </ul>}
          {!paso.ok && <>
            <Link href={paso.href} className="inline-block py-1 underline">Corregir <span className="sr-only">{paso.titulo}</span></Link>
            {paso.id === "prestacion" && [...new Set(revision.sinPrestacion.map(item => item.ot_id).filter(Boolean))].map(id =>
              <Link key={id} href={`/ot/${id}#corregir-ot`} className="ml-3 inline-block py-1 underline">Abrir orden</Link>)}
          </>}
        </li>)}
      </ul>
      <form className="space-y-2" onSubmit={event => {
        event.preventDefault();
        iniciar(async () => {
          try {
            const resultado = await guardarReembolso(compra.id, fecha, entidad);
            setMensaje(resultado.ok ? "Guardado." : resultado.error ?? "No se pudo guardar.");
            if (resultado.ok) router.refresh();
          } catch { setMensaje("No se pudo guardar. Intenta de nuevo."); }
        });
      }}>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">Presentar en
            <select value={entidad} onChange={e => setEntidad(e.target.value as typeof entidad)} disabled={ocupado} className="rounded-lg border bg-white p-2 text-base">
              <option value="fonasa">Fonasa</option>
              <option value="banmedica">Banmédica</option>
              <option value="complementario">Seguro complementario</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">Fecha del documento
            <input value={fecha} type="date" required onChange={e => setFecha(e.target.value)} disabled={ocupado} className="rounded-lg border p-2 text-base" />
          </label>
        </div>
        {cambios && <button className={boton} disabled={ocupado || !fecha}>{ocupado ? "Guardando…" : "Guardar cambios"}</button>}
        {mensaje && <p role="status" className="text-sm">{mensaje}</p>}
      </form>
    </section>
    {expediente ? <AdjuntarBoleta ventaId={compra.id} datos={expediente} bloqueo={bloqueo}>
      {children}
    </AdjuntarBoleta> : <>
      <section className={tarjeta}>
        <h2 className="font-bold">2. Generar documento</h2>
        <p className="text-sm">{bloqueo ?? "Completa la ficha del paciente."}</p>
        <button className={boton} disabled>Generar documento</button>
      </section>
      <section className={tarjeta}>
        <h2 className="font-bold">3. Enviar por WhatsApp</h2>
        <p className="text-sm">{bloqueo ?? "Genera el documento primero."}</p>
        <button className={boton} disabled>Enviar por WhatsApp</button>
      </section>
    </>}
  </div>;
}
