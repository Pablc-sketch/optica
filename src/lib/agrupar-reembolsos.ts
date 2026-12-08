export type OperativoReembolso = {
  id: string;
  nombre: string;
  fecha: string;
  comuna: string | null;
  region: string | null;
  lugar_entrega: string | null;
  direccion: string | null;
};

export type VentaReembolso = {
  id: string;
  nombre: string;
  rut: string | null;
  total: number;
  anulada: boolean;
  listo: boolean;
  bloqueo: string | null;
  documentoGenerado: boolean;
  operativo: OperativoReembolso | null;
};

export type EstadoReembolso = "todos" | "listos" | "faltantes";

type GrupoOperativo = {
  id: string;
  nombre: string;
  fecha: string | null;
  lugar: string | null;
  ventas: VentaReembolso[];
  listos: number;
  total: number;
};

export type SedeReembolso = {
  id: string;
  nombre: string;
  operativos: GrupoOperativo[];
  listos: number;
  total: number;
};

function contar(operativos: GrupoOperativo[]) {
  return {
    listos: operativos.reduce((suma, op) => suma + op.listos, 0),
    total: operativos.reduce((suma, op) => suma + op.total, 0),
  };
}

export function agruparReembolsos(ventas: VentaReembolso[]): SedeReembolso[] {
  const sedes = new Map<string, { nombre: string; operativos: Map<string, GrupoOperativo> }>();

  for (const venta of ventas) {
    if (venta.anulada) continue;
    const op = venta.operativo;
    const comuna = op?.comuna?.trim();
    const idSede = op ? `comuna:${comuna?.toLocaleLowerCase("es-CL") ?? ""}` : "optica";
    let sede = sedes.get(idSede);
    if (!sede) {
      sede = { nombre: op ? comuna || "Sin comuna" : "Óptica / sin operativo", operativos: new Map() };
      sedes.set(idSede, sede);
    }
    const id = op?.id ?? "sin-operativo";
    let grupo = sede.operativos.get(id);
    if (!grupo) {
      grupo = {
        id, nombre: op?.nombre || "Sin operativo", fecha: op?.fecha ?? null,
        lugar: op?.lugar_entrega || op?.direccion || null,
        ventas: [], listos: 0, total: 0,
      };
      sede.operativos.set(id, grupo);
    }
    grupo.ventas.push(venta);
    grupo.total++;
    if (venta.listo) grupo.listos++;
  }

  return Array.from(sedes, ([id, sede]) => {
    const operativos = [...sede.operativos.values()].sort((a, b) =>
      (b.fecha ?? "").localeCompare(a.fecha ?? "") || a.nombre.localeCompare(b.nombre, "es-CL"),
    );
    for (const op of operativos) {
      op.ventas.sort((a, b) => a.nombre.localeCompare(b.nombre, "es-CL", { sensitivity: "base" }));
    }
    return { id, nombre: sede.nombre, operativos, ...contar(operativos) };
  }).sort((a, b) => a.nombre.localeCompare(b.nombre, "es-CL"));
}

export function filtrarReembolsos(sedes: SedeReembolso[], sedeId: string, operativoId: string, estado: EstadoReembolso) {
  return sedes.flatMap(sede => {
    if (sedeId && sede.id !== sedeId) return [];
    const operativos = sede.operativos.flatMap(op => {
      if (operativoId && op.id !== operativoId) return [];
      if (estado === "todos") return [op];
      const ventas = op.ventas.filter(venta => venta.listo === (estado === "listos"));
      return ventas.length ? [{ ...op, ventas, total: ventas.length, listos: estado === "listos" ? ventas.length : 0 }] : [];
    });
    return operativos.length ? [{ ...sede, operativos, ...contar(operativos) }] : [];
  });
}
