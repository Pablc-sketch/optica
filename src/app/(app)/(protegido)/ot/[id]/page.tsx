import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import BotonImprimir from "@/components/boton-imprimir";
import CajaFormulario from "@/components/caja-formulario";
import EliminarOT from "../eliminar-ot";
import EmpaqueOT from "./empaque-ot";
import { actualizarOT, cambiarCristalOT, cambiarMarcoOT, cambiarParOT } from "@/lib/actions/ot";
import Link from "next/link";
import { lineaDeDescripcion } from "@/lib/cambio-marco";
import { leerRecargosMarcos, nivelesMarcoDisponibles, nombreNivelMarco } from "@/lib/niveles-marco";
import { precioListaMarco } from "@/lib/recargos-venta";
import { cargarCatalogoParaCotizar } from "@/lib/catalogo-laboratorio";
import { claveCristal, cotizarCambioCristal, posicionDelCambio } from "@/lib/cambio-cristal";
import { leerFiltroAmbar } from "@/lib/filtro-ambar";
import { ESTADOS_PEDIDO_CRISTALES } from "@/lib/entregas";
import { clp } from "@/lib/clp";
import { formatearRut } from "@/lib/rut";
import { formatearTelefono } from "@/lib/formato";
import { diaEnChile, fechaLegible } from "@/lib/fechas";
import { distanciaCristal } from "@/lib/cristales";
import { resumenAccesorios } from "@/lib/empaque";

// Detalle imprimible de la orden de trabajo: receta completa, paciente
// con RUT, tipo de lente, cristal/tratamiento, altura, DP y código del
// marco. Es el documento que acompaña el trabajo dentro de la óptica.

const ESTADOS: Record<string, string> = {
  recepcion: "Recepción",
  laboratorio: "Laboratorio",
  montaje: "Montaje",
  listo: "Listo",
  entregado: "Entregado",
};

function fmtD(v: number | null): string {
  if (v === null) return "—";
  return (v > 0 ? "+" : "") + Number(v).toFixed(2);
}

type Marco = { sku: string | null; nombre: string; marca: string | null; color: string | null };

function ElegirMarcoInventario({ sufijo, armazonId, propio, armazones }: {
  sufijo: "" | "_2"; armazonId: string | null; propio: boolean; armazones: (Marco & { id: string })[];
}) {
  return <details className="rounded-lg border border-tinta-suave/20 p-2">
    <summary className="cursor-pointer text-sm font-semibold text-brand-dark">Elegir del inventario</summary>
    <label className="mt-2 flex flex-col gap-1 text-sm font-medium">
      Marco del inventario
      <select
        name={`armazon_producto_id${sufijo}`}
        defaultValue={armazonId ?? ""}
        className="rounded-lg border border-tinta-suave/30 bg-white px-3 py-2.5 text-base outline-none focus:border-brand"
      >
        <option value="">— Sin marco —</option>
        {armazonId && !armazones.some(p => p.id === armazonId) && <option value={armazonId}>Marco asignado</option>}
        {armazones.map(p => <option key={p.id} value={p.id}>
          {[p.sku && `[${p.sku}]`, p.marca, p.nombre, p.color].filter(Boolean).join(" ")}
        </option>)}
      </select>
    </label>
    <label className="mt-2 flex items-center gap-2 text-sm font-medium">
      <input type="checkbox" name={`marco_propio${sufijo}`} defaultChecked={propio} className="h-4 w-4" />
      El paciente trae su propio marco
    </label>
  </details>;
}

function CampoCodigoMarco({ name, codigo, sku }: {
  name: string; codigo: string | null; sku?: string | null;
}) {
  return <label className="flex flex-col gap-1 text-sm font-medium">
    Código del marco
    <input
      type="text"
      name={name}
      defaultValue={codigo ?? ""}
      placeholder={sku || "Ej. GYS8039"}
      maxLength={80}
      autoComplete="off"
      spellCheck={false}
      className="rounded-lg border border-tinta-suave/30 bg-white px-3 py-2.5 text-base outline-none focus:border-brand"
    />
  </label>;
}

