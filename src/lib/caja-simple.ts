import { calcularSueldos } from "./sueldos";
// La caja en simple: cuánto hay de verdad, cuánto dice Lentia que debería
// haber y, si no calza, en qué cuenta y por qué podría ser.
//
// Reglas que este archivo cuida (pedidas por administración):
// - Mercado Pago y efectivo se cuadran por separado. Un +20.000 en una y un
//   −20.000 en la otra NO es "cuadrado": son dos descuadres.
// - Sin una lectura de hoy (saldo de Mercado Pago o conteo del sobre) la
//   cuenta queda "Por verificar", nunca "Cuadra".
// - Venta no es cobro y caja no es utilidad. Pagar a Fides, comprar marcos
//   para stock, pagar el F29, retirar o ahorrar mueve la caja pero no es un
//   gasto nuevo del resultado (ese costo ya está en lo vendido).
// - Todo en pesos enteros.

export type CategoriaCorta = "Laboratorio" | "Marcos" | "Equipos" | "Comida" | "Transporte" | "Otros";
export const CATEGORIAS: readonly CategoriaCorta[] = ["Laboratorio", "Marcos", "Equipos", "Comida", "Transporte", "Otros"];

// Qué es una salida de plata, para saber si toca la utilidad.
//  - gasto: costo del período (comida, bencina, arriendo de equipos…).
//  - pago_laboratorio / pago_marcos: pago de un costo que ya se descontó en
//    lo vendido (costo de las OT). Baja caja, no utilidad.
//  - compra_stock: marcos o insumos que quedan en inventario. Baja caja; la
//    utilidad baja recién cuando ese marco se vende.
//  - impuesto: pago del F29. El IVA ya se restó de la utilidad.
export type ClaseSalida = "gasto" | "pago_laboratorio" | "pago_marcos" | "compra_stock" | "impuesto";

export type GastoSimple = {
  id: string; fecha: string; descripcion: string; monto: number; categoria: string;
  caja?: string | null; operativo_id?: string | null; chequeo_id?: string | null;
};

const normal = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function claseGasto(g: { descripcion: string; categoria: string }): ClaseSalida {
  const d = g.descripcion;
  if (d.startsWith("SII F29 · ")) return "impuesto";
  if (d.startsWith("Fides · ")) return "pago_laboratorio";
  if (d.startsWith("Marcos · ")) return "pago_marcos";
  if (g.categoria === "compra_inventario" || d.startsWith("Reposición de marcos · ")) return "compra_stock";
  return "gasto";
}

// Pocas categorías a propósito. El orden importa: "comida del equipo" es
// comida, no arriendo de equipos; "bencina para llevar los equipos" es
// transporte.
export function categoriaCorta(g: { descripcion: string; categoria: string }): CategoriaCorta {
  const d = g.descripcion;
  const t = normal(d);
  if (d.startsWith("Fides · ") || /\b(fides|laboratorio|cristal(es)?|lentes? de laboratorio)\b/.test(t)) return "Laboratorio";
  if (d.startsWith("Marcos · ") || d.startsWith("Reposición de marcos · ") || /\b(marcos?|armazon(es)?)\b/.test(t)) return "Marcos";
  if (d.startsWith("Costo operativo · costo_comida · ") || d.startsWith("Costo operativo · costo_viaticos · ")
    || /\b(comida|almuerzo|colacion(es)?|once|desayuno|cena|viatico(s)?|cafe|bebida(s)?)\b/.test(t)) return "Comida";
  if (/^Costo operativo · costo_(transporte|peajes|hospedaje) · /.test(d)
    || /\b(bencina|combustible|petroleo|diesel|peaje(s)?|tag|estacionamiento|uber|taxi|pasaje(s)?|traslado|transporte|hospedaje)\b/.test(t)) return "Transporte";
  if (d.startsWith("Costo operativo · costo_equipos · ") || /^arriendo de equipos?\b/i.test(d.trim())
    || (g.categoria === "arriendo" && /\bequipos?\b/.test(t)) || /\b(autorrefractometro|refractometro|cartilla|equipo(s)?)\b/.test(t)) return "Equipos";
  return "Otros";
}

export type Lectura = { real: number; libro: number; en: string };
export type EstadoCuenta = "cuadra" | "sobra" | "falta" | "por_verificar";
export type CuentaConciliada = {
  real: number | null;          // lo que hay de verdad (última lectura)
  lentia: number;               // lo que dice el libro de Lentia ahora
  diferencia: number | null;    // real − libro; + sobra, − falta
  nueva: number | null;         // parte de la diferencia aparecida desde la lectura anterior
  lecturaEn: string | null;
  estado: EstadoCuenta;
  motivo: string;
};

export const diaChile = (iso: string) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Santiago" }).format(new Date(iso));

