import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import LaboratorioPage from "../src/app/(app)/(protegido)/laboratorio/page";

const { hojas, filtro } = vi.hoisted(() => ({ hojas: vi.fn(), filtro: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (tabla: string) => {
      const query = {
        select: () => query,
        neq: () => query,
        or: (valor: string) => { filtro(valor); return query; },
        gte: () => query,
        lte: () => query,
        in: () => query,
        order: () => query,
        limit: () => query,
        maybeSingle: async () => ({ data: null, error: null }),
        single: async () => ({ data: { nombre_comercial: "Óptica de prueba" }, error: null }),
        then: (resolver: (respuesta: { data: unknown[]; error: null }) => void) =>
          resolver({ data: tabla === "ordenes_trabajo" ? hojas() : [], error: null }),
      };
      return query;
    },
  }),
}));
vi.mock("@/components/boton-imprimir", () => ({ default: () => null }));

const orden = {
  folio: 184,
  tipo_lente: "Monofocal", tratamiento: "Tratamiento de lejos", posicion: "lejos",
  tipo_lente_2: "Monofocal", tratamiento_2: "Tratamiento de cerca", posicion_2: "cerca",
  origen_cristal: "stock", origen_cristal_2: "stock",
  pacientes: { nombre: "Paciente de prueba" },
};

beforeEach(() => vi.clearAllMocks());

it.each([
  { parCancelado: 2, origen: "stock", modo: "pendientes", sigue: "lejos", sale: "cerca" },
  { parCancelado: 1, origen: "laboratorio", modo: "fecha", sigue: "cerca", sale: "lejos" },
])("la hoja de $origen en modo $modo imprime solo el par de $sigue", async ({ parCancelado, origen, modo, sigue, sale }) => {
  hojas.mockReturnValue([{ ...orden, origen_cristal: origen, origen_cristal_2: origen, par_cancelado: parCancelado }]);
  const pagina = await LaboratorioPage({ searchParams: Promise.resolve({ origen, modo }) });
  const html = renderToStaticMarkup(pagina);

  expect(html).toContain(`Tratamiento de ${sigue}`);
  expect(html).not.toContain(`Tratamiento de ${sale}`);
  expect(html).not.toContain("el 1° va en la otra hoja");
  expect(html.match(/#184/g)).toHaveLength(1);
});

it("solo pide órdenes con un par vigente del origen seleccionado y mantiene el vacío de la hoja", async () => {
  hojas.mockReturnValue([]);
  const pagina = await LaboratorioPage({ searchParams: Promise.resolve({ origen: "stock", modo: "fecha" }) });

  expect(filtro).toHaveBeenCalledTimes(2);
  for (const [valor] of filtro.mock.calls) {
    expect(valor).toContain("and(origen_cristal.eq.stock,or(par_cancelado.is.null,par_cancelado.eq.2))");
    expect(valor).toContain("and(origen_cristal_2.eq.stock,or(tipo_lente_2.not.is.null,tratamiento_2.not.is.null),or(par_cancelado.is.null,par_cancelado.eq.1))");
  }
  expect(renderToStaticMarkup(pagina)).toContain("No hay órdenes de stock");
});

it("conserva los dos pares de órdenes anteriores sin cancelación", async () => {
  hojas.mockReturnValue([{ ...orden, par_cancelado: null }]);
  const html = renderToStaticMarkup(await LaboratorioPage({ searchParams: Promise.resolve({ origen: "stock" }) }));
  expect(html).toContain("Tratamiento de lejos");
  expect(html).toContain("Tratamiento de cerca");
});
