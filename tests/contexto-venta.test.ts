import { describe, expect, it } from "vitest";
import { operativoAlCobrar, resolverContextoVenta, rutaVentaReceta } from "../src/lib/contexto-venta";

describe("resolverContextoVenta (F01)", () => {
  it("A con OP_A y luego B sin operativo, sin jornada fijada: B no arrastra OP_A", () => {
    expect(resolverContextoVenta(null, "OP_A").operativoId).toBe("OP_A");
    expect(resolverContextoVenta(null, null)).toEqual({ operativoId: null, origen: "particular", recetaDeOtroOperativo: null });
  });

  it("jornada OP_B y receta histórica de OP_A: la venta va a OP_B y se avisa el origen", () => {
    expect(resolverContextoVenta("OP_B", "OP_A")).toEqual({
      operativoId: "OP_B",
      origen: "sesion_activa",
      recetaDeOtroOperativo: "OP_A",
    });
  });

  it("jornada fijada y paciente sin receta: sigue en la jornada", () => {
    expect(resolverContextoVenta("OP_B", undefined).operativoId).toBe("OP_B");
  });
});

describe("rutaVentaReceta", () => {
  it("traspasa el identificador de receta seleccionada y la sede explícita", () => {
    expect(rutaVentaReceta("receta-anterior", "sede-a")).toBe("/ventas?receta=receta-anterior&op=sede-a");
    expect(rutaVentaReceta("receta-anterior", "")).toBe("/ventas?receta=receta-anterior");
  });
});

describe("operativoAlCobrar", () => {
  const ops = [
    { id: "LAB", fecha: "2026-11-28", fecha_fin: null },
    { id: "LARGO", fecha: "2026-12-01", fecha_fin: "2026-12-03" },
  ];
  it("sin operativo elegido y receta del operativo de hoy: la venta queda en ese operativo", () => {
    expect(operativoAlCobrar("", "LAB", ops, "2026-11-28")).toBe("LAB");
    expect(operativoAlCobrar(null, "LARGO", ops, "2026-12-02")).toBe("LARGO");
  });
  it("receta de un operativo de otro día: venta particular", () => {
    expect(operativoAlCobrar("", "LAB", ops, "2026-12-05")).toBeNull();
  });
  it("lo elegido manda", () => {
    expect(operativoAlCobrar("LARGO", "LAB", ops, "2026-11-28")).toBe("LARGO");
  });
  it("sin receta o con operativo que no está en la lista: particular", () => {
    expect(operativoAlCobrar("", null, ops, "2026-11-28")).toBeNull();
    expect(operativoAlCobrar("", "OTRO", ops, "2026-11-28")).toBeNull();
  });
});
