import Link from "next/link";
import { notFound } from "next/navigation";
import { exigirRolPagina } from "@/lib/autorizacion";
import { datosExpediente } from "@/lib/actions/expedientes";
import AdjuntarBoleta from "@/components/adjuntar-boleta";
import ContenidoExpediente from "./contenido";

export default async function Expediente({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await exigirRolPagina(["admin", "ventas"]);
  const datos = await datosExpediente(id);
  if (!datos) notFound();
  return <div className="space-y-6">
    <div className="print:hidden">
      <Link href={`/ventas/${id}/reembolso`} className="text-sm underline">← Reembolso · cambiar fecha</Link>
      <h1 className="mt-2 text-xl font-bold">Expediente de reembolso</h1>
    </div>
    <AdjuntarBoleta ventaId={id} datos={datos}>
      <ContenidoExpediente ventaId={id} pacienteId={datos.pacienteId} fonasa={datos.fonasa} />
    </AdjuntarBoleta>
  </div>;
}