// Conciliación de UNA cuenta al mismo corte. El libro (lo que dice Lentia)
// parte en cero cuando empezó Lentia y suma entradas menos salidas, así que
// "esperado" = saldo inicial confirmado (0) + entradas − salidas = libro.
// La última lectura real se compara contra el libro de ahora; si entre la
// lectura y ahora hubo movimientos, se proyecta la lectura con esos
// movimientos para que ambos números sean del mismo corte.
export function conciliarCuenta(
  lecturas: Lectura[], libroAhora: number, hoy: string, tolerancia = 0,
): CuentaConciliada {
  const orden = [...lecturas].filter(l => Number.isFinite(Date.parse(l.en))).sort((a, b) => Date.parse(a.en) - Date.parse(b.en));
  const ultima = orden.at(-1);
  if (!ultima) return { real: null, lentia: libroAhora, diferencia: null, nueva: null, lecturaEn: null,
    estado: "por_verificar", motivo: "Falta anotar cuánto hay de verdad." };
  // Mismo corte: lo que había en la lectura más lo que entró y salió después.
  const real = ultima.real + (libroAhora - ultima.libro);
  const diferencia = real - libroAhora;
  const anterior = orden.at(-2);
  const nueva = anterior ? diferencia - (anterior.real - anterior.libro) : diferencia;
  if (diaChile(ultima.en) !== hoy) return { real, lentia: libroAhora, diferencia, nueva, lecturaEn: ultima.en,
    estado: "por_verificar", motivo: "La última lectura no es de hoy." };
  const estado: EstadoCuenta = Math.abs(diferencia) <= tolerancia ? "cuadra" : diferencia > 0 ? "sobra" : "falta";
  return { real, lentia: libroAhora, diferencia, nueva, lecturaEn: ultima.en, estado,
    motivo: estado === "cuadra" ? "Calza con Lentia." : estado === "sobra" ? "Hay más de lo que dice Lentia." : "Hay menos de lo que dice Lentia." };
}

// Un conteo es lo que había en ese momento. Para llevarlo a hoy solo se
// suman los movimientos que ocurrieron DESPUÉS del conteo, según su fecha,
// no según cuándo se anotaron en Lentia. Un gasto de noviembre anotado
// después del conteo ya estaba fuera del sobre cuando se contó.
// fecha: día (AAAA-MM-DD) o instante ISO; anotado: cuándo se registró, para
// desempatar un movimiento del mismo día del conteo.
export type MovimientoCaja = { monto: number; fecha: string; anotado?: string | null };
export function ocurrioDespues(m: { fecha: string; anotado?: string | null }, corte: string) {
  if (m.fecha.length > 10) return Date.parse(m.fecha) > Date.parse(corte);
  const dia = diaChile(corte);
  if (m.fecha !== dia) return m.fecha > dia;
  return m.anotado ? Date.parse(m.anotado) > Date.parse(corte) : false;
}
// Libro al momento del conteo = libro de ahora menos lo que pasó después.
// monto: + entra al sobre, − sale del sobre.
export function libroAlCorte(libroAhora: number, movimientos: MovimientoCaja[], corte: string) {
  return libroAhora - movimientos.filter(m => ocurrioDespues(m, corte)).reduce((s, m) => s + m.monto, 0);
}

// La caja total cuadra solo si CADA cuenta cuadra. Nunca se compensan.
export function estadoCaja(mp: CuentaConciliada, efectivo: CuentaConciliada) {
  const real = mp.real !== null && efectivo.real !== null ? mp.real + efectivo.real : null;
  const lentia = mp.lentia + efectivo.lentia;
  const estados = [mp.estado, efectivo.estado];
  const estado: "cuadra" | "descuadre" | "por_verificar" = estados.includes("por_verificar") ? "por_verificar"
    : estados.every(e => e === "cuadra") ? "cuadra" : "descuadre";
  const opuestas = mp.diferencia !== null && efectivo.diferencia !== null
    && Math.sign(mp.diferencia) * Math.sign(efectivo.diferencia) < 0;
  return { real, lentia, estado, opuestas };
}

// Agrupa las salidas del período: lo que es gasto (baja utilidad) por
// categoría, y aparte lo que solo mueve caja.
export function agruparSalidas(gastos: Pick<GastoSimple, "descripcion" | "categoria" | "monto">[]) {
  const porCategoria = Object.fromEntries(CATEGORIAS.map(c => [c, 0])) as Record<CategoriaCorta, number>;
  const fuera: Record<Exclude<ClaseSalida, "gasto">, number> = { pago_laboratorio: 0, pago_marcos: 0, compra_stock: 0, impuesto: 0 };
  for (const g of gastos) {
    const clase = claseGasto(g);
    if (clase === "gasto") porCategoria[categoriaCorta(g)] += g.monto;
    else fuera[clase] += g.monto;
  }
  const gastos_ = CATEGORIAS.reduce((s, c) => s + porCategoria[c], 0);
  const soloCaja = fuera.pago_laboratorio + fuera.pago_marcos + fuera.compra_stock + fuera.impuesto;
  return { porCategoria, gastos: gastos_, fuera, soloCaja };
}

