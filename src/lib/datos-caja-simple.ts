import "server-only";
import { cobradoConTarjeta } from "./impuestos";
import type { createClient } from "./supabase/server";
import { resumirCaja } from "./caja";
import { leerEstadoCuenta } from "./cuenta-mercadopago";
import { buscarAmbitoReparto, cargarCajaChequeo, chequeoIndependiente, COLUMNAS_CHEQUEO } from "./datos-caja-chequeo";
import { leerTodas } from "./leer-todas";
import { restarDias } from "./fechas";
import { mesesDesde } from "./impuestos";
import { gastosDeOperativo, type GastosOperativo } from "./gastos-operativo";
import type { Chequeo, SedeChequeo } from "./chequeos";
import { alertasCaja, claseGasto, conciliarCuenta, estadoCaja, gastosPorCategoria, ventaConIva,
  listaPorCuadrar, rentabilidad, costosReales, sueldosHastaHoy, sumarSueldos, paraRepartir, type GrupoSueldos, type BaseSueldos, type DescuentoPeriodo, diaChile, libroAlCorte, type GastoSimple, type Lectura,
  type MovimientoCaja } from "./caja-simple";

type Cliente = Awaited<ReturnType<typeof createClient>>;
const uno = <T,>(v: T | T[] | null | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

// Saldos de las dos cuentas, cada una con su lectura real y su libro.
export async function cargarCuentas(supabase: Cliente, tenantId: string, hoy: string) {
  const [cuenta, caja, conteos, bancos, tenant] = await Promise.all([
    leerEstadoCuenta(tenantId),
    supabase.rpc("caja_global").single(),
    supabase.from("caja_conteos").select("contado,esperado,created_at").eq("tenant_id", tenantId)
      .order("created_at", { ascending: false }).limit(2),
    supabase.from("caja_saldos_confirmados").select("saldo,saldo_registrado,confirmado_en").eq("tenant_id", tenantId)
      .order("confirmado_en", { ascending: false }).limit(2),
    supabase.from("tenants").select("comision_debito_pct,comision_credito_pct").eq("id", tenantId).single(),
  ]);
  const t = caja.data as { entro_efectivo: number; salio_efectivo: number; entro_digital: number;
    entro_debito: number; entro_credito: number; salio_digital: number } | null;
  if (caja.error || !t) return null;
  const libro = resumirCaja({ entroEfectivo: t.entro_efectivo, salioEfectivo: t.salio_efectivo, entroDigital: t.entro_digital,
    entroDebito: t.entro_debito, entroCredito: t.entro_credito, salioDigital: t.salio_digital }, {
    comisionDebitoPct: Number(tenant.data?.comision_debito_pct ?? 0), comisionCreditoPct: Number(tenant.data?.comision_credito_pct ?? 0) });
  const lecturasMP: Lectura[] = (bancos.data ?? []).map(b => ({ real: Number(b.saldo), libro: Number(b.saldo_registrado), en: b.confirmado_en }));
  // El saldo que entrega Mercado Pago (directo o por reporte) es una lectura
  // al momento de su corte. Manda sobre lo anotado: la caja muestra lo que hay
  // en Mercado Pago, y si el corte no es de hoy queda "Por verificar".
  let origenMP: "mercadopago" | "reporte" | "anotado" | null = lecturasMP.length ? "anotado" : null;
  const s = cuenta.saldo;
  if (s.estado === "disponible") { lecturasMP.push({ real: s.disponible, libro: libro.hayDigital, en: s.consultadoEn }); origenMP = "mercadopago"; }
  else if (s.estado === "reporte") { lecturasMP.push({ real: s.disponible, libro: libro.hayDigital, en: s.hasta }); origenMP = "reporte"; }
  // El "esperado" guardado con cada conteo cambia si después se anota un
  // gasto viejo. Se recalcula el libro al momento del conteo con la fecha de
  // cada movimiento, así un conteo siempre vale lo que se contó.
  const movsEf = conteos.data?.length ? await movimientosEfectivo(supabase, tenantId,
    diaChile(conteos.data.at(-1)!.created_at)) : [];
  const lecturasEf: Lectura[] = (conteos.data ?? []).map(c => ({ real: Number(c.contado),
    libro: movsEf ? libroAlCorte(libro.hayEfectivo, movsEf, c.created_at) : Number(c.esperado), en: c.created_at }));
  const mp = conciliarCuenta(lecturasMP, libro.hayDigital, hoy, 1000);
  const efectivo = conciliarCuenta(lecturasEf, libro.hayEfectivo, hoy, 0);
  return { libro, mp, efectivo, total: estadoCaja(mp, efectivo), origenMP,
    reporteMP: { estado: cuenta.reporteEstado ?? null, error: cuenta.reporteError ?? null, saldo: s } };
}

// Movimientos de efectivo desde un día (incluido): + entra al sobre, − sale.
// Mismas reglas que caja_global. null si alguna lectura falla.
async function movimientosEfectivo(supabase: Cliente, tenantId: string, desde: string): Promise<MovimientoCaja[] | null> {
  const [abonos, gastos, retiros, movs, devs] = await Promise.all([
    leerTodas((a, b) => supabase.from("pagos_abonos").select("id,monto,fecha,medio_pago,ventas!inner(anulada)").eq("tenant_id", tenantId)
      .eq("ventas.anulada", false).or("medio_pago.eq.efectivo,medio_pago.is.null").gte("fecha", `${desde}T00:00:00-04:00`).order("id").range(a, b)),
    leerTodas((a, b) => supabase.from("gastos_globales").select("id,monto,fecha,created_at").eq("tenant_id", tenantId)
      .eq("caja", "efectivo").gte("fecha", desde).order("id").range(a, b)),
    leerTodas((a, b) => supabase.from("retiros_sueldo").select("id,monto,fecha,created_at").eq("tenant_id", tenantId)
      .eq("caja", "efectivo").gte("fecha", desde).order("id").range(a, b)),
    leerTodas((a, b) => supabase.from("caja_movimientos").select("id,monto,tipo,caja,fecha,created_at").eq("tenant_id", tenantId)
      .gte("fecha", desde).order("id").range(a, b)),
    leerTodas((a, b) => supabase.from("devoluciones_venta").select("id,monto,devuelto_en").eq("tenant_id", tenantId)
      .eq("caja", "efectivo").gte("devuelto_en", `${desde}T00:00:00-04:00`).order("id").range(a, b)),
  ]);
  if (abonos.error || gastos.error || retiros.error || movs.error || devs.error) return null;
  type Fila = { monto: number; fecha: string; created_at?: string | null };
  const salida = (r: Fila) => ({ monto: -Number(r.monto), fecha: String(r.fecha), anotado: r.created_at ?? null });
  return [
    ...(abonos.data ?? []).map(r => ({ monto: Number(r.monto), fecha: String(r.fecha) })),
    ...(gastos.data ?? []).map(salida), ...(retiros.data ?? []).map(salida),
    ...(movs.data ?? []).flatMap(r => {
      const sale = r.tipo === "deposito" ? Number(r.monto) : r.tipo === "retiro" ? -Number(r.monto) : r.caja === "efectivo" ? Number(r.monto) : 0;
      return sale ? [{ monto: -sale, fecha: String(r.fecha), anotado: r.created_at }] : [];
    }),
    ...(devs.data ?? []).map(r => ({ monto: -Number(r.monto), fecha: String(r.devuelto_en) })),
  ];
}

// Chequeos y operativos sueltos (sin chequeo), cada suelto como su propio
// grupo, del más nuevo al más viejo. Así un operativo de diciembre sin
// chequeo no queda fuera de Caja ni de Por mes.
async function gruposDeVenta(supabase: Cliente, tenantId: string, filtro?: { desde: string; hasta: string }) {
  const chequeos = () => { const q = supabase.from("chequeos").select(COLUMNAS_CHEQUEO).eq("tenant_id", tenantId);
    return filtro ? q.gte("desde", filtro.desde).lt("desde", filtro.hasta) : q; };
  const sueltos = () => { const q = supabase.from("operativos").select("*").eq("tenant_id", tenantId).is("chequeo_id", null).neq("estado", "cancelado");
    return filtro ? q.gte("fecha", filtro.desde).lt("fecha", filtro.hasta) : q; };
  const [g, o] = await Promise.all([
    leerTodas((a, b) => chequeos().order("desde", { ascending: false }).order("id").range(a, b)),
    leerTodas((a, b) => sueltos().order("fecha", { ascending: false }).order("id").range(a, b)),
  ]);
  if (g.error || o.error) return null;
  return [...(g.data ?? []) as Chequeo[], ...((o.data ?? []) as SedeChequeo[]).map(chequeoIndependiente)]
    .sort((x, y) => y.desde.localeCompare(x.desde) || x.id.localeCompare(y.id));
}
const ambitoDe = (supabase: Cliente, tenantId: string, c: Chequeo) =>
  buscarAmbitoReparto(supabase, tenantId, c.independiente ? { operativo: c.id } : { chequeo: c.id });

export async function cargarCajaSimple(supabase: Cliente, tenantId: string, hoy: string, chequeoId?: string, soloSueldos = false) {
  const chequeos = await gruposDeVenta(supabase, tenantId) ?? [];
  const chequeo = chequeos.find(c => c.id === chequeoId) ?? chequeos.find(c => c.desde <= hoy && hoy <= c.hasta)
    ?? chequeos.find(c => c.desde <= hoy) ?? null;
  const [cuentas, ambito] = await Promise.all([
    soloSueldos ? Promise.resolve(null) : cargarCuentas(supabase, tenantId, hoy),
    chequeo ? ambitoDe(supabase, tenantId, chequeo) : null,
  ]);
  const datos = ambito ? await cargarCajaChequeo(supabase, tenantId, ambito.chequeo, ambito.sedes, hoy) : null;
  const sedes = (ambito?.sedes ?? []).filter(s => s.fecha <= hoy);
  const ids = sedes.map(s => s.id);
  const desde = restarDias(hoy, 60);
  const [gastosSedes, recientes] = await Promise.all([
    ids.length ? leerTodas((a, b) => supabase.from("gastos_globales").select("id,fecha,descripcion,monto,categoria,caja,operativo_id,chequeo_id")
      .eq("tenant_id", tenantId).in("operativo_id", ids).order("id").range(a, b)) : { data: [], error: null },
    leerTodas((a, b) => supabase.from("gastos_globales").select("id,fecha,descripcion,monto,categoria,caja,operativo_id,chequeo_id")
      .eq("tenant_id", tenantId).gte("fecha", desde).order("id").range(a, b)),
  ]);
  const gastos = [...new Map([...(gastosSedes.data ?? []), ...(datos?.compartidos ?? []), ...(recientes.data ?? [])]
    .map(g => [g.id, g as GastoSimple])).values()];

  // Marcos vendidos que salieron del stock (OT con armazón del inventario).
  const marcosDeStock: Record<string, number> = {};
  for (const v of datos?.ventas ?? []) for (const it of (v as { venta_items?: { cantidad: number; cristal_slot?: number | null; ordenes_trabajo?: unknown }[] }).venta_items ?? []) {
    const ot = uno(it.ordenes_trabajo as Record<string, unknown> | Record<string, unknown>[] | null);
    if (!ot) continue;
    const segundo = it.cristal_slot === 2;
    if (!(segundo ? ot.marco_propio_2 : ot.marco_propio) && (segundo ? ot.armazon_producto_id_2 : ot.armazon_producto_id))
      marcosDeStock[v.operativo_id] = (marcosDeStock[v.operativo_id] ?? 0) + it.cantidad;
  }

  // IVA: el declarado si existe; si no, el estimado descontando el crédito
  // de las facturas de laboratorio y marcos (Lentia usa 19/119 de la venta).
  const cuenta = datos ? ventaConIva(datos.n, Boolean(datos.sii?.declarado)) : null;
  const venta = cuenta?.venta ?? null;
  const iva = cuenta?.iva ?? null;
  const sedesResultado = cuenta?.sedes ?? [];
  const compartidos = Number((datos?.n as { gastosCompartidos?: number } | undefined)?.gastosCompartidos ?? 0);
  const delChequeo = gastos.filter(g => (g.operativo_id && ids.includes(g.operativo_id)) || (chequeo && g.chequeo_id === chequeo.id));
  const categorias = venta ? gastosPorCategoria(sedes as unknown as Record<string, unknown>[], delChequeo, venta.gastos) : null;
  const conPagoFides = new Set(gastos.filter(g => g.operativo_id && claseGasto(g) === "pago_laboratorio").map(g => g.operativo_id!));
  const sinFidesReal = sedes.filter(s => s.costo_fides_real == null && !conPagoFides.has(s.id));
  const fidesSinConfirmar = sinFidesReal.map(s => s.nombre);

  const alertas = alertasCaja({ gastos, operativos: sedes.map(s => ({ ...s, chequeo_id: chequeo && !chequeo.independiente ? chequeo.id : null })),
    marcosDeStockPorOperativo: marcosDeStock,
    libro: cuentas ? { efectivo: cuentas.libro.hayEfectivo, digital: cuentas.libro.hayDigital } : undefined,
    cuentas: cuentas ? { mp: cuentas.mp, efectivo: cuentas.efectivo } : undefined });
  if (fidesSinConfirmar.length) alertas.push({ tipo: "fides_sin_confirmar", gravedad: "media",
    texto: `Falta anotar lo que cobró Fides en ${fidesSinConfirmar.length === 1 ? fidesSinConfirmar[0] : `${fidesSinConfirmar.length} sedes`}. Mientras, la utilidad usa lo que calcula Lentia desde las OT.` });
  if (iva && !iva.declarado && iva.credito > 0) alertas.push({ tipo: "iva_estimado", gravedad: "media",
    texto: `El IVA no está declarado. Lentia lo calcula en $${iva.lentia.toLocaleString("es-CL")} sobre lo cobrado con tarjeta, sin descontar las facturas de Fides y marcos; aquí uso $${iva.conCredito.toLocaleString("es-CL")}, que sí las descuenta. Anota el F29 del mes para usar el real.` });

  const soloCaja = gastos.filter(g => g.fecha >= (chequeo?.desde ?? desde)).reduce((r, g) => {
    const c = claseGasto(g); if (c !== "gasto") r[c] = (r[c] ?? 0) + g.monto; return r; }, {} as Record<string, number>);
  const porCuadrar = listaPorCuadrar(alertas, { fidesSinConfirmar: sinFidesReal.map(s => ({ id: s.id, nombre: s.nombre })),
    nombres: Object.fromEntries(sedes.map(s => [s.id, s.nombre])) });
  // Manda lo anotado: laboratorio, gastos del día e IVA reales reemplazan lo
  // que Lentia calcula; lo de Lentia queda solo para comparar.
  const labLentia: Record<string, number> = {};
  for (const f of (datos?.n.filas ?? []) as { sede?: { id: string }; desglose: { totalCristales: number } }[])
    if (f.sede) labLentia[f.sede.id] = (labLentia[f.sede.id] ?? 0) + f.desglose.totalCristales;
  const costos = venta && iva ? costosReales({
    sedes: sedes.map(s => ({ id: s.id, nombre: s.nombre, costo_fides_real: s.costo_fides_real, gastosLentia: gastosDeOperativo(s as unknown as GastosOperativo) })),
    labLentia, gastos: gastos.filter(g => g.operativo_id && ids.includes(g.operativo_id)), vendido: venta.vendido,
    ivaDeclarado: iva.declarado ? iva.lentia : null, utilidad: venta.utilidad,
    conTarjeta: (datos?.ventas ?? []).reduce((suma, v) => suma + cobradoConTarjeta((v as { pagos_abonos?: { monto: number; medio_pago: string | null }[] }).pagos_abonos), 0),
    resumen: chequeo ? `/caja?ver=resumen&${chequeo.independiente ? "operativo" : "chequeo"}=${chequeo.id}` : "/caja?ver=resumen" }) : null;
  const ventaReal = venta && costos ? (() => {
    const dif = (c: string) => costos.filas.find(f => f.clave === c)?.diferencia ?? 0;
    const laboratorio = venta.laboratorio - dif("laboratorio"), gastosDia = venta.gastos - dif("gastos");
    const partes = venta.partes.map(p => {
      const monto = p.clave === "laboratorio" ? laboratorio : p.clave === "gastos" ? gastosDia : p.clave === "utilidad" ? costos.utilidad : p.monto;
      return { ...p, monto, pct: venta.vendido > 0 ? Math.round(monto * 1000 / venta.vendido) / 10 : 0 };
    });
    return { ...venta, laboratorio, gastos: gastosDia, utilidad: costos.utilidad, partes };
  })() : venta;
  const sedesReal = sedesResultado.map(x => ({ ...x, utilidad: x.utilidad + (costos?.ajustePorSede[x.id] ?? 0) }));
  const rentab = ventaReal ? rentabilidad(ventaReal.utilidad, ventaReal.vendido) : null;
  // Reserva para reponer marcos (regla de Pablo, 17-12-2026): el costo de los
  // marcos vendidos queda apartado y no se reparte hasta que se compran marcos.
  // Las compras de stock del chequeo ya anotadas la van cubriendo.
  const reservaMarcos = datos ? { costo: Number(datos.caja.marcos ?? 0), repuesto: Number(datos.caja.coberturaMarcos ?? 0),
    pendiente: Number(datos.caja.marcosPendientes ?? 0) } : null;
  const sueldos = ventaReal && datos && chequeo ? sueldosHastaHoy({
    comisionIsadora: Number(datos.n.comisionVentas ?? 0), isadoraPct: Number(chequeo.comision_isadora_pct ?? 0),
    utilidad: ventaReal.utilidad, ahorroPct: Number(chequeo.ahorro_pct ?? 0), pamelaPct: Number(chequeo.reparto_pamela_pct ?? 50),
    retiros: (datos.retiros ?? []) as { persona: string; monto: number }[] }) : null;
  // Lo que cada chequeo aporta a los sueldos del período: su utilidad
  // (ya sin Isadora y con el IVA que estima Lentia), lo que falta cobrar y
  // el Fides que Lentia saca de las OT y nadie ha pagado todavía.
  const baseSueldos: BaseSueldos | null = ventaReal && chequeo ? { utilidad: ventaReal.utilidad, iva: ventaReal.iva,
    ahorroPct: Number(chequeo.ahorro_pct ?? 20), pamelaPct: Number(chequeo.reparto_pamela_pct ?? 50), porCobrar: ventaReal.porCobrar,
    fidesPorPagar: sinFidesReal.reduce((t, s) => t + (labLentia[s.id] ?? 0), 0) } : null;
  // Sueldos por pagar desde el mes pasado: cada chequeo con su cuenta, sumados.
  let sueldosPeriodo: SueldosPeriodo | null = null;
  if (!soloSueldos) sueldosPeriodo = await cargarSueldosPeriodo(supabase, tenantId, hoy, chequeos, chequeo?.id ?? null, sueldos, baseSueldos);
  return { chequeo, chequeos, sedes, datos, venta: ventaReal, sueldosPeriodo, ventaLentia: venta, costos, categorias, iva, cuentas, alertas, fidesSinConfirmar, soloCaja,
    gastos: delChequeo, sedesResultado: sedesReal, compartidos, porCuadrar, rentab, sueldos, baseSueldos, reservaMarcos };
}

export type SueldosPeriodo = { total: ReturnType<typeof sumarSueldos>; grupos: GrupoSueldos[]; descuentos: DescuentoPeriodo[];
  avisos: { texto: string; href: string }[]; utilidad: number | null; porCobrar: number; fidesPorPagar: number; ivaPorPagar: number };
const nombreMes = (periodo: string) => {
  const [a, m] = periodo.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, 15)).toLocaleString("es-CL", { month: "long", timeZone: "UTC" });
};

