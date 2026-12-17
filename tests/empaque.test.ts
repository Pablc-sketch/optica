import { describe, expect, it } from "vitest";
import { datosEmpaqueDeOT, empaqueCompleto, etiquetaEmpaque, leerCantidadMicas, resumenAccesorios } from "../src/lib/empaque";

describe("micas y estuche al empaquetar", () => {
  it("lee la cantidad de micas: vacío es sin dato y fuera de rango es error", () => {
    expect(leerCantidadMicas("")).toBeNull();
    expect(leerCantidadMicas(" 3 ")).toBe(3);
    expect(leerCantidadMicas("0")).toBe(0);
    expect(() => leerCantidadMicas("2.5")).toThrow();
    expect(() => leerCantidadMicas("-1")).toThrow();
    expect(() => leerCantidadMicas("99")).toThrow();
  });

  it("pide micas solo si el par las lleva", () => {
    const sinMicas = [{ micas: null, tipo: null, estuche: "rígido" }];
    const conMicas = [{ micas: 3, tipo: "sol magnéticas", estuche: "rígido" }];
    expect(empaqueCompleto({ pares: sinMicas, marcoOk: true, micasOk: false, estucheOk: true })).toBe(true);
    expect(empaqueCompleto({ pares: conMicas, marcoOk: true, micasOk: false, estucheOk: true })).toBe(false);
    expect(empaqueCompleto({ pares: conMicas, marcoOk: true, micasOk: true, estucheOk: true })).toBe(true);
    expect(empaqueCompleto({ pares: conMicas, marcoOk: true, micasOk: true, estucheOk: false })).toBe(false);
  });

  it("resume lo que va con cada marco", () => {
    expect(resumenAccesorios([{ micas: 1, tipo: null, estuche: null }])).toBe("1 mica");
    expect(resumenAccesorios([{ micas: 3, tipo: "sol", estuche: "Silmo" }])).toBe("3 micas sol + estuche Silmo");
    expect(resumenAccesorios([{ micas: null, tipo: null, estuche: null }])).toBe("");
  });

  it("deja fuera el par cancelado y marca lo deducido como por confirmar", () => {
    const ot = {
      tipo_lente_2: "Monofocal", par_cancelado: 1,
      micas_cantidad: 5, micas_tipo: "sol", estuche: "a",
      micas_cantidad_2: null, micas_tipo_2: "sol magnéticas", estuche_2: "Silmo",
      accesorios_deducido: true,
    };
    expect(datosEmpaqueDeOT(ot).pares).toEqual([{ micas: null, tipo: "sol magnéticas", estuche: "Silmo" }]);
    expect(etiquetaEmpaque(ot)).toBe("Revisar empaque · micas sol magnéticas + estuche Silmo · por confirmar");
    expect(etiquetaEmpaque({ ...ot, empaque_marco_ok: true, empaque_micas_ok: true, empaque_estuche_ok: true, accesorios_deducido: false }))
      .toBe("Empaque revisado · micas sol magnéticas + estuche Silmo");
  });
});
