import Link from "next/link";
import ArchivoPaciente from "@/components/archivo-paciente";
import { clp } from "@/lib/clp";
import { CAMPOS_DOCUMENTO, type DocumentoPaciente } from "@/lib/documentos-paciente";
import { diaEnChile, fechaLegible } from "@/lib/fechas";
import { respaldosPago } from "@/lib/respaldos-pago";
import { compraReembolso, consultarOpticaReembolso, consultarVentasReembolso } from "@/lib/consulta-reembolso";
import { huellaReembolso } from "@/lib/huella-reembolso";
import { EXPEDIENTE_DESACTUALIZADO } from "@/lib/reembolso-listo";
import type { Rol } from "@/lib/autorizacion";
import type { createClient } from "@/lib/supabase/server";
import SubirDocumento from "./subir-documento";

const MEDIOS: Record<string, string> = {
  efectivo: "Efectivo", transferencia: "Transferencia", debito: "Débito", credito: "Crédito", otro: "Otro",
};
const fecha = (valor: string) => fechaLegible(diaEnChile(valor));

export default async function CarpetaPaciente({ supabase, tenantId, pacienteId, recetas, rol }: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  tenantId: string;
  pacienteId: string;
  recetas: { id: string; fecha: string }[];
  rol: Rol;
}) {
  const comercial = rol === "admin" || rol === "ventas";
  const [archivos, compras, optica] = await Promise.all([
    supabase.from("documentos_paciente").select(CAMPOS_DOCUMENTO).eq("tenant_id", tenantId)
      .eq("paciente_id", pacienteId).order("creado_en", { ascending: false }).order("id", { ascending: false }),
    comercial ? consultarVentasReembolso(supabase, tenantId).eq("paciente_id", pacienteId).order("fecha", { ascending: false }) : null,
    comercial ? consultarOpticaReembolso(supabase, tenantId) : null,
  ]);
  const documentos = (archivos.data ?? []) as DocumentoPaciente[];
  const ventas = compras?.data ?? [];
  const ultimos = new Map<string, DocumentoPaciente>();
  for (const doc of documentos) {
    if (doc.tipo === "expediente" && doc.venta_id && !ultimos.has(doc.venta_id)) ultimos.set(doc.venta_id, doc);
  }
  const desactualizados = new Set(ventas.flatMap(venta => {
    const ultimo = ultimos.get(venta.id);
    return ultimo && (optica?.error || ultimo.huella_reembolso !== huellaReembolso(compraReembolso(venta, optica?.data ?? null)))
      ? [ultimo.id] : [];
  }));
  const pagos = ventas.flatMap(venta => respaldosPago(venta.total, venta.pagos_abonos ?? [], venta.boleta_folio).filas
    .map(abono => ({ ...abono, anulada: venta.anulada }))).sort((a, b) => b.fecha.localeCompare(a.fecha));
  const vinculos = ventas.map(venta => ({
    id: venta.id,
    etiqueta: `${fecha(venta.fecha)} · ${clp(venta.total)}${venta.anulada ? " · Anulada" : ""}`,
    abonos: (venta.pagos_abonos ?? []).map(p => ({
      id: p.id, etiqueta: `Abono · ${fecha(p.fecha)} · ${MEDIOS[p.medio_pago] ?? p.medio_pago} · ${clp(p.monto)}`,
    })),
  }));
  const bloque = "space-y-2 rounded-xl bg-white p-3";
  return <section id="carpeta-del-paciente" className="space-y-3 rounded-2xl bg-crema-claro p-4 shadow-sm">
    <h2 className="text-lg font-bold text-brand-dark">Carpeta del paciente</h2>
    <details className={bloque}>
      <summary className="cursor-pointer font-semibold">Recetas ({recetas.length})</summary>
      {recetas.length ? <ul className="space-y-2">{recetas.map(receta => <li key={receta.id}>
        <Link className="inline-block py-1 text-sm underline" href={`/pacientes/${pacienteId}/receta/${receta.id}`}>Receta · {fechaLegible(receta.fecha)}</Link>
      </li>)}</ul> : <p className="text-sm">Sin recetas registradas.</p>}
    </details>
    {comercial && <>
      <details className={bloque}>
        <summary className="cursor-pointer font-semibold">Compras{!compras?.error && ` (${ventas.length})`}</summary>
        {compras?.error && <p role="alert" className="text-sm">No se pudieron cargar las compras.</p>}
        {!compras?.error && !ventas.length && <p className="text-sm">Sin compras registradas.</p>}
        <ul className="divide-y divide-tinta-suave/20 text-sm">{ventas.map(venta => {
          const pagado = (venta.pagos_abonos ?? []).reduce((suma, p) => suma + p.monto, 0);
          const base = `/ventas/${venta.id}`;
          return <li key={venta.id} className="space-y-1 py-3">
            <p className="font-semibold"><Link href={base} className="underline">{fecha(venta.fecha)}</Link>{venta.anulada && " · Anulada"}</p>
            <p>Total {clp(venta.total)} · Pagado {clp(pagado)} · Saldo {clp(Math.max(0, venta.total - pagado))}</p>
            <div className="flex flex-wrap gap-x-4">
              <Link href={`${base}/comprobante`} className="py-2 underline">Comprobante</Link>
              <Link href={`${base}/certificado-fonasa`} className="py-2 underline">Certificado Fonasa</Link>
              {!venta.anulada && <Link href={`${base}/reembolso`} className="rounded-lg border px-3 py-2 font-semibold text-brand-dark">Reembolso</Link>}
            </div>
          </li>;
        })}</ul>
      </details>
      <details className={bloque}>
        <summary className="cursor-pointer font-semibold">Abonos{!compras?.error && ` (${pagos.length})`}</summary>
        {compras?.error ? <p role="alert" className="text-sm">No se pudieron cargar los abonos.</p>
          : !pagos.length && <p className="text-sm">Sin abonos registrados.</p>}
        <ul className="divide-y divide-tinta-suave/20 text-sm">{pagos.map(pago => <li key={pago.id} className="space-y-1 py-3 [overflow-wrap:anywhere]">
          <p className="font-semibold">{fecha(pago.fecha)} · {MEDIOS[pago.medio_pago] ?? pago.medio_pago} · {clp(pago.monto)}{pago.anulada && " · Compra anulada"}</p>
          {pago.numero_voucher && <p>N° voucher: {pago.numero_voucher}</p>}
          {pago.boleta_folio && <p>Folio boleta: {pago.boleta_folio}</p>}
          <p>Respaldo: {pago.documento.texto}</p>
          {documentos.filter(doc => doc.abono_id === pago.id && ["boleta", "voucher"].includes(doc.tipo)).map(doc =>
            <ArchivoPaciente key={doc.id} documento={doc} />)}
        </li>)}</ul>
      </details>
    </>}
    <details open className={bloque}>
      <summary className="cursor-pointer font-semibold">Documentos guardados</summary>
      {archivos.error ? <p role="alert" className="text-sm">No se pudieron cargar los documentos.</p>
        : !documentos.length && <p className="text-sm">Aún no hay archivos guardados.</p>}
      {documentos.map(doc => <div key={doc.id}>
        <ArchivoPaciente documento={doc} puedeEliminar={rol === "admin"} />
        {desactualizados.has(doc.id) && <p className="mt-1 text-sm font-medium text-amber-900">{EXPEDIENTE_DESACTUALIZADO}</p>}
      </div>)}
      <SubirDocumento pacienteId={pacienteId} soloRecetas={!comercial} compras={vinculos} />
    </details>
  </section>;
}
