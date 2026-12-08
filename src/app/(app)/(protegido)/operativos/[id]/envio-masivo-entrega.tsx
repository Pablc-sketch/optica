"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { estadoAvisoApi, enviarEntregaPaciente } from "@/lib/actions/aviso-entrega";
import { parametrosAviso, vistaAviso } from "@/lib/aviso-entrega-template";
import type { DestinatarioWsp } from "./enviar-whatsapp";
export default function EnvioMasivoEntrega({operativoId,destinatarios,bloqueo}:{operativoId:string;destinatarios:DestinatarioWsp[];bloqueo:string|null}) {
  const [activo,setActivo]=useState<boolean|null>(null);
  const [confirmado,setConfirmado]=useState(false);
  const [ocupado,setOcupado]=useState(false);
  const [resultados,setResultados]=useState<Record<string,string>>({});
  const [excluidos,setExcluidos]=useState<string[]>([]);
  useEffect(()=>{let vivo=true; estadoAvisoApi().then(r=>{if(vivo)setActivo(r.activo)}).catch(()=>{if(vivo)setActivo(false)});return()=>{vivo=false}},[]);
  const candidatos=destinatarios.filter(d=>d.telefonoWsp && !excluidos.includes(d.id));
  const pendientes=candidatos.filter(d=>resultados[d.id]!=="Aceptado por WhatsApp" && resultados[d.id]!=="Ya enviado");
  async function enviar(){
    if(ocupado||!activo||bloqueo||!confirmado)return;
    setOcupado(true);
    try{
      for(const d of pendientes){
        let mensaje:string;
        try{
          const r=await enviarEntregaPaciente(operativoId,d.id,true,parametrosAviso(d));
          mensaje=r.aceptado?(r.duplicado?"Ya enviado":"Aceptado por WhatsApp"):(r.error||"Sin confirmación");
        }catch{mensaje="Respuesta incierta; revisar WhatsApp"}
        setResultados(prev=>({...prev,[d.id]:mensaje}));
      }
    }finally{setOcupado(false);setConfirmado(false)}
  }
  return <section className="mt-3 rounded-xl border border-green-300 bg-white p-4">
    <h3 className="font-bold text-green-900">Enviar mensajes de esta sede</h3>
    <p className="text-sm">Envía un aviso individual con el saldo actualizado a cada persona seleccionada, sin abrir chats uno por uno.</p>
    <p className="mt-2 text-sm font-semibold">{activo===null?"Comprobando configuración…":activo?"Proveedor configurado · requiere plantilla aprobada":"WhatsApp API pendiente de conexión"}</p>
    {!activo && <Link className="text-sm underline" href="/configuracion/integraciones">Configurar WhatsApp Business</Link>}
    {destinatarios.filter(d=>d.telefonoWsp).length>0 && <details className="mt-3"><summary className="cursor-pointer text-sm font-semibold">Revisar destinatarios y vista previa ({candidatos.length})</summary>
      {destinatarios.filter(d=>d.telefonoWsp).map(d=><div key={d.id} className="mt-2 border-t pt-2 text-sm">
        <label className="flex gap-2"><input type="checkbox" disabled={ocupado} checked={!excluidos.includes(d.id)} onChange={e=>setExcluidos(p=>e.target.checked?p.filter(x=>x!==d.id):[...p,d.id])}/>{d.nombre}</label>
        <p className="ml-5 text-xs">{vistaAviso(parametrosAviso(d))}</p>
        {resultados[d.id] && <p className="ml-5 font-semibold">{resultados[d.id]}</p>}
      </div>)}
    </details>}
    <p className="mt-3 text-xs">La plantilla oficial tiene texto fijo aprobado por Meta. Edita fecha, horario y lugar arriba; el nombre, estado de los lentes y saldo se calculan al enviar. El editor libre de abajo sirve para el envío manual.</p>
    <label className="mt-3 flex gap-2 text-sm"><input type="checkbox" checked={confirmado} disabled={ocupado} onChange={e=>setConfirmado(e.target.checked)}/>Confirmo que los destinatarios seleccionados autorizan avisos por WhatsApp y que revisé los datos de entrega.</label>
    <button type="button" disabled={!activo||!!bloqueo||!confirmado||ocupado||!pendientes.length} onClick={enviar} className="mt-3 rounded-lg bg-green-700 px-4 py-3 font-semibold text-white disabled:opacity-50">{ocupado?"Enviando… "+Object.keys(resultados).length+"/"+candidatos.length:"Enviar mensaje a "+pendientes.length+" pacientes"}</button>
    {bloqueo && <p className="mt-2 text-xs text-amber-900">{bloqueo}</p>}
    {Object.keys(resultados).length>0 && <p className="mt-2 text-sm" role="status">{Object.values(resultados).filter(x=>x==="Aceptado por WhatsApp"||x==="Ya enviado").length} aceptados o previamente enviados; {Object.values(resultados).filter(x=>x!=="Aceptado por WhatsApp"&&x!=="Ya enviado").length} requieren revisión. Aceptado no significa entregado.</p>}
  </section>
}
