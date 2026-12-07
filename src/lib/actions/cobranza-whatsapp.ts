"use server";

import { revalidatePath } from "next/cache";
import { requerirPerfil, SinPermiso } from "@/lib/autorizacion";
import { createAdminClient } from "@/lib/supabase/admin";
import { enviarPlantilla } from "@/lib/whatsapp-cloud";
import { armarCobranza, IDIOMA_PLANTILLAS, textoDelEnvio, type EnvioCobro, type Omitida, type VentaCobro } from "@/lib/cobranza-whatsapp";
import { leerTodas } from "@/lib/leer-todas";
import { guardarMensajes } from "@/lib/whatsapp-guardar";
import type { ResultadoAgenda } from "@/lib/actions/agenda-terreno";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Fila = {
  id: string;
  total: number;
  pacientes: { nombre: string; telefono: string | null } | { nombre: string; telefono: string | null }[] | null;
  pagos_abonos: { monto: number }[] | null;
  venta_items: { ordenes_trabajo: { folio: number; estado: string } | { folio: number; estado: string }[] | null }[] | null;
};

const uno = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

type Preparado =
  | { error: string }
  | { phoneNumberId: string; tenantId: string; userId: string; envios: EnvioCobro[]; omitidas: Omitida[]; nombres: Map<string, string>; yaEnviado: Set<string> };

const clave = (e: { ventaId: string; plantilla: string; saldo: number }) => `${e.ventaId}|${e.plantilla}|${e.saldo}`;

// Lee el operativo y arma los mensajes. Lo usan la vista previa y el envío,
// así lo que se ve es exactamente lo que sale.
async function preparar(datos: FormData): Promise<Preparado> {
  const { supabase, tenantId, user } = await requerirPerfil({ roles: ["admin"], suscripcion: true });
  const operativo = String(datos.get("operativo_id") ?? "");
  if (!UUID.test(operativo)) return { error: "Elige un operativo." };
  const entrega = String(datos.get("entrega") ?? "").slice(0, 200);

  const [numeroRes, tenantRes] = await Promise.all([
    supabase.from("whatsapp_numeros").select("phone_number_id, activo").maybeSingle(),
    supabase.from("tenants").select("nombre_comercial").single(),
  ]);
  const numero = numeroRes.data;
  if (!numero) return { error: "Conecta el WhatsApp de la óptica en Configuración → Cuentas y boletas." };
  if (!numero.activo) return { error: "WhatsApp está en pausa. Reanúdalo en Configuración → Cuentas y boletas." };

  const ventasRes = await leerTodas((a, b) =>
    supabase
      .from("ventas")
      .select("id, total, pacientes:paciente_id (nombre, telefono), pagos_abonos (monto), venta_items (ordenes_trabajo:ot_id (folio, estado))")
      .eq("operativo_id", operativo)
      .eq("anulada", false)
      .order("id")
      .range(a, b),
  );
  if (ventasRes.error) return { error: "No se pudieron leer las ventas del operativo." };

  const nombres = new Map<string, string>();
  const ventas: VentaCobro[] = ((ventasRes.data ?? []) as unknown as Fila[]).map((v) => {
    const p = uno(v.pacientes);
    const ots = new Map<number, { folio: number; estado: string }>();
    for (const i of v.venta_items ?? []) {
      const ot = uno(i.ordenes_trabajo);
      if (ot) ots.set(ot.folio, ot);
    }
    nombres.set(v.id, p?.nombre ?? "");
    return {
      ventaId: v.id,
      nombre: p?.nombre ?? "",
      telefono: p?.telefono ?? null,
      total: v.total,
      abonado: (v.pagos_abonos ?? []).reduce((s, a) => s + a.monto, 0),
      ots: [...ots.values()],
    };
  });

  const { envios, omitidas } = armarCobranza(ventas, { optica: tenantRes.data?.nombre_comercial ?? "", entrega });
  let yaEnviado = new Set<string>();
  if (envios.length > 0) {
    const previos = await createAdminClient()
      .from("whatsapp_envios")
      .select("venta_id, plantilla, saldo")
      .eq("tenant_id", tenantId)
      .in("venta_id", envios.map((e) => e.ventaId))
      .in("estado", ["enviado", "entregado", "leido"]);
    if (previos.error) return { error: "No se pudo revisar qué cobros ya se enviaron." };
    yaEnviado = new Set((previos.data ?? []).map((p) => clave({ ventaId: p.venta_id, plantilla: p.plantilla, saldo: Number(p.saldo) })));
  }
  return { phoneNumberId: numero.phone_number_id, tenantId, userId: user.id, envios, omitidas, nombres, yaEnviado };
}

