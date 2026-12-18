import { describe, it, expect } from "vitest";
import { liquidarMes, laboratorio, distribuir, disponibilidad } from "../src/lib/balance-mensual";

const base = { margen: 2000, generales: 200, impuesto: 100, contador: 200, contadorPagado: 0, comision: 60,
  ahorroPct: 20, parteMadrePct: 50, retiros: [{ persona: "madre", monto: 700 }, { persona: "pablo", monto: 550 }] };
describe("Cierre mensual", () => {
  it("resta reservas una vez y mantiene los excesos separados", () => {
    const m = liquidarMes(base);
    expect(m.utilidad).toBe(1500);
    expect(m.ahorro.total).toBe(300);
    expect(m.personas.map(p => [p.falta,p.exceso])).toEqual([[50,0],[0,100],[60,0]]);
    expect(liquidarMes({...base, generales:400, contadorPagado:200}).utilidad).toBe(1500);
  });
  it("compensa pérdidas antes de repartir y no cobra a los socios", () => {
    const m = liquidarMes({...base, margen:-1, comision:0});
    expect(m.ahorro.total).toBe(0);
    expect(m.personas.map(p => p.total)).toEqual([0,0]);
  });
  it("un abono sin factura conserva la diferencia para revisión", () => {
    expect(laboratorio(500,400,null).revisar).toBe(100);
    expect(laboratorio(500,400,450).saldo).toBe(50);
    expect(laboratorio(500,0,null).saldo).toBe(500);
    expect(laboratorio(500,510,450).exceso).toBe(60);
  });
  it("no adelanta cobros ni convierte stock o metas de ahorro en dinero", () => {
    expect(disponibilidad(100,130,70,80,true)).toEqual({brecha:30,cubierto:0,retirar:0});
    expect(disponibilidad(180,130,70,80,true).cubierto).toBe(50);
    expect(disponibilidad(400,130,70,80,false).retirar).toBe(0);
    expect(disponibilidad(null,0,0,80,true).retirar).toBe(0);
    expect(disponibilidad(230,130,70,80,true).retirar).toBe(30);
  });
  it("distribuye sin descuadres de redondeo", () => {
    expect(distribuir(25,[1,1,1])).toEqual([8,9,8]);
  });
});
