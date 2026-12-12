import CabeceraPagina from "@/components/cabecera-pagina";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import BotonImprimir from "@/components/boton-imprimir";
import { distanciaCristal, dpParaPedido, indicacionesDePedido } from "@/lib/cristales";
import { ESTADOS_PEDIDO_CRISTALES } from "@/lib/entregas";
import {
  ZONA_CHILE,
  diaEnChile,
  fechaLegible,
  finDelDia,
  hoyEnChile,
  inicioDelDia,
  restarDias,
} from "@/lib/fechas";

// Hoja de pedido de cristales (como la hoja LABORATORIO del SGO Excel).
// Neutra y sin logo: sirve para pedir a cualquier proveedor.
//
// El flujo real: los cristales "de stock" y los "de laboratorio" van al
// mismo distribuidor pero en cajas separadas (una la resuelve con
// existencias propias del distribuidor, la otra la manda a fabricar) — así
// que cada origen necesita su propia hoja para imprimir y meter en su caja,
// no una hoja mezclada.
//
// Por default se muestra lo pendiente (todavía no volvió del distribuidor,
// es decir sigue en "recepción" o "laboratorio"): apenas se registra una
// venta aparece acá solo, y al avanzar la OT a "montaje" desaparece sola,
// sin que nadie tenga que acordarse de un rango de fechas. El filtro por
// fecha queda como pestaña aparte para reimprimir algo puntual o revisar
// un período ya cerrado.

const ORIGENES = [
  { valor: "laboratorio" as const, etiqueta: "Laboratorio", titulo: "Pedido de laboratorio" },
  { valor: "stock" as const, etiqueta: "Stock", titulo: "Pedido de stock" },
];

function fmtOjo(esf: number | null, cil: number | null, eje: number | null): string {
  if (esf === null && cil === null) return "—";
  const partes: string[] = [];
  if (esf !== null) partes.push(`Esf ${esf > 0 ? "+" : ""}${Number(esf).toFixed(2)}`);
  if (cil !== null) partes.push(`Cil ${cil > 0 ? "+" : ""}${Number(cil).toFixed(2)}`);
  if (eje !== null) partes.push(`Eje ${eje}°`);
  return partes.join(" ");
}

