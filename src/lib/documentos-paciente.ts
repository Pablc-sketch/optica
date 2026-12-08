export const MAX_DOCUMENTO = 15 * 1024 * 1024;

export const TIPOS_DOCUMENTO = {
  receta: "Receta",
  boleta: "Boleta",
  voucher: "Voucher",
  comprobante: "Comprobante",
  certificado: "Certificado",
  expediente: "Expediente",
  otro: "Otro",
} as const;

export type TipoDocumento = keyof typeof TIPOS_DOCUMENTO;
export type DocumentoPaciente = {
  id: string;
  venta_id: string | null;
  abono_id: string | null;
  tipo: TipoDocumento;
  nombre: string;
  creado_en: string;
  huella_reembolso?: string | null;
};

export const CAMPOS_DOCUMENTO = "id, venta_id, abono_id, tipo, nombre, creado_en, huella_reembolso";
