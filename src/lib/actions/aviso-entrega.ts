"use server";
import { createHash } from "node:crypto";
import { requerirPerfil, SinPermiso } from "@/lib/autorizacion";
import { createAdminClient } from "@/lib/supabase/admin";
import { cargarVentasParaAviso, clasificarAvisos, destinatariosDeAvisos } from "@/lib/avisos";
import { telefonoParaWhatsapp } from "@/lib/formato";
import { clp } from "@/lib/clp";
import { parametrosAviso, fechaAviso } from "@/lib/aviso-entrega-template";
import { enviarAvisoApi, ycloudActivo } from "@/lib/aviso-entrega-api";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function estadoAvisoApi() {
  try {
    const {tenantId,supabase} = await requerirPerfil({roles:["admin"],suscripcion:true});
    const n = await supabase.from("whatsapp_numeros").select("phone_number_id,activo").eq("tenant_id",tenantId).maybeSingle();
    return {activo: ycloudActivo(tenantId) || Boolean(process.env.WHATSAPP_ACCESS_TOKEN && n.data?.activo && n.data.phone_number_id)};
  } catch { return {activo:false}; }
}
export async function enviarEntregaPaciente(operativoId:string, pacienteId:string, confirmado:boolean, previstos:string[]) {
  try {
    if (!confirmado || !UUID.test(operativoId) || !UUID.test(pacienteId)) return {error:"Solicitud no válida."};
    const {tenantId,supabase} = await requerirPerfil({roles:["admin"],suscripcion:true});
    const [op, tenant, numero] = await Promise.all([
      supabase.from("operativos").select("fecha_entrega_estimada,hora_entrega,lugar_entrega,direccion").eq("tenant_id",tenantId).eq("id",operativoId).maybeSingle(),
      supabase.from("tenants").select("nombre_comercial").eq("id",tenantId).single(),
      supabase.from("whatsapp_numeros").select("phone_number_id,activo").eq("tenant_id",tenantId).maybeSingle()
    ]);
    if (!op.data || op.error || !tenant.data) return {error:"No se pudo verificar la sede."};
    const {fecha_entrega_estimada:fecha,hora_entrega:hora,lugar_entrega:lugar,direccion} = op.data;
    if (!fecha || !hora?.trim() || !(lugar || direccion)?.trim()) return {error:"Guarda fecha, horario y lugar antes de enviar."};
    const phoneId = numero.data?.activo ? numero.data.phone_number_id : null;
    if (!ycloudActivo(tenantId) && (!phoneId || !process.env.WHATSAPP_ACCESS_TOKEN)) return {error:"Conecta WhatsApp Business antes de enviar."};
    const ventas = await cargarVentasParaAviso(supabase, operativoId);
    if (ventas.error) return {error:"No se pudieron verificar los saldos."};
    const todos = destinatariosDeAvisos(clasificarAvisos(ventas.ventas).listos,telefonoParaWhatsapp,clp,tenant.data.nombre_comercial || "la óptica");
    const d = todos.find(p=>p.id===pacienteId);
    if (!d?.telefonoWsp) return {error:"Paciente sin teléfono válido o sin lentes listos."};
    if (ventas.ventas.some(v=>v.pacienteId && v.pacienteId!==pacienteId && telefonoParaWhatsapp(v.telefono)===d.telefonoWsp)) return {error:"Teléfono compartido; verifica el destinatario manualmente."};
    const fechaTexto = fechaAviso(fecha);
    const params = parametrosAviso({...d,valores:{...d.valores,fecha:fechaTexto,hora,lugar:lugar || direccion}});
    if(JSON.stringify(previstos)!==JSON.stringify(params)) return {error:"Los datos cambiaron desde la vista previa. Recarga y revisa antes de enviar."};
    if(params.some(p=>!p || p.length>200)) return {error:"Hay datos incompletos o demasiado largos."};
    const huella = createHash("sha256").update(JSON.stringify([d.telefonoWsp,params])).digest("hex");
    const db=createAdminClient();
    const key={tenant_id:tenantId,operativo_id:operativoId,paciente_id:pacienteId,huella};
    const insert=await db.from("avisos_entrega_envios").insert({...key,estado:"procesando"});
    if(insert.error){
      if(insert.error.code!=="23505") return {error:"No se pudo registrar el envío; no se envió nada."};
      const prev=await db.from("avisos_entrega_envios").select("estado").match(key).single();
      if(prev.data?.estado==="aceptado") return {aceptado:true,duplicado:true};
      if(prev.data?.estado!=="rechazado") return {error:"Envío previo pendiente o incierto; revisa WhatsApp."};
      const retry=await db.from("avisos_entrega_envios").update({estado:"procesando"}).match(key).eq("estado","rechazado").select("estado").maybeSingle();
      if(!retry.data) return {error:"El aviso ya se está procesando."};
    }
    const r=await enviarAvisoApi(tenantId,phoneId,d.telefonoWsp,params);
    const update=await db.from("avisos_entrega_envios").update({estado:r.id?"aceptado":r.incierto?"incierto":"rechazado",proveedor_id:r.id??null}).match(key);
    if(update.error) return {error:"No se pudo guardar el resultado. Revisa WhatsApp antes de repetir."};
    return r.id ? {aceptado:true} : {error:r.error};
  } catch(e) { return {error:e instanceof SinPermiso?e.message:"No se pudo confirmar el envío; revisa WhatsApp."}; }
}
