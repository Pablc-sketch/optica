// Cobranza por WhatsApp (Cloud API de Meta): arma, sin tocar la red, qué
// mensaje le toca a cada venta con saldo. Los montos salen tal cual de la
// venta y sus abonos; aquí no se redondea ni se recalcula nada.
//
// Se usan dos plantillas aprobadas por Meta (categoría «utilidad»), porque
// Meta no permite mensajes libres a quien no ha escrito en 24 horas:
//  - lentia_saldo_listo: el lente está listo, con el texto de entrega.
//  - lentia_saldo_preparacion: el lente sigue en laboratorio/montaje.
// El texto exacto para crearlas en Meta está en docs/whatsapp-plantillas.md.

export const PLANTILLA_LISTO = "lentia_saldo_listo";
export const PLANTILLA_PREPARACION = "lentia_saldo_preparacion";
export const IDIOMA_PLANTILLAS = "es";

export type OtCobro = { folio: number; estado: string };

export type VentaCobro = {
  ventaId: string;
  nombre: string;
  telefono: string | null;
  total: number;
  abonado: number;
  ots: OtCobro[];
};

export type EnvioCobro = {
  ventaId: string;
  telefono: string;
  plantilla: typeof PLANTILLA_LISTO | typeof PLANTILLA_PREPARACION;
  saldo: number;
  parametros: string[];
};

export type Omitida = { ventaId: string; nombre: string; motivo: string };

// Solo celulares chilenos: 56 + 9 dígitos. Un número incompleto ("+56 9")
// no se intenta: Meta lo cobraría como error o llegaría a otra persona.
export function telefonoWhatsapp(t: string | null): string | null {
  const d = (t ?? "").replace(/\D/g, "");
  if (/^9\d{8}$/.test(d)) return "56" + d;
  if (/^569\d{8}$/.test(d)) return d;
  return null;
}

export const pesos = (n: number) => "$" + Math.round(n).toLocaleString("es-CL");

// Meta rechaza parámetros con saltos de línea, tabulaciones o más de 4
// espacios seguidos.
export function parametroLimpio(t: string): string {
  return t.replace(/[\n\r\t]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, 300);
}

const primerNombre = (n: string) => parametroLimpio(n).split(" ")[0] || "cliente";

export function armarCobranza(
  ventas: VentaCobro[],
  opciones: { optica: string; entrega: string },
): { envios: EnvioCobro[]; omitidas: Omitida[] } {
  const envios: EnvioCobro[] = [];
  const omitidas: Omitida[] = [];
  const optica = parametroLimpio(opciones.optica) || "su óptica";
  const entrega = parametroLimpio(opciones.entrega) || "le confirmaremos el día y la hora";

  for (const v of ventas) {
    const saldo = v.total - v.abonado;
    if (saldo <= 0) continue;
    const vigentes = v.ots.filter((o) => o.estado !== "cancelado").sort((a, b) => a.folio - b.folio);
    if (vigentes.length === 0) {
      omitidas.push({ ventaId: v.ventaId, nombre: v.nombre, motivo: "sin OT vigente" });
      continue;
    }
    if (vigentes.every((o) => o.estado === "entregado")) {
      omitidas.push({ ventaId: v.ventaId, nombre: v.nombre, motivo: "ya entregado: cobrar en persona" });
      continue;
    }
    const telefono = telefonoWhatsapp(v.telefono);
    if (!telefono) {
      omitidas.push({ ventaId: v.ventaId, nombre: v.nombre, motivo: "sin celular válido" });
      continue;
    }
    const folios = vigentes.map((o) => o.folio).join(" y ");
    const listo = vigentes.every((o) => o.estado === "listo" || o.estado === "entregado");
    const montos = [pesos(v.total), pesos(v.abonado), pesos(saldo)];
    envios.push({
      ventaId: v.ventaId,
      telefono,
      saldo,
      plantilla: listo ? PLANTILLA_LISTO : PLANTILLA_PREPARACION,
      parametros: listo
        ? [primerNombre(v.nombre), optica, folios, entrega, ...montos]
        : [primerNombre(v.nombre), optica, folios, ...montos],
    });
  }
  return { envios, omitidas };
}

// Texto que verá la persona: el mismo cuerpo aprobado en Meta (docs/
// whatsapp-plantillas.md) con sus parámetros. Si se cambia una plantilla en
// Meta, hay que cambiarla aquí también.
const CUERPOS: Record<EnvioCobro["plantilla"], string> = {
  [PLANTILLA_LISTO]:
    "Hola {{1}}, le saludamos de {{2}}. Sus lentes de la orden N° {{3}} ya están listos para la entrega: {{4}}.\n\nTotal: {{5}}\nAbonado: {{6}}\nSaldo a pagar: {{7}}\n\nPuede pagar el saldo en efectivo, débito o crédito al retirar. Gracias por su confianza.",
  [PLANTILLA_PREPARACION]:
    "Hola {{1}}, le saludamos de {{2}}. Sus lentes de la orden N° {{3}} están en preparación y le avisaremos por este medio cuando estén listos.\n\nTotal: {{4}}\nAbonado: {{5}}\nSaldo a pagar: {{6}}\n\nGracias por su confianza.",
};

export function textoDelEnvio(e: Pick<EnvioCobro, "plantilla" | "parametros">): string {
  return CUERPOS[e.plantilla].replace(/\{\{(\d+)\}\}/g, (_, n) => e.parametros[Number(n) - 1] ?? "");
}