// Sueldos desde el mes pasado (regla de Pablo, 18-12-2026). Antes de repartir
// se descuenta lo que es del mes y no de una sede: el IVA real del F29 (en
// vez del que estima Lentia) y los gastos generales sin sede, como el contador.
async function cargarSueldosPeriodo(supabase: Cliente, tenantId: string, hoy: string, chequeos: Chequeo[], actualId: string | null,
  sueldosActual: ReturnType<typeof sueldosHastaHoy> | null, baseActual: BaseSueldos | null): Promise<SueldosPeriodo | null> {
  const [a, m] = hoy.split("-").map(Number);
  const inicio = new Date(Date.UTC(a, m - 2, 1)).toISOString().slice(0, 10);
  const grupos: GrupoSueldos[] = [];
  for (const c of chequeos.filter(c => c.desde >= inicio && c.desde <= hoy)) {
    const r: { sueldos: ReturnType<typeof sueldosHastaHoy> | null; baseSueldos: BaseSueldos | null } | null = c.id === actualId
      ? { sueldos: sueldosActual, baseSueldos: baseActual }
      : await cargarCajaSimple(supabase, tenantId, hoy, c.id, true).catch(() => null);
    const s = r?.sueldos ?? null;
    if (s && s.some(x => x.total !== 0 || x.retirado !== 0))
      grupos.push({ id: c.id, nombre: c.nombre, desde: c.desde, independiente: Boolean(c.independiente), sueldos: s, base: r?.baseSueldos ?? undefined });
  }
  if (!grupos.length) return null;
  grupos.sort((x, y) => x.desde.localeCompare(y.desde));
  const [f29, pagosSii, generales] = await Promise.all([
    supabase.from("impuestos_mensuales").select("periodo,total_declarado").eq("tenant_id", tenantId).gte("periodo", inicio),
    supabase.from("impuestos_pagos").select("periodo,gastos_globales:gasto_id(monto)").eq("tenant_id", tenantId).gte("periodo", inicio).is("anulado_en", null),
    leerTodas((x, y) => supabase.from("gastos_globales").select("id,fecha,descripcion,monto,categoria,caja,operativo_id,chequeo_id")
      .eq("tenant_id", tenantId).is("operativo_id", null).is("chequeo_id", null).gte("fecha", inicio).lte("fecha", hoy).order("id").range(x, y)),
  ]);
  const descuentos: DescuentoPeriodo[] = [];
  const avisos: { texto: string; href: string }[] = [];
  let ivaPorPagar = 0;
  // IVA: Lentia ya restó su estimado en cada chequeo. Si el mes tiene F29
  // anotado en Impuestos, se cambia el estimado por lo declarado.
  for (const periodo of mesesDesde(inicio, hoy)) {
    const delMes = grupos.filter(g => g.desde.slice(0, 7) === periodo.slice(0, 7));
    const estimado = delMes.reduce((t, g) => t + (g.base?.iva ?? 0), 0);
    const declarado = f29.error ? null : (f29.data ?? []).find(f => String(f.periodo).slice(0, 7) === periodo.slice(0, 7))?.total_declarado ?? null;
    const pagado = (pagosSii.data ?? []).filter(p => String(p.periodo).slice(0, 7) === periodo.slice(0, 7)).reduce((t, p) => {
      const g = Array.isArray(p.gastos_globales) ? p.gastos_globales[0] : p.gastos_globales;
      return t + Number((g as { monto?: number } | null)?.monto ?? 0); }, 0);
    if (declarado !== null) {
      const d = Number(declarado);
      if (d !== estimado) descuentos.push({ clave: `iva-${periodo}`, monto: d - estimado,
        titulo: `IVA de ${nombreMes(periodo)}: F29 $${d.toLocaleString("es-CL")} en vez de los $${estimado.toLocaleString("es-CL")} que estimaba Lentia` });
      ivaPorPagar += Math.max(0, d - pagado);
    } else if (delMes.length) {
      if (estimado > 0) avisos.push({ href: "/impuestos",
        texto: `IVA de ${nombreMes(periodo)} sin anotar: uso lo que estima Lentia, $${estimado.toLocaleString("es-CL")}. Anota el F29 en Impuestos para usar el real.` });
      ivaPorPagar += Math.max(0, estimado - pagado);
    }
  }
  // Gastos generales sin sede (contador, transferencias sueltas). Lo que ya
  // se asignó a una sede se cuenta en esa sede.
  const gen = ((generales.data ?? []) as GastoSimple[]).filter(g => claseGasto(g) === "gasto");
  const asignado = new Map<string, number>();
  if (gen.length) {
    const r = await supabase.from("gastos_asignaciones").select("gasto_id,monto").eq("tenant_id", tenantId)
      .in("gasto_id", gen.map(g => g.id)).is("anulado_en", null);
    for (const x of r.data ?? []) asignado.set(x.gasto_id, (asignado.get(x.gasto_id) ?? 0) + Number(x.monto));
  }
  const netos = gen.map(g => ({ ...g, monto: Math.max(0, g.monto - (asignado.get(g.id) ?? 0)) })).filter(g => g.monto > 0);
  if (netos.length) descuentos.push({ clave: "generales", titulo: "Gastos generales sin sede", monto: netos.reduce((t, g) => t + g.monto, 0),
    detalle: netos.map(g => `${g.descripcion}: $${g.monto.toLocaleString("es-CL")}`) });
  if (!netos.some(g => /contador/i.test(g.descripcion)))
    avisos.push({ href: "/gastos", texto: "El contador no está anotado este período. Cuando lo pagues, anótalo en Gastos como gasto general y se descuenta aquí solo." });
  const total = sumarSueldos(grupos, descuentos);
  return { total, grupos, descuentos, avisos, utilidad: paraRepartir(grupos, descuentos),
    porCobrar: grupos.reduce((t, g) => t + (g.base?.porCobrar ?? 0), 0),
    fidesPorPagar: grupos.reduce((t, g) => t + (g.base?.fidesPorPagar ?? 0), 0), ivaPorPagar };
}

