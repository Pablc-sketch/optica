"use client";

import Link from "next/link";
import { useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { enlaceDocumentoPaciente } from "@/lib/actions/documentos-paciente";
import type { datosExpediente } from "@/lib/actions/expedientes";
import { MAX_DOCUMENTO } from "@/lib/documentos-paciente";
import type { AdjuntoExpediente } from "@/lib/pdf-expediente";
import { subirDocumentoPaciente } from "@/lib/subir-documento-paciente";
import { EXPEDIENTE_DESACTUALIZADO } from "@/lib/reembolso-listo";
import ArchivoPaciente from "./archivo-paciente";
import EnviarExpediente from "./enviar-expediente";

const NOMBRE = "Expediente-reembolso.pdf";

async function leerAdjunto(nombre: string, archivo: Blob): Promise<AdjuntoExpediente> {
  if (archivo.size > MAX_DOCUMENTO) throw new Error(`${nombre}: máximo 15 MB por archivo.`);
  const [{ tipoAdjunto }, { PDFDocument }] = await Promise.all([import("@/lib/pdf-expediente"), import("pdf-lib")]);
  try {
    const bytes = new Uint8Array(await archivo.arrayBuffer());
    const tipo = tipoAdjunto(bytes);
    const prueba = tipo === "pdf" ? await PDFDocument.load(bytes) : await PDFDocument.create();
    if (tipo === "png") await prueba.embedPng(bytes);
    if (tipo === "jpg") await prueba.embedJpg(bytes);
    const paginas = tipo === "pdf" ? prueba.getPageCount() : 1;
    if (!paginas) throw new Error("PDF sin páginas.");
    return { nombre, bytes, tipo, paginas };
  } catch {
    throw new Error(`${nombre}: usa un PNG, JPG o PDF válido y sin contraseña.`);
  }
}

export default function AdjuntarBoleta({ ventaId, datos, bloqueo, children }: {
  ventaId: string;
  datos: NonNullable<NonNullable<Awaited<ReturnType<typeof datosExpediente>>>["expediente"]>;
  bloqueo: string | null;
  children: ReactNode;
}) {
  const [adjuntos, setAdjuntos] = useState<AdjuntoExpediente[]>([]);
  const [error, setError] = useState("");
  const [estado, setEstado] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const enCurso = useRef(false);
  const contenido = useRef<HTMLDivElement>(null);
  const { guardado } = datos;
  const bloqueoEnvio = datos.desactualizado ? EXPEDIENTE_DESACTUALIZADO
    : bloqueo ?? (ocupado ? "Espera a que termine la generación."
      : !guardado ? "Genera el documento primero." : null);

  async function procesar(avance: string, operacion: () => Promise<void>) {
    if (enCurso.current) return;
    enCurso.current = true;
    setOcupado(true);
    setError("");
    setEstado(avance);
    try { await operacion(); }
    catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo preparar el PDF. Intenta nuevamente.");
      setEstado("");
    } finally {
      enCurso.current = false;
      setOcupado(false);
    }
  }

  async function generar() {
    await procesar("Preparando documentos…", async () => {
      const elementos = Array.from(contenido.current?.querySelectorAll<HTMLElement>("[data-pdf-page]") ?? []);
      if (!elementos.length || elementos.some(e => e.dataset.pdfReady === "no")) {
        throw new Error("Completa los datos pendientes del certificado o comprobante antes de generar.");
      }
      const [{ default: capturar }, { crearPdfExpediente }] = await Promise.all([
        import("html2canvas-pro"), import("@/lib/pdf-expediente"),
      ]);
      await document.fonts.ready;
      const paginas: Uint8Array[] = [];
      for (const [n, elemento] of elementos.entries()) {
        setEstado(`Preparando documento ${n + 1} de ${elementos.length}…`);
        const canvas = await capturar(elemento, {
          scale: 2, backgroundColor: "#ffffff", useCORS: true, logging: false, windowWidth: 1024,
          onclone: (doc, clon) => {
            const contenedor = clon.closest<HTMLElement>("[data-expediente-contenido]");
            if (contenedor) {
              contenedor.style.position = "static";
              contenedor.classList.remove("print:hidden");
            }
            doc.querySelectorAll('[class~="print:hidden"]').forEach(e => e.remove());
            clon.style.width = "760px";
            clon.style.maxWidth = "none";
            clon.style.margin = "0";
            clon.style.boxShadow = "none";
          },
        });
        const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
          b => b ? resolve(b) : reject(new Error("No se pudo convertir un documento.")), "image/png",
        ));
        paginas.push(new Uint8Array(await blob.arrayBuffer()));
        canvas.width = 0;
        canvas.height = 0;
      }

      setEstado("Incorporando boletas y vouchers guardados…");
      const guardados: AdjuntoExpediente[] = [];
      for (const adjunto of datos.adjuntos) {
        const respuesta = await fetch(await enlaceDocumentoPaciente(adjunto.id), { cache: "no-store" });
        if (!respuesta.ok) throw new Error(`No se pudo abrir ${adjunto.nombre}. Revisa el archivo en la carpeta del paciente.`);
        guardados.push(await leerAdjunto(adjunto.nombre, await respuesta.blob()));
      }
      const bytes = await crearPdfExpediente(paginas, [...guardados, ...adjuntos]);
      const pdf = new File([new Uint8Array(bytes).buffer], NOMBRE, { type: "application/pdf" });
      if (pdf.size > MAX_DOCUMENTO) throw new Error("El expediente supera 15 MB. Reduce el tamaño de los archivos adjuntos.");
      setEstado("Guardando el expediente…");
      await subirDocumentoPaciente(pdf, { pacienteId: datos.pacienteId, ventaId, tipo: "expediente", huella: datos.huella });
      const url = URL.createObjectURL(pdf);
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = NOMBRE;
      document.body.append(enlace);
      enlace.click();
      enlace.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setEstado("PDF guardado en la carpeta del paciente. Revisa tus descargas.");
    });
  }

  async function adjuntar(evento: ChangeEvent<HTMLInputElement>) {
    const input = evento.currentTarget;
    const archivos = Array.from(input.files ?? []);
    if (!archivos.length) return;
    await procesar("Leyendo archivos…", async () => {
      const bytes = adjuntos.reduce((suma, a) => suma + a.bytes.length, 0) + archivos.reduce((suma, a) => suma + a.size, 0);
      if (adjuntos.length + archivos.length > 20 || bytes > 60 * 1024 * 1024) {
        throw new Error("Adjunta hasta 20 archivos y 60 MB en total.");
      }
      const nuevos: AdjuntoExpediente[] = [];
      for (const archivo of archivos) nuevos.push(await leerAdjunto(archivo.name, archivo));
      setAdjuntos(prev => [...prev, ...nuevos]);
      setEstado("Archivos listos para generar el PDF.");
    });
    input.value = "";
  }

  return <>
    <section className="space-y-3 rounded-xl border bg-white p-4 print:hidden">
      <h2 className="font-bold">2. Generar documento</h2>
      {guardado && <ArchivoPaciente documento={guardado} />}
      {datos.adjuntos.length > 0 && <details className="text-sm">
        <summary className="cursor-pointer">{datos.adjuntos.length} boletas o vouchers guardados se incluirán automáticamente</summary>
        <ul className="mt-1 list-inside list-disc [overflow-wrap:anywhere]">
          {datos.adjuntos.map(doc => <li key={doc.id}>{doc.nombre}</li>)}
        </ul>
      </details>}
      <label className="block text-sm font-semibold">Adjuntar archivos adicionales (PNG, JPG o PDF)
        <input className="mt-2 block w-full" type="file" accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf"
          multiple disabled={ocupado || Boolean(bloqueo)} onChange={adjuntar} />
      </label>
      {adjuntos.map((a, i) => <div key={i} className="flex items-center justify-between gap-2 rounded-lg bg-crema-claro p-2 text-sm">
        <span className="[overflow-wrap:anywhere]">{a.nombre} · {a.paginas} {a.paginas === 1 ? "página" : "páginas"}</span>
        <button type="button" disabled={ocupado} className="underline" onClick={() => setAdjuntos(prev => prev.filter((_, n) => n !== i))}>Quitar</button>
      </div>)}
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      {estado && <p role="status" className="text-sm">{estado}</p>}
      {bloqueo && <p className="text-sm">{bloqueo}</p>}
      <button type="button" disabled={ocupado || Boolean(bloqueo)} onClick={generar}
        className="rounded-lg bg-brand px-4 py-3 font-semibold text-white disabled:opacity-50">
        {ocupado ? "Preparando…" : guardado ? "Regenerar documento" : "Generar documento"}
      </button>
    </section>
    <section className="space-y-3 rounded-xl border bg-white p-4 print:hidden">
      <h2 className="font-bold">3. Enviar por WhatsApp</h2>
      {guardado && !bloqueoEnvio && datos.telefono ? <EnviarExpediente key={guardado.id} id={guardado.id}
        pacienteId={datos.pacienteId} nombre={datos.nombre} telefono={datos.telefono} api={datos.api} />
        : <>
          <p className="text-sm">{bloqueoEnvio ?? <>Completa el <Link className="underline" href={`/pacientes/${datos.pacienteId}`}>teléfono del paciente</Link>.</>}</p>
          <button type="button" disabled className="rounded-lg border px-3 py-2 text-sm font-semibold opacity-50">Enviar por WhatsApp</button>
        </>}
    </section>
    <div ref={contenido}>{children}</div>
  </>;
}
