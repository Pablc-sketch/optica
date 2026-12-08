import { exigirRolPagina } from "@/lib/autorizacion";
import Certificado from "../certificado-fonasa/page";
import Comprobante from "../comprobante/page";
import Receta from "../../../pacientes/[id]/receta/[recetaId]/page";

export default async function ContenidoExpediente({ ventaId, pacienteId, fonasa, soloCaptura = false }: {
  ventaId: string;
  pacienteId: string;
  fonasa: boolean;
  soloCaptura?: boolean;
}) {
  const { supabase, tenantId } = await exigirRolPagina(["admin", "ventas"]);
  const { data: venta } = await supabase.from("ventas")
    .select("venta_items(ordenes_trabajo:ot_id(receta_id))")
    .eq("tenant_id", tenantId).eq("id", ventaId).eq("paciente_id", pacienteId).eq("anulada", false).maybeSingle();
  if (!venta) return <p>No se pudieron cargar los documentos de la compra.</p>;
  const recetas = [...new Set(venta.venta_items.flatMap(item =>
    (Array.isArray(item.ordenes_trabajo) ? item.ordenes_trabajo : item.ordenes_trabajo ? [item.ordenes_trabajo] : [])
      .map(orden => orden.receta_id).filter((id): id is string => Boolean(id))))];
  const params = Promise.resolve({ id: ventaId });
  return <div data-expediente-contenido className={soloCaptura ? "fixed left-[-10000px] top-0 w-[760px] print:hidden" : "space-y-6"}
    inert={soloCaptura} aria-hidden={soloCaptura || undefined}>
    {fonasa && <section className="print:break-after-page"><Certificado params={params} searchParams={Promise.resolve({})} /></section>}
    <section className="print:break-after-page"><Comprobante params={params} /></section>
    {recetas.map(recetaId => <section data-pdf-page="receta" key={recetaId} className="print:break-after-page">
      <Receta params={Promise.resolve({ id: pacienteId, recetaId })} />
    </section>)}
    {!recetas.length && !soloCaptura && <p className="print:hidden">Esta venta no tiene una receta vinculada. Puedes adjuntarla al expediente.</p>}
  </div>;
}
