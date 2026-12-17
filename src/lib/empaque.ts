// Micas (clip-on) y estuche de cada par, y la revisión al empaquetar.
// El laboratorio devuelve el marco con el cristal puesto; las micas y el
// estuche quedan aparte y hay que juntarlos antes de entregar.

export type AccesoriosPar = {
  micas: number | null;
  tipo: string | null;
  estuche: string | null;
};

export type DatosEmpaque = {
  pares: AccesoriosPar[];
  marcoOk: boolean;
  micasOk: boolean;
  estucheOk: boolean;
  deducido: boolean;
};

export type EstadoEmpaque = "revisado" | "por_revisar";

// Leer la cantidad de micas de un formulario: vacío = sin dato.
export function leerCantidadMicas(valor: FormDataEntryValue | null): number | null {
  const texto = String(valor ?? "").trim();
  if (!texto) return null;
  const n = Number(texto);
  if (!Number.isInteger(n) || n < 0 || n > 20) {
    throw new Error("La cantidad de micas debe ser un número entero entre 0 y 20.");
  }
  return n;
}

export function leerTexto(valor: FormDataEntryValue | null, largo: number): string | null {
  return String(valor ?? "").trim().slice(0, largo) || null;
}

// ¿Algún par lleva micas? Si nadie anotó micas, no se piden al empaquetar.
export function llevaMicas(pares: AccesoriosPar[]) {
  return pares.some(par => (par.micas ?? 0) > 0 || Boolean(par.tipo));
}

// El empaque está completo con el marco y el estuche, y con las micas
// cuando el par las lleva.
export function empaqueCompleto(d: Pick<DatosEmpaque, "pares" | "marcoOk" | "micasOk" | "estucheOk">) {
  return d.marcoOk && d.estucheOk && (!llevaMicas(d.pares) || d.micasOk);
}

export function estadoEmpaque(d: DatosEmpaque): EstadoEmpaque {
  return empaqueCompleto(d) ? "revisado" : "por_revisar";
}

// Texto corto para la tarjeta de entregas: "3 micas sol · estuche".
export function resumenAccesorios(pares: AccesoriosPar[]) {
  return pares.map(par => [
    par.micas != null ? `${par.micas} ${par.micas === 1 ? "mica" : "micas"}${par.tipo ? ` ${par.tipo}` : ""}`
      : par.tipo ? `micas ${par.tipo}` : null,
    par.estuche ? `estuche ${par.estuche}` : null,
  ].filter(Boolean).join(" + ")).filter(Boolean).join(" / ");
}

type FilaOT = {
  micas_cantidad?: number | null; micas_tipo?: string | null; estuche?: string | null;
  micas_cantidad_2?: number | null; micas_tipo_2?: string | null; estuche_2?: string | null;
  tipo_lente_2?: string | null; par_cancelado?: number | null;
  empaque_marco_ok?: boolean | null; empaque_micas_ok?: boolean | null; empaque_estuche_ok?: boolean | null;
  accesorios_deducido?: boolean | null;
};

export function datosEmpaqueDeOT(ot: FilaOT): DatosEmpaque {
  const pares: AccesoriosPar[] = [];
  if (ot.par_cancelado !== 1) pares.push({ micas: ot.micas_cantidad ?? null, tipo: ot.micas_tipo ?? null, estuche: ot.estuche ?? null });
  if (ot.tipo_lente_2 && ot.par_cancelado !== 2) {
    pares.push({ micas: ot.micas_cantidad_2 ?? null, tipo: ot.micas_tipo_2 ?? null, estuche: ot.estuche_2 ?? null });
  }
  return {
    pares,
    marcoOk: Boolean(ot.empaque_marco_ok),
    micasOk: Boolean(ot.empaque_micas_ok),
    estucheOk: Boolean(ot.empaque_estuche_ok),
    deducido: Boolean(ot.accesorios_deducido),
  };
}

// Línea para la tarjeta de entregas.
export function etiquetaEmpaque(ot: FilaOT) {
  const d = datosEmpaqueDeOT(ot);
  const accesorios = resumenAccesorios(d.pares);
  const estado = estadoEmpaque(d) === "revisado" ? "Empaque revisado" : "Revisar empaque";
  return [estado, accesorios, d.deducido && accesorios ? "por confirmar" : null].filter(Boolean).join(" · ");
}
