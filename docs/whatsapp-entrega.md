# Avisos de entrega por API
Usar coexistencia del número actual de WhatsApp Business; no borrar ni migrar la cuenta.
En YCloud, vincular el número mediante coexistencia y crear una plantilla de utilidad en español (`es`) con nombre `lentia_entrega_lentes_v1`.
Texto exacto: Hola {{1}}, {{2}}. Retiro: {{3}}, {{4}}. Lugar: {{5}}. Saldo a pagar: {{6}}. Gracias por elegir {{7}}.
Ejemplos de parámetros: Ana; sus lentes están listos; martes 08/12/2026; 10:00 a 13:00; sede vecinal; $25.000; Óptica Global.
Configurar en Vercel, solo servidor y producción: YCLOUD_API_KEY (secreto), YCLOUD_FROM (E.164 con +), YCLOUD_TENANT_ID (UUID de la óptica). Alternativamente Meta Cloud API: WHATSAPP_ACCESS_TOKEN, WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN, vincular phone_number_id desde Integraciones.
Aplicar migración de avisos antes de habilitar. No usar una clave de otra óptica. Las respuestas aceptadas no garantizan entrega. Los resultados inciertos deben verificarse manualmente.
