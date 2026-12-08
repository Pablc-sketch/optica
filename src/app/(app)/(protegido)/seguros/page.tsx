import { exigirRolPagina } from "@/lib/autorizacion";
import { agruparReembolsos } from "@/lib/agrupar-reembolsos";
import { compraReembolso, consultarOpticaReembolso, consultarVentasReembolso } from "@/lib/consulta-reembolso";
import { revisarReembolso } from "@/lib/reembolso-listo";
import BuscadorSeguros from "./buscador";
import ListadoReembolsos from "./listado";

export default async function SegurosPage() {
  const { supabase, tenantId } = await exigirRolPagina(["admin", "ventas"]);

  // La consulta compartida omite operativo_id. Traemos la relación desde
  // ventas con los mismos filtros y orden, y cruzamos los resultados por ID.
  const [ventas, ubicaciones, optica] = await Promise.all([
    consultarVentasReembolso(supabase, tenantId).eq("anulada", false)
      .order("fecha", { ascending: false }).order("id"),
    supabase.from("ventas").select(
      "id, operativo_id, operativo:operativo_id(id, nombre, fecha, comuna, region, lugar_entrega, direccion)",
      { count: "exact" },
    ).eq("tenant_id", tenantId).eq("anulada", false)
      .order("fecha", { ascending: false }).order("id"),
    consultarOpticaReembolso(supabase, tenantId),
  ]);

  const porVenta = new Map(ubicaciones.data?.map(ubicacion => [ubicacion.id, ubicacion]));
  const error = ventas.error || ubicaciones.error || optica.error
    || ventas.data?.some(venta => !porVenta.has(venta.id));
  const sedes = error ? [] : agruparReembolsos((ventas.data ?? []).flatMap(venta => {
    const compra = compraReembolso(venta, optica.data);
    if (!compra.paciente) return [];
    const { listo, bloqueo } = revisarReembolso(compra);
    const ubicacion = porVenta.get(venta.id);
    const op = ubicacion?.operativo;
    const operativo = Array.isArray(op) ? op[0] : op;
    return [{
      id: compra.id, nombre: compra.paciente.nombre, rut: compra.paciente.rut,
      total: compra.total, anulada: compra.anulada, listo, bloqueo,
      documentoGenerado: compra.documentos_paciente?.some(doc => doc.tipo === "expediente") ?? false,
      operativo: operativo ?? (ubicacion?.operativo_id ? {
        id: ubicacion.operativo_id, nombre: "Operativo sin datos", fecha: "",
        comuna: null, region: null, lugar_entrega: null, direccion: null,
      } : null),
    }];
  }));

  return <div className="space-y-5">
    <BuscadorSeguros />
    {error ? (
      <p role="alert" className="mx-auto max-w-2xl rounded-xl bg-red-50 p-4 text-red-800">
        No pudimos cargar el listado de reembolsos. Recarga la página para volver a intentar.
      </p>
    ) : (
      <ListadoReembolsos sedes={sedes} limitado={(ubicaciones.count ?? 0) > (ventas.data?.length ?? 0)} />
    )}
  </div>;
}
