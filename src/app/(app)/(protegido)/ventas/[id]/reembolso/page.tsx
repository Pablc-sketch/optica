import Link from "next/link";
import { notFound } from "next/navigation";
import { exigirRolPagina } from "@/lib/autorizacion";
import { datosExpediente } from "@/lib/actions/expedientes";
import { VENTA_ANULADA } from "@/lib/reembolso-listo";
import ContenidoExpediente from "../expediente/contenido";
import RevisionReembolso from "./revision";

export default async function ReembolsoPage({ params }: { params: Promise<{ id: string }> }) {
  await exigirRolPagina(["admin", "ventas"]);
  const { id } = await params;
  const datos = await datosExpediente(id);
  if (!datos) notFound();
  if (datos.compra.anulada) return <div className="space-y-3">
    <Link href={`/ventas/${id}`} className="underline">← Ver compra</Link>
    <p className="rounded-xl bg-amber-50 p-4">{VENTA_ANULADA}</p>
  </div>;
  const { compra, expediente, revision } = datos;
  return <RevisionReembolso key={id} compra={compra} expediente={expediente} revision={revision}>
    {expediente && revision.listo && <ContenidoExpediente ventaId={id} pacienteId={expediente.pacienteId} fonasa={expediente.fonasa} soloCaptura />}
  </RevisionReembolso>;
}