export type MensajePrevio = { nombre: string; telefono: string; texto: string; yaEnviado: boolean };
export type Previa = { error?: string; mensajes?: MensajePrevio[]; omitidas?: { nombre: string; motivo: string }[] };

export async function previsualizarCobranza(datos: FormData): Promise<Previa> {
  try {
    const p = await preparar(datos);
    if ("error" in p) return { error: p.error };
    return {
      mensajes: p.envios.map((e) => ({
        nombre: p.nombres.get(e.ventaId) ?? "",
        telefono: "+" + e.telefono,
        texto: textoDelEnvio(e),
        yaEnviado: p.yaEnviado.has(clave(e)),
      })),
      omitidas: p.omitidas.map((o) => ({ nombre: o.nombre, motivo: o.motivo })),
    };
  } catch (e) {
    if (e instanceof SinPermiso) return { error: e.message };
    throw e;
  }
}

// Envía por WhatsApp el cobro de saldo a cada persona del operativo que debe.
// Solo administración. Un mismo cobro (venta + plantilla + saldo) no se
// repite; si alguien abonó, su saldo cambió y sí se le puede volver a avisar.
export async function enviarCobranzaWhatsapp(datos: FormData): Promise<ResultadoAgenda> {
  try {
    const p = await preparar(datos);
    if ("error" in p) return { error: p.error };
    if (p.envios.length === 0) return { mensaje: "Nadie a quien enviar en esta sede." };

    const db = createAdminClient();
    let enviados = 0;
    let repetidos = 0;
    const errores: string[] = [];
    for (const e of p.envios) {
      if (p.yaEnviado.has(clave(e))) {
        repetidos++;
        continue;
      }
      const r = await enviarPlantilla(p.phoneNumberId, e.telefono, e.plantilla, IDIOMA_PLANTILLAS, e.parametros);
      const base = { tenant_id: p.tenantId, venta_id: e.ventaId, telefono: e.telefono, plantilla: e.plantilla, saldo: e.saldo, creado_por: p.userId };
      const fila: Record<string, unknown> = r.ok ? { ...base, estado: "enviado", wamid: r.wamid } : { ...base, estado: "error", error: r.error };
      const ins = await db.from("whatsapp_envios").insert(fila);
      const nombre = p.nombres.get(e.ventaId) ?? e.telefono;
      if (r.ok) {
        enviados++;
        // El cobro queda en el mismo chat de la bandeja, junto a lo que la
        // persona escriba después.
        await guardarMensajes([{ phoneNumberId: p.phoneNumberId, telefono: e.telefono, nombrePerfil: p.nombres.get(e.ventaId) || null, wamid: r.wamid, direccion: "saliente", texto: textoDelEnvio(e), enviadoEn: new Date().toISOString() }]);
        if (ins.error) errores.push(`${nombre}: enviado, pero no quedó registrado`);
      } else {
        errores.push(`${nombre}: ${r.error}`);
      }
    }

    revalidatePath("/cobros");
    const partes = [`Enviados: ${enviados}`];
    if (repetidos) partes.push(`ya enviados antes: ${repetidos}`);
    if (p.omitidas.length) partes.push(`sin enviar: ${p.omitidas.map((o) => `${o.nombre} (${o.motivo})`).join(", ")}`);
    if (errores.length) return { error: `${partes.join(" · ")} · Con error: ${errores.slice(0, 5).join("; ")}` };
    return { mensaje: partes.join(" · ") };
  } catch (e) {
    if (e instanceof SinPermiso) return { error: e.message };
    throw e;
  }
}
