-- TUDOCAR - 10 HISTORICO PROTEGIDO
-- Nada com historico e apagado: cadastros se inativam, OS/orcamento se cancela.

alter table public.clientes add column if not exists ativo boolean not null default true;
alter table public.fornecedores add column if not exists ativo boolean not null default true;
alter table public.veiculos add column if not exists ativo boolean not null default true;

-- OS / orcamento / venda: ninguem apaga pela API (cancela com motivo)
drop policy if exists apagar on public.ordens;

create or replace function public.trg_bloqueia_apagar_com_historico() returns trigger
language plpgsql security definer set search_path = public as $$
declare tem boolean := false;
begin
  if coalesce(current_setting('tc.sistema', true),'') = 'on' then return old; end if;
  if tg_table_name = 'clientes' then
    tem := exists (select 1 from ordens where cliente_id = old.id) or exists (select 1 from lancamentos where cliente_id = old.id)
        or exists (select 1 from leads where cliente_id = old.id);
  elsif tg_table_name = 'veiculos' then
    tem := exists (select 1 from ordens where veiculo_id = old.id);
  elsif tg_table_name = 'fornecedores' then
    tem := exists (select 1 from estoque_movimentos where fornecedor_id = old.id) or exists (select 1 from lancamentos where fornecedor_id = old.id)
        or exists (select 1 from recorrencias where fornecedor_id = old.id);
  elsif tg_table_name = 'produtos' then
    tem := exists (select 1 from ordem_itens where produto_id = old.id) or exists (select 1 from estoque_movimentos where produto_id = old.id);
  elsif tg_table_name = 'servicos' then
    tem := exists (select 1 from ordem_itens where servico_id = old.id);
  elsif tg_table_name = 'funcionarios' then
    tem := exists (select 1 from ordens where responsavel_id = old.id) or exists (select 1 from ordem_itens where funcionario_id = old.id)
        or exists (select 1 from folha_itens where funcionario_id = old.id) or exists (select 1 from comissoes where funcionario_id = old.id);
  end if;
  if tem then
    raise exception 'Este cadastro tem histórico (ordens, vendas, compras ou financeiro) e não pode ser apagado. Marque como inativo.';
  end if;
  return old;
end $$;

do $$
declare t text;
begin
  foreach t in array array['clientes','veiculos','fornecedores','produtos','servicos','funcionarios'] loop
    execute format('drop trigger if exists bloqueia_apagar on public.%I', t);
    execute format('create trigger bloqueia_apagar before delete on public.%I for each row execute function public.trg_bloqueia_apagar_com_historico()', t);
  end loop;
end $$;

-- conferencia
select
  (select count(*) from pg_policies where schemaname='public' and tablename='ordens' and cmd='DELETE') as politicas_apagar_os,
  (select count(*) from pg_trigger where tgname='bloqueia_apagar') as tabelas_protegidas,
  (select count(*) from information_schema.columns where table_schema='public' and column_name='ativo' and table_name in ('clientes','fornecedores','veiculos')) as colunas_ativo;
