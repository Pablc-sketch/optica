alter table public.pagos_abonos
  add column boleta_folio text,
  add constraint pagos_boleta_folio_valido check (
    boleta_folio is null or (
      medio_pago in ('efectivo', 'transferencia') and boleta_folio ~ '^[0-9]{1,20}$'
    )
  );

grant update (boleta_folio) on public.pagos_abonos to authenticated;

create or replace function cobranza_interna.auditar() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  anterior jsonb;
  posterior jsonb;
  datos jsonb;
  claves text[];
begin
  if tg_table_name='ventas' then
    claves := array['id','tenant_id','total','fecha','estado_pago','anulada','anulada_motivo',
      'boleta_fecha','boleta_folio','ocultar_voucher','fecha_documentos','reembolso_entidad','operativo_id'];
  else
    claves := array['id','tenant_id','venta_id','monto','fecha','medio_pago','numero_voucher','boleta_folio'];
  end if;
  if tg_op<>'INSERT' then
    select jsonb_object_agg(key,value) into anterior from jsonb_each(to_jsonb(old)) where key=any(claves);
  end if;
  if tg_op<>'DELETE' then
    select jsonb_object_agg(key,value) into posterior from jsonb_each(to_jsonb(new)) where key=any(claves);
  end if;
  if anterior is not distinct from posterior then return null; end if;
  datos := coalesce(posterior,anterior);
  insert into public.cobranza_historial(tenant_id,venta_id,abono_id,usuario_id,accion,antes,despues)
  values ((datos->>'tenant_id')::uuid, coalesce(datos->>'venta_id',datos->>'id')::uuid,
    case when tg_table_name='pagos_abonos' then (datos->>'id')::uuid end, auth.uid(),tg_op,anterior,posterior);
  return null;
end;
$$;
revoke all on function cobranza_interna.auditar() from public,anon,authenticated;
