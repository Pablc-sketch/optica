import { mercadoPagoConfigurado } from "@/lib/mercadopago-sync";
import { leerRecargosMarcos } from "@/lib/niveles-marco";
import { leerFiltroAmbar } from "@/lib/filtro-ambar";
import { esOpticaGlobal } from "@/lib/marca-optica";
import { esPilotoTerreno } from "@/lib/piloto-terreno";
import Link from "next/link";
import { exigirRolPagina } from "@/lib/autorizacion";
import PuntoDeVenta from "./pos";
import { leerSugerenciasExtra } from "@/lib/sugerencias";
import CabeceraPagina from "@/components/cabecera-pagina";
import { leerTodas } from "@/lib/leer-todas";

export default async function VentasPage({ searchParams }: { searchParams: Promise<{ op?: string; receta?: string; sucursal?: string }> }) {
  const { op, receta, sucursal } = await searchParams;
  const { supabase, user, tenantId } = await exigirRolPagina(["admin", "ventas"]);

  const [
    pacientesRes, productosRes, costosRes, tenantRes, sucursalRes,
    recetasRes, laboratoriosRes, stockRes, labRes, montajeRes, recargoRes, promoRes, operativosRes, recetaElegidaRes,
  ] = await Promise.all([
    // Hasta 2.000: el buscador del punto de venta filtra en el navegador, así
    // que lo que no se carga no se encuentra. Si algún día se pasa, se avisa
    // en pantalla en vez de esconderlo (A12).
    supabase.from("pacientes").select("id, nombre, rut", { count: "exact" }).order("nombre").limit(2000),
    leerTodas((a, b) => supabase.from("productos")
      .select("id, nombre, marca, material, color, precio_venta, categoria, sku, modelo, codigo_color, recargo_marco, costo")
      .eq("tenant_id", tenantId).order("marca").order("id").range(a, b)),
    supabase
      .from("costos_cristales")
      .select(
        `tipo_lente, rango_receta, tratamiento, costo, costo_stock, precio_venta, precio_venta_stock, exige_tarifa,
         material_stock, material_laboratorio, diseno_laboratorio, montaje_material,
         diseno_laboratorio_proximo, diseno_proximo_desde`
      )
      .order("tipo_lente"),
    supabase.from("tenants").select("nombre_comercial, factor_venta_cristales, descuento_laboratorio_pct, comision_debito_pct, comision_credito_pct, recargos_marcos, filtro_ambar_costo, filtro_ambar_precio").single(),
    supabase.from("sucursales").select("id,nombre").eq("tenant_id", tenantId).order("created_at").order("id"),
    supabase
      .from("recetas")
      // "*" y no una lista: si a la base le falta una columna nueva (una
      // migración sin aplicar), la consulta igual funciona y la venta sigue
      // encontrando la receta. Con una lista, faltaba sugerencias_extra y
      // la venta pedía el rango a mano para todos los pacientes.
      .select("*")
      // Dos recetas el mismo día: manda la última que se guardó, igual que
      // en la ficha del paciente.
      .order("fecha", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase.from("proveedores").select("id, nombre").eq("tipo", "laboratorio").order("nombre"),
    // La lista del laboratorio, para calcular el costo real de cada
    // cristal contra la potencia de cada ojo (no contra un rango
    // aproximado) y decidir solo si sale de stock o hay que tallarlo.
    supabase.from("lab_precios_stock").select("material, diseno, esfera_max, cilindro_max, precio_unitario"),
    supabase.from("lab_precios_laboratorio").select("diseno, material, precio_unitario"),
    supabase.from("lab_precios_montaje").select("origen, material, diseno, precio"),
    supabase.from("lab_precios_recargo").select("categoria, concepto, precio"),
    supabase.from("lab_promociones").select("diseno, material, descuento_pct, desde, hasta, nota"),
    // Independiente del selector de sucursal (que es para stock físico):
    // planificados/realizados más recientes primero.
    supabase
      .from("operativos")
      .select("id, nombre, fecha, fecha_fin, fecha_entrega_estimada, costo_marco_unitario")
      .in("estado", ["planificado", "realizado"]).is("archivado_en", null)
      .order("fecha", { ascending: false }),
    receta ? supabase.from("recetas").select("*").eq("id", receta).eq("tenant_id", tenantId).maybeSingle() : null,
  ]);

  const recetaElegida = recetaElegidaRes?.data;
  const pacienteElegido = recetaElegida ? (pacientesRes.data ?? []).find(p => p.id === recetaElegida.paciente_id)
    ?? (await supabase.from("pacientes").select("id, nombre, rut").eq("id", recetaElegida.paciente_id).eq("tenant_id", tenantId).maybeSingle()).data : null;
  if (receta && (!recetaElegida || !pacienteElegido)) return (
    <div className="rounded-xl bg-white p-5 shadow-sm">
      <h1 className="text-xl font-bold">Receta no disponible</h1>
      <p className="mt-1 text-sm">Abre la receta desde la ficha del paciente o inicia otra venta.</p>
      <Link href="/ventas" className="mt-3 inline-block underline">Volver al punto de venta</Link>
    </div>
  );

  // Última receta por paciente: la OT creada desde el POS la enlaza sola
  // (también offline), y sus esfera/cilindro + sugerencia dejan la venta
  // precargada sin que la vendedora tenga que preguntar ni calcular nada.
  const recetasPorPaciente: Record<string, NonNullable<typeof recetasRes.data>[number]> = {};
  for (const r of recetasRes.data ?? []) {
    if (!recetasPorPaciente[r.paciente_id] || (op && r.operativo_id === op && recetasPorPaciente[r.paciente_id].operativo_id !== op)) {
      recetasPorPaciente[r.paciente_id] = { ...r, sugerencias_extra: leerSugerenciasExtra(r.sugerencias_extra) };
    }
  }
  if (recetaElegida) recetasPorPaciente[recetaElegida.paciente_id] = {
    ...recetaElegida, sugerencias_extra: leerSugerenciasExtra(recetaElegida.sugerencias_extra),
  };

  const sucursales = sucursalRes.data ?? [];
  const sucursalActiva = sucursales.find(s => s.id === sucursal) ?? sucursales[0];
  const existencias = sucursalActiva ? await leerTodas((a, b) => supabase.from("inventario")
    .select("producto_id, stock_actual").eq("tenant_id", tenantId).eq("sucursal_id", sucursalActiva.id)
    .order("id").range(a, b)) : { data: [], error: null };
  const stockPorProducto = new Map((existencias.data ?? []).map(p => [p.producto_id, p.stock_actual]));

  const contexto = operativosRes.data?.find(o=>o.id===op);
  const piloto = esPilotoTerreno(tenantId);
  const pacientes = pacientesRes.data ?? [];
  if (op && !contexto) return <div className="rounded-xl bg-white p-5 shadow-sm"><h1 className="text-xl font-bold">Operativo no disponible</h1><p className="mt-1 text-sm">Revisa la agenda antes de registrar esta venta.</p><Link href={piloto ? "/agenda/equipos" : "/operativos"} className="mt-3 inline-block underline">Volver a operativos</Link></div>;
  return (
    <div className="flex flex-col gap-4">
      <CabeceraPagina seccion={contexto ? "En terreno" : "Operación"} titulo="Punto de venta" acciones={
        <>
          <Link href="/cobros" className="rounded-xl bg-white px-3 py-2.5 text-sm font-semibold shadow-sm hover:bg-sky-50">Cobros</Link>
          <Link href="/ventas/historial" className="rounded-xl bg-white px-3 py-2.5 text-sm font-semibold shadow-sm hover:bg-sky-50">Historial de ventas</Link>
        </>
      } />
      <div className="space-y-3">
        {(pacientesRes.count ?? 0) > (pacientesRes.data?.length ?? 0) && (
          <p className="rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-900">
            Si no aparece, búscalo en Pacientes.
          </p>
        )}
        {sucursales.length > 1 && <form action="/ventas" className="flex flex-wrap items-end gap-2">
          {op && <input type="hidden" name="op" value={op} />}
          {receta && <input type="hidden" name="receta" value={receta} />}
          <label className="grid gap-1 text-sm font-semibold">Stock de sucursal
            <select name="sucursal" defaultValue={sucursalActiva?.id} className="rounded-xl border border-tinta/20 bg-white px-3 py-2">
              {sucursales.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
            </select>
          </label>
          <button className="rounded-xl border border-tinta/20 bg-white px-3 py-2 text-sm font-semibold">Cambiar sucursal</button>
        </form>}
        {(productosRes.error || existencias.error || sucursalRes.error) && <p role="alert" className="rounded-xl bg-amber-100 p-3 text-sm text-amber-900">
          No se pudo cargar todo el inventario. Actualiza si necesitas elegir un marco por código.
        </p>}
        {contexto && <p className="rounded-xl bg-sky-100 p-3 text-sm text-sky-950"><b>Operativo</b> · {contexto.nombre}</p>}
        <PuntoDeVenta
          key={`${sucursalActiva?.id ?? "sucursal"}:${contexto?.id ?? "sin-operativo"}:${recetaElegida?.id ?? "venta"}`}
          operativoInicial={contexto?.id}
          pacienteInicial={pacienteElegido?.id}
          sugerirOperativoPorReceta={!piloto}
          pacientes={pacienteElegido && !pacientes.some(p => p.id === pacienteElegido.id) ? [pacienteElegido, ...pacientes] : pacientes}
          productos={(productosRes.data ?? []).map(p => ({...p, stock: existencias.error ? undefined : stockPorProducto.get(p.id) ?? (sucursalActiva && p.categoria === "armazon" ? 0 : undefined)}))}
          costos={costosRes.data ?? []}
          laboratorios={laboratoriosRes.data ?? []}
          recargosMarcos={leerRecargosMarcos(tenantRes.data?.recargos_marcos)}
          filtroAmbar={leerFiltroAmbar(tenantRes.data?.filtro_ambar_costo, tenantRes.data?.filtro_ambar_precio)}
          opticaGlobal={esOpticaGlobal(tenantRes.data?.nombre_comercial ?? "")}
          factorVenta={tenantRes.data?.factor_venta_cristales ?? 6}
          catalogoLab={{
            stock: stockRes.data ?? [],
            laboratorio: labRes.data ?? [],
            montaje: montajeRes.data ?? [],
            recargos: recargoRes.data ?? [],
            promociones: (promoRes.data ?? []).map((p) => ({ ...p, descuento_pct: Number(p.descuento_pct) })),
            descuentoPct: Number(tenantRes.data?.descuento_laboratorio_pct ?? 0),
          }}
          mercadoPago={mercadoPagoConfigurado(tenantId)}
          tenantId={tenantId}
          sucursalId={sucursalActiva?.id ?? null}
          vendedorId={user.id}
          recetasPorPaciente={recetasPorPaciente}
          operativos={operativosRes.data ?? []}
          comisionDebitoPct={Number(tenantRes.data?.comision_debito_pct ?? 0)}
          comisionCreditoPct={Number(tenantRes.data?.comision_credito_pct ?? 0)}
        />
      </div>
    </div>
  );
}
