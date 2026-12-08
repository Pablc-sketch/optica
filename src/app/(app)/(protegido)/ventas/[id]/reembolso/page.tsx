import { notFound } from "next/navigation";
import { exigirRolPagina } from "@/lib/autorizacion";
import { cargarCompraReembolso } from "@/lib/actions/seguros";
import { datosExpediente } from "@/lib/actions/expedientes";
import ContenidoExpediente from "../expediente/contenido";
import RevisionReembolso from "./revision";

export default async function ReembolsoPage({ params }: { params: Promise<{ id: string }> }) {
  await exigirRolPagina(["admin", "ventas"]);
  const { id } = await params;
  const [compra, expediente] = await Promise.all([cargarCompraReembolso(id), datosExpediente(id)]);
  if (!compra) notFound();
  return <RevisionReembolso key={compra.id} compra={compra} expediente={expediente}>
    {expediente && <ContenidoExpediente ventaId={id} pacienteId={expediente.pacienteId} fonasa={expediente.fonasa} soloCaptura />}
  </RevisionReembolso>;
}
