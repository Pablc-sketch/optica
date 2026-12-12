import { describe, expect, it } from "vitest";
import { descripcionConLinea, lineaDeDescripcion } from "../src/lib/cambio-marco";

describe("línea del marco en la OT", () => {
  it("lee la línea del inicio de la descripción", () => {
    expect(lineaDeDescripcion("Premium · acetato negro · cód. 2287A2")).toBe("premium");
    expect(lineaDeDescripcion("Colección Especial")).toBe("especial");
    expect(lineaDeDescripcion("Selección · cód. ZD2174W C1")).toBe("seleccion");
    expect(lineaDeDescripcion("acetato negro")).toBeNull();
    expect(lineaDeDescripcion(null)).toBeNull();
  });

  it("cambia solo el nombre de la línea y conserva el resto", () => {
    expect(descripcionConLinea("premium", "Esencial · acetato azul · cód. H502 C5")).toBe("Premium · acetato azul · cód. H502 C5");
    expect(descripcionConLinea("especial", "Premium")).toBe("Colección Especial");
    expect(descripcionConLinea("seleccion", "acetato rojo")).toBe("Selección · acetato rojo");
    expect(descripcionConLinea("esencial", null)).toBe("Esencial");
  });
});
