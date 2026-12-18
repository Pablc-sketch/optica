"use server";
import { revalidatePath } from "next/cache";
import { requerirPerfil } from "@/lib/autorizacion";
import { createAdminClient } from "@/lib/supabase/admin";
import { cierreMensual } from "@/lib/cierre-mensual";
import { hoyEnChile } from "@/lib/fechas";
import { montoCaja } from "@/lib/caja-fuentes";

type Resultado = { error?: string };
const valido = (mes: string) => /^20\d\d-(0[1-9]|1[0-2])$/.test(mes) && mes <= hoyEnChile().slice(0,7);
export async function provisionMensual(_: Resultado, form: FormData): Promise<Resultado> {
  const { supabase, tenantId } = await requerirPerfil({ roles:["admin"], suscripcion:true });
  const mes = String(form.get("mes"));
  const impuesto = montoCaja(form.get("impuesto"), true), contador = montoCaja(form.get("contador"), true);
  if (!valido(mes) || impuesto === null || contador === null) return { error:"Revisa los montos del mes." };
  const { error } = await supabase.from("caja_provisiones").upsert({ tenant_id:tenantId, periodo:mes+"-01", impuesto, contador },
    { onConflict:"tenant_id,periodo" });
  if (error) return {error:"No se pudieron guardar las previsiones."};
  revalidatePath("/caja");
  return {};
}

// Solo registra dinero ya entregado. La versión se compara bajo bloqueo
// dentro de la RPC para impedir que dos pestañas registren el mismo saldo.
export async function pagoMensual(_: Resultado, form: FormData): Promise<Resultado> {
  const {supabase, tenantId, user} = await requerirPerfil({roles:["admin"], suscripcion:true});
  const mes = String(form.get("mes")), persona = String(form.get("persona")), caja = String(form.get("caja"));
  const monto = montoCaja(form.get("monto")), id = String(form.get("id")), version = String(form.get("version"));
  if (!valido(mes) || !monto || monto < 1 || !["digital","efectivo"].includes(caja) || !/^\d+$/.test(version)
    || !/^[0-9a-f-]{36}$/i.test(id) || form.get("confirma") !== "si") return {error:"Revisa los datos y confirma el pago realizado."};
  const m = await cierreMensual(supabase, tenantId, hoyEnChile(), mes);
  const p = m.liquidacion.personas.find(x => x.persona === persona);
  const origen = m.grupos.find(g => g.chequeo.id === form.get("origen"));
  if (!origen || !p || m.conflicto || monto > p.falta || (m.incompleto && persona !== "isadora"))
    return {error:"Revisa el mes, las previsiones y el saldo pendiente antes de registrar."};
  const {error} = await createAdminClient().rpc("registrar_pago_reparto", {
    p_tenant: tenantId, p_usuario:user.id, p_id:id, p_version:version, p_persona:persona, p_monto:monto, p_caja:caja,
    p_operativo:origen.chequeo.independiente ? origen.chequeo.id : null,
    p_chequeo:origen.chequeo.independiente ? null : origen.chequeo.id,
  });
  if (error) return {error:"No se pudo registrar. Actualiza y revisa el historial antes de reintentar."};
  for (const ruta of ["/caja", "/", "/reportes", "/gastos"]) revalidatePath(ruta);
  return {};
}
