import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { armarCobranza, parametroLimpio, PLANTILLA_LISTO, PLANTILLA_PREPARACION, telefonoWhatsapp, type VentaCobro } from "@/lib/cobranza-whatsapp";
import { enviarPlantilla, estadosDelAviso } from "@/lib/whatsapp-cloud";

// Datos ficticios. Los montos se copian tal cual a los parámetros.
const venta = (x: Partial<VentaCobro>): VentaCobro => ({
  ventaId: "v1", nombre: "María López Soto", telefono: "+56 9 1111 2222", total: 38000, abonado: 10000,
  ots: [{ folio: 110, estado: "listo" }], ...x,
});
const opciones = { optica: "Óptica Prueba", entrega: "mañana\n10:00   en la sede" };

describe("telefonoWhatsapp", () => {
  it("acepta celulares chilenos y rechaza incompletos", () => {
    expect(telefonoWhatsapp("+56 9 1111 2222")).toBe("56911112222");
    expect(telefonoWhatsapp("911112222")).toBe("56911112222");
    expect(telefonoWhatsapp("+56 9")).toBeNull();
    expect(telefonoWhatsapp("22 222 2222")).toBeNull();
    expect(telefonoWhatsapp(null)).toBeNull();
  });
});

describe("armarCobranza", () => {
  it("lente listo: plantilla de entrega con montos exactos", () => {
    const { envios } = armarCobranza([venta({})], opciones);
    expect(envios).toEqual([{
      ventaId: "v1", telefono: "56911112222", saldo: 28000, plantilla: PLANTILLA_LISTO,
      parametros: ["María", "Óptica Prueba", "110", "mañana 10:00 en la sede", "$38.000", "$10.000", "$28.000"],
    }]);
  });

  it("en laboratorio: plantilla de preparación, sin texto de entrega", () => {
    const { envios } = armarCobranza([venta({ ots: [{ folio: 140, estado: "laboratorio" }] })], opciones);
    expect(envios[0].plantilla).toBe(PLANTILLA_PREPARACION);
    expect(envios[0].parametros).toEqual(["María", "Óptica Prueba", "140", "$38.000", "$10.000", "$28.000"]);
  });

  it("varias OT: une folios en orden e ignora canceladas; si una no está lista, va preparación", () => {
    const { envios } = armarCobranza([venta({ ots: [{ folio: 114, estado: "montaje" }, { folio: 113, estado: "listo" }, { folio: 112, estado: "cancelado" }] })], opciones);
    expect(envios[0].parametros[2]).toBe("113 y 114");
    expect(envios[0].plantilla).toBe(PLANTILLA_PREPARACION);
  });

  it("no envía a quien no debe, pagó de más, no tiene celular o ya retiró", () => {
    const { envios, omitidas } = armarCobranza([
      venta({ ventaId: "pagada", abonado: 38000 }),
      venta({ ventaId: "demas", abonado: 40000 }),
      venta({ ventaId: "sin-tel", telefono: "+56 9" }),
      venta({ ventaId: "entregado", ots: [{ folio: 1, estado: "entregado" }] }),
      venta({ ventaId: "sin-ot", ots: [{ folio: 2, estado: "cancelado" }] }),
    ], opciones);
    expect(envios).toEqual([]);
    expect(omitidas.map((o) => o.ventaId)).toEqual(["sin-tel", "entregado", "sin-ot"]);
  });

  it("sin texto de entrega usa uno neutro (Meta no acepta parámetros vacíos)", () => {
    const { envios } = armarCobranza([venta({})], { optica: "", entrega: "  " });
    expect(envios[0].parametros[1]).toBe("su óptica");
    expect(envios[0].parametros[3]).toBe("le confirmaremos el día y la hora");
  });

  it("parametroLimpio quita saltos de línea y espacios repetidos", () => {
    expect(parametroLimpio(" a\n\tb    c ")).toBe("a b c");
  });
});

describe("enviarPlantilla", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("manda la plantilla con parámetros de cuerpo y devuelve el wamid", async () => {
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "token-ficticio");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ messages: [{ id: "wamid.X" }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const r = await enviarPlantilla("123456789", "56911112222", PLANTILLA_LISTO, "es", ["a", "b"]);
    expect(r).toEqual({ ok: true, wamid: "wamid.X" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/123456789\/messages$/);
    const cuerpo = JSON.parse(init.body);
    expect(cuerpo).toMatchObject({ to: "56911112222", type: "template", template: { name: PLANTILLA_LISTO, language: { code: "es" } } });
    expect(cuerpo.template.components[0].parameters).toEqual([{ type: "text", text: "a" }, { type: "text", text: "b" }]);
  });

  it("devuelve el error de Meta sin lanzar", async () => {
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "token-ficticio");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: "Template not found" } }), { status: 400 })));
    expect(await enviarPlantilla("123456789", "56911112222", "x", "es", [])).toEqual({ ok: false, error: "Template not found" });
  });

  it("sin token no llama a Meta", async () => {
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect((await enviarPlantilla("123456789", "56911112222", "x", "es", [])).ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("estadosDelAviso", () => {
  it("lee entregado, leído y fallido; ignora el resto", () => {
    const aviso = { entry: [{ changes: [{ value: { statuses: [
      { id: "w1", status: "delivered" },
      { id: "w2", status: "read" },
      { id: "w3", status: "failed", errors: [{ title: "Re-engagement message" }] },
      { id: "w4", status: "sent" },
    ] } }] }] };
    expect(estadosDelAviso(aviso)).toEqual([
      { wamid: "w1", estado: "entregado", error: null },
      { wamid: "w2", estado: "leido", error: null },
      { wamid: "w3", estado: "fallido", error: "Re-engagement message" },
    ]);
  });
});

describe("textoDelEnvio", () => {
  it("la vista previa es la plantilla con los parámetros reales", async () => {
    const { textoDelEnvio } = await import("@/lib/cobranza-whatsapp");
    const { envios } = armarCobranza([venta({})], opciones);
    const texto = textoDelEnvio(envios[0]);
    expect(texto).toContain("Hola María, le saludamos de Óptica Prueba.");
    expect(texto).toContain("orden N° 110 ya están listos para la entrega: mañana 10:00 en la sede.");
    expect(texto).toContain("Saldo a pagar: $28.000");
    expect(texto).not.toMatch(/\{\{/);
  });
});

describe("responder desde la bandeja", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("puedeResponder: solo dentro de 24 h desde el último mensaje de la persona", async () => {
    const { puedeResponder } = await import("@/lib/whatsapp-cloud");
    const ahora = Date.parse("2026-12-08T12:00:00Z");
    expect(puedeResponder("2026-12-07T13:00:00Z", ahora)).toBe(true);
    expect(puedeResponder("2026-12-07T11:59:00Z", ahora)).toBe(false);
    expect(puedeResponder(null, ahora)).toBe(false);
  });

  it("enviarTexto manda texto libre y no envía vacío", async () => {
    const { enviarTexto } = await import("@/lib/whatsapp-cloud");
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "token-ficticio");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ messages: [{ id: "wamid.T" }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await enviarTexto("123456789", "56911112222", "  Hola, sí abrimos mañana  ")).toEqual({ ok: true, wamid: "wamid.T" });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ type: "text", text: { body: "Hola, sí abrimos mañana" } });
    expect((await enviarTexto("123456789", "56911112222", "   ")).ok).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
