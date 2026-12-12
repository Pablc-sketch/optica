import { describe, expect, it } from "vitest";
import { descripcionCristal, leerFiltroAmbar } from "../src/lib/filtro-ambar";
import { normalizarVenta } from "../src/lib/venta-normalizar";

describe("leerFiltroAmbar", () => {
  it("sin costo ni precio, no se ofrece", () => {
    expect(leerFiltroAmbar(null, null)).toBeNull();
    expect(leerFiltroAmbar(undefined, -5)).toBeNull();
  });
  it("con costo y sin precio, el precio queda en 0", () => {
    expect(leerFiltroAmbar(7140, null)).toEqual({ costo: 7140, precio: 0 });
    expect(leerFiltroAmbar(7140, 10000)).toEqual({ costo: 7140, precio: 10000 });
  });
});

describe("descripcionCristal", () => {
  it("suma el ámbar al nombre del cristal", () => {
    expect(descripcionCristal("Cristales Bifocal Antirreflejo", true)).toBe("Cristales Bifocal Antirreflejo + Filtro ámbar");
    expect(descripcionCristal("Cristales Monofocal", false)).toBe("Cristales Monofocal");
  });
});

describe("normalizarVenta con filtro ámbar", () => {
  const item = { descripcion: "Cristales", cantidad: 1, precioUnitario: 1000, cristalSlot: 2 };
  it("conserva la marca al compactar el cupo", () => {
    const r = normalizarVenta(
      [{ slot: 2, tipoLente: "Bifocal", rangoReceta: "±2.00 / ±2.00", tratamiento: "Antirreflejo", filtroAmbar: true }],
      [], [item],
    );
    expect(r.ok && r.venta.cristales[0]).toMatchObject({ cupo: 1, filtroAmbar: true });
  });
  it("rechaza un valor que no es sí o no", () => {
    const r = normalizarVenta(
      [{ slot: 2, tipoLente: "Bifocal", rangoReceta: "±2.00 / ±2.00", tratamiento: "Antirreflejo", filtroAmbar: "si" as unknown as boolean }],
      [], [item],
    );
    expect(r.ok).toBe(false);
  });
});
