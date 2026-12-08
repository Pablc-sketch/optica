-- creado_por y creado_en registran el autor y la fecha de cada versión.
-- Los expedientes anteriores conservan su archivo y requieren regeneración.
alter table public.documentos_paciente
  add column huella_reembolso text,
  add constraint documentos_huella_reembolso_valida check (
    huella_reembolso is null or
    (tipo = 'expediente' and huella_reembolso ~ '^[0-9a-f]{64}$')
  );