// Utilidad del período. Venta y costo de lo vendido van en la misma base
// (con IVA incluido en la venta; el IVA se resta aparte). La compra de
// stock NO se resta: el marco se descuenta cuando se vende (costoMarcos).
export function utilidadPeriodo(p: {
  vendido: number; iva: number; costoLaboratorio: number; costoMarcos: number;
  comisionTarjeta: number; comisionVentas: number; gastos: number;
}) {
  return p.vendido - p.iva - p.costoLaboratorio - p.costoMarcos - p.comisionTarjeta - p.comisionVentas - p.gastos;
}

// IVA incluido en una venta bruta (19/119), redondeado a peso.
export const ivaIncluido = (bruto: number) => Math.round(bruto * 19 / 119);

export type Alerta = { tipo: string; gravedad: "alta" | "media"; texto: string; monto?: number; ids?: string[];
  operativoId?: string; cuenta?: "mp" | "efectivo" };

type OperativoAlerta = { id: string; nombre: string; fecha: string; fecha_fin: string | null;
  costo_equipos?: number | null; costo_comida?: number | null; costo_transporte?: number | null; chequeo_id?: string | null };

const dias = (desde: string, hasta: string) => {
  const r: string[] = [];
  for (let t = Date.parse(desde + "T12:00:00Z"); t <= Date.parse(hasta + "T12:00:00Z") && r.length < 31; t += 86400000)
    r.push(new Date(t).toISOString().slice(0, 10));
  return r;
};

// Revisión automática: no registra nada, solo señala lo que no calza.
export function alertasCaja(d: {
  gastos: GastoSimple[];
  operativos: OperativoAlerta[];
  marcosDeStockPorOperativo?: Record<string, number>; // marcos vendidos que salieron del stock
  libro?: { efectivo: number; digital: number };
  cuentas?: { mp: CuentaConciliada; efectivo: CuentaConciliada };
}): Alerta[] {
  const alertas: Alerta[] = [];
  const nombre = new Map(d.operativos.map(o => [o.id, o.nombre]));

  // 1. Mismo pago anotado dos veces (mismo monto, misma descripción, ±1 día).
  const vistos = new Map<string, GastoSimple>();
  for (const g of [...d.gastos].sort((a, b) => a.fecha.localeCompare(b.fecha))) {
    for (const delta of [0, -1]) {
      const f = new Date(Date.parse(g.fecha + "T12:00:00Z") + delta * 86400000).toISOString().slice(0, 10);
      const previo = vistos.get(`${g.monto}|${normal(g.descripcion)}|${g.operativo_id ?? g.chequeo_id ?? ""}|${f}`);
      if (previo) { alertas.push({ tipo: "duplicado", gravedad: "media", monto: g.monto, ids: [previo.id, g.id], operativoId: g.operativo_id ?? undefined,
        texto: `"${g.descripcion}" por $${g.monto.toLocaleString("es-CL")} aparece dos veces seguidas. ¿Es el mismo pago anotado dos veces?` }); break; }
    }
    vistos.set(`${g.monto}|${normal(g.descripcion)}|${g.operativo_id ?? g.chequeo_id ?? ""}|${g.fecha}`, g);
  }

  // 2. Marcos pagados por sede cuando salieron del stock: ya se pagaron al
  //    comprarlos, así que ese pago probablemente no salió de la cuenta.
  const comprasStock = d.gastos.filter(g => claseGasto(g) === "compra_stock").reduce((s, g) => s + g.monto, 0);
  for (const [op, monto] of sumarPor(d.gastos.filter(g => claseGasto(g) === "pago_marcos" && g.operativo_id), g => g.operativo_id!)) {
    if ((d.marcosDeStockPorOperativo?.[op] ?? 0) > 0 && comprasStock > 0)
      alertas.push({ tipo: "marcos_de_stock", gravedad: "alta", monto, operativoId: op,
        ids: d.gastos.filter(g => g.operativo_id === op && claseGasto(g) === "pago_marcos").map(g => g.id),
        texto: `Pago de marcos de ${nombre.get(op) ?? "una sede"} por $${monto.toLocaleString("es-CL")}: esos marcos salieron del stock, que ya se pagó al comprarlo. ¿Salió de verdad esta plata?` });
  }

  // 3. Más de un pago a laboratorio para la misma sede con la misma
  // descripción. Una factura aparte (otro detalle) no es repetido.
  for (const [, pagos] of agruparPor(d.gastos.filter(g => claseGasto(g) === "pago_laboratorio" && g.operativo_id), g => `${g.operativo_id}|${g.descripcion}`)) {
    const op = pagos[0].operativo_id!;
    if (pagos.length > 1) alertas.push({ tipo: "laboratorio_repetido", gravedad: "media", ids: pagos.map(p => p.id), operativoId: op,
      monto: pagos.reduce((s, p) => s + p.monto, 0),
      texto: `${nombre.get(op) ?? "Una sede"} tiene ${pagos.length} pagos a laboratorio por $${pagos.reduce((s, p) => s + p.monto, 0).toLocaleString("es-CL")} en total. Revisa si es un abono y un saldo o el mismo pago dos veces.` });
  }

  // 4. Todo día de operativo tiene detrás arriendo de equipos, comida y bencina.
  for (const op of d.operativos) {
    const propios = d.gastos.filter(g => g.operativo_id === op.id || (op.chequeo_id && g.chequeo_id === op.chequeo_id && !g.operativo_id));
    const tiene = (c: CategoriaCorta) => propios.some(g => categoriaCorta(g) === c);
    const faltan: string[] = [];
    if (!tiene("Equipos") && !(op.costo_equipos && op.costo_equipos > 0)) faltan.push("arriendo de equipos");
    if (!tiene("Comida") && !(op.costo_comida && op.costo_comida > 0)) faltan.push("comida");
    if (!tiene("Transporte") && !(op.costo_transporte && op.costo_transporte > 0)) faltan.push("bencina");
    if (faltan.length) alertas.push({ tipo: "dia_sin_gastos", gravedad: "media", operativoId: op.id,
      texto: `${op.nombre} (${dias(op.fecha, op.fecha_fin ?? op.fecha).length} día${op.fecha_fin && op.fecha_fin !== op.fecha ? "s" : ""}) no tiene ${unir(faltan)}. Probablemente no se anotó.` });
  }

  // 5. Un libro negativo es imposible: falta una entrada o sobra una salida.
  if (d.libro) for (const [cuenta, valor, clave] of [["Mercado Pago", d.libro.digital, "mp"], ["Efectivo", d.libro.efectivo, "efectivo"]] as const)
    if (valor < 0) alertas.push({ tipo: "libro_negativo", gravedad: "alta", monto: valor, cuenta: clave,
      texto: `Lentia dice que en ${cuenta} hay $${valor.toLocaleString("es-CL")}. Eso no puede ser: hay salidas anotadas de más o entradas sin anotar.` });

  // 6. Descuadre por cuenta, cada una por su lado.
  if (d.cuentas) {
    for (const [cuenta, c, clave] of [["Mercado Pago", d.cuentas.mp, "mp"], ["Efectivo", d.cuentas.efectivo, "efectivo"]] as const)
      if ((c.estado === "sobra" || c.estado === "falta") && c.diferencia !== null)
        alertas.push({ tipo: "descuadre", gravedad: "alta", monto: c.diferencia, cuenta: clave,
          texto: `${cuenta}: ${c.estado === "sobra" ? "sobran" : "faltan"} $${Math.abs(c.diferencia).toLocaleString("es-CL")} respecto de Lentia.` });
    const e = estadoCaja(d.cuentas.mp, d.cuentas.efectivo);
    if (e.opuestas) alertas.push({ tipo: "descuadres_opuestos", gravedad: "media",
      texto: "Una cuenta tiene de más y la otra de menos. Puede ser efectivo depositado en Mercado Pago (o al revés) sin anotar." });
  }
  return alertas.sort((a, b) => (a.gravedad === b.gravedad ? Math.abs(b.monto ?? 0) - Math.abs(a.monto ?? 0) : a.gravedad === "alta" ? -1 : 1));
}