export default async function LaboratorioPage({
  searchParams,
}: {
  searchParams: Promise<{ origen?: string; modo?: string; desde?: string; hasta?: string }>;
}) {
  const params = await searchParams;
  const origen = params.origen === "stock" ? "stock" : "laboratorio";
  const modoFecha = params.modo === "fecha";

  const hasta = params.hasta || hoyEnChile();
  const desde = params.desde || restarDias(hasta, 7);

  const supabase = await createClient();
  const paresDelOrigen = [
    `and(origen_cristal.eq.${origen},or(par_cancelado.is.null,par_cancelado.eq.2))`,
    `and(origen_cristal_2.eq.${origen},or(tipo_lente_2.not.is.null,tratamiento_2.not.is.null),or(par_cancelado.is.null,par_cancelado.eq.1))`,
  ].join(",");

  let query = supabase
    .from("ordenes_trabajo")
    .select(
      `folio, fecha_ingreso, tipo_lente, rango_receta, tratamiento, posicion, tipo_lente_2, tratamiento_2, posicion_2,
       origen_cristal, origen_cristal_2, par_cancelado, filtro_ambar, filtro_ambar_2,
       diseno_laboratorio, diseno_laboratorio_2, marco_propio, marco_propio_2, marco_descripcion, marco_descripcion_2, marco_codigo, marco_codigo_2,
       pacientes:paciente_id (nombre),
       recetas:receta_id (od_esfera, od_cilindro, od_eje, od_add, oi_esfera, oi_cilindro, oi_eje, oi_add, dp, altura),
       productos:armazon_producto_id (sku, nombre, marca, color),
       productos_2:armazon_producto_id_2 (sku, nombre, marca, color)`
    )
    // Cada cristal de la orden va en la hoja de SU origen: lejos de stock y
    // cerca tallado son dos pedidos distintos. Antes se filtraba solo por el
    // primero, y el segundo par salía en la hoja equivocada (o en ninguna).
    .neq("estado", "cancelado")
    .or(paresDelOrigen);

  query = modoFecha
    ? // Los límites llevan el desfase de Chile. Sin él, Postgres interpreta
      // la hora como UTC y deja fuera las órdenes de la tarde.
      query.gte("fecha_ingreso", inicioDelDia(desde)).lte("fecha_ingreso", finDelDia(hasta))
    : query.in("estado", ESTADOS_PEDIDO_CRISTALES);

  const [otsRes, tenantRes, ultimaRes, nombresLabRes] = await Promise.all([
    query.order("folio", { ascending: true }),
    supabase.from("tenants").select("nombre_comercial").single(),
    // Para poder decir "hay órdenes, pero fuera de este período" en vez de
    // dejar la hoja vacía sin explicación (solo aplica en modo fecha).
    modoFecha
      ? supabase
          .from("ordenes_trabajo")
          .select("fecha_ingreso")
          .neq("estado", "cancelado")
          .or(paresDelOrigen)
          .order("fecha_ingreso", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    // Cómo pide el laboratorio cada cristal en su catálogo: el material
    // (de stock o de tallado) y, si se escribió a mano, el nombre libre.
    supabase
      .from("costos_cristales")
      .select("tipo_lente, tratamiento, nombre_laboratorio, material_stock, material_laboratorio"),
  ]);
  if (otsRes.error) throw new Error("No se pudo cargar el pedido de cristales.");

  // Un solo registro por tipo + tratamiento (no cambia según el rango).
  type NombreLab = { nombre: string | null; matStock: string | null; matLab: string | null };
  const nombreLab = new Map<string, NombreLab>();
  for (const c of nombresLabRes.data ?? []) {
    nombreLab.set(`${c.tipo_lente}|${c.tratamiento}`, {
      nombre: c.nombre_laboratorio,
      matStock: c.material_stock,
      matLab: c.material_laboratorio,
    });
  }

  // Lo que va impreso en la línea del pedido. El laboratorio no entiende
  // los nombres internos con que se vende acá ("Multifocal Filtro Azul"):
  // pide los de SU catálogo. Y en un multifocal o bifocal no basta el
  // material — hay varios diseños al mismo material y a precios muy
  // distintos, así que el pedido tiene que decir cuál se está pidiendo
  // (MULTIFOCAL ADVANCE no es lo mismo que MULTIFOCAL CONFORT).
  const fmtCristal = (tipo: string | null, tratamiento: string | null, diseno: string | null, filtroAmbar = false) => {
    const ref = nombreLab.get(`${tipo}|${tratamiento}`);
    const material = origen === "stock" ? ref?.matStock : ref?.matLab;
    const base = ref?.nombre ? [ref.nombre] : [diseno, material];
    // Color del fotocromático/polarizado y filtro azul, que el nombre del
    // material de Fides no dice (ver indicacionesDePedido).
    const indicaciones = indicacionesDePedido(tratamiento, `${ref?.nombre ?? ""} ${material ?? ""}`, filtroAmbar);
    return [...base, ...indicaciones].filter(Boolean).join(" · ") || tratamiento || "—";
  };

  const ots = otsRes.data ?? [];
  const nombreOptica = tenantRes.data?.nombre_comercial ?? "";
  const tituloOrigen = ORIGENES.find((o) => o.valor === origen)!;

  const ultimaFecha = ultimaRes.data?.fecha_ingreso ? diaEnChile(ultimaRes.data.fecha_ingreso) : null;
  const hayFueraDelPeriodo = modoFecha && ots.length === 0 && ultimaFecha !== null;

  const conParam = (extra: Record<string, string>) => {
    const p = new URLSearchParams({ origen, ...(modoFecha ? { modo: "fecha", desde, hasta } : {}), ...extra });
    return `/laboratorio?${p.toString()}`;
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <CabeceraPagina seccion="Administración" titulo="Pedido de cristales" />
        <BotonImprimir />
      </div>

      <div className="flex flex-wrap items-center gap-1.5 print:hidden">
        {ORIGENES.map((o) => (
          <Link
            key={o.valor}
            href={conParam({ origen: o.valor })}
            className={`rounded-full px-3 py-1.5 text-sm font-semibold transition ${
              origen === o.valor ? "bg-brand text-white" : "bg-crema-claro text-tinta-suave hover:bg-white"
            }`}
          >
            {o.etiqueta}
          </Link>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 print:hidden">
        <Link
          href={conParam({ modo: "pendientes" })}
          className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
            !modoFecha ? "bg-brand/15 text-brand-dark" : "bg-crema-claro text-tinta-suave hover:bg-white"
          }`}
        >
          Pendientes
        </Link>
        <Link
          href={conParam({ modo: "fecha" })}
          className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
            modoFecha ? "bg-brand/15 text-brand-dark" : "bg-crema-claro text-tinta-suave hover:bg-white"
          }`}
        >
          Por fecha
        </Link>

        {modoFecha && (
          <>
            <form className="flex flex-wrap items-center gap-2" action="/laboratorio">
              <input type="hidden" name="origen" value={origen} />
              <input type="hidden" name="modo" value="fecha" />
              <label className="flex items-center gap-1 text-sm">
                Desde
                <input type="date" name="desde" defaultValue={desde} className="rounded-lg border border-tinta-suave/30 bg-white px-2 py-1.5 text-sm outline-none focus:border-brand" />
              </label>
              <label className="flex items-center gap-1 text-sm">
                Hasta
                <input type="date" name="hasta" defaultValue={hasta} className="rounded-lg border border-tinta-suave/30 bg-white px-2 py-1.5 text-sm outline-none focus:border-brand" />
              </label>
              <button className="rounded-lg bg-brand/10 px-3 py-1.5 text-sm font-semibold text-brand-dark transition hover:bg-brand hover:text-white">
                Filtrar
              </button>
            </form>
            {[
              { dias: 7, texto: "Últimos 7 días" },
              { dias: 30, texto: "Últimos 30 días" },
              { dias: 365, texto: "Último año" },
            ].map((r) => (
              <Link
                key={r.dias}
                href={conParam({ modo: "fecha", desde: restarDias(hoyEnChile(), r.dias), hasta: hoyEnChile() })}
                className="rounded-full bg-crema-claro px-3 py-1.5 text-xs font-medium text-tinta-suave transition hover:bg-brand hover:text-white"
              >
                {r.texto}
              </Link>
            ))}
          </>
        )}
      </div>

      {hayFueraDelPeriodo && (
        <div className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-900 print:hidden">
          No hay órdenes de {tituloOrigen.etiqueta.toLowerCase()} en el período elegido ({fechaLegible(desde)}{" "}
          al {fechaLegible(hasta)}), pero sí las hay fuera de él: la más reciente es del{" "}
          <b>{fechaLegible(ultimaFecha!)}</b>.{" "}
          <Link href={conParam({ modo: "fecha", desde: ultimaFecha!, hasta: hoyEnChile() })} className="font-semibold underline">
            Ver desde esa fecha
          </Link>
        </div>
      )}

      {/* Hoja imprimible: texto plano, sin logo ni colores de marca */}
      <div className="rounded-2xl bg-white p-5 shadow-sm print:rounded-none print:p-0 print:shadow-none">
        <div className="mb-4 border-b border-neutral-300 pb-3 text-neutral-900">
          <h2 className="text-lg font-bold uppercase tracking-wide">{tituloOrigen.titulo}</h2>
          <p className="text-sm">
            Solicitante: {nombreOptica} ·{" "}
            {modoFecha ? (
              <>Período: {fechaLegible(desde)} al {fechaLegible(hasta)} · </>
            ) : (
              "Pendientes de recibir · "
            )}
            Emitido: {new Date().toLocaleDateString("es-CL", { timeZone: ZONA_CHILE })}
          </p>
        </div>

        {ots.length === 0 ? (
          <p className="text-sm text-neutral-500">
            {modoFecha
              ? `No hay órdenes de ${tituloOrigen.etiqueta.toLowerCase()} en este período.`
              : `No hay cristales de ${tituloOrigen.etiqueta.toLowerCase()} pendientes de recibir.`}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-200 border-collapse text-xs text-neutral-900">
              <thead>
                <tr className="border-b-2 border-neutral-400 text-left">
                  <th className="py-1.5 pr-2">OT</th>
                  <th className="py-1.5 pr-2">Paciente</th>
                  <th className="py-1.5 pr-2">OD (ojo derecho)</th>
                  <th className="py-1.5 pr-2">OI (ojo izquierdo)</th>
                  <th className="py-1.5 pr-2">ADD</th>
                  <th className="py-1.5 pr-2">DP</th>
                  <th className="py-1.5 pr-2">Altura</th>
                  <th className="py-1.5 pr-2">Marco</th>
                  <th className="py-1.5 pr-2">Para</th>
                  <th className="py-1.5 pr-2">Tipo lente</th>
                  <th className="py-1.5">Cristal / Tratamiento</th>
                </tr>
              </thead>
              <tbody>
                {ots.flatMap((ot) => {
                  const r = ot.recetas as unknown as {
                    od_esfera: number | null; od_cilindro: number | null; od_eje: number | null; od_add: number | null;
                    oi_esfera: number | null; oi_cilindro: number | null; oi_eje: number | null; oi_add: number | null;
                    dp: number | null; altura: number | null;
                  } | null;
                  const marco = ot.productos as unknown as { sku: string | null; nombre: string; marca: string | null; color: string | null } | null;
                  const marco2 = ot.productos_2 as unknown as { sku: string | null; nombre: string; marca: string | null; color: string | null } | null;
                  const add = r?.od_add ?? r?.oi_add ?? null;
                  // Un Monofocal de cerca se talla con la esfera de lejos MÁS
                  // la adición: se muestra ya sumada para que el laboratorio no
                  // tenga que calcularla (ni equivocarse) leyendo el ADD aparte.
                  const celdasOjos = (posicion: string | null) => {
                    const esCerca = posicion === "cerca";
                    const sumar = (esf: number | null | undefined, addOjo: number | null | undefined) =>
                      esCerca && esf !== null && esf !== undefined ? esf + (addOjo ?? 0) : (esf ?? null);
                    return (
                      <>
                        <td className="py-1.5 pr-2 whitespace-nowrap">
                          {fmtOjo(sumar(r?.od_esfera, r?.od_add), r?.od_cilindro ?? null, r?.od_eje ?? null)}
                          {esCerca && <span className="ml-1 text-neutral-500">(c/ADD)</span>}
                        </td>
                        <td className="py-1.5 pr-2 whitespace-nowrap">
                          {fmtOjo(sumar(r?.oi_esfera, r?.oi_add), r?.oi_cilindro ?? null, r?.oi_eje ?? null)}
                          {esCerca && <span className="ml-1 text-neutral-500">(c/ADD)</span>}
                        </td>
                        <td className="py-1.5 pr-2">{add !== null ? `+${Number(add).toFixed(2)}` : "—"}</td>
                        <td className="py-1.5 pr-2">{dpParaPedido(r?.dp ?? null, posicion, origen) ?? "—"}</td>
                        <td className="py-1.5 pr-2">{r?.altura ?? "—"}</td>
                      </>
                    );
                  };
                  // Solo el Monofocal necesita decir lejos/cerca: en un
                  // Bifocal/Multifocal el mismo cristal cubre las dos.
                  const celdaPara = (tipo: string | null, posicion: string | null) => {
                    const distancia = distanciaCristal(tipo, posicion);
                    if (!distancia) return <td className="py-1.5 pr-2 font-bold text-red-700">⚠ FALTA</td>;
                    return <td className="py-1.5 pr-2 font-bold uppercase">{distancia}</td>;
                  };
                  const nombrePaciente = (ot.pacientes as unknown as { nombre: string } | null)?.nombre ?? "—";
                  const fmtMarco = (m: typeof marco, propio: boolean, descrito: string | null, codigo: string | null) => {
                    if (propio) return [codigo, "Marco propio del paciente"].filter(Boolean).join(" · ");
                    const referencia = [codigo ?? m?.sku, m?.color].filter(Boolean).join(" ") || m?.nombre;
                    return [referencia, descrito ? `Marco ${descrito}` : ""].filter(Boolean).join(" · ") || "—";
                  };
                  const vaPrimero = ot.par_cancelado !== 1 && ot.origen_cristal === origen;
                  const tieneSegundo = ot.par_cancelado !== 2 && Boolean(ot.tipo_lente_2 || ot.tratamiento_2) && ot.origen_cristal_2 === origen;
                  const filas = [];
                  if (vaPrimero) filas.push(
                    <tr key={`${ot.folio}-1`} className="border-b border-neutral-200 align-top">
                      <td className="py-1.5 pr-2 font-bold">#{ot.folio}</td>
                      <td className="py-1.5 pr-2">{nombrePaciente}</td>
                      {celdasOjos(ot.posicion)}
                      <td className="py-1.5 pr-2">{fmtMarco(marco, ot.marco_propio, ot.marco_descripcion, ot.marco_codigo)}</td>
                      {celdaPara(ot.tipo_lente, ot.posicion)}
                      {/* Solo el tipo de lente: el rango de receta es una
                          clasificación interna de costo, el laboratorio no
                          la usa ni la necesita para fabricar. */}
                      <td className="py-1.5 pr-2">{ot.tipo_lente}</td>
                      <td className="py-1.5">{fmtCristal(ot.tipo_lente, ot.tratamiento, ot.diseno_laboratorio, ot.filtro_ambar === true)}</td>
                    </tr>
                  );
                  if (tieneSegundo) {
                    filas.push(
                      <tr key={`${ot.folio}-2`} className="border-b-2 border-neutral-300 align-top bg-neutral-50">
                        <td className={`py-1.5 pr-2 font-bold ${vaPrimero ? "text-neutral-400" : ""}`}>
                          {vaPrimero ? "↳ " : ""}#{ot.folio}
                        </td>
                        <td className="py-1.5 pr-2 text-neutral-500">
                          {nombrePaciente}
                          {ot.par_cancelado !== 1 && (vaPrimero ? " (2° par, mismo pedido)" : " (2° par — el 1° va en la otra hoja)")}
                        </td>
                        {celdasOjos(ot.posicion_2)}
                        <td className="py-1.5 pr-2">{fmtMarco(marco2, ot.marco_propio_2, ot.marco_descripcion_2, ot.marco_codigo_2)}</td>
                        {celdaPara(ot.tipo_lente_2, ot.posicion_2)}
                        <td className="py-1.5 pr-2">{ot.tipo_lente_2}</td>
                        <td className="py-1.5">{fmtCristal(ot.tipo_lente_2, ot.tratamiento_2, ot.diseno_laboratorio_2, ot.filtro_ambar_2 === true)}</td>
                      </tr>
                    );
                  }
                  return filas;
                })}
              </tbody>
            </table>
          </div>
        )}

        <p className="mt-4 text-xs text-neutral-500 print:text-neutral-700">
          Total de órdenes: {ots.length}
        </p>
      </div>
    </div>
  );
}

