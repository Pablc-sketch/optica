import Link from "next/link";
import { notFound } from "next/navigation";
import { exigirRolPagina } from "@/lib/autorizacion";
import { clp } from "@/lib/clp";
import { leerTodas } from "@/lib/leer-todas";
import { diaEnChile, fechaConDia, fechaLegible, hoyEnChile } from "@/lib/fechas";
import { mercadoPagoConfigurado } from "@/lib/mercadopago-sync";
import { armarEntrega, cobradoEnDia, type VentaEntrega } from "@/lib/entrega-operativo";
import ListaEntrega from "./lista-entrega";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Proceso de entrega de un operativo: se abre el día que se van a entregar
// los lentes y trae a todas las personas de esa sede, con cuánto deben y
// los botones para cobrar y entregar. Lo que deben se calcula de la venta y
// sus abonos, igual que en la caja.
export default async function EntregaOperativo({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, tenantId } = await exigirRolPagina(["admin", "ventas"]);

  const [opRes, ventasRes, devRes] = await Promise.all([
    supabase.from("operativos")
      .select("id,nombre,fecha,fecha_entrega_estimada,hora_entrega,lugar_entrega,direccion")
      .eq("tenant_id", tenantId).eq("id", id).maybeSingle(),
    leerTodas((a, b) => supabase.from("ventas")
      .select("id,total,anulada,pacientes:paciente_id(nombre,telefono),pagos_abonos(monto,fecha),venta_items(descripcion,ot_id,ordenes_trabajo:ot_id(id,folio,estado,tipo_lente,tipo_lente_2,par_cancelado))")
      .eq("tenant_id", tenantId).eq("operativo_id", id).order("id").range(a, b)),
    leerTodas((a, b) => supabase.from("devoluciones_venta")
      .select("venta_id,monto,devuelto_en").eq("tenant_id", tenantId).not("devuelto_en", "is", null).order("abono_id").range(a, b)),
  ]);
  if (opRes.error) throw opRes.error;
  if (!opRes.data) notFound();
  const op = opRes.data;

  if (ventasRes.error || devRes.error) {
    return <div className="mx-auto max-w-3xl">
      <p role="alert" className="rounded-xl bg-red-100 px-4 py-3 text-sm font-semibold text-red-800">
        No se pudo cargar la entrega. Recarga para reintentar.
      </p>
    </div>;
  }

  const devueltoPorVenta = new Map<string, number>();
  for (const d of (devRes.data ?? []) as { venta_id: string; monto: number }[]) {
    devueltoPorVenta.set(d.venta_id, (devueltoPorVenta.get(d.venta_id) ?? 0) + Number(d.monto));
  }
  const ventas = ((ventasRes.data ?? []) as unknown as VentaEntrega[])
    .map(v => ({ ...v, devoluciones: devueltoPorVenta.get(v.id) ?? 0 }));
  const { personas, anuladasConPago, totales } = armarEntrega(ventas);
  const hoy = hoyEnChile();
  const cobradoHoy = cobradoEnDia(ventas, hoy, diaEnChile);
  const porEntregar = totales.paresListos;

  const cuando = [
    op.fecha_entrega_estimada ? fechaConDia(op.fecha_entrega_estimada) : null,
    op.hora_entrega,
    op.lugar_entrega ?? op.direccion,
  ].filter(Boolean).join(" · ");

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <div>
        <Link href={`/operativos/${id}`} className="text-sm text-tinta-suave underline">← {op.nombre}</Link>
        <h1 className="mt-1 text-2xl font-bold">Entrega · {op.nombre}</h1>
        <p className="text-sm text-tinta-suave">
          Operativo {fechaLegible(op.fecha)}{cuando && ` · Entrega ${cuando}`}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-tinta-suave">Por cobrar</p>
          <p className="text-2xl font-bold text-red-700 tabular-nums">{clp(totales.porCobrar)}</p>
          <p className="text-xs text-tinta-suave">{totales.deudores} {totales.deudores === 1 ? "persona debe" : "personas deben"}</p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-tinta-suave">Por entregar</p>
          <p className="text-2xl font-bold text-emerald-700 tabular-nums">{porEntregar}</p>
          <p className="text-xs text-tinta-suave">{porEntregar === 1 ? "par listo" : "pares listos"}</p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-tinta-suave">Entregados</p>
          <p className="text-2xl font-bold tabular-nums">{totales.paresEntregados} de {totales.pares}</p>
          <p className="text-xs text-tinta-suave">{totales.paresEnProceso > 0 ? `${totales.paresEnProceso} aún en proceso` : "pares"}</p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-tinta-suave">Cobrado hoy</p>
          <p className="text-2xl font-bold tabular-nums">{clp(cobradoHoy)}</p>
          <p className="text-xs text-tinta-suave">en esta entrega</p>
        </div>
      </div>

      <details className="rounded-2xl bg-white p-4 text-sm shadow-sm">
        <summary className="cursor-pointer font-semibold">Revisión de montos</summary>
        <table className="mt-2 w-full tabular-nums">
          <tbody>
            <tr><td className="py-1">Vendido en lentes ({totales.personas} {totales.personas === 1 ? "venta" : "ventas"})</td><td className="text-right">{clp(totales.vendido)}</td></tr>
            <tr><td className="py-1">Abonos registrados</td><td className="text-right">−{clp(totales.pagado)}</td></tr>
            <tr className="border-t font-bold"><td className="py-1.5">Por cobrar</td><td className="text-right">{clp(totales.porCobrar)}</td></tr>
          </tbody>
        </table>
        <p className="mt-1 text-xs text-tinta-suave">Cada saldo es el total de la venta menos sus abonos. Las ventas anuladas no se cobran.</p>
      </details>

      {anuladasConPago.length > 0 && (
        <section className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
          <p className="font-semibold text-amber-950">Ventas anuladas con plata recibida (no se cobran ni se entregan)</p>
          <ul className="mt-1 space-y-1">
            {anuladasConPago.map(a => <li key={a.ventaId}>
              <Link href={`/ventas/${a.ventaId}`} className="underline">{a.nombre}</Link>
              {" · "}pagó {clp(a.pagado)}{a.devuelto > 0 ? `, devuelto ${clp(a.devuelto)}` : ", sin devolución registrada"}
            </li>)}
          </ul>
        </section>
      )}

      {personas.length === 0
        ? <p className="rounded-2xl bg-white p-6 text-center font-semibold">Este operativo no tiene ventas de lentes.</p>
        : <ListaEntrega personas={personas} mercadoPago={mercadoPagoConfigurado(tenantId)} />}
    </div>
  );
}
