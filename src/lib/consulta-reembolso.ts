import "server-only";
import type { createClient } from "@/lib/supabase/server";
import type { CompraReembolso } from "./reembolso";
import type { QueryData } from "@supabase/supabase-js";

type Cliente = Awaited<ReturnType<typeof createClient>>;

export function consultarVentasReembolso(supabase: Cliente, tenantId: string) {
  return supabase.from("ventas").select(`id, paciente_id, fecha, fecha_documentos, reembolso_entidad, total, anulada, boleta_folio, ocultar_voucher,
    pacientes:paciente_id(nombre, rut, telefono, fecha_nacimiento),
    venta_items(descripcion, cantidad, precio_unitario, descuento, cristal_slot, ot_id,
      ordenes_trabajo:ot_id(tipo_lente, posicion, tipo_lente_2, posicion_2, receta_id)),
    pagos_abonos(id, venta_id, fecha, monto, medio_pago, numero_voucher, boleta_folio, documentos_paciente(id, tipo, abono_id, nombre)),
    documentos_paciente(id, tipo, abono_id, nombre)`).eq("tenant_id", tenantId);
}

export function consultarOpticaReembolso(supabase: Cliente, tenantId: string) {
  return supabase.from("tenants").select("nombre_comercial, razon_social, rut_empresa").eq("id", tenantId).maybeSingle();
}

export function compraReembolso(
  venta: QueryData<ReturnType<typeof consultarVentasReembolso>>[number],
  optica: CompraReembolso["optica"],
): CompraReembolso {
  const paciente = Array.isArray(venta.pacientes) ? venta.pacientes[0] : venta.pacientes;
  return {
    id: venta.id, fecha: venta.fecha, total: venta.total, anulada: venta.anulada,
    paciente_id: venta.paciente_id, ocultar_voucher: venta.ocultar_voucher,
    boleta_folio: venta.boleta_folio ?? null, fecha_documentos: venta.fecha_documentos,
    reembolso_entidad: venta.reembolso_entidad as CompraReembolso["reembolso_entidad"],
    paciente: paciente ?? null, optica, items: venta.venta_items ?? [],
    documentos_paciente: venta.documentos_paciente ?? [],
    pagos: [...(venta.pagos_abonos ?? [])].sort((a, b) => a.fecha.localeCompare(b.fecha)),
  };
}

export async function consultarCompraReembolso(supabase: Cliente, tenantId: string, id: string) {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return null;
  const [venta, optica] = await Promise.all([
    consultarVentasReembolso(supabase, tenantId).eq("id", id).maybeSingle(),
    consultarOpticaReembolso(supabase, tenantId),
  ]);
  if (venta.error || optica.error) throw new Error("No pudimos cargar los documentos. Recarga la página.");
  return venta.data ? compraReembolso(venta.data, optica.data) : null;
}
