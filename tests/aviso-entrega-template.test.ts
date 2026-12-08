import {describe,it,expect} from "vitest";
import {fechaAviso,parametrosAviso,vistaAviso} from "../src/lib/aviso-entrega-template";
describe("aviso oficial de entrega",()=>{
 it("incluye los siete parámetros y saldo individual",()=>{
 const params=parametrosAviso({nombre:"Ana Pérez",valores:{listos:"sus lentes están listos",fecha:fechaAviso("2026-12-08"),hora:"10:00 a 13:00",lugar:"Sede",saldo:"$25.000",optica:"Óptica Global"}});
 expect(params).toHaveLength(7);
 expect(vistaAviso(params)).toBe("Hola Ana, sus lentes están listos. Retiro: martes 08/12/2026, 10:00 a 13:00. Lugar: Sede. Saldo a pagar: $25.000. Gracias por elegir Óptica Global.");
 });
});