export default async function DetalleOT({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  const [otRes, tenantRes, responsableRes, ventaRes, rolRes, laboratoriosRes] = await Promise.all([
    supabase
      .from("ordenes_trabajo")
      .select(
        `id, folio, estado, tipo_lente, rango_receta, tratamiento, origen_cristal, proveedor_lab_id, posicion,
         armazon_producto_id, marco_propio, tipo_lente_2, rango_receta_2, tratamiento_2, armazon_producto_id_2,
         marco_propio_2, posicion_2, origen_cristal_2, filtro_ambar, filtro_ambar_2, marco_descripcion, marco_descripcion_2, marco_codigo, marco_codigo_2,
         fecha_ingreso, fecha_entrega_estimada, fecha_entrega_real, notas, par_cancelado, updated_at, rango_receta_2,
         pacientes:paciente_id (nombre, rut, telefono, diabetes, hipertension, glaucoma, cirugia_ocular, alergias),
         recetas:receta_id (fecha, tipo, od_esfera, od_cilindro, od_eje, od_add, oi_esfera, oi_cilindro, oi_eje, oi_add, av_od, av_oi, dp, altura, notas),
         productos:armazon_producto_id (sku, nombre, marca, color),
         productos_2:armazon_producto_id_2 (sku, nombre, marca, color)`
      )
      .eq("id", id)
      .single(),
    supabase.from("tenants").select("nombre_comercial, telefono, direccion, logo_url").single(),
    // Quién firma como "responsable óptica" al entregar: el profesional a
    // cargo de la óptica (administrador con título cargado), no quien
    // vendió al mesón — la vendedora puede cambiar, el responsable no.
    supabase
      .from("users")
      .select("nombre, titulo_profesional, registro_profesional")
      .eq("rol", "admin")
      .order("titulo_profesional", { ascending: true, nullsFirst: false })
      .limit(1)
      .maybeSingle(),
    supabase.from("venta_items").select("id", { count: "exact", head: true }).eq("ot_id", id),
    supabase.rpc("jwt_rol"),
    supabase.from("proveedores").select("id, nombre").eq("tipo", "laboratorio").order("nombre"),
  ]);

  const ot = otRes.data;
  if (!ot) notFound();

  // Micas y estuche se leen aparte: si fallan, la orden se ve igual, solo
  // sin la sección de empaque.
  const empaqueRes = await supabase.from("ordenes_trabajo")
    .select("micas_cantidad, micas_tipo, estuche, micas_cantidad_2, micas_tipo_2, estuche_2, accesorios_deducido, accesorios_nota, empaque_marco_ok, empaque_micas_ok, empaque_estuche_ok, empaque_revisado_en")
    .eq("id", id).maybeSingle();
  const empaque = empaqueRes.error ? null : empaqueRes.data;
  const vaCon1 = resumenAccesorios([{ micas: empaque?.micas_cantidad ?? null, tipo: empaque?.micas_tipo ?? null, estuche: empaque?.estuche ?? null }]);
  const vaCon2 = resumenAccesorios([{ micas: empaque?.micas_cantidad_2 ?? null, tipo: empaque?.micas_tipo_2 ?? null, estuche: empaque?.estuche_2 ?? null }]);

  const sePuedeEditarInventario = !ventaRes.error && ventaRes.count === 0 && !rolRes.error
    && ["admin", "clinico", "ventas"].includes(rolRes.data);
  const armazonesRes = sePuedeEditarInventario
    ? await supabase.from("productos").select("id,nombre,marca,color,sku").eq("categoria", "armazon").order("marca")
    : null;
  const sePuedeElegirMarco = sePuedeEditarInventario && !armazonesRes?.error;
  const armazones = armazonesRes?.data ?? [];

  const responsable = responsableRes.data;

  const paciente = ot.pacientes as unknown as {
    nombre: string; rut: string | null; telefono: string | null;
    diabetes: boolean; hipertension: boolean; glaucoma: boolean;
    cirugia_ocular: boolean; alergias: string | null;
  } | null;
  const antecedentes = [
    paciente?.diabetes && "Diabetes",
    paciente?.hipertension && "Hipertensión",
    paciente?.glaucoma && "Glaucoma",
    paciente?.cirugia_ocular && "Cirugía ocular previa",
    paciente?.alergias && `Alergias: ${paciente.alergias}`,
  ].filter(Boolean) as string[];
  const receta = ot.recetas as unknown as {
    fecha: string; tipo: string;
    od_esfera: number | null; od_cilindro: number | null; od_eje: number | null; od_add: number | null;
    oi_esfera: number | null; oi_cilindro: number | null; oi_eje: number | null; oi_add: number | null;
    av_od: string | null; av_oi: string | null; dp: number | null; altura: number | null; notas: string | null;
  } | null;
  const marco = ot.productos as unknown as Marco | null;
  const marco2 = ot.productos_2 as unknown as Marco | null;
  const tieneSegundoCristal = Boolean(ot.tipo_lente_2 || ot.tratamiento_2);
  // "ambos" para Bifocal/Multifocal (un solo cristal cubre las dos
  // distancias); null = Monofocal sin definir, que hay que corregir.
  const distancia1 = distanciaCristal(ot.tipo_lente, ot.posicion);
  const distancia2 = distanciaCristal(ot.tipo_lente_2, ot.posicion_2);
  // Lo que se lee en el papel: "Monofocal lejos" / "Monofocal cerca". Un
  // Bifocal/Multifocal va solo con su nombre, porque el mismo cristal ya
  // cubre las dos distancias y agregarle "ambos" solo confunde al taller.
  const tipoConDistancia = (tipo: string | null, distancia: string | null) => {
    if (!tipo) return "—";
    return distancia === "lejos" || distancia === "cerca" ? `${tipo} ${distancia}` : tipo;
  };
  const controlarPares = ESTADOS_PEDIDO_CRISTALES.includes(ot.estado) && ["admin", "clinico"].includes(rolRes.data);
  const vinculo = controlarPares && tieneSegundoCristal ? await supabase.from("venta_items")
    .select("ventas:venta_id!inner(total,pagos_abonos(monto),venta_items(id,ot_id,cristal_slot,descripcion,cantidad,precio_unitario,descuento,productos:producto_id(categoria)))")
    .eq("ot_id", ot.id).eq("ventas.anulada", false).limit(1).maybeSingle() : null;
  type ItemVenta = { id: string; ot_id: string | null; cristal_slot: number | null; descripcion: string;
    cantidad: number; precio_unitario: number; descuento: number; productos: { categoria: string } | null };
  const venta = vinculo?.data?.ventas as unknown as {
    total: number; pagos_abonos: { monto: number }[]; venta_items: ItemVenta[];
  } | null;
  const pagado = (venta?.pagos_abonos ?? []).reduce((suma, pago) => suma + pago.monto, 0);
  const pendientesDeAjustar = new Set(venta?.venta_items.filter(i => i.ot_id === ot.id).map(i => i.cristal_slot));
  const marcosVenta = venta?.venta_items.filter(i => i.ot_id === null && i.cantidad === 1
    && (i.productos?.categoria === "armazon" || /^marco(?:\s|·|:|$)/i.test(i.descripcion))) ?? [];
  const pares = [
    { numero: 1, nombre: tipoConDistancia(ot.tipo_lente, distancia1), tratamiento: ot.tratamiento },
    { numero: 2, nombre: tipoConDistancia(ot.tipo_lente_2, distancia2), tratamiento: ot.tratamiento_2 },
  ];
  const fmtMarco = (m: Marco | null, propio: boolean, descrito: string | null, codigo: string | null) => {
    const sku = codigo ?? (propio ? null : m?.sku);
    const nombre = propio ? "Marco propio del paciente" : [m?.marca, m?.nombre, m?.color].filter(Boolean).join(" ");
    const marco = [sku ? `[${sku}]` : "", nombre].filter(Boolean).join(" ");
    return [marco, !propio && descrito ? `Marco ${descrito}` : ""].filter(Boolean).join(" · ") || "—";
  };

  // Cambiar el cristal de un par ya vendido, cotizado como en el punto de
  // venta. Solo mientras el cristal no se ha montado.
  const cambiarCristal = ESTADOS_PEDIDO_CRISTALES.includes(ot.estado) && ["admin", "ventas"].includes(rolRes.data);
  const cambio = cambiarCristal ? await (async () => {
    let cotizar;
    try {
      cotizar = await cargarCatalogoParaCotizar(supabase);
    } catch {
      return null;
    }
    const [{ data: config }, { data: itemsCristal }] = await Promise.all([
      supabase.from("tenants").select("factor_venta_cristales, filtro_ambar_costo, filtro_ambar_precio, recargos_marcos").single(),
      supabase.from("venta_items")
        .select("cristal_slot, precio_unitario, descuento, ventas:venta_id!inner(id, total, anulada, pagos_abonos(monto))")
        .eq("ot_id", ot.id).eq("ventas.anulada", false).not("cristal_slot", "is", null),
    ]);
    const ambar = leerFiltroAmbar(config?.filtro_ambar_costo, config?.filtro_ambar_precio);
    const hoy = diaEnChile(new Date().toISOString());
    const combos = [...new Map(cotizar.filas.map(f => [claveCristal({ tipoLente: f.tipo_lente, tratamiento: f.tratamiento }),
      { tipoLente: f.tipo_lente, tratamiento: f.tratamiento }])).values()];
    const opcionesDe = (posicionActual: string | null, rangoActual: string | null) => combos.flatMap(c => {
      const q = cotizarCambioCristal({
        filas: cotizar.filas, catalogo: cotizar.catalogo, cristal: c,
        posicion: posicionDelCambio(c.tipoLente, null, posicionActual), potencias: receta, rangoActual,
        filtroAmbar: false, ambar, factorVenta: Number(config?.factor_venta_cristales ?? 0), hoy,
      });
      return "error" in q ? [] : [{ clave: claveCristal(c), nombre: `${c.tipoLente} · ${c.tratamiento}`, precio: q.precioLista }];
    });
    const ventaCristal = itemsCristal?.[0]?.ventas as unknown as { id: string; total: number; pagos_abonos: { monto: number }[] } | undefined;
    const tarifas = leerRecargosMarcos(config?.recargos_marcos);
    return {
      ambar,
      lineasMarco: nivelesMarcoDisponibles(tarifas).map(n => ({ id: n.id, nombre: n.nombre, precio: precioListaMarco(n.id, tarifas) })),
      venta: ventaCristal ? { id: ventaCristal.id, total: ventaCristal.total, pagado: ventaCristal.pagos_abonos.reduce((s, p) => s + p.monto, 0) } : null,
      pares: [
        { numero: 1, activo: ot.par_cancelado !== 1, tipo: ot.tipo_lente, tratamiento: ot.tratamiento, ambar: ot.filtro_ambar,
          posicion: ot.posicion, rango: ot.rango_receta, marcoPropio: ot.marco_propio, linea: lineaDeDescripcion(ot.marco_descripcion) },
        { numero: 2, activo: tieneSegundoCristal && ot.par_cancelado !== 2, tipo: ot.tipo_lente_2, tratamiento: ot.tratamiento_2,
          ambar: ot.filtro_ambar_2, posicion: ot.posicion_2, rango: ot.rango_receta_2, marcoPropio: ot.marco_propio_2,
          linea: lineaDeDescripcion(ot.marco_descripcion_2) },
      ].filter(p => p.activo && p.tipo && p.tratamiento).map(p => {
        const item = itemsCristal?.find(i => i.cristal_slot === p.numero);
        return { ...p, cobrado: item ? item.precio_unitario - item.descuento : null, opciones: opcionesDe(p.posicion, p.rango) };
      }),
    };
  })() : null;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <div className="flex items-center justify-between print:hidden">
        <h1 className="text-xl font-bold">Orden de trabajo #{ot.folio}</h1>
        <div className="flex items-center gap-2">
          <BotonImprimir />
          {rolRes.data === "admin" && <EliminarOT otId={ot.id} folio={ot.folio} irALista />}
        </div>
      </div>

      {tieneSegundoCristal && (controlarPares || ot.par_cancelado) && (
        <section className="space-y-2 rounded-2xl bg-crema-claro p-4 shadow-sm print:hidden">
          <h2 className="font-semibold text-brand-dark">Pares para el pedido de cristales</h2>
          {venta && <p className="text-xs text-tinta-suave">
            Venta {clp(venta.total)} · Pagó {clp(pagado)} · Por cobrar {clp(Math.max(0, venta.total - pagado))}
            {pagado > venta.total && ` · A favor ${clp(pagado - venta.total)}`}
          </p>}
          <ul className="divide-y divide-tinta-suave/20">
            {pares.map(par => {
              const cancelado = ot.par_cancelado === par.numero;
              const ajustar = cancelado && pendientesDeAjustar.has(par.numero);
              const reactivar = cancelado && !ajustar;
              return (
                <li key={par.numero} className="py-2 text-sm">
                  <p><b>Par {par.numero} · {par.nombre}</b>{par.tratamiento && ` · ${par.tratamiento}`}</p>
                  {cancelado && <p className="font-medium text-amber-800">Cancelado para el pedido</p>}
                  {controlarPares && (cancelado || !ot.par_cancelado) && (
                    <details className="mt-1">
                      <summary className="cursor-pointer font-semibold text-brand-dark underline">
                        {reactivar ? "Reactivar este par" : ajustar ? "Actualizar el saldo de la venta" : "Cancelar este par"}
                      </summary>
                      <div className="mt-2">
                        <CajaFormulario guardar={cambiarParOT} texto={reactivar ? "Reactivar par" : ajustar ? "Ajustar venta" : "Confirmar cancelación del par"}>
                          <input type="hidden" name="ot_id" value={ot.id} />
                          <input type="hidden" name="revision" value={ot.updated_at} />
                          <input type="hidden" name="par" value={par.numero} />
                          <input type="hidden" name="operacion" value={reactivar ? "reactivar" : "cancelar"} />
                          <p className="text-tinta-suave">
                            {reactivar ? "El par volverá al pedido y al total de la venta."
                              : "Se retira este par del pedido y se recalcula el saldo de la venta. Si ya enviaste el pedido, avisa al proveedor."}
                          </p>
                          {!reactivar && marcosVenta.length > 0 && <label className="grid gap-1 text-sm">
                            Marco de este par
                            <select name="marco_venta" className="rounded-lg border border-tinta-suave/30 bg-white px-3 py-2">
                              <option value="">Identificar automáticamente</option>
                              {marcosVenta.map(i => <option key={i.id} value={i.id}>
                                {i.descripcion} · {clp(i.precio_unitario - i.descuento)}
                              </option>)}
                            </select>
                          </label>}
                        </CajaFormulario>
                      </div>
                    </details>
                  )}
                  {controlarPares && ajustar && <details className="mt-1">
                    <summary className="cursor-pointer font-semibold text-brand-dark underline">Reactivar este par</summary>
                    <CajaFormulario guardar={cambiarParOT} texto="Reactivar par">
                      <input type="hidden" name="ot_id" value={ot.id} />
                      <input type="hidden" name="revision" value={ot.updated_at} />
                      <input type="hidden" name="par" value={par.numero} />
                      <input type="hidden" name="operacion" value="reactivar" />
                    </CajaFormulario>
                  </details>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {cambio && cambio.pares.length > 0 && (
        <details id="cambiar-cristal" className="scroll-mt-32 rounded-2xl bg-crema-claro p-4 shadow-sm print:hidden">
          <summary className="cursor-pointer font-semibold text-brand-dark">
            ✎ Cambiar cristal, tratamiento, filtro ámbar o marco
          </summary>
          <p className="mt-2 text-xs text-tinta-suave">
            Cambia el cristal en esta misma orden y en su venta, sin anularla. El total y el saldo se recalculan solos.
            {cambio.venta && ` Venta ${clp(cambio.venta.total)} · Pagó ${clp(cambio.venta.pagado)} · Por cobrar ${clp(Math.max(0, cambio.venta.total - cambio.venta.pagado))}.`}
            {" "}Lo ya abonado se mantiene; la diferencia se cobra como un abono más.
          </p>
          {cambio.venta && <p className="mt-1 flex gap-3 text-sm">
            <Link href="/cobros" className="font-semibold text-brand-dark underline">Cobrar la diferencia</Link>
            <Link href={`/ventas/${cambio.venta.id}`} className="font-semibold text-brand-dark underline">Ver la venta</Link>
          </p>}
          <div className="mt-3 grid gap-4">
            {cambio.pares.map(par => (
              <fieldset key={par.numero} className="rounded-xl border border-tinta-suave/25 p-3">
                <legend className="px-1 text-sm font-bold">{cambio.pares.length > 1 ? `Par ${par.numero}` : "Cristal"}</legend>
                <p className="mb-2 text-sm text-tinta-suave">
                  Ahora: {par.tipo} · {par.tratamiento}{par.ambar && " + Filtro ámbar"}
                  {par.cobrado !== null && ` · ${clp(par.cobrado)}`}
                </p>
                <CajaFormulario guardar={cambiarCristalOT} texto="Guardar cristal nuevo">
                  <input type="hidden" name="ot_id" value={ot.id} />
                  <input type="hidden" name="revision" value={ot.updated_at} />
                  <input type="hidden" name="par" value={par.numero} />
                  <label className="grid gap-1 text-sm font-medium">
                    Cristal nuevo
                    <select
                      name="cristal"
                      defaultValue={claveCristal({ tipoLente: par.tipo!, tratamiento: par.tratamiento! })}
                      className="rounded-lg border border-tinta-suave/30 bg-white px-3 py-2.5 text-base outline-none focus:border-brand"
                    >
                      {!par.opciones.some(o => o.clave === claveCristal({ tipoLente: par.tipo!, tratamiento: par.tratamiento! })) && (
                        <option value={claveCristal({ tipoLente: par.tipo!, tratamiento: par.tratamiento! })}>
                          {par.tipo} · {par.tratamiento} (actual)
                        </option>
                      )}
                      {par.opciones.map(o => <option key={o.clave} value={o.clave}>
                        {o.nombre} · {o.precio === null ? "por cotizar" : clp(o.precio)}
                      </option>)}
                    </select>
                  </label>
                  <label className="grid gap-1 text-sm font-medium">
                    Si es Monofocal, ¿lejos o cerca?
                    <select
                      name="posicion"
                      defaultValue={par.posicion ?? ""}
                      className="rounded-lg border border-tinta-suave/30 bg-white px-3 py-2.5 text-base outline-none focus:border-brand"
                    >
                      <option value="">Igual que ahora (lejos si no tenía)</option>
                      <option value="lejos">Lejos</option>
                      <option value="cerca">Cerca</option>
                    </select>
                  </label>
                  {(cambio.ambar || par.ambar) && (
                    <label className="flex items-center gap-2 text-sm font-medium">
                      <input type="checkbox" name="filtro_ambar" defaultChecked={par.ambar} className="h-4 w-4" />
                      Filtro ámbar{cambio.ambar && cambio.ambar.precio > 0 && ` (+ ${clp(cambio.ambar.precio)})`}
                    </label>
                  )}
                  <label className="grid gap-1 text-sm font-medium">
                    Precio a cobrar por este par
                    <input
                      name="precio"
                      inputMode="numeric"
                      placeholder="Vacío = precio de lista (o el actual ± ámbar si es el mismo cristal)"
                      className="rounded-lg border border-tinta-suave/30 bg-white px-3 py-2.5 text-base outline-none focus:border-brand"
                    />
                  </label>
                  <label className="grid gap-1 text-sm font-medium">
                    Motivo (opcional)
                    <input
                      name="motivo"
                      maxLength={200}
                      placeholder="Ej. el paciente pidió filtro ámbar"
                      className="rounded-lg border border-tinta-suave/30 bg-white px-3 py-2.5 text-base outline-none focus:border-brand"
                    />
                  </label>
                  <p className="text-xs text-tinta-suave">
                    El costo y si sale de stock o laboratorio se recalculan con la receta. Si ya enviaste el pedido, avisa al laboratorio.
                  </p>
                </CajaFormulario>
                {!par.marcoPropio && cambio.lineasMarco.length > 0 && (
                  <div className="mt-4 border-t border-tinta-suave/20 pt-3">
                    <p className="mb-2 text-sm text-tinta-suave">
                      Marco ahora: {par.linea ? nombreNivelMarco(par.linea) : "sin línea"}
                    </p>
                    <CajaFormulario guardar={cambiarMarcoOT} texto="Guardar línea de marco">
                      <input type="hidden" name="ot_id" value={ot.id} />
                      <input type="hidden" name="revision" value={ot.updated_at} />
                      <input type="hidden" name="par" value={par.numero} />
                      <label className="grid gap-1 text-sm font-medium">
                        Línea del marco
                        <select
                          name="nivel"
                          defaultValue={par.linea ?? "esencial"}
                          className="rounded-lg border border-tinta-suave/30 bg-white px-3 py-2.5 text-base outline-none focus:border-brand"
                        >
                          {cambio.lineasMarco.map(l => <option key={l.id} value={l.id}>
                            {l.nombre} · {l.precio > 0 ? `+ ${clp(l.precio)}` : "incluido"}
                          </option>)}
                        </select>
                      </label>
                      <label className="grid gap-1 text-sm font-medium">
                        Precio a cobrar por el marco
                        <input
                          name="precio"
                          inputMode="numeric"
                          placeholder="Vacío = precio de la línea"
                          className="rounded-lg border border-tinta-suave/30 bg-white px-3 py-2.5 text-base outline-none focus:border-brand"
                        />
                      </label>
                      <input type="hidden" name="motivo" value="Cambio de línea de marco" />
                    </CajaFormulario>
                  </div>
                )}
              </fieldset>
            ))}
          </div>
        </details>
      )}

      {empaque && <EmpaqueOT
        otId={ot.id}
        pares={[
          ...(ot.par_cancelado !== 1 ? [{ sufijo: "" as const, titulo: tieneSegundoCristal ? "Par 1" : "Par",
            marco: fmtMarco(marco, ot.marco_propio, ot.marco_descripcion, ot.marco_codigo),
            micas: empaque.micas_cantidad, tipo: empaque.micas_tipo, estuche: empaque.estuche }] : []),
          ...(tieneSegundoCristal && ot.par_cancelado !== 2 ? [{ sufijo: "_2" as const, titulo: "Par 2",
            marco: fmtMarco(marco2, ot.marco_propio_2, ot.marco_descripcion_2, ot.marco_codigo_2),
            micas: empaque.micas_cantidad_2, tipo: empaque.micas_tipo_2, estuche: empaque.estuche_2 }] : []),
        ]}
        marcoOk={empaque.empaque_marco_ok}
        micasOk={empaque.empaque_micas_ok}
        estucheOk={empaque.empaque_estuche_ok}
        deducido={empaque.accesorios_deducido}
        nota={empaque.accesorios_nota}
        revisadoEn={empaque.empaque_revisado_en}
      />}

      <details id="corregir-ot" className="scroll-mt-32 rounded-2xl bg-crema-claro p-4 shadow-sm print:hidden">
        <summary className="cursor-pointer font-semibold text-brand-dark">
          ✎ Corregir lejos/cerca, marco, laboratorio o entrega
        </summary>
        <p className="mt-2 text-xs text-tinta-suave">
          Escribe el código que debe salir en la orden. El inventario se gestiona desde la venta.
        </p>
        <form action={actualizarOT} className="mt-3 flex flex-col gap-3">
          <input type="hidden" name="ot_id" value={ot.id} />

          <fieldset className="rounded-xl border border-tinta-suave/25 p-3">
            <legend className="px-1 text-sm font-bold">
              {tieneSegundoCristal ? "Cristal 1" : "Cristal"}
            </legend>
            <div className="flex flex-col gap-3">
              <CampoCodigoMarco name="marco_codigo" codigo={ot.marco_codigo} sku={marco?.sku} />
              <label className="flex flex-col gap-1 text-sm font-medium">
                ¿Es para lejos o para cerca?
                <select
                  name="posicion"
                  defaultValue={ot.posicion ?? ""}
                  className="rounded-lg border border-tinta-suave/30 bg-white px-3 py-2.5 text-base outline-none focus:border-brand"
                >
                  <option value="">— Sin definir (Bifocal/Multifocal) —</option>
                  <option value="lejos">Lejos</option>
                  <option value="cerca">Cerca</option>
                </select>
              </label>
              {sePuedeElegirMarco && <ElegirMarcoInventario
                sufijo="" armazonId={ot.armazon_producto_id} propio={ot.marco_propio} armazones={armazones}
              />}
              <label className="flex flex-col gap-1 text-sm font-medium">
                Descripción del marco
                <input
                  name="marco_descripcion"
                  defaultValue={ot.marco_descripcion ?? ""}
                  placeholder="Ej. acetato negro"
                  className="rounded-lg border border-tinta-suave/30 bg-white px-3 py-2.5 text-base outline-none focus:border-brand"
                />
              </label>
            </div>
          </fieldset>

          {tieneSegundoCristal && (
            <fieldset className="rounded-xl border border-tinta-suave/25 p-3">
              <legend className="px-1 text-sm font-bold">Cristal 2</legend>
              <div className="flex flex-col gap-3">
                <CampoCodigoMarco name="marco_codigo_2" codigo={ot.marco_codigo_2} sku={marco2?.sku} />
                <label className="flex flex-col gap-1 text-sm font-medium">
                  ¿Es para lejos o para cerca?
                  <select
                    name="posicion_2"
                    defaultValue={ot.posicion_2 ?? ""}
                    className="rounded-lg border border-tinta-suave/30 bg-white px-3 py-2.5 text-base outline-none focus:border-brand"
                  >
                    <option value="">— Sin definir (Bifocal/Multifocal) —</option>
                    <option value="lejos">Lejos</option>
                    <option value="cerca">Cerca</option>
                  </select>
                </label>
                {sePuedeElegirMarco && <ElegirMarcoInventario
                  sufijo="_2" armazonId={ot.armazon_producto_id_2} propio={ot.marco_propio_2} armazones={armazones}
                />}
                <label className="flex flex-col gap-1 text-sm font-medium">
                  Descripción del marco
                  <input
                    name="marco_descripcion_2"
                    defaultValue={ot.marco_descripcion_2 ?? ""}
                    placeholder="Ej. acetato negro"
                    className="rounded-lg border border-tinta-suave/30 bg-white px-3 py-2.5 text-base outline-none focus:border-brand"
                  />
                </label>
                <div className="flex gap-2 text-sm">
                  {(["laboratorio", "stock"] as const).map((op) => (
                    <label
                      key={op}
                      className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-tinta-suave/25 bg-white px-2 py-2.5 has-checked:border-brand has-checked:bg-brand/10"
                    >
                      <input
                        type="radio"
                        name="origen_cristal_2"
                        value={op}
                        defaultChecked={(ot.origen_cristal_2 ?? "laboratorio") === op}
                        className="accent-brand"
                      />
                      {op === "laboratorio" ? "Pedido al laboratorio" : "De stock"}
                    </label>
                  ))}
                </div>
              </div>
            </fieldset>
          )}
          {tieneSegundoCristal && <p className="-mb-1 text-sm font-medium">De dónde sale el cristal 1</p>}
          <div className="flex gap-2 text-sm">
            {(["laboratorio", "stock"] as const).map((op) => (
              <label
                key={op}
                className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-tinta-suave/25 bg-white px-2 py-2.5 has-checked:border-brand has-checked:bg-brand/10"
              >
                <input
                  type="radio"
                  name="origen_cristal"
                  value={op}
                  defaultChecked={ot.origen_cristal === op}
                  className="accent-brand"
                />
                {op === "laboratorio" ? "Pedido al laboratorio" : "De stock"}
              </label>
            ))}
          </div>
          {/* Con un solo laboratorio cargado no hay nada que elegir — mostrar
              el desplegable solo confundía ("Sin especificar" aunque solo
              hubiera una opción posible). Con dos o más sí tiene sentido. */}
          {(laboratoriosRes.data?.length ?? 0) > 1 && (
            <label className="flex flex-col gap-1 text-sm font-medium">
              Laboratorio
              <select
                name="proveedor_lab_id"
                defaultValue={ot.proveedor_lab_id ?? ""}
                className="rounded-lg border border-tinta-suave/30 bg-white px-3 py-2.5 text-base outline-none focus:border-brand"
              >
                <option value="">— Sin especificar —</option>
                {(laboratoriosRes.data ?? []).map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.nombre}
                  </option>
                ))}
              </select>
            </label>
          )}
          {laboratoriosRes.data?.length === 1 && (
            <input type="hidden" name="proveedor_lab_id" value={laboratoriosRes.data[0].id} />
          )}
          <label className="flex flex-col gap-1 text-sm font-medium">
            Fecha de entrega estimada
            <input
              type="date"
              name="fecha_entrega_estimada"
              defaultValue={ot.fecha_entrega_estimada ?? ""}
              className="rounded-lg border border-tinta-suave/30 bg-white px-3 py-2.5 text-base outline-none focus:border-brand"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Notas
            <textarea
              name="notas"
              rows={2}
              defaultValue={ot.notas ?? ""}
              className="rounded-lg border border-tinta-suave/30 bg-white px-3 py-2 text-base outline-none focus:border-brand"
            />
          </label>
          <div>
            <button className="rounded-lg bg-brand px-4 py-2.5 font-semibold text-white hover:bg-brand-dark">
              Guardar cambios
            </button>
          </div>
        </form>
      </details>

      <div className="rounded-2xl bg-white p-6 text-neutral-900 shadow-sm print:rounded-none print:p-0 print:shadow-none">
        <div className="mb-4 flex items-start justify-between border-b border-neutral-300 pb-3">
          <div className="flex items-center gap-3">
            {tenantRes.data?.logo_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={tenantRes.data.logo_url} alt="" className="h-12 w-12 object-contain" />
            )}
            <div>
              <h2 className="text-lg font-bold">ORDEN DE TRABAJO #{ot.folio}</h2>
              <p className="text-sm">{tenantRes.data?.nombre_comercial}</p>
              {(tenantRes.data?.direccion || tenantRes.data?.telefono) && (
                <p className="text-xs">
                  {[tenantRes.data.direccion, formatearTelefono(tenantRes.data.telefono)]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
            </div>
          </div>
          <div className="text-right text-sm">
            <p className="font-semibold">{ESTADOS[ot.estado] ?? ot.estado}</p>
            <p>Ingreso: {fechaLegible(diaEnChile(ot.fecha_ingreso))}</p>
            {ot.fecha_entrega_estimada && (
              <p>Entrega est.: {new Date(ot.fecha_entrega_estimada + "T00:00:00").toLocaleDateString("es-CL")}</p>
            )}
          </div>
        </div>

        <div className="mb-4 grid grid-cols-1 gap-1 text-sm sm:grid-cols-2">
          <p><span className="font-semibold">Paciente:</span> {paciente?.nombre ?? "—"}</p>
          <p><span className="font-semibold">RUT:</span> {formatearRut(paciente?.rut) || "—"}</p>
          <p><span className="font-semibold">Teléfono:</span> {formatearTelefono(paciente?.telefono) || "—"}</p>
          {receta && (
            <p><span className="font-semibold">Fecha receta:</span> {new Date(receta.fecha + "T00:00:00").toLocaleDateString("es-CL")}</p>
          )}
        </div>

        {antecedentes.length > 0 && (
          <p className="mb-4 rounded border border-neutral-300 bg-neutral-50 px-3 py-2 text-sm">
            <span className="font-semibold">Antecedentes:</span> {antecedentes.join(" · ")}
          </p>
        )}

        {receta ? (
          <table className="mb-4 w-full border-collapse text-sm">
            <thead>
              <tr className="border-b-2 border-neutral-400 text-left text-xs">
                <th className="py-1.5 pr-2"></th>
                <th className="py-1.5 pr-2">Esfera</th>
                <th className="py-1.5 pr-2">Cilindro</th>
                <th className="py-1.5 pr-2">Eje</th>
                <th className="py-1.5 pr-2">ADD</th>
                <th className="py-1.5">AV</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-neutral-200">
                <td className="py-1.5 pr-2 font-bold">OD</td>
                <td className="py-1.5 pr-2">{fmtD(receta.od_esfera)}</td>
                <td className="py-1.5 pr-2">{fmtD(receta.od_cilindro)}</td>
                <td className="py-1.5 pr-2">{receta.od_eje !== null ? `${receta.od_eje}°` : "—"}</td>
                <td className="py-1.5 pr-2">{fmtD(receta.od_add)}</td>
                <td className="py-1.5">{receta.av_od ?? "—"}</td>
              </tr>
              <tr className="border-b border-neutral-200">
                <td className="py-1.5 pr-2 font-bold">OI</td>
                <td className="py-1.5 pr-2">{fmtD(receta.oi_esfera)}</td>
                <td className="py-1.5 pr-2">{fmtD(receta.oi_cilindro)}</td>
                <td className="py-1.5 pr-2">{receta.oi_eje !== null ? `${receta.oi_eje}°` : "—"}</td>
                <td className="py-1.5 pr-2">{fmtD(receta.oi_add)}</td>
                <td className="py-1.5">{receta.av_oi ?? "—"}</td>
              </tr>
            </tbody>
          </table>
        ) : (
          <p className="mb-4 text-sm text-neutral-500">Sin receta asociada.</p>
        )}

        <div className="grid grid-cols-2 gap-1 text-sm sm:grid-cols-3">
          <p><span className="font-semibold">DP:</span> {receta?.dp ?? "—"} mm</p>
          <p><span className="font-semibold">Altura:</span> {receta?.altura ?? "—"} mm</p>
        </div>

        {/* Rango de receta y origen (stock/laboratorio) son datos de trabajo
            interno, no algo que el cliente necesite ver en su copia; el
            laboratorio los sigue recibiendo en /laboratorio. Dos cristales
            (lejos y cerca por separado) comparten esta misma OT — cada uno
            con su propio marco, para no mezclarlos al empacar. */}
        {ot.par_cancelado !== 1 && <div className="mt-3 rounded border-2 border-neutral-400 p-3 text-sm">
          <p className="mb-1 text-xs font-bold uppercase tracking-wide text-neutral-500">
            {tieneSegundoCristal && !ot.par_cancelado ? "Cristal 1" : "Cristal"}
          </p>
          <p className="text-base">
            <span className="font-semibold">Tipo:</span>{" "}
            <span className="font-bold">{tipoConDistancia(ot.tipo_lente, distancia1)}</span>
            {ot.tipo_lente === "Monofocal" && !distancia1 && (
              <span className="ml-2 font-bold text-red-700">⚠ Falta definir lejos/cerca</span>
            )}
          </p>
          <p><span className="font-semibold">Cristal / Tratamiento:</span> {ot.tratamiento ?? "—"}{ot.filtro_ambar && " + Filtro ámbar"}</p>
          <p><span className="font-semibold">Marco de este cristal:</span> {fmtMarco(marco, ot.marco_propio, ot.marco_descripcion, ot.marco_codigo)}</p>
          {vaCon1 && <p><span className="font-semibold">Va con:</span> {vaCon1}</p>}
        </div>}

        {tieneSegundoCristal && ot.par_cancelado !== 2 && (
          <div className="mt-3 rounded border-2 border-neutral-400 p-3 text-sm">
            <p className="mb-1 text-xs font-bold uppercase tracking-wide text-neutral-500">{ot.par_cancelado === 1 ? "Cristal" : "Cristal 2"}</p>
            <p className="text-base">
              <span className="font-semibold">Tipo:</span>{" "}
              <span className="font-bold">{tipoConDistancia(ot.tipo_lente_2, distancia2)}</span>
              {ot.tipo_lente_2 === "Monofocal" && !distancia2 && (
                <span className="ml-2 font-bold text-red-700">⚠ Falta definir lejos/cerca</span>
              )}
            </p>
            <p><span className="font-semibold">Cristal / Tratamiento:</span> {ot.tratamiento_2 ?? "—"}{ot.filtro_ambar_2 && " + Filtro ámbar"}</p>
            <p><span className="font-semibold">Marco de este cristal:</span> {fmtMarco(marco2, ot.marco_propio_2, ot.marco_descripcion_2, ot.marco_codigo_2)}</p>
            {vaCon2 && <p><span className="font-semibold">Va con:</span> {vaCon2}</p>}
          </div>
        )}

        {(ot.notas || receta?.notas) && (
          <p className="mt-4 border-t border-neutral-200 pt-3 text-sm">
            <span className="font-semibold">Notas:</span> {[ot.notas, receta?.notas].filter(Boolean).join(" · ")}
          </p>
        )}

        <div className="mt-10 grid grid-cols-2 gap-6 print:mt-16">
          <div className="flex h-28 flex-col justify-end rounded border border-neutral-300 p-2 text-center text-xs text-neutral-500">
            <p className="border-t border-neutral-300 pt-1">Recibí conforme — firma del paciente</p>
          </div>
          <div className="flex h-28 flex-col justify-end rounded border border-neutral-300 p-2 text-center text-xs text-neutral-500">
            <p className="border-t border-neutral-300 pt-1">
              <span className="font-semibold text-neutral-700">{responsable?.nombre ?? "Responsable óptica"}</span>
              {responsable?.titulo_profesional && (
                <>
                  <br />
                  {responsable.titulo_profesional}
                </>
              )}
              <br />
              Responsable óptica
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
