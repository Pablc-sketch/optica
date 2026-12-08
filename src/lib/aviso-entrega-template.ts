// Plantilla de utilidad: el texto fijo debe coincidir con el aprobado por Meta.
export const AVISO_NOMBRE = "lentia_entrega_lentes_v1";
export const AVISO_IDIOMA = "es";
export const AVISO_CUERPO = "Hola {{1}}, {{2}}. Retiro: {{3}}, {{4}}. Lugar: {{5}}. Saldo a pagar: {{6}}. Gracias por elegir {{7}}.";
export function parametrosAviso(d: { nombre: string; valores: Record<string,string> }) {
  return [d.nombre.trim().split(/\s+/)[0], d.valores.listos, d.valores.fecha, d.valores.hora, d.valores.lugar, d.valores.saldo, d.valores.optica].map(v => (v || "").replace(/\s+/g, " ").trim());
}
export function vistaAviso(p: string[]) {
  return AVISO_CUERPO.replace(/\{\{(\d+)\}\}/g, (_, n) => p[Number(n)-1] ?? "");
}

export function fechaAviso(iso:string) {
  const [a,m,d] = iso.split("-").map(Number);
  const dia = ["domingo","lunes","martes","miércoles","jueves","viernes","sábado"][new Date(Date.UTC(a,m-1,d)).getUTCDay()];
  return `${dia} ${String(d).padStart(2,"0")}/${String(m).padStart(2,"0")}/${a}`;
}
