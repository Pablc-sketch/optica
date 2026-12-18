import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { requerirPerfil, revalidatePath } = vi.hoisted(() => ({ requerirPerfil: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("@/lib/autorizacion", () => ({ requerirPerfil, SinPermiso: class SinPermiso extends Error {} }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/catalogo-laboratorio", () => ({ cargarCatalogoParaCotizar: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(), useRouter: () => ({ refresh: vi.fn() }) }));

import ConfirmarEntrega, { textoFoliosEntrega } from "../src/components/confirmar-entrega";
import EntregarOT from "../src/app/(app)/(protegido)/ot/entregar-ot";
import { entregarVenta } from "../src/lib/actions/ventas";

describe("confirmación antes de marcar una entrega", () => {
  it("muestra el nombre del paciente y sus folios", () => {
    const html = renderToStaticMarkup(
      <ConfirmarEntrega nombre="Paciente de prueba" folios={[184, 173, 184]} onCancelar={() => {}} />);
    expect(html).toContain("Paciente de prueba?");
    expect(html).toContain("OTs #173, #184");
    expect(html).toContain("Sí, entregar");
    expect(html).toContain("Cancelar");
  });

  it("arma el texto de folios", () => {
    expect(textoFoliosEntrega([])).toBe("");
    expect(textoFoliosEntrega([7])).toBe("OT #7");
  });

  it("el botón del tablero no envía nada por sí solo", () => {
    const html = renderToStaticMarkup(
      <EntregarOT accion={async () => {}} otId="ot-1" folio={184} nombre="Paciente de prueba" texto="Entregar ✓" />);
    expect(html).toContain('type="button"');
    expect(html).not.toContain('type="submit"');
    expect(html).not.toContain("Sí, entregar");
  });
});

describe("entregarVenta con las OTs confirmadas", () => {
  const actualizar = vi.fn();
  let marcadas: string[] = [];
  beforeEach(() => {
    vi.clearAllMocks();
    marcadas = [];
    const supabase = {
      from: (tabla: string) => {
        if (tabla === "venta_items") {
          return { select: () => ({ eq: async () => ({ data: [{ ot_id: "ot-a" }, { ot_id: "ot-b" }, { ot_id: null }], error: null }) }) };
        }
        return {
          update: (cambios: unknown) => {
            actualizar(cambios);
            return { in: (_c: string, ids: string[]) => { marcadas = ids; return { eq: () => ({ select: async () => ({ data: ids.map(id => ({ id })), error: null }) }) }; } };
          },
        };
      },
    };
    requerirPerfil.mockResolvedValue({ supabase, tenantId: "optica-ficticia" });
  });

  it("solo marca las OTs que se confirmaron", async () => {
    const r = await entregarVenta("venta", ["ot-b"]);
    expect(r).toEqual({ ok: true, entregadas: 1 });
    expect(marcadas).toEqual(["ot-b"]);
  });

  it("no marca nada si las OTs confirmadas no son de esa venta", async () => {
    const r = await entregarVenta("venta", ["otra"]);
    expect(r.ok).toBe(false);
    expect(actualizar).not.toHaveBeenCalled();
  });

  it("sin lista sigue marcando las listas de la venta", async () => {
    await entregarVenta("venta");
    expect(marcadas).toEqual(["ot-a", "ot-b"]);
  });
});
