alter table public.ordenes_trabajo
  add column par_cancelado smallint,
  add constraint ordenes_trabajo_par_cancelado check (
    par_cancelado is null or (
      par_cancelado in (1, 2)
      and coalesce(nullif(btrim(tipo_lente), ''), nullif(btrim(tratamiento), '')) is not null
      and coalesce(nullif(btrim(tipo_lente_2), ''), nullif(btrim(tratamiento_2), '')) is not null
    )
  );

-- La cancelación es del trabajo de un par. La OT conserva ambos datos
-- originales para el historial y para poder reactivar el par.
create function public.validar_cancelacion_par_ot() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.par_cancelado is not distinct from old.par_cancelado then
    return new;
  end if;
  if not coalesce(public.puede_editar_clinico(), false) then
    raise exception 'No tienes permiso para cambiar los pares de una OT.' using errcode = '42501';
  end if;
  if old.estado not in ('recepcion', 'laboratorio') or new.estado not in ('recepcion', 'laboratorio') then
    raise exception 'Solo puedes cambiar pares en recepción o laboratorio.';
  end if;
  if old.par_cancelado is not null and new.par_cancelado is not null then
    raise exception 'Reactiva el par cancelado antes de cancelar otro.';
  end if;
  return new;
end;
$$;
revoke all on function public.validar_cancelacion_par_ot() from public, anon, authenticated;

create trigger validar_cancelacion_par_ot
  before update of par_cancelado on public.ordenes_trabajo
  for each row execute function public.validar_cancelacion_par_ot();