// Vista mensual: los chequeos que empezaron en el mes (con la misma cuenta
// que Operativos) más los gastos generales del mes que no son de ninguna sede.
export async function cargarMesCaja(supabase: Cliente, tenantId: string, hoy: string, mes: string) {
  const inicio = `${mes}-01`;
  const [a, m] = mes.split("-").map(Number);
  const fin = new Date(Date.UTC(a, m, 1)).toISOString().slice(0, 10);
  const [grupos, generales] = await Promise.all([
    gruposDeVenta(supabase, tenantId, { desde: inicio, hasta: fin }),
    leerTodas((x, y) => supabase.from("gastos_globales").select("id,fecha,descripcion,monto,categoria,caja,operativo_id,chequeo_id")
      .eq("tenant_id", tenantId).is("operativo_id", null).is("chequeo_id", null).gte("fecha", inicio).lt("fecha", fin).order("id").range(x, y)),
  ]);
  if (!grupos || generales.error) return null;
  const filas = [];
  for (const c of grupos.filter(g => g.desde <= hoy).reverse()) {
    const ambito = await ambitoDe(supabase, tenantId, c);
    const datos = ambito ? await cargarCajaChequeo(supabase, tenantId, ambito.chequeo, ambito.sedes, hoy) : null;
    filas.push({ chequeo: c, venta: datos ? ventaConIva(datos.n, Boolean(datos.sii?.declarado)).venta : null, ivaDeclarado: Boolean(datos?.sii?.declarado) });
  }
  // Lo de un gasto general que ya se asignó a una sede se cuenta en esa sede.
  const ids = (generales.data ?? []).map(g => g.id);
  const asignado = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 50) {
    const r = await supabase.from("gastos_asignaciones").select("gasto_id,monto").eq("tenant_id", tenantId)
      .in("gasto_id", ids.slice(i, i + 50)).is("anulado_en", null);
    for (const x of r.data ?? []) asignado.set(x.gasto_id, (asignado.get(x.gasto_id) ?? 0) + Number(x.monto));
  }
  const netos = ((generales.data ?? []) as GastoSimple[]).map(g => ({ ...g, monto: Math.max(0, g.monto - (asignado.get(g.id) ?? 0)) }));
  return { mes, filas, generales: netos };
}
