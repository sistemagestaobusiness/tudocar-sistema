-- 18 · Contas a pagar/receber: data de emissão, título de projeção e rateio em várias categorias (04/12/2026)
-- Projeção: título estimado (ex.: conta de luz que ainda não chegou). Emissão fica igual ao vencimento;
--   ao dar baixa deixa de ser projeção.
-- Rateio: o título continua um só (uma baixa, uma conciliação); o valor é dividido entre categorias,
--   e DRE, indicadores e fluxo de caixa passam a ler a divisão.

alter table public.lancamentos add column if not exists emissao date;
alter table public.lancamentos add column if not exists projecao boolean not null default false;
update public.lancamentos set emissao = vencimento where emissao is null;
create index if not exists lanc_projecao_idx on public.lancamentos(vencimento) where projecao;

create or replace function public.trg_lancamento_emissao() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.data_pagamento is not null then new.projecao := false; end if;
  if new.projecao then
    new.emissao := new.vencimento;
  else
    new.emissao := coalesce(new.emissao, case when tg_op = 'UPDATE' then old.emissao end, (now() at time zone 'America/Sao_Paulo')::date);
  end if;
  return new;
end $$;
drop trigger if exists lancamento_emissao on public.lancamentos;
create trigger lancamento_emissao before insert or update on public.lancamentos for each row execute function public.trg_lancamento_emissao();

-- ===== Rateio =====
create table if not exists public.lancamento_rateios (
  id uuid primary key default gen_random_uuid(),
  lancamento_id uuid not null references public.lancamentos(id) on delete cascade,
  categoria_id uuid not null references public.categorias_financeiras(id),
  valor numeric(12,2) not null check (valor > 0),
  criado_em timestamptz not null default now()
);
create index if not exists lanc_rateio_lanc_idx on public.lancamento_rateios(lancamento_id);

-- leitura igual à dos lançamentos; gravação só pela função fn_lancamento_ratear
alter table public.lancamento_rateios enable row level security;
alter table public.lancamento_rateios replica identity full;
drop policy if exists sessao_obrigatoria on public.lancamento_rateios;
create policy sessao_obrigatoria on public.lancamento_rateios as restrictive for all to authenticated
  using (public.fn_sessao_ok()) with check (public.fn_sessao_ok());
drop policy if exists ler on public.lancamento_rateios;
create policy ler on public.lancamento_rateios for select to authenticated
  using (public.fn_acessa_tela('financeiro','fluxo','conciliacao','dre'));
grant select on public.lancamento_rateios to authenticated;
drop trigger if exists auditar on public.lancamento_rateios;
create trigger auditar after insert or update or delete on public.lancamento_rateios for each row execute function public.fn_auditoria_registrar();
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='lancamento_rateios') then
    alter publication supabase_realtime add table public.lancamento_rateios;
  end if;
end $$;