function agruparPor<T>(xs: T[], k: (x: T) => string) {
  const m = new Map<string, T[]>();
  for (const x of xs) m.set(k(x), [...(m.get(k(x)) ?? []), x]);
  return m;
}
function sumarPor<T extends { monto: number }>(xs: T[], k: (x: T) => string) {
  return new Map([...agruparPor(xs, k)].map(([c, v]) => [c, v.reduce((s, x) => s + x.monto, 0)]));
}
const unir = (xs: string[]) => xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} ni ${xs.at(-1)}`;

// Candidatos para explicar una diferencia de una cuenta: salidas anotadas
// cuya suma coincide con la diferencia (sobra plata → quizá esas salidas
// no ocurrieron). Devuelve combinaciones de hasta 3 movimientos.
export function candidatosDiferencia(diferencia: number, movimientos: { id: string; monto: number; texto: string }[], tolerancia = 0) {
  const objetivo = Math.abs(diferencia);
  const xs = movimientos.filter(m => m.monto > 0 && m.monto <= objetivo + tolerancia).slice(0, 60);
  const r: { ids: string[]; total: number; textos: string[] }[] = [];
  const cerca = (t: number) => Math.abs(t - objetivo) <= tolerancia;
  for (let i = 0; i < xs.length; i++) {
    if (cerca(xs[i].monto)) r.push({ ids: [xs[i].id], total: xs[i].monto, textos: [xs[i].texto] });
    for (let j = i + 1; j < xs.length; j++) {
      const t2 = xs[i].monto + xs[j].monto;
      if (cerca(t2)) r.push({ ids: [xs[i].id, xs[j].id], total: t2, textos: [xs[i].texto, xs[j].texto] });
      for (let k = j + 1; k < xs.length && r.length < 10; k++) {
        const t3 = t2 + xs[k].monto;
        if (cerca(t3)) r.push({ ids: [xs[i].id, xs[j].id, xs[k].id], total: t3, textos: [xs[i].texto, xs[j].texto, xs[k].texto] });
      }
    }
    if (r.length >= 10) break;
  }
  return r;
}

// ¿A dónde se va cada peso vendido? Se arma con los mismos números del
// chequeo (Operativos y Caja usan la misma cuenta). "Gastos" es lo que queda
// entre la venta y la utilidad después de los costos de lo vendido, así la
// suma siempre cierra con la utilidad que muestra Lentia.
export type ResumenVentaChequeo = {
  vendido: number; cobrado: number; porCobrar: number; utilidad: number; iva: number; comisionVentas: number;
  filas: { desglose: { totalCristales: number; totalArmazones: number; totalOtros: number }; comisionTarjeta: number;
    sede?: { id: string; nombre: string; fecha?: string }; pacientes?: number; ventas?: number; vendido?: number; utilidad?: number }[];
};
// ivaUsado: el IVA con que se calcula la utilidad. Si el mes no está
// declarado conviene pasar el estimado con crédito (rangoIva().conCredito),
// porque el de Lentia (19/119 de la venta) no descuenta las facturas.
export function desgloseVenta(n: ResumenVentaChequeo, ivaUsado = n.iva) {
  const suma = (f: (x: ResumenVentaChequeo["filas"][number]) => number) => n.filas.reduce((s, x) => s + f(x), 0);
  const laboratorio = suma(f => f.desglose.totalCristales);
  const marcos = suma(f => f.desglose.totalArmazones);
  const otrosProductos = suma(f => f.desglose.totalOtros);
  const comisiones = suma(f => f.comisionTarjeta) + n.comisionVentas;
  const gastos = n.vendido - laboratorio - marcos - otrosProductos - comisiones - n.utilidad;
  const utilidad = n.utilidad - ivaUsado; // después de IVA: la que de verdad queda
  const partes = [
    { clave: "laboratorio", titulo: "Laboratorio (Fides)", monto: laboratorio },
    { clave: "marcos", titulo: "Marcos vendidos", monto: marcos + otrosProductos },
    { clave: "iva", titulo: "IVA", monto: ivaUsado },
    { clave: "comisiones", titulo: "Comisiones (tarjeta y venta)", monto: comisiones },
    { clave: "gastos", titulo: "Gastos del operativo", monto: gastos },
    { clave: "utilidad", titulo: "Utilidad", monto: utilidad },
  ].map(p => ({ ...p, pct: n.vendido > 0 ? Math.round(p.monto * 1000 / n.vendido) / 10 : 0 }));
  return { vendido: n.vendido, cobrado: n.cobrado, porCobrar: n.porCobrar, laboratorio, marcos: marcos + otrosProductos,
    comisiones, gastos, iva: ivaUsado, utilidad, partes };
}

// Cada sede del chequeo con lo que dejó después de IVA (el IVA se reparte
// según lo vendido) y por qué: pocos pacientes, poca compra o mucho costo.
export function porSede(n: ResumenVentaChequeo, ivaUsado = n.iva) {
  const filas = n.filas.filter(f => f.sede);
  const vendidoTotal = filas.reduce((s, f) => s + (f.vendido ?? 0), 0);
  const r = filas.map(f => {
    const vendido = f.vendido ?? 0;
    const iva = vendidoTotal > 0 ? Math.round(ivaUsado * vendido / vendidoTotal) : 0;
    const pacientes = f.pacientes ?? 0;
    const ventas = f.ventas ?? 0;
    return { id: f.sede!.id, nombre: f.sede!.nombre, fecha: f.sede!.fecha ?? null, pacientes, ventas, vendido,
      utilidad: (f.utilidad ?? 0) - iva,
      compran: pacientes > 0 ? Math.round(ventas * 100 / pacientes) : null,
      ticket: ventas > 0 ? Math.round(vendido / ventas) : null };
  });
  // El redondeo del reparto queda en la última sede para que la suma calce.
  if (r.length) {
    const repartido = r.reduce((s, x, i) => s + (filas[i].utilidad ?? 0) - x.utilidad, 0);
    r[r.length - 1].utilidad -= ivaUsado - repartido;
  }
  return r;
}

// Gastos del operativo por categoría corta: lo planificado en la sede
// (costo_*) más lo anotado como gasto que no es pago de un costo.
const CLAVE_CATEGORIA: Record<string, CategoriaCorta> = {
  costo_equipos: "Equipos", costo_comida: "Comida", costo_viaticos: "Comida",
  costo_transporte: "Transporte", costo_peajes: "Transporte", costo_hospedaje: "Transporte",
  costo_arriendo: "Otros", costo_ayudante: "Otros", costo_otros: "Otros",
};
export function gastosPorCategoria(
  sedes: Record<string, unknown>[], anotados: Pick<GastoSimple, "descripcion" | "categoria" | "monto">[], totalGastos?: number,
) {
  const r = Object.fromEntries(CATEGORIAS.map(c => [c, 0])) as Record<CategoriaCorta, number>;
  for (const s of sedes) for (const [clave, cat] of Object.entries(CLAVE_CATEGORIA)) {
    const v = Number(s[clave] ?? 0);
    if (Number.isFinite(v)) r[cat] += v;
  }
  for (const g of anotados) if (claseGasto(g) === "gasto" && !g.descripcion.startsWith("Costo operativo · ")) r[categoriaCorta(g)] += g.monto;
  // Si algo quedó fuera (ajustes, coberturas), se muestra como Otros para
  // que la suma calce con el total de gastos de la utilidad.
  if (totalGastos !== undefined) r.Otros += totalGastos - CATEGORIAS.reduce((s, c) => s + r[c], 0);
  return r;
}

// Lentia estima el IVA como 19/119 de lo cobrado con tarjeta cuando el mes no
// está declarado: no descuenta el crédito de las facturas de Fides y de los
// marcos. Esto da el rango para no confiar a ciegas en un solo número.
export function rangoIva(ivaLentia: number, comprasConFactura: number, declarado: boolean) {
  const credito = declarado ? 0 : ivaIncluido(comprasConFactura);
  return { lentia: ivaLentia, conCredito: Math.max(0, ivaLentia - credito), credito, declarado };
}

// Una sola cuenta para Caja, Por mes y la IA: el IVA declarado si el mes
// tiene F29; si no, el estimado con crédito de las facturas.
export function ventaConIva(n: ResumenVentaChequeo, declarado: boolean) {
  const bruto = desgloseVenta(n);
  const iva = rangoIva(n.iva, bruto.laboratorio + bruto.marcos, declarado);
  const usado = declarado ? iva.lentia : iva.conCredito;
  return { venta: desgloseVenta(n, usado), iva, sedes: porSede(n, usado) };
}

// Rentabilidad: de cada $100 vendidos, cuánto queda limpio después de
// laboratorio, marcos, IVA, comisiones y gastos. Un decimal.
export function rentabilidad(utilidad: number, vendido: number) {
  if (!(vendido > 0)) return null;
  const pct = Math.round(utilidad * 1000 / vendido) / 10;
  const nivel = pct < 0 ? "perdida" : pct < 10 ? "baja" : pct < 20 ? "justa" : "buena";
  const texto = { perdida: "Pérdida: lo vendido no alcanzó a cubrir los costos.",
    baja: "Baja: queda poco para ahorrar o repartir.",
    justa: "Justa: deja algo, pero cualquier gasto extra se la come.",
    buena: "Buena: sobre 20% hay espacio para ahorrar y repartir." }[nivel];
  return { pct, nivel: nivel as "perdida" | "baja" | "justa" | "buena", texto,
    frase: `De cada $100 que vendiste te ${pct < 0 ? "faltaron" : "quedaron"} $${Math.abs(pct).toLocaleString("es-CL")} limpios.` };
}

// Lista de lo que falta cuadrar, armada desde la revisión automática. Cada
// fila lleva al lugar exacto donde se corrige. No cambia nada por sí sola.
export type PorCuadrar = { clave: string; titulo: string; detalle: string; monto?: number; href: string; gravedad: "alta" | "media" };
export function listaPorCuadrar(alertas: Alerta[], extra: { fidesSinConfirmar?: { id: string; nombre: string }[]; nombres?: Record<string, string> } = {}) {
  const $ = (n: number) => `$${Math.abs(n).toLocaleString("es-CL")}`;
  const nombre = (id?: string) => (id && extra.nombres?.[id]) || "la sede";
  const gastosDe = (id?: string) => `/caja?ver=gastos&detalle=historial${id ? `&op=${id}` : ""}`;
  const r: PorCuadrar[] = [];
  alertas.forEach((a, i) => {
    const clave = `${a.tipo}-${a.operativoId ?? a.cuenta ?? i}-${i}`;
    switch (a.tipo) {
      case "descuadre": {
        const mp = a.cuenta === "mp"; const m = a.monto ?? 0;
        r.push({ clave, gravedad: "alta", monto: m, href: `/caja?ver=cuadrar#${mp ? "mercadopago" : "efectivo"}`, detalle: a.texto,
          titulo: mp ? (m > 0 ? `Mercado Pago tiene ${$(m)} más de lo anotado` : `A Mercado Pago le faltan ${$(m)} de lo anotado`)
            : (m > 0 ? `Hay ${$(m)} más en efectivo de lo anotado` : `Lentia espera ${$(m)} más en efectivo de lo que contaste`) });
        break; }
      case "libro_negativo":
        r.push({ clave, gravedad: "alta", monto: a.monto, href: `/caja?ver=cuadrar#${a.cuenta === "mp" ? "mercadopago" : "efectivo"}`, detalle: a.texto,
          titulo: `${a.cuenta === "mp" ? "Mercado Pago" : "Efectivo"} queda negativo en Lentia` }); break;
      case "duplicado":
        r.push({ clave, gravedad: a.gravedad, monto: a.monto, href: gastosDe(a.operativoId), detalle: a.texto, titulo: `Posible gasto repetido en ${nombre(a.operativoId)}` }); break;
      case "laboratorio_repetido":
        r.push({ clave, gravedad: a.gravedad, monto: a.monto, href: gastosDe(a.operativoId), detalle: a.texto, titulo: `Fides pagado más de una vez en ${nombre(a.operativoId)}` }); break;
      case "marcos_de_stock":
        r.push({ clave, gravedad: a.gravedad, monto: a.monto, href: gastosDe(a.operativoId), detalle: a.texto, titulo: `Marcos de stock cobrados como gasto en ${nombre(a.operativoId)}` }); break;
      case "dia_sin_gastos":
        r.push({ clave, gravedad: "media", href: a.operativoId ? `/operativos/${a.operativoId}/cierre#costos` : "/operativos", detalle: a.texto,
          titulo: `Faltan gastos del día en ${nombre(a.operativoId)}` }); break;
      // iva_estimado no entra: el IVA se anota por mes en Impuestos, no por chequeo.
      default: break; // fides_sin_confirmar va por sede; descuadres_opuestos ya está en cada cuenta
    }
  });
  for (const s of extra.fidesSinConfirmar ?? [])
    r.push({ clave: `fides-${s.id}`, gravedad: "media", href: `/operativos/${s.id}/cierre#costos`, titulo: `Confirmar lo que cobró Fides en ${s.nombre}`,
      detalle: "El costo de laboratorio sale de las OT. Anota lo que cobró Fides para que la utilidad sea real." });
  return r.sort((a, b) => a.gravedad === b.gravedad ? Math.abs(b.monto ?? 0) - Math.abs(a.monto ?? 0) : a.gravedad === "alta" ? -1 : 1);
}

