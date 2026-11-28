import Link from "next/link";
import CabeceraPagina from "@/components/cabecera-pagina";
import { exigirRolPagina } from "@/lib/autorizacion";
import { cargarCompraMarcos } from "@/lib/cargar-compra-marcos";
import { proveedorCompraMarco, type FilaCompraMarcos } from "@/lib/compra-marcos";
import { leerTodas } from "@/lib/leer-todas";
import AgregarMarco, { type MarcoManual } from "./agregar-marco";
import AnotarCompra from "./anotar-compra";

type Grupo = { automaticas: FilaCompraMarcos[]; manuales: MarcoManual[] };
type Historial = NonNullable<Awaited<ReturnType<typeof cargarCompraMarcos>>["historial"]>;

const prioritarios = ["MercaVisión", "Fides"];
const icono = <span aria-hidden="true" className="ml-1 shrink-0 text-xs text-tinta-suave group-open:rotate-180">▼</span>;

function totales(grupo: Grupo) {
  const porComprar = grupo.automaticas.reduce((suma, fila) => suma + (fila.comprado ? 0 : fila.porComprar ?? 0), 0)
    + grupo.manuales.reduce((suma, fila) => suma + (fila.comprado ? 0 : fila.cantidad), 0);
  const porContar = grupo.automaticas.reduce((suma, fila) => suma + (fila.porComprar === null ? fila.pedidos : 0), 0);
  return { porComprar, porContar };
}

function HistorialCompra({ historial }: { historial: Historial | null }) {
  return <details className="rounded-lg border border-tinta/10 px-3 py-2">
    <summary className="cursor-pointer text-sm font-semibold">Compras y ventas por código</summary>
    {historial ? <>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-tinta-suave">
        {historial.facturas.map(([folio, unidades]) => <p key={folio}>Factura {folio} · <b>{unidades}</b> marcos</p>)}
      </div>
      {historial.codigos.length > 0 ? <div className="mt-2 max-h-80 overflow-auto">
        <table className="w-full text-sm tabular-nums">
          <thead className="sticky top-0 bg-white text-xs text-tinta-suave">
            <tr>
              <th scope="col" className="py-2 text-left">Código</th>
              <th scope="col" className="px-1 text-right">Comprados</th>
              <th scope="col" className="px-1 text-right">Vendidos</th>
              <th scope="col" className="px-1 text-right">Saldo</th>
            </tr>
          </thead>
          <tbody>
            {historial.codigos.map(fila => <tr key={fila.codigo} className="border-t border-tinta/10">
              <th scope="row" className="py-2 text-left font-medium">{fila.codigo}</th>
              <td className="px-1 text-right">{fila.comprados}</td>
              <td className="px-1 text-right">{fila.vendidos}</td>
              <td className={`px-1 text-right font-semibold ${(fila.saldo ?? 0) < 0 ? "text-red-800" : ""}`}>{fila.saldo ?? "—"}</td>
            </tr>)}
          </tbody>
        </table>
      </div> : <p className="mt-2 text-sm text-tinta-suave">Sin movimientos registrados.</p>}
      {historial.codigos.length > 0 && <p className="mt-2 text-xs text-tinta-suave">Compras con factura y ventas con movimiento de stock.</p>}
    </> : <p className="mt-2 text-sm text-tinta-suave">Historial temporalmente no disponible.</p>}
  </details>;
}

