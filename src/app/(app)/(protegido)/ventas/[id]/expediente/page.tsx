import Link from "next/link";
import { notFound } from "next/navigation";
import { exigirRolPagina } from "@/lib/autorizacion";
import { datosExpediente } from "@/lib/actions/expedientes";
import { VENTA_ANULADA } from "@/lib/reembolso-listo";
import AdjuntarBoleta from "@/components/adjuntar-boleta";
import ContenidoExpediente from "./contenido";

export default async function Expediente({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await exigirRolPagina(["admin", "ventas"]);
  const datos = await datosExpediente(id);
  if (!datos) notFound();
  const { compra, expediente, revision } = datos;
  return <div className="space-y-6">
    <div className="print:hidden">
      {!compra.anulada && <Link href={`/ventas/${id}/reembolso`} className="text-sm underline">← Revisar reembolso</Link>}
      <h1 className="mt-2 text-xl font-bold">Expediente de reembolso</h1>
    </div>
    {compra.anulada ? <p>{VENTA_ANULADA}</p> : expediente ?
      <AdjuntarBoleta ventaId={id} datos={expediente} bloqueo={revision.bloqueo}>
        {revision.listo && <ContenidoExpediente ventaId={id} pacienteId={expediente.pacienteId} fonasa={expediente.fonasa} />}
      </AdjuntarBoleta> : <p>{revision.bloqueo}</p>}
  </div>;
}