// Lo que Lentia calcula, al lado de lo que ustedes anotaron. Manda lo
// anotado: el cálculo de Lentia solo se muestra para comparar. Donde todavía
// no hay nada anotado, la utilidad queda "provisoria" y la fila lo dice.
export type CostoComparado = { clave: "laboratorio" | "iva" | "gastos"; titulo: string; lentia: number; real: number | null;
  faltan: string[]; href: string; ayuda: string; diferencia: number };
export function costosReales(e: {
  sedes: { id: string; nombre: string; costo_fides_real?: number | null; gastosLentia: number }[];
  labLentia: Record<string, number>;
  gastos: { operativo_id?: string | null; descripcion: string; categoria: string; monto: number }[];
  vendido: number; ivaDeclarado: number | null; utilidad: number; resumen: string;
  // Lo cobrado con tarjeta (débito y crédito): la única base del IVA (regla de Pablo).
  conTarjeta?: number;
}) {
  const porSede = (id: string, clase: ClaseSalida) => {
    const xs = e.gastos.filter(g => g.operativo_id === id && claseGasto(g) === clase);
    return xs.length ? xs.reduce((s, g) => s + g.monto, 0) : null;
  };
  const ajuste: Record<string, number> = {};
  const fila = (clave: "laboratorio" | "gastos", titulo: string, href: string, ayuda: string,
    lentiaDe: (s: (typeof e.sedes)[number]) => number, realDe: (s: (typeof e.sedes)[number]) => number | null): CostoComparado => {
    let lentia = 0, real = 0, diferencia = 0, hayReal = false; const faltan: string[] = [];
    for (const s of e.sedes) {
      const l = lentiaDe(s), r = realDe(s); lentia += l;
      if (r === null) { faltan.push(s.nombre); continue; }
      hayReal = true; real += r; diferencia += l - r; ajuste[s.id] = (ajuste[s.id] ?? 0) + l - r;
    }
    return { clave, titulo, lentia, real: hayReal ? real : null, faltan, href, ayuda, diferencia };
  };
  const filas: CostoComparado[] = [
    fila("laboratorio", "Laboratorio (Fides)", `${e.resumen}#laboratorio`, "Lentia lo saca de las OT. Real: lo que le pagaron a Fides.",
      s => e.labLentia[s.id] ?? 0, s => s.costo_fides_real ?? porSede(s.id, "pago_laboratorio")),
    fila("gastos", "Gastos del día", `${e.resumen}#gastos`, "Equipos, comida, bencina, ayudante. Real: lo anotado como gasto.",
      s => s.gastosLentia, s => porSede(s.id, "gasto")),
  ];
  // El IVA no se anota por operativo: se paga y se anota por mes en
  // Impuestos (regla de Pablo). Aquí solo se informa, no deja la utilidad
  // "provisoria" ni pide anotar nada en el chequeo.
  const iva: CostoComparado = { clave: "iva", titulo: "IVA", lentia: ivaIncluido(e.conTarjeta ?? e.vendido), real: e.ivaDeclarado, faltan: [],
    href: "/impuestos", ayuda: "Se anota por mes en Impuestos, cuando lo pagan.", diferencia: 0 };
  const diferencia = Object.values(ajuste).reduce((s, x) => s + x, 0);
  return { filas, iva, ajustePorSede: ajuste, utilidad: e.utilidad + diferencia, provisoria: filas.some(f => f.faltan.length > 0) };
}

