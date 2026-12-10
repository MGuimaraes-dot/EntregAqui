-- Execute somente no projeto legado identificado pelo inventário.
-- Em Storage > Buckets, torne os quatro buckets privados para fechar URLs públicas.
begin;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'avaliacoes', 'clientes', 'config', 'entregas', 'lojas', 'motoboys', 'pedidos'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on table public.%I from public, anon, authenticated', table_name);
    execute format('drop policy if exists ea_bloquear_clientes_legado on public.%I', table_name);
    execute format(
      'create policy ea_bloquear_clientes_legado on public.%I as restrictive
       for all to anon, authenticated using (false) with check (false)', table_name
    );
  end loop;
end
$$;

drop policy if exists ea_bloquear_buckets_legados on storage.objects;
create policy ea_bloquear_buckets_legados on storage.objects as restrictive for all
to anon, authenticated
using (bucket_id not in ('documentos', 'motoboys', 'fotos-motoboys', 'lojas'))
with check (bucket_id not in ('documentos', 'motoboys', 'fotos-motoboys', 'lojas'));

commit;
