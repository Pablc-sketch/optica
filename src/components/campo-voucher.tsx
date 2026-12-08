"use client";

import { useId } from "react";
import { AYUDA_VOUCHER, validarVoucher } from "@/lib/voucher";

export default function CampoVoucher({ value, onChange, disabled }: {
  value?: string; onChange?: (value: string) => void; disabled?: boolean;
}) {
  const id = useId();
  const error = value?.trim() ? validarVoucher("debito", 1, value).error : undefined;
  return (
    <label htmlFor={id} className="flex w-full flex-col gap-1 text-sm font-semibold">
      Voucher · Mercado Pago
      <input id={id} aria-describedby={`${id}-ayuda`} name="numero_voucher" value={value} onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        disabled={disabled} required maxLength={80} autoComplete="off" spellCheck={false}
        placeholder="Número de operación completo"
        className="w-full rounded-xl border border-tinta-suave/30 bg-white px-3 py-2.5 font-normal text-tinta outline-none focus:border-brand" />
      <span id={`${id}-ayuda`} className="text-xs font-normal text-tinta-suave">{AYUDA_VOUCHER}</span>
      {error && <span className="text-xs font-normal text-red-800">{error}</span>}
    </label>
  );
}
