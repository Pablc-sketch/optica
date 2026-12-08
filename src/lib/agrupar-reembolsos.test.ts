import { describe, expect, it } from "vitest";
import { agruparReembolsos, filtrarReembolsos, type OperativoReembolso, type VentaReembolso } from "./agrupar-reembolsos";

const antiguo: OperativoReembolso = {
  id: "antiguo", nombre: "Jornada anterior", fecha: "2026-11-02", comuna: "  Santiago ",
  region: null, lugar_entrega: null, direccion: null,
};
const reciente = { ...antiguo, id: "reciente", nombre: "Jornada reciente", fecha: "2026-12-08", comuna: "SANTIAGO" };
const sinComuna = { ...antiguo, id: "sin-comuna", comuna: null };

function venta(nombre: string, operativo: OperativoReembolso | null, listo: boolean, anulada = false): VentaReembolso {
  return { id: nombre, nombre, operativo, listo, anulada, total: 20000, rut: null, bloqueo: null, documentoGenerado: false };
}

const ventas = [
  venta("Carmen", antiguo, false),
  venta("Zoila", reciente, false),
  venta("Álvaro", reciente, true),
  venta("Marta", sinComuna, true),
  venta("Elena", null, false),
  venta("Bruno", reciente, true, true),
];

describe("agrupar reembolsos", () => {
  it("fusiona comunas, ordena operativos y pacientes y excluye las ventas anuladas del listado y los conteos", () => {
    const sedes = agruparReembolsos(ventas);
    expect(sedes.map(sede => sede.nombre)).toEqual(["Óptica / sin operativo", "Santiago", "Sin comuna"]);
    const santiago = sedes.find(sede => sede.nombre === "Santiago");
    expect(santiago).toMatchObject({ listos: 1, total: 3, operativos: [
      { id: "reciente", listos: 1, total: 2, ventas: [{ nombre: "Álvaro" }, { nombre: "Zoila" }] },
      { id: "antiguo", listos: 0, total: 1, ventas: [{ nombre: "Carmen" }] },
    ] });
    expect(sedes[0].operativos[0].ventas[0].nombre).toBe("Elena");
    expect(sedes[2].operativos[0].ventas[0].nombre).toBe("Marta");
  });

  it("filtra por sede, operativo y estado y cuenta las ventas visibles", () => {
    const sedes = agruparReembolsos(ventas);
    expect(filtrarReembolsos(sedes, "", "", "todos")).toEqual(sedes);
    expect(filtrarReembolsos(sedes, "comuna:santiago", "", "listos")).toMatchObject([
      { listos: 1, total: 1, operativos: [{ id: "reciente", ventas: [{ nombre: "Álvaro" }] }] },
    ]);
    expect(filtrarReembolsos(sedes, "comuna:santiago", "reciente", "faltantes")).toMatchObject([
      { listos: 0, total: 1, operativos: [{ id: "reciente", ventas: [{ nombre: "Zoila" }] }] },
    ]);
    expect(filtrarReembolsos(sedes, "optica", "reciente", "todos")).toEqual([]);
  });
});