function ListaProveedor({ nombre, grupo, historial }: { nombre: string; grupo: Grupo; historial?: Historial | null }) {
  const { porComprar, porContar } = totales(grupo);
  return <details open={nombre === "MercaVisión"} className="group rounded-2xl border border-tinta/10 bg-white">
    <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
      <span className="min-w-0">
        <span className="block text-base font-bold">{nombre}</span>
        {porContar > 0 && <span className="block text-xs text-tinta-suave">{porContar} por contar</span>}
      </span>
      <span className="flex shrink-0 items-center gap-2">
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ${porComprar > 0 ? "bg-amber-100 text-amber-950" : "bg-crema text-tinta-suave"}`}>
          {porComprar} por comprar
        </span>
        {icono}
      </span>
    </summary>
    <div className="space-y-3 border-t border-tinta/10 px-4 py-3">
      {!grupo.automaticas.length && !grupo.manuales.length && (
        <p className="text-sm text-tinta-suave">Sin compras pendientes.</p>
      )}
      {(grupo.automaticas.length > 0 || grupo.manuales.length > 0) && <ul className="divide-y divide-tinta/10">
        {grupo.automaticas.map(fila => <li key={fila.clave} className="py-1">
          <details>
            <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 break-words text-sm font-semibold">{fila.codigo}</span>
              <span className="shrink-0 text-sm font-semibold tabular-nums text-brand-dark">
                {fila.comprado ? "Comprado" : fila.porComprar === null ? "Por contar" : fila.porComprar === 0 ? "Cubierto" : `Comprar ${fila.porComprar}`}
              </span>
            </summary>
            <p className="text-xs text-tinta-suave">
              {fila.descripcion && `${fila.descripcion} · `}
              {fila.pedidos} en pedidos · OT {fila.folios.join(", ")}
              {fila.stock !== null && ` · Saldo Lentia ${fila.stock}`}
            </p>
            <AnotarCompra key={`${fila.revision}:${fila.enMano}:${fila.comprado}:${fila.porComprar}`} fila={fila} />
          </details>
        </li>)}
        {grupo.manuales.map(fila => <li key={fila.id} className="py-1">
          <details>
            <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 break-words text-sm font-semibold">{fila.codigo}</span>
              <span className="shrink-0 text-sm font-semibold tabular-nums text-brand-dark">
                {fila.comprado ? "Comprado" : `Comprar ${fila.cantidad}`}
              </span>
            </summary>
            <AgregarMarco key={`${fila.cantidad}:${fila.comprado}`} fila={fila} />
          </details>
        </li>)}
      </ul>}
      {nombre === "Fides" && <details className="rounded-lg bg-crema-claro px-3 py-2">
        <summary className="cursor-pointer text-sm font-semibold text-brand-dark">Agregar código</summary>
        <div className="mt-2"><AgregarMarco proveedorFijo="Fides" /></div>
      </details>}
      {nombre === "MercaVisión" && <HistorialCompra historial={historial ?? null} />}
    </div>
  </details>;
}

export default async function ListaCompraMarcos() {
  const { supabase, tenantId } = await exigirRolPagina(["admin", "ventas"]);
  const cabecera = <CabeceraPagina seccion="Inventario" titulo="Compra de marcos" acciones={
    <Link href="/inventario" className="rounded-lg border bg-white px-3 py-2 text-sm font-semibold">Inventario</Link>
  } />;
  const [resultado, manualesRes] = await Promise.all([
    cargarCompraMarcos(supabase, tenantId, true).catch(() => null),
    leerTodas((a, b) => supabase.from("lista_compra_marcos_manuales").select("id,codigo,proveedor,cantidad,comprado")
      .eq("tenant_id", tenantId).order("comprado").order("proveedor").order("codigo").order("id").range(a, b)),
  ]);
  if (!resultado || manualesRes.error) return <div className="space-y-4">{cabecera}
    <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm font-semibold text-red-900">
      No se pudo cargar la lista. Recarga para volver a intentar.
    </p>
  </div>;

  const grupos = new Map<string, Grupo>();
  function grupoDe(proveedor: string) {
    const nombre = proveedorCompraMarco(proveedor);
    const grupo = grupos.get(nombre) ?? { automaticas: [], manuales: [] };
    grupos.set(nombre, grupo);
    return grupo;
  }
  for (const proveedor of prioritarios) grupoDe(proveedor);
  for (const fila of resultado.filas) {
    if (fila.porComprar !== 0 || fila.stock === null) grupoDe(fila.proveedor).automaticas.push(fila);
  }
  for (const fila of manualesRes.data) grupoDe(fila.proveedor).manuales.push(fila);
  const otros = [...grupos].filter(([nombre]) => !prioritarios.includes(nombre));
  const porRevisar = resultado.revisar;

  return <div className="mx-auto max-w-5xl space-y-3 pb-6">
    {cabecera}
    <div className="grid items-start gap-3 md:grid-cols-2">
      {prioritarios.map(nombre => <ListaProveedor key={nombre} nombre={nombre} grupo={grupos.get(nombre)!}
        historial={nombre === "MercaVisión" ? resultado.historial : undefined} />)}
    </div>
    <details className="rounded-xl border border-tinta/10 bg-white p-3">
      <summary className="cursor-pointer text-sm font-semibold">Otros proveedores</summary>
      <div className="mt-3 space-y-3">
        {otros.map(([nombre, grupo]) => <ListaProveedor key={nombre} nombre={nombre} grupo={grupo} />)}
        <details className="rounded-lg bg-crema-claro p-3">
          <summary className="cursor-pointer text-sm font-semibold text-brand-dark">Agregar a mano</summary>
          <div className="mt-2"><AgregarMarco proveedores={[...grupos.keys()]} /></div>
        </details>
      </div>
    </details>
    {porRevisar.length > 0 && <details className="rounded-xl border border-amber-200 bg-amber-50 p-3">
      <summary className="cursor-pointer text-sm font-semibold text-amber-950">Revisar códigos · {porRevisar.length}</summary>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {porRevisar.map(fila => <li key={`${fila.orden}:${fila.par}`} className="rounded-lg bg-white p-3 text-sm">
          <Link href={`/ot/${fila.orden}#corregir-ot`} className="font-bold text-brand-dark underline">OT #{fila.folio}</Link>
          <span> · Par {fila.par}{fila.sede ? ` · ${fila.sede}` : ""}</span>
          <p className="mt-1">{[fila.codigo, fila.descripcion].filter(Boolean).join(" · ")}</p>
          <p className="mt-1 text-amber-950">{fila.motivo}</p>
        </li>)}
      </ul>
    </details>}
  </div>;
}