-- grava (substitui) o rateio de um título; vazio ou uma linha só = sem rateio
create or replace function public.fn_lancamento_ratear(p_lancamento uuid, p_itens jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare l record; v_soma numeric; v_n int; v_maior uuid; v_ruim text;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('financeiro') then raise exception 'Sem permissão.'; end if;
  select * into l from public.lancamentos where id = p_lancamento for update;
  if l.id is null or l.excluido_em is not null then raise exception 'Lançamento não encontrado.'; end if;

  create temp table if not exists _rat (categoria_id uuid, valor numeric) on commit drop;
  truncate _rat;
  insert into _rat select (e->>'categoria_id')::uuid, sum(round((e->>'valor')::numeric, 2))
  from jsonb_array_elements(coalesce(p_itens, '[]'::jsonb)) e
  where nullif(e->>'categoria_id','') is not null group by 1;
  delete from _rat where coalesce(valor, 0) = 0;

  if exists (select 1 from _rat where valor < 0) then raise exception 'Valor do rateio não pode ser negativo.'; end if;
  select c.codigo || ' ' || c.nome into v_ruim from _rat r join public.categorias_financeiras c on c.id = r.categoria_id
  where not c.fora_fluxo and c.tipo <> case when l.tipo = 'entrada' then 'receita' else 'despesa' end limit 1;
  if v_ruim is not null then raise exception 'Categoria % não serve para este tipo de título.', v_ruim; end if;
  if exists (select 1 from _rat r left join public.categorias_financeiras c on c.id = r.categoria_id where c.id is null) then
    raise exception 'Categoria do rateio não encontrada.'; end if;

  select count(*), coalesce(sum(valor), 0) into v_n, v_soma from _rat;
  delete from public.lancamento_rateios where lancamento_id = l.id;
  if v_n = 0 then return; end if;
  if abs(v_soma - l.valor) > 0.009 then
    raise exception 'O rateio soma % e o título vale %. Ajuste os valores.', v_soma, l.valor; end if;

  select categoria_id into v_maior from _rat order by valor desc limit 1;
  if v_n > 1 then
    insert into public.lancamento_rateios (lancamento_id, categoria_id, valor) select l.id, categoria_id, valor from _rat;
  end if;
  if l.categoria_id is distinct from v_maior then
    update public.lancamentos set categoria_id = v_maior where id = l.id;   -- categoria principal = maior parte
  end if;
end $$;
revoke execute on function public.fn_lancamento_ratear(uuid, jsonb) from public, anon;
grant execute on function public.fn_lancamento_ratear(uuid, jsonb) to authenticated;

-- se o valor do título mudar, o rateio acompanha na mesma proporção
create or replace function public.trg_lancamento_rateio_valor() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.valor is distinct from old.valor and exists (select 1 from public.lancamento_rateios where lancamento_id = new.id) then
    with base as (
      select id, valor, sum(valor) over () tot, row_number() over (order by valor desc, id) rn, count(*) over () n
      from public.lancamento_rateios where lancamento_id = new.id),
    novo as (
      select id, rn, n, round(valor * new.valor / tot, 2) v from base),
    ajuste as (
      select id, case when rn = 1 then v + (new.valor - sum(v) over ()) else v end v from novo)
    update public.lancamento_rateios r set valor = a.v from ajuste a where a.id = r.id;
  end if;
  return null;
end $$;
drop trigger if exists lancamento_rateio_valor on public.lancamentos;
create trigger lancamento_rateio_valor after update of valor on public.lancamentos for each row execute function public.trg_lancamento_rateio_valor();

-- uma linha por categoria de cada título (com rateio: uma por parte; sem rateio: o próprio título)
create or replace view public.vw_lancamento_categorias with (security_invoker = true) as
select l.*, coalesce(r.categoria_id, l.categoria_id) as cat_id, coalesce(r.valor, l.valor) as valor_cat
from public.lancamentos l left join public.lancamento_rateios r on r.lancamento_id = l.id;
grant select on public.vw_lancamento_categorias to authenticated;

-- DRE, indicadores e fluxo passam a ler a divisão por categoria
do $$
declare d text;
begin
  d := pg_get_functiondef('public.fn_dre(date,date)'::regprocedure);
  if position('vw_lancamento_categorias' in d) = 0 then
    d := replace(d, 'from lancamentos l join categorias_financeiras c on c.id = l.categoria_id join grupos_financeiros g',
                    'from vw_lancamento_categorias l join categorias_financeiras c on c.id = l.cat_id join grupos_financeiros g');
    d := replace(d, 'g.dre_linha, sum(l.valor) valor', 'g.dre_linha, sum(l.valor_cat) valor');
    if position('vw_lancamento_categorias' in d) = 0 or position('sum(l.valor_cat) valor' in d) = 0 then raise exception 'fn_dre: trecho não encontrado'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('public.fn_indicadores(date,date)'::regprocedure);
  if position('vw_lancamento_categorias' in d) = 0 then
    d := replace(d, 'g.dre_linha, coalesce(sum(l.valor),0) v from lancamentos l', 'g.dre_linha, coalesce(sum(l.valor_cat),0) v from vw_lancamento_categorias l');
    d := replace(d, 'c.id = l.categoria_id join grupos_financeiros g', 'c.id = l.cat_id join grupos_financeiros g');
    if position('vw_lancamento_categorias' in d) = 0 or position('l.cat_id' in d) = 0 then raise exception 'fn_indicadores: trecho não encontrado'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('public.fn_fluxo_caixa(date,date)'::regprocedure);
  if position('vw_lancamento_categorias' in d) = 0 then
    d := replace(d, 'l.tipo, l.valor', 'l.tipo, l.valor_cat as valor');
    d := replace(d, 'from public.lancamentos l', 'from public.vw_lancamento_categorias l');
    d := replace(d, 'cf.id = l.categoria_id', 'cf.id = l.cat_id');
    if position('vw_lancamento_categorias' in d) = 0 or position('l.valor_cat as valor' in d) = 0 or position('l.cat_id' in d) = 0 then
      raise exception 'fn_fluxo_caixa: trecho não encontrado'; end if;
    execute d;
  end if;
end $$;
