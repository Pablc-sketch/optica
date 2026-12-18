"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cobrarSaldo, entregarVenta } from "@/lib/actions/ventas";
import { clp } from "@/lib/clp";
import { formatearMonto, montoANumero } from "@/lib/formato";
import ElegirCobroMercadoPago from "@/components/elegir-cobro-mercadopago";
import ConfirmarEntrega from "@/components/confirmar-entrega";
import CampoVoucher from "@/components/campo-voucher";
import { requiereVoucher, validarVoucher } from "@/lib/voucher";

export type FilaCobro = {
  ventaId: string;
  nombre: string;
  telefono: string | null;
  total: number;
  pagado: number;
  saldo: number;
  listos: number;
  enProceso: number;
  entregados: number;
  ordenes?: { id: string; folio: number; pares: number; estado: string; empaque?: string | null }[];
  // OTs listas que se marcan al confirmar la entrega (se muestran sus folios).
  paraEntregar?: { id: string; folio: number }[];
};

const MEDIOS = [
  { valor: "efectivo", titulo: "Efectivo" },
  { valor: "transferencia", titulo: "Transferencia" },
  { valor: "debito", titulo: "Débito" },
  { valor: "credito", titulo: "Crédito" },
] as const;

// Una persona por tarjeta: cuánto debe, si su lente está listo, y los dos
// botones que importan en la entrega: cobrar y entregar.
export default function TarjetaCobro({ fila, mercadoPago = false }: { fila: FilaCobro; mercadoPago?: boolean }) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [monto, setMonto] = useState(formatearMonto(fila.saldo));
  const [medio, setMedio] = useState<string>("") // se elige en cada cobro, sin valor por defecto;
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [numeroVoucher, setNumeroVoucher] = useState("");
  const [pendiente, iniciar] = useTransition();
  const [confirmando, setConfirmando] = useState(false);
  const operacion = useRef<string | null>(null);

  const digitos = String(fila.telefono ?? "").replace(/\D/g, "");
  const etiquetaEnProceso = fila.ordenes ? "En proceso" : "En laboratorio";
  const estado =
    fila.listos > 0
      ? { texto: fila.enProceso > 0 ? `${fila.listos} listo · ${fila.enProceso} ${etiquetaEnProceso.toLowerCase()}` : "Lente listo", clase: "bg-emerald-700 text-white" }
      : fila.enProceso > 0
        ? { texto: etiquetaEnProceso, clase: "bg-amber-100 text-amber-900" }
        : fila.entregados > 0
          ? { texto: "Entregado", clase: "bg-neutral-200 text-neutral-700" }
          : null;

  function cobrar() {
    const n = montoANumero(monto);
    iniciar(async () => {
      operacion.current ??= crypto.randomUUID();
      const r = await cobrarSaldo({ ventaId: fila.ventaId, operacionId: operacion.current, monto: n, medioPago: medio, numeroVoucher });
      if (r.ok) {
        operacion.current = null;
        setMedio("");
        setNumeroVoucher("");
        setAbierto(false);
        setMensaje(`✓ Cobrado ${clp(r.aplicado ?? n)}`);
        router.refresh();
      } else {
        setMensaje(r.error ?? "No se pudo cobrar");
      }
    });
  }

  function entregar() {
    iniciar(async () => {
      const r = await entregarVenta(fila.ventaId, fila.paraEntregar?.map(ot => ot.id));
      setConfirmando(false);
      setMensaje(r.ok ? "✓ Marcado como entregado" : (r.error ?? "No se pudo marcar"));
      if (r.ok) router.refresh();
    });
  }

  return (
    <li className="rounded-2xl bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-lg font-bold break-words">{fila.nombre}</p>
          {estado && (
            <span className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${estado.clase}`}>
              {estado.texto}
            </span>
          )}
        </div>
        <div className="shrink-0 text-right">
          {fila.saldo > 0 ? (
            <>
              <p className="text-xs font-semibold uppercase tracking-wider text-red-700">Debe</p>
              <p className="text-2xl font-bold text-red-700 tabular-nums">{clp(fila.saldo)}</p>
            </>
          ) : (
            <p className="text-lg font-bold text-emerald-700">Pagado</p>
          )}
          <p className="text-xs text-tinta-suave tabular-nums">
            de {clp(fila.total)} · pagó {clp(fila.pagado)}
          </p>
          {fila.pagado > fila.total && <p className="text-xs font-semibold text-emerald-800">
            Saldo a favor {clp(fila.pagado - fila.total)}
          </p>}
        </div>
      </div>

      {fila.ordenes?.length ? (
        <ul aria-label="Órdenes del pedido" className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {fila.ordenes.map(ot => <li key={ot.id}>
            <Link className="font-semibold text-brand-dark underline" href={`/ot/${ot.id}`}>OT #{ot.folio}</Link>
            {" · "}{ot.pares} {ot.pares === 1 ? "par" : "pares"} · {ot.estado}
            {ot.empaque && <Link href={`/ot/${ot.id}#empaque`}
              className={`ml-1 rounded-full px-2 py-0.5 text-xs font-semibold ${ot.empaque.startsWith("Empaque revisado") ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-950"}`}>
              📦 {ot.empaque}
            </Link>}
          </li>)}
        </ul>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {fila.saldo > 0 && !abierto && (
          <button
            type="button"
            onClick={() => {
              setAbierto(true);
              setMensaje(null);
            }}
            className="flex-1 rounded-xl bg-emerald-800 px-4 py-3 text-base font-semibold text-white hover:bg-emerald-900"
          >
            {mercadoPago ? "Registrar pago recibido" : "Cobrar"}
          </button>
        )}
        {fila.listos > 0 && (
          <button
            type="button"
            disabled={pendiente}
            onClick={() => { setMensaje(null); setConfirmando(true); }}
            className="flex-1 rounded-xl border-2 border-tinta/20 px-4 py-3 text-base font-semibold hover:bg-crema disabled:opacity-50"
          >
            Entregar
          </button>
        )}
        {digitos.length >= 8 && (
          <a
            href={`tel:+${digitos.startsWith("56") ? digitos : `56${digitos}`}`}
            className="rounded-xl border-2 border-tinta/20 px-4 py-3 text-base font-semibold hover:bg-crema"
            aria-label={`Llamar a ${fila.nombre}`}
          >
            📞
          </a>
        )}
      </div>

      <div className="mt-2 flex flex-wrap gap-3 text-sm font-semibold">
        <Link href={`/ventas/${fila.ventaId}`} className="text-brand-dark underline">
          ✏️ Abonos y documentos
        </Link>
        <Link href={`/ventas/${fila.ventaId}/reembolso`} className="text-tinta-suave underline">
          Reembolso
        </Link>
      </div>

      {confirmando && (
        <ConfirmarEntrega nombre={fila.nombre} folios={fila.paraEntregar?.map(ot => ot.folio) ?? []}
          pendiente={pendiente} onConfirmar={entregar} onCancelar={() => setConfirmando(false)} />
      )}

      {abierto && (
        <div className="mt-3 flex flex-col gap-3 rounded-xl bg-emerald-50 p-3">
          <label className="flex flex-col gap-1 text-sm font-semibold text-emerald-900">
            ¿Cuánto paga?
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-tinta-suave">$</span>
              <input
                inputMode="numeric"
                value={monto}
                onChange={(e) => { setMonto(formatearMonto(e.target.value)); setNumeroVoucher(""); }}
                className="w-full rounded-xl border bg-white py-3 pl-7 text-xl font-bold tabular-nums outline-none focus:border-emerald-700"
              />
            </div>
          </label>
          <div className="flex flex-wrap gap-1.5">
            {MEDIOS.map((m) => (
              <button
                key={m.valor}
                type="button"
                onClick={() => { setMedio(m.valor); setNumeroVoucher(""); }}
                className={`rounded-full border px-3.5 py-2 text-sm font-semibold ${
                  medio === m.valor ? "border-emerald-800 bg-emerald-800 text-white" : "border-emerald-800/25 bg-white text-emerald-900"
                }`}
              >
                {m.titulo}
              </button>
            ))}
          </div>
          {requiereVoucher(medio) && (mercadoPago
        ? <ElegirCobroMercadoPago key={`${medio}:${montoANumero(monto)}`} medio={medio} monto={montoANumero(monto)} value={numeroVoucher} onChange={setNumeroVoucher} disabled={pendiente} />
        : <CampoVoucher value={numeroVoucher} onChange={setNumeroVoucher} disabled={pendiente} />)}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pendiente || montoANumero(monto) <= 0 || !medio || Boolean(validarVoucher(medio, montoANumero(monto), numeroVoucher).error)}
              onClick={cobrar}
              className="flex-1 rounded-xl bg-emerald-800 px-4 py-3 text-base font-semibold text-white hover:bg-emerald-900 disabled:opacity-50"
            >
              {pendiente ? "Registrando…" : !medio ? "Elige cómo paga" : validarVoucher(medio, montoANumero(monto), numeroVoucher).error ? mercadoPago ? "Selecciona el cobro aprobado" : "Completa el voucher" : `Registrar pago de ${clp(montoANumero(monto))}`}
            </button>
            <button
              type="button"
              onClick={() => setAbierto(false)}
              className="rounded-xl border-2 border-tinta/20 px-4 py-3 text-base font-semibold"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {mensaje && (
        <p className={`mt-2 text-sm font-semibold ${mensaje.startsWith("✓") ? "text-emerald-800" : "text-red-700"}`}>{mensaje}</p>
      )}
    </li>
  );
}
