"use server";

import { revalidatePath } from "next/cache";
import { requerirPerfil, SinPermiso } from "@/lib/autorizacion";
import { empaqueCompleto, leerCantidadMicas, leerTexto } from "@/lib/empaque";

// Guarda las micas y el estuche de cada par y la revisión al empaquetar
// (marco, micas, estuche). Cuando todo está marcado queda la hora y quién
// lo revisó; si se desmarca algo, la revisión vuelve a quedar pendiente.
export async function guardarEmpaqueOT(_estado: { error?: string; ok?: boolean }, formData: FormData): Promise<{ error?: string; ok?: boolean }> {
  let perfil;
  try {
    perfil = await requerirPerfil({ roles: ["admin", "clinico", "ventas", "bodega"], suscripcion: true });
  } catch (e) {
    if (e instanceof SinPermiso) return { error: e.message };
    throw e;
  }
  const { supabase, tenantId, user } = perfil;
  const otId = String(formData.get("ot_id") ?? "");
  if (!otId) return { error: "Falta la orden." };

  let cambios: Record<string, unknown>;
  try {
    cambios = {
      ...(formData.has("micas_cantidad") ? {
        micas_cantidad: leerCantidadMicas(formData.get("micas_cantidad")),
        micas_tipo: leerTexto(formData.get("micas_tipo"), 80),
        estuche: leerTexto(formData.get("estuche"), 120),
      } : {}),
      ...(formData.has("micas_cantidad_2") ? {
        micas_cantidad_2: leerCantidadMicas(formData.get("micas_cantidad_2")),
        micas_tipo_2: leerTexto(formData.get("micas_tipo_2"), 80),
        estuche_2: leerTexto(formData.get("estuche_2"), 120),
      } : {}),
    };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Revisa la cantidad de micas." };
  }

  const marcoOk = formData.get("empaque_marco_ok") === "on";
  const micasOk = formData.get("empaque_micas_ok") === "on";
  const estucheOk = formData.get("empaque_estuche_ok") === "on";
  const pares = [
    ...("micas_cantidad" in cambios ? [{
      micas: cambios.micas_cantidad as number | null, tipo: cambios.micas_tipo as string | null, estuche: cambios.estuche as string | null,
    }] : []),
    ...("micas_cantidad_2" in cambios ? [{
      micas: cambios.micas_cantidad_2 as number | null, tipo: cambios.micas_tipo_2 as string | null, estuche: cambios.estuche_2 as string | null,
    }] : []),
  ];
  const completo = empaqueCompleto({ pares, marcoOk, micasOk, estucheOk });

  const { error } = await supabase
    .from("ordenes_trabajo")
    .update({
      ...cambios,
      // Quien guarda sin "por confirmar" marcado confirma el dato mirando el marco.
      accesorios_deducido: formData.get("accesorios_deducido") === "on",
      empaque_marco_ok: marcoOk,
      empaque_micas_ok: micasOk,
      empaque_estuche_ok: estucheOk,
      empaque_revisado_en: completo ? new Date().toISOString() : null,
      empaque_revisado_por: completo ? user.id : null,
    })
    .eq("id", otId)
    .eq("tenant_id", tenantId)
    .select("id")
    .single();
  if (error) return { error: "No se pudo guardar. Recarga y vuelve a intentar." };

  revalidatePath(`/ot/${otId}`);
  revalidatePath("/entregas");
  return { ok: true };
}
