"use server";

import { revalidatePath } from "next/cache";
import { requerirPerfil } from "@/lib/autorizacion";
import { montoCaja } from "@/lib/caja-fuentes";
import { hoyEnChile } from "@/lib/fechas";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PERSONAS = ["isadora", "madre", "pablo"] as const;

// Anota un pago o retiro de sueldo del chequeo (o de un operativo suelto).
// Los sueldos se pagan por sueldo, no por operativo (regla de Pablo). Sale de
// la caja elegida, así que la caja baja sola. El id evita anotarlo dos veces.
export async function anotarPagoSueldo(_estado: { error?: string }, form: FormData): Promise<{ error?: string }> {
  try {
    const { supabase, tenantId } = await requerirPerfil({ roles: ["admin"], suscripcion: true });
    const id = String(form.get("id") || "");
    const chequeo = String(form.get("chequeo") || "");
    const operativo = String(form.get("operativo") || "");
    const persona = String(form.get("persona") || "");
    const caja = String(form.get("caja") || "");
    const monto = montoCaja(form.get("monto"));
    if (!UUID.test(id) || Boolean(chequeo) === Boolean(operativo) || !UUID.test(chequeo || operativo)
      || !PERSONAS.includes(persona as typeof PERSONAS[number]) || !["digital", "efectivo"].includes(caja)
      || monto === null || monto <= 0) return { error: "Revisa el monto, la caja y la persona." };
    const ya = await supabase.from("retiros_sueldo").select("id").eq("tenant_id", tenantId).eq("id", id).maybeSingle();
    if (ya.error) return { error: "No se pudo revisar si el pago ya estaba anotado." };
    if (!ya.data) {
      const { error } = await supabase.from("retiros_sueldo").insert({
        id, tenant_id: tenantId, persona, fecha: hoyEnChile(), monto, caja, es_sueldo: true,
        medio_pago: caja === "efectivo" ? "efectivo" : "transferencia",
        chequeo_id: chequeo || null, operativo_id: operativo || null, motivo: "Pago de sueldo (Caja)",
      });
      if (error) return { error: "No se pudo anotar el pago." };
    }
  } catch (error) {
    return { error: error instanceof Error ? error.message : "No se pudo anotar el pago." };
  }
  for (const ruta of ["/caja", "/", "/reportes", "/gastos"]) revalidatePath(ruta);
  return {};
}
