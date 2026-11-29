import "server-only";
import { resumirCaja } from "./caja";
import { confirmarSaldoDesdeRegistro, efectivoContadoHoy, efectivoDesdeConteo } from "./caja-verificada";
import { leerEstadoCuenta } from "./cuenta-mercadopago";
import type { cargarCajaChequeo } from "./datos-caja-chequeo";
import type { createClient } from "./supabase/server";

type Cliente = Awaited<ReturnType<typeof createClient>>;
type Datos = NonNullable<Awaited<ReturnType<typeof cargarCajaChequeo>>>;

export async function saldosReparto(
  supabase: Cliente, tenantId: string, hoy: string, tenant: Datos["tenant"],
) {
  const [cuenta, caja, conteo, banco, deuda, devoluciones] = await Promise.all([
    leerEstadoCuenta(tenantId),
    supabase.rpc("caja_global").single(),
    supabase.from("caja_conteos").select("contado,esperado,created_at")
      .eq("tenant_id", tenantId).order("created_at", { ascending: false }).order("id").limit(1),
    supabase.from("caja_saldos_confirmados").select("saldo,saldo_registrado,confirmado_en")
      .eq("tenant_id", tenantId).order("confirmado_en", { ascending: false }).order("id").limit(1),
    supabase.rpc("deuda_personal_pendiente"),
    supabase.rpc("devoluciones_venta_pendientes"),
  ]);
  const t = caja.data as { entro_efectivo: number; salio_efectivo: number; entro_digital: number;
    entro_debito: number; entro_credito: number; salio_digital: number } | null;
  const libro = t && !caja.error ? resumirCaja({
    entroEfectivo: t.entro_efectivo, salioEfectivo: t.salio_efectivo, entroDigital: t.entro_digital,
    entroDebito: t.entro_debito, entroCredito: t.entro_credito, salioDigital: t.salio_digital,
  }, {
    comisionDebitoPct: Number(tenant?.comision_debito_pct ?? 0),
    comisionCreditoPct: Number(tenant?.comision_credito_pct ?? 0),
  }) : null;
  const conteoGuardado = conteo.error ? null : conteo.data?.[0];
  const efectivo = libro ? efectivoDesdeConteo(libro.hayEfectivo, conteoGuardado) ?? libro.hayEfectivo : null;
  const efectivoVerificado = efectivoContadoHoy(libro?.hayEfectivo ?? null, hoy, conteoGuardado);
  const bancoRegistrado = libro?.hayDigital ?? null;
  const registroBanco = confirmarSaldoDesdeRegistro(bancoRegistrado, hoy, banco.error ? null : banco.data?.[0]);
  const bancoManual = cuenta.saldo.estado === "reporte" && registroBanco
    && Date.parse(cuenta.saldo.hasta) > Date.parse(registroBanco.confirmado_en) ? null : registroBanco;
  const saldoConfirmado = cuenta.saldo.estado === "disponible" ? cuenta.saldo.disponible : bancoManual?.saldo ?? null;
  return { efectivo, efectivoVerificado, cuenta: cuenta.saldo, bancoRegistrado, bancoManual, saldoConfirmado,
    deudaPersonal: deuda.error ? null : Number(deuda.data), devoluciones: devoluciones.error ? null : Number(devoluciones.data) };
}

type Saldos = Awaited<ReturnType<typeof saldosReparto>>;

export function resumenCajaDelReparto(datos: Datos, saldos: Saldos) {
  const { caja, n } = datos;
  const { efectivo, efectivoVerificado, saldoConfirmado, deudaPersonal, devoluciones, cuenta } = saldos;
  const banco = cuenta.estado === "disponible" ? cuenta.disponible
    : saldoConfirmado ?? (cuenta.estado === "reporte" ? cuenta.disponible : null);
  const total = banco === null || efectivo === null ? null : banco + efectivo;
  const verificado = (cuenta.estado === "disponible" || saldoConfirmado !== null) && efectivoVerificado;
  const iva = datos.ivaMensualPendiente ?? null;
  const reintegros = deudaPersonal === null ? null : Math.max(deudaPersonal, caja.porReembolsar);
  const proveedores = caja.fidesPendiente + caja.marcosPendientes + caja.terrenoPendiente;
  const compromisos = reintegros === null || devoluciones === null || iva === null
    ? null : proveedores + reintegros + iva + devoluciones;
  const libreHoy = total === null || compromisos === null ? null : total - compromisos;
  return {
    banco, total, verificado, proveedores, reintegros, iva, devoluciones, compromisos, libreHoy,
    libreAlCobrar: libreHoy === null ? null : libreHoy + n.porCobrar,
  };
}

export function disponibleDelReparto(datos: Datos, saldos: Saldos) {
  const { caja } = datos;
  const { libreHoy, verificado, reintegros } = resumenCajaDelReparto(datos, saldos);
  if (datos.retirosSinAsignar || libreHoy === null || !verificado || reintegros === null) return null;
  return caja.pagableConCaja(reintegros > 0 ? -caja.comisionPendiente : libreHoy - caja.comisionPendiente);
}

// Registra un pago ya efectuado. El banco puede haber procesado la salida
// antes de que administración la anote. El límite es lo cobrado en Lentia.
export function sueldosRegistrables(datos: Datos) {
  return datos.caja.pagableConCaja(datos.caja.saldoTrasPagos);
}
