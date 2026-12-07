# Cobranza por WhatsApp: plantillas y puesta en marcha

Lentia envía los cobros con la Cloud API de Meta. Meta solo permite escribir primero con plantillas aprobadas, así que hay que crear estas dos.

## Plantillas (WhatsApp Manager → Plantillas de mensajes → Crear)

Usa la categoría **Utilidad**, el idioma **Español (es)** y estos nombres exactos.

### `lentia_saldo_listo`

```
Hola {{1}}, le saludamos de {{2}}. Sus lentes de la orden N° {{3}} ya están listos para la entrega: {{4}}.

Total: {{5}}
Abonado: {{6}}
Saldo a pagar: {{7}}

Puede pagar el saldo en efectivo, débito o crédito al retirar. Gracias por su confianza.
```

Ejemplos para Meta: {{1}} María · {{2}} Óptica Global · {{3}} 110 · {{4}} el martes 8 de diciembre en la sede · {{5}} $38.000 · {{6}} $20.000 · {{7}} $18.000

### `lentia_saldo_preparacion`

```
Hola {{1}}, le saludamos de {{2}}. Sus lentes de la orden N° {{3}} están en preparación y le avisaremos por este medio cuando estén listos.

Total: {{4}}
Abonado: {{5}}
Saldo a pagar: {{6}}

Gracias por su confianza.
```

Ejemplos para Meta: {{1}} María · {{2}} Óptica Global · {{3}} 162 · {{4}} $38.000 · {{5}} $10.000 · {{6}} $28.000

## Puesta en marcha

1. En Meta for Developers, crea una app de tipo Empresa y agrégale WhatsApp. Asígnala a la cartera comercial de la óptica, que está a nombre de la empresa.
2. Agrega el número y agrega un método de pago en WhatsApp Manager.
3. Crea un usuario del sistema con permisos `whatsapp_business_messaging` y `whatsapp_business_management` y genera un token permanente.
4. En Vercel, carga `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET` y `WHATSAPP_VERIFY_TOKEN`, y vuelve a publicar.
5. Registra el webhook `https://lentiaapp.cl/api/whatsapp/webhook` con el mismo verify token y suscríbete a `messages`.
6. En Lentia, ve a Configuración → Cuentas y boletas → Conectar número y pega el «Identificador del número de teléfono».
7. Con las plantillas aprobadas, en Cobros elige el operativo y toca «Enviar cobranza por WhatsApp».

Un mismo cobro (misma venta, plantilla y saldo) no se envía dos veces. Si la persona abona, su saldo cambia y se le puede volver a avisar. Cada envío y su estado (enviado, entregado, leído o fallido) quedan en `whatsapp_envios`.
