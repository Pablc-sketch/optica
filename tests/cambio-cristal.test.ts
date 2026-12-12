import { describe, expect, it } from "vitest";
import type { CatalogoLaboratorio } from "../src/lib/costo-fides";
import type { FilaCristal, PotenciasReceta } from "../src/lib/precio-venta";
import { costoRealCristal } from "../src/lib/precio-venta";
import {
  claveCristal,
  cotizarCambioCristal,
  leerClaveCristal,
  posicionDelCambio,
  precioCobradoCambio,
} from "../src/lib/cambio-cristal";

const DIA = "2026-12-12";

const CATALOGO: CatalogoLaboratorio = {
  stock: [{ material: "CR AR 1.56", diseno: "MONOFOCAL", esfera_max: 2, cilindro_max: 2, precio_unitario: 670 }],
  laboratorio: [{ diseno: "MONOFOCAL CONFORT", material: "ORGANICO 1.56 HMC", precio_unitario: 3577 }],
  montaje: [
    { origen: "stock", material: "ORGANICO SIMPLE", diseno: "MONOFOCAL", precio: 2000 },
    { origen: "laboratorio", material: "ORGANICO SIMPLE", diseno: "MONOFOCAL", precio: 2000 },
  ],
  recargos: [],
  promociones: [],
  descuentoPct: 10,
};

const MONO_AR: FilaCristal = {
  tipo_lente: "Monofocal",
  tratamiento: "Orgánico Antirreflejo",
  rango_receta: "±2.00 / ±2.00",
  costo: 19278,
  precio_venta: 55000,
  precio_venta_stock: 38000,
  material_stock: "CR AR 1.56",
  material_laboratorio: "ORGANICO 1.56 HMC",
  diseno_laboratorio: "MONOFOCAL CONFORT",
  montaje_material: "ORGANICO SIMPLE",
};

const POR_COTIZAR: FilaCristal = { ...MONO_AR, tratamiento: "Policarbonato", precio_venta: 0, precio_venta_stock: null, exige_tarifa: true };

const receta: PotenciasReceta = { od_esfera: -1, od_cilindro: -0.5, od_add: null, oi_esfera: -1.25, oi_cilindro: null, oi_add: null };

const base = {
  filas: [MONO_AR, POR_COTIZAR],
  catalogo: CATALOGO,
  cristal: { tipoLente: "Monofocal", tratamiento: "Orgánico Antirreflejo" },
  posicion: "lejos" as const,
  potencias: receta,
  rangoActual: null,
  filtroAmbar: false,
  ambar: { costo: 7140, precio: 10000 },
  factorVenta: 0,
  hoy: DIA,
};

describe("clave del cristal elegido", () => {
  it("ida y vuelta", () => {
    const c = { tipoLente: "Bifocal", tratamiento: "Bifocal Filtro Azul" };
    expect(leerClaveCristal(claveCristal(c))).toEqual(c);
  });
  it("rechaza claves incompletas o con piezas de más", () => {
    expect(leerClaveCristal("Bifocal")).toBeNull();
    expect(leerClaveCristal("|||Antirreflejo")).toBeNull();
    expect(leerClaveCristal("a|||b|||c")).toBeNull();
  });
});

describe("posicionDelCambio", () => {
  it("solo el monofocal lleva lejos o cerca", () => {
    expect(posicionDelCambio("Bifocal", "cerca", "cerca")).toBeNull();
    expect(posicionDelCambio("Monofocal", "cerca", null)).toBe("cerca");
    expect(posicionDelCambio("Monofocal", null, "cerca")).toBe("cerca");
    expect(posicionDelCambio("Monofocal", null, null)).toBe("lejos");
  });
});

describe("cotizarCambioCristal", () => {
  it("cotiza como el punto de venta y suma el ámbar a costo y precio", () => {
    const sin = cotizarCambioCristal(base);
    const con = cotizarCambioCristal({ ...base, filtroAmbar: true });
    if ("error" in sin || "error" in con) throw new Error("no cotizó");
    const real = costoRealCristal(MONO_AR, receta, "lejos", CATALOGO, DIA)!;
    expect(sin.rangoReceta).toBe("±2.00 / ±2.00");
    expect(sin.origen).toBe(real.origen);
    expect(sin.costo).toBe(real.costo);
    expect(con.costo).toBe(real.costo + 7140);
    expect(con.precioLista).toBe((sin.precioLista ?? 0) + 10000);
    expect(con.descripcion).toBe("Cristales Monofocal Orgánico Antirreflejo + Filtro ámbar");
  });

  it("sin receta usa el rango con que se vendió", () => {
    const q = cotizarCambioCristal({ ...base, potencias: null, rangoActual: "±2.00 / ±2.00" });
    expect("error" in q).toBe(false);
    expect(cotizarCambioCristal({ ...base, potencias: null, rangoActual: null })).toHaveProperty("error");
  });

  it("avisa si el cristal no está en el catálogo o el ámbar no está habilitado", () => {
    expect(cotizarCambioCristal({ ...base, cristal: { tipoLente: "Bifocal", tratamiento: "X" } })).toHaveProperty("error");
    expect(cotizarCambioCristal({ ...base, filtroAmbar: true, ambar: null })).toHaveProperty("error");
  });

  it("un cristal por cotizar no trae precio de lista", () => {
    const q = cotizarCambioCristal({ ...base, cristal: { tipoLente: "Monofocal", tratamiento: "Policarbonato" } });
    if ("error" in q) throw new Error(q.error);
    expect(q.precioLista).toBeNull();
  });
});

describe("precioCobradoCambio", () => {
  it("vacío = precio base; escrito = lo escrito", () => {
    expect(precioCobradoCambio("", 45000)).toBe(45000);
    expect(precioCobradoCambio("160.000", 45000)).toBe(160000);
    expect(precioCobradoCambio("$ 0", 45000)).toBe(0);
  });
  it("sin precio de lista hay que escribirlo, y no acepta negativos ni texto", () => {
    expect(precioCobradoCambio("", null)).toHaveProperty("error");
    expect(precioCobradoCambio("-5000", 1)).toHaveProperty("error");
    expect(precioCobradoCambio("abc", 1)).toHaveProperty("error");
  });
});