// Cómo van los sueldos hasta hoy con la venta, los gastos reales y el IVA.
// Isadora: su % de la venta, no cambia con los gastos. Ahorro, Pamela y
// Pablo salen de la utilidad que queda: si suben los gastos, bajan.
// Diego no es sueldo: lo que se le paga va como gasto de ayudante.
export type SueldoHastaHoy = { persona: "isadora" | "madre" | "pablo" | "ahorro"; nombre: string; regla: string; total: number; retirado: number; falta: number };
export function sueldosHastaHoy(e: { comisionIsadora: number; isadoraPct: number; utilidad: number; ahorroPct: number; pamelaPct: number;
  retiros: readonly { persona: string; monto: number }[] }): SueldoHastaHoy[] {
  const s = calcularSueldos(0, e.utilidad, { comisionVendedoraPct: 0, comisionVendedoraBase: "venta_total", ahorroPct: e.ahorroPct, parteMadrePct: e.pamelaPct });
  const retirado = (p: string) => e.retiros.filter(r => r.persona === p).reduce((t, r) => t + Number(r.monto), 0);
  const filas: Omit<SueldoHastaHoy, "retirado" | "falta">[] = [
    { persona: "isadora", nombre: "Isadora", regla: `${e.isadoraPct}% de la venta. No cambia con los gastos.`, total: e.comisionIsadora },
    { persona: "madre", nombre: "Pamela", regla: `${e.pamelaPct}% de lo que queda. Baja si suben los gastos.`, total: s.parteMadre },
    { persona: "pablo", nombre: "Pablo", regla: `${100 - e.pamelaPct}% de lo que queda. Baja si suben los gastos.`, total: s.partePablo },
    { persona: "ahorro", nombre: "Ahorro", regla: `${e.ahorroPct}% de la utilidad.`, total: s.ahorro },
  ];
  return filas.map(f => { const r = retirado(f.persona); return { ...f, retirado: r, falta: f.total - r }; });
}

