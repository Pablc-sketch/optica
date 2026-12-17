-- Micas (clip-on) y estuche por par, y revisión al empaquetar (pedido de
-- Pablo, 17-12-2026). El laboratorio devuelve el marco con el cristal
-- puesto, pero los Silmo con clip traen micas sueltas y su estuche: hay que
-- saber cuántas y cuál para no entregar incompleto. Solo agrega columnas:
-- nada existente cambia de valor.

alter table public.ordenes_trabajo
  add column if not exists micas_cantidad smallint
    constraint ot_micas_cantidad_chk check (micas_cantidad is null or micas_cantidad between 0 and 20),
  add column if not exists micas_tipo text
    constraint ot_micas_tipo_chk check (micas_tipo is null or char_length(micas_tipo) <= 80),
  add column if not exists estuche text
    constraint ot_estuche_chk check (estuche is null or char_length(estuche) <= 120),
  add column if not exists micas_cantidad_2 smallint
    constraint ot_micas_cantidad_2_chk check (micas_cantidad_2 is null or micas_cantidad_2 between 0 and 20),
  add column if not exists micas_tipo_2 text
    constraint ot_micas_tipo_2_chk check (micas_tipo_2 is null or char_length(micas_tipo_2) <= 80),
  add column if not exists estuche_2 text
    constraint ot_estuche_2_chk check (estuche_2 is null or char_length(estuche_2) <= 120),
  add column if not exists accesorios_deducido boolean not null default false,
  add column if not exists accesorios_nota text
    constraint ot_accesorios_nota_chk check (accesorios_nota is null or char_length(accesorios_nota) <= 300),
  add column if not exists empaque_marco_ok boolean not null default false,
  add column if not exists empaque_micas_ok boolean not null default false,
  add column if not exists empaque_estuche_ok boolean not null default false,
  add column if not exists empaque_revisado_en timestamptz,
  add column if not exists empaque_revisado_por uuid;

comment on column public.ordenes_trabajo.micas_cantidad is 'Micas (clip-on) sueltas que van con el marco del par 1. Null = sin dato.';
comment on column public.ordenes_trabajo.micas_tipo is 'Tipo de micas del par 1 (ej. sol magnéticas, polarizadas).';
comment on column public.ordenes_trabajo.estuche is 'Estuche que va con el marco del par 1.';
comment on column public.ordenes_trabajo.accesorios_deducido is 'Micas/estuche deducidos (por código o factura), no confirmados mirando el marco.';
comment on column public.ordenes_trabajo.accesorios_nota is 'De dónde salió el dato de micas/estuche.';
comment on column public.ordenes_trabajo.empaque_revisado_en is 'Cuándo se marcó completo el empaque (marco, micas y estuche).';
