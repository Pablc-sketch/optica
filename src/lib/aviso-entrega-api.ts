import "server-only";
import { AVISO_NOMBRE, AVISO_IDIOMA } from "./aviso-entrega-template";

export function ycloudActivo(tenantId: string) {
  return Boolean(process.env.YCLOUD_TENANT_ID === tenantId && process.env.YCLOUD_API_KEY && /^\+[1-9]\d{7,14}$/.test(process.env.YCLOUD_FROM || ""));
}
export async function enviarAvisoApi(tenantId: string, phoneId: string | null, to: string, params: string[]) {
  return enviarPlantillaApi(tenantId, phoneId, to, AVISO_NOMBRE, params);
}

export async function enviarPlantillaApi(
  tenantId: string, phoneId: string | null, to: string, nombre: string, params: string[],
  documento?: { link: string; filename: string },
) {
  const ycloud = ycloudActivo(tenantId);
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!ycloud && (!token || !phoneId || !/^\d{5,30}$/.test(phoneId))) return { error: "WhatsApp no conectado." };
  const template = {
    name: nombre, language: { code: AVISO_IDIOMA },
    components: [
      ...(documento ? [{ type: "header", parameters: [{ type: "document", document: documento }] }] : []),
      { type: "body", parameters: params.map(text => ({ type: "text", text })) },
    ],
  };
  const version = process.env.WHATSAPP_GRAPH_VERSION || "v23.0";
  const url = ycloud ? "https://api.ycloud.com/v2/whatsapp/messages/sendDirectly" : `https://graph.facebook.com/${version}/${phoneId}/messages`;
  try {
    const res = await fetch(url, {
      method:"POST", headers: {"Content-Type":"application/json", ...(ycloud ? {"X-API-Key":process.env.YCLOUD_API_KEY!} : {Authorization:`Bearer ${token}`})},
      body: JSON.stringify(ycloud ? {from:process.env.YCLOUD_FROM,to:"+"+to,type:"template",template} : {messaging_product:"whatsapp",to,type:"template",template}),
      signal:AbortSignal.timeout(12000)
    });
    const data = await res.json();
    const id = ycloud ? data.id : data.messages?.[0]?.id;
    if (res.ok && typeof id === "string" && !["failed","rejected"].includes(String(data.status).toLowerCase())) return {id};
    if (res.status >= 500 || res.ok) return { error: "Respuesta incierta del proveedor; revisa WhatsApp antes de repetir.", incierto:true };
    return {error:`El proveedor rechazó el envío (HTTP ${res.status}, código ${String(data.error?.code ?? "sin código").slice(0,30)}). Revisa el número y la plantilla aprobada.`};
  } catch { return {error:"No se pudo confirmar la respuesta. Revisa WhatsApp antes de repetir.", incierto:true}; }
}