// Sueldos de varios chequeos juntos (regla de Pablo, 18-12-2026: los de
// noviembre no se han pagado, así que se suman a los de diciembre). Cada
// chequeo trae lo suyo y lo ya pagado; aquí se suma por persona. El pago
// nuevo se anota en el chequeo más viejo al que todavía le falta.
// Con la base de cada chequeo y los descuentos del período (IVA real del
// F29, gastos generales sin sede), Pamela, Pablo y el ahorro salen de una
// sola utilidad: la suma de los chequeos menos esos descuentos.
export type BaseSueldos = { utilidad: number; iva: number; ahorroPct: number; pamelaPct: number; porCobrar: number; fidesPorPagar: number };
export type GrupoSueldos = { id: string; nombre: string; desde: string; independiente: boolean; sueldos: SueldoHastaHoy[]; base?: BaseSueldos };
export type DescuentoPeriodo = { clave: string; titulo: string; monto: number; detalle?: string[] };
export type SueldoPeriodo = SueldoHastaHoy & { destino: { id: string; independiente: boolean } | null };
export function paraRepartir(grupos: readonly GrupoSueldos[], descuentos: readonly DescuentoPeriodo[] = []) {
  if (!grupos.length || grupos.some(g => !g.base)) return null;
  return grupos.reduce((t, g) => t + g.base!.utilidad, 0) - descuentos.reduce((t, d) => t + d.monto, 0);
}
export function sumarSueldos(grupos: readonly GrupoSueldos[], descuentos: readonly DescuentoPeriodo[] = []): SueldoPeriodo[] {
  const orden = [...grupos].sort((a, b) => a.desde.localeCompare(b.desde) || a.id.localeCompare(b.id));
  const base = orden.find(g => g.sueldos.length)?.sueldos ?? [];
  const u = paraRepartir(orden, descuentos);
  const pct = orden.find(g => g.base)?.base;
  const junto = u !== null && pct ? calcularSueldos(0, u, { comisionVendedoraPct: 0, comisionVendedoraBase: "venta_total",
    ahorroPct: pct.ahorroPct, parteMadrePct: pct.pamelaPct }) : null;
  return base.map(f => {
    const de = orden.map(g => ({ g, x: g.sueldos.find(y => y.persona === f.persona) })).filter(v => v.x);
    const retirado = de.reduce((t, v) => t + v.x!.retirado, 0);
    let total = de.reduce((t, v) => t + v.x!.total, 0);
    let regla = [...new Set(de.map(v => v.x!.regla))].join(" ");
    if (junto && pct && f.persona !== "isadora") {
      total = f.persona === "ahorro" ? junto.ahorro : f.persona === "madre" ? junto.parteMadre : junto.partePablo;
      regla = f.persona === "ahorro" ? `${pct.ahorroPct}% de lo que queda después de Isadora, el IVA y los gastos.`
        : `${f.persona === "madre" ? pct.pamelaPct : 100 - pct.pamelaPct}% de lo que queda después del ahorro. Baja si suben los gastos.`;
    }
    const conFalta = de.find(v => v.x!.falta > 0) ?? de[de.length - 1];
    return { ...f, regla, total, retirado, falta: total - retirado,
      destino: conFalta ? { id: conFalta.g.id, independiente: conFalta.g.independiente } : null };
  });
}
