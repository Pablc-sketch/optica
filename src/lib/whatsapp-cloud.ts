import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

// WhatsApp Cloud API (Meta), en coexistencia con la app WhatsApp Business:
// la óptica sigue respondiendo desde su teléfono y Lentia recibe una copia
// de cada mensaje (entrantes y los que la óptica envía). Lentia NUNCA envía
// mensajes.
//   WHATSAPP_ACCESS_TOKEN  token con acceso a los números conectados
//   WHATSAPP_APP_SECRET    para comprobar que el aviso viene de Meta
//   WHATSAPP_VERIFY_TOKEN  texto que se pega en Meta al registrar el webhook

const VERSION = process.env.WHATSAPP_GRAPH_VERSION || "v23.0";

export function whatsappConfigurado(): boolean {
  return Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_APP_SECRET && process.env.WHATSAPP_VERIFY_TOKEN);
}

// Meta firma el cuerpo con el secreto de la app: X-Hub-Signature-256.
export function firmaValida(cuerpo: string, firma: string | null, secreto = process.env.WHATSAPP_APP_SECRET): boolean {
  if (!secreto || !firma?.startsWith("sha256=")) return false;
  const esperada = Buffer.from("sha256=" + createHmac("sha256", secreto).update(cuerpo, "utf8").digest("hex"));
  const recibida = Buffer.from(firma);
  return recibida.length === esperada.length && timingSafeEqual(recibida, esperada);
}

export function tokenVerificacionValido(recibido: string | null, esperado = process.env.WHATSAPP_VERIFY_TOKEN): boolean {
  if (!esperado || !recibido) return false;
  const a = Buffer.from(recibido);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Comprueba que el token de Lentia puede usar ese número y devuelve cómo se ve.
export async function datosDelNumero(phoneNumberId: string): Promise<{ telefono: string; nombre: string } | null> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!token || !/^[0-9]{5,30}$/.test(phoneNumberId)) return null;
  const r = await fetch(`https://graph.facebook.com/${VERSION}/${phoneNumberId}?fields=display_phone_number,verified_name`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!r?.ok) return null;
  const d = (await r.json().catch(() => null)) as { display_phone_number?: string; verified_name?: string } | null;
  return d?.display_phone_number ? { telefono: d.display_phone_number.slice(0, 30), nombre: (d.verified_name ?? "").slice(0, 100) } : null;
}

// ---------------------------------------------------------------------------
// Envío de plantillas (cobranza)
// ---------------------------------------------------------------------------
// Única forma en que Lentia escribe: una plantilla aprobada por Meta, con
// parámetros ya armados y revisados por cobranza-whatsapp.ts.
export async function enviarPlantilla(
  phoneNumberId: string,
  para: string,
  plantilla: string,
  idioma: string,
  parametros: string[],
): Promise<{ ok: true; wamid: string } | { ok: false; error: string }> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!token) return { ok: false, error: "Falta WHATSAPP_ACCESS_TOKEN en el servidor." };
  if (!/^[0-9]{5,30}$/.test(phoneNumberId) || !/^[0-9]{8,15}$/.test(para)) return { ok: false, error: "Número inválido." };
  const r = await fetch(`https://graph.facebook.com/${VERSION}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: para,
      type: "template",
      template: {
        name: plantilla,
        language: { code: idioma },
        components: [{ type: "body", parameters: parametros.map((text) => ({ type: "text", text })) }],
      },
    }),
    signal: AbortSignal.timeout(20000),
  }).catch(() => null);
  if (!r) return { ok: false, error: "Sin respuesta de Meta." };
  const d = obj(await r.json().catch(() => null));
  const wamid = obj(lista(d.messages)[0]).id;
  if (r.ok && typeof wamid === "string") return { ok: true, wamid: wamid.slice(0, 200) };
  const e = obj(d.error);
  return { ok: false, error: String(e.error_user_msg ?? e.message ?? `Error ${r.status}`).slice(0, 500) };
}

// Respuesta de texto libre. Meta solo la permite dentro de las 24 horas
// siguientes al último mensaje de la persona; fuera de eso, solo plantillas.
export async function enviarTexto(
  phoneNumberId: string,
  para: string,
  texto: string,
): Promise<{ ok: true; wamid: string } | { ok: false; error: string }> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!token) return { ok: false, error: "Falta WHATSAPP_ACCESS_TOKEN en el servidor." };
  if (!/^[0-9]{5,30}$/.test(phoneNumberId) || !/^[0-9]{8,15}$/.test(para)) return { ok: false, error: "Número inválido." };
  const cuerpo = texto.trim().slice(0, 4000);
  if (!cuerpo) return { ok: false, error: "Escribe un mensaje." };
  const r = await fetch(`https://graph.facebook.com/${VERSION}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: para, type: "text", text: { body: cuerpo, preview_url: false } }),
    signal: AbortSignal.timeout(20000),
  }).catch(() => null);
  if (!r) return { ok: false, error: "Sin respuesta de Meta." };
  const d = obj(await r.json().catch(() => null));
  const wamid = obj(lista(d.messages)[0]).id;
  if (r.ok && typeof wamid === "string") return { ok: true, wamid: wamid.slice(0, 200) };
  const e = obj(d.error);
  return { ok: false, error: String(e.error_user_msg ?? e.message ?? `Error ${r.status}`).slice(0, 500) };
}

