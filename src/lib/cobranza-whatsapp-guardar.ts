import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import type { EstadoEnvio } from "@/lib/whatsapp-cloud";

// Meta avisa por webhook si un mensaje de cobranza llegó, se leyó o falló.
// Se busca solo por wamid (lo generó Meta al aceptar nuestro envío): un aviso
// nunca puede crear filas ni tocar otra cosa. Un estado no retrocede
// (leído no vuelve a entregado).
const ORDEN = { enviado: 0, entregado: 1, leido: 2, fallido: 3 } as const;

export async function guardarEstadosEnvio(estados: EstadoEnvio[]) {
  const db = createAdminClient();
  for (const s of estados.slice(0, 500)) {
    const actual = await db.from("whatsapp_envios").select("id, estado").eq("wamid", s.wamid).maybeSingle();
    if (!actual.data) continue;
    const previo = actual.data.estado as keyof typeof ORDEN;
    if (previo in ORDEN && ORDEN[previo] >= ORDEN[s.estado]) continue;
    await db.from("whatsapp_envios").update({ estado: s.estado, error: s.error }).eq("id", actual.data.id);
  }
}