export const VENTANA_RESPUESTA_MS = 24 * 3600 * 1000;
export function puedeResponder(ultimoEntrante: string | null, ahora = Date.now()): boolean {
  return Boolean(ultimoEntrante) && ahora - Date.parse(ultimoEntrante as string) < VENTANA_RESPUESTA_MS;
}

// Estados que Meta avisa después de enviar: entregado, leído o fallido.
export type EstadoEnvio = { wamid: string; estado: "entregado" | "leido" | "fallido"; error: string | null };
export function estadosDelAviso(aviso: unknown): EstadoEnvio[] {
  const out: EstadoEnvio[] = [];
  const mapa: Record<string, EstadoEnvio["estado"]> = { delivered: "entregado", read: "leido", failed: "fallido" };
  for (const e of lista(obj(aviso).entry)) {
    for (const c of lista(obj(e).changes)) {
      for (const s of lista(obj(obj(c).value).statuses)) {
        const id = obj(s).id;
        const estado = mapa[String(obj(s).status ?? "")];
        if (typeof id !== "string" || !estado) continue;
        const err = obj(lista(obj(s).errors)[0]);
        out.push({ wamid: id.slice(0, 200), estado, error: estado === "fallido" ? String(err.title ?? err.message ?? "Falló").slice(0, 500) : null });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Lectura de avisos
// ---------------------------------------------------------------------------
export type MensajeChat = {
  phoneNumberId: string;
  // Teléfono de la PERSONA (no el de la óptica), en ambos sentidos.
  telefono: string;
  nombrePerfil: string | null;
  wamid: string;
  direccion: "entrante" | "saliente";
  texto: string;
  enviadoEn: string;
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const DESCRIPCION_TIPO: Record<string, string> = {
  image: "[foto]", audio: "[audio]", video: "[video]", document: "[documento]", sticker: "[sticker]",
  location: "[ubicación]", contacts: "[contacto]", reaction: "[reacción]",
};

function textoDe(m: Obj): string {
  const tipo = String(m.type ?? "");
  if (tipo === "text") return String(obj(m.text).body ?? "");
  if (tipo === "interactive") {
    const i = obj(m.interactive);
    return String(obj(i.list_reply).title ?? obj(i.button_reply).title ?? "");
  }
  if (tipo === "button") return String(obj(m.button).text ?? "");
  if (tipo === "location") {
    const l = obj(m.location);
    return ["[ubicación]", l.name, l.address].filter(Boolean).join(" ");
  }
  const caption = obj(m[tipo]).caption;
  return [DESCRIPCION_TIPO[tipo] ?? `[${tipo || "mensaje"}]`, typeof caption === "string" ? caption : ""].filter(Boolean).join(" ");
}

function fechaDe(ts: unknown): string {
  const n = Number(ts);
  return Number.isFinite(n) && n > 1e9 ? new Date(n * 1000).toISOString() : new Date().toISOString();
}

function mensaje(phoneNumberId: string, m: Obj, direccion: "entrante" | "saliente", telefono: unknown, nombres: Map<string, string>): MensajeChat | null {
  if (typeof telefono !== "string" || !/^[0-9]{8,15}$/.test(telefono) || typeof m.id !== "string") return null;
  return {
    phoneNumberId,
    telefono,
    nombrePerfil: nombres.get(telefono) ?? null,
    wamid: m.id.slice(0, 200),
    direccion,
    texto: textoDe(m).slice(0, 4000),
    enviadoEn: fechaDe(m.timestamp),
  };
}

// Junta los mensajes de un aviso de Meta:
//  - messages: lo que escriben las personas,
//  - smb_message_echoes: lo que la óptica responde desde la app,
//  - history: mensajes anteriores compartidos al conectar el número.
export function mensajesDelAviso(aviso: unknown): MensajeChat[] {
  const out: MensajeChat[] = [];
  for (const e of lista(obj(aviso).entry)) {
    for (const c of lista(obj(e).changes)) {
      const campo = obj(c).field;
      const v = obj(obj(c).value);
      const phoneNumberId = obj(v.metadata).phone_number_id;
      if (typeof phoneNumberId !== "string") continue;
      const nombres = new Map<string, string>();
      for (const k of lista(v.contacts)) {
        const wa = obj(k).wa_id;
        const nombre = obj(obj(k).profile).name;
        if (typeof wa === "string" && typeof nombre === "string") nombres.set(wa, nombre.slice(0, 100));
      }
      const empresa = String(obj(v.metadata).display_phone_number ?? "").replace(/\D/g, "");
      if (campo === "messages") {
        for (const m of lista(v.messages)) {
          const x = mensaje(phoneNumberId, obj(m), "entrante", obj(m).from, nombres);
          if (x) out.push(x);
        }
      } else if (campo === "smb_message_echoes") {
        for (const m of lista(v.message_echoes)) {
          const x = mensaje(phoneNumberId, obj(m), "saliente", obj(m).to, nombres);
          if (x) out.push(x);
        }
      } else if (campo === "history") {
        for (const h of lista(v.history)) {
          for (const t of lista(obj(h).threads)) {
            const persona = obj(t).id;
            for (const m of lista(obj(t).messages)) {
              const de = String(obj(m).from ?? "");
              const saliente = de !== persona || (empresa !== "" && de === empresa);
              const x = mensaje(phoneNumberId, obj(m), saliente ? "saliente" : "entrante", persona, nombres);
              if (x) out.push(x);
            }
          }
        }
      }
    }
  }
  return out;
}
