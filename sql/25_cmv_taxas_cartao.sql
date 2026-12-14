-- 25 · CMV pelos itens da OS + análise de taxas de cartão (04/12/2026)
-- • O CMV usava só o movimento de estoque (vazio): passa a usar o custo gravado em cada peça da OS
--   (custo do item; sem ele, o custo do cadastro do produto). Vale para DRE e indicadores.
-- • vw_vendas_cartao: vendas no cartão lidas do contas a receber (maquininha, bandeira, débito/crédito, parcelas).
-- • taxas_maquininha: taxa contratada por maquininha / modalidade / parcelas (editável na tela).
-- • fn_taxas_cartao e fn_cmv: dados das telas novas "Taxas de cartão" e "CMV" (grupo Indicadores).

-- ---------- CMV ----------
do $$
declare v_old text := 'select coalesce(sum(m.quantidade * coalesce(m.custo_unit,0)),0) v from estoque_movimentos m join o on o.id = m.ordem_id where m.tipo=''saida''';
        v_new text := 'select coalesce(sum(i.quantidade * coalesce(nullif(i.custo_unit,0), p.custo, 0)),0) v from ordem_itens i join o on o.id = i.ordem_id left join produtos p on p.id = i.produto_id where i.tipo=''peca''';
        v_def text;
begin
  v_def := pg_get_functiondef('public.fn_indicadores(date,date)'::regprocedure);
  if position(v_old in v_def) = 0 then raise exception 'fn_indicadores: trecho do CMV não encontrado'; end if;
  execute replace(v_def, v_old, v_new);
  v_def := pg_get_functiondef('public.fn_dre(date,date)'::regprocedure);
  v_old := '(select coalesce(sum(m.quantidade * coalesce(m.custo_unit,0)),0) from estoque_movimentos m join o on o.id = m.ordem_id where m.tipo=''saida'')';
  if position(v_old in v_def) = 0 then raise exception 'fn_dre: trecho do CMV não encontrado'; end if;
  execute replace(v_def, v_old, '(select coalesce(sum(i.quantidade * coalesce(nullif(i.custo_unit,0), p.custo, 0)),0) from ordem_itens i join o on o.id = i.ordem_id left join produtos p on p.id = i.produto_id where i.tipo=''peca'')');
end $$;

create or replace function public.fn_cmv(p_ini date, p_fim date) returns json
language plpgsql stable security definer set search_path = public as $$
declare r json;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('ind_cmv','indicadores','dre') then raise exception 'Sem permissão.'; end if;
  with o as (select * from ordens where faturada and (data_conclusao at time zone 'America/Sao_Paulo')::date between p_ini and p_fim),
       it as (select i.*, coalesce(nullif(i.custo_unit,0), p.custo, 0) custo_u, (coalesce(nullif(i.custo_unit,0), p.custo, 0) = 0) sem_custo,
                     coalesce(i.area, p.area, 'sem área') area_x, coalesce(nullif(i.grupo,''), p.categoria, 'Sem grupo') grupo_x
              from ordem_itens i join o on o.id = i.ordem_id left join produtos p on p.id = i.produto_id where i.tipo = 'peca'),
       compras as (select c.codigo, c.nome, sum(l.valor_cat) v from vw_lancamento_categorias l join categorias_financeiras c on c.id = l.cat_id
                   where l.excluido_em is null and l.tipo = 'saida' and c.grupo = 3 and l.vencimento between p_ini and p_fim group by 1, 2)
  select json_build_object(
    'venda', (select coalesce(sum(total), 0) from it),
    'custo', (select coalesce(sum(quantidade * custo_u), 0) from it),
    'itens', (select count(*) from it),
    'sem_custo', (select count(*) from it where sem_custo),
    'venda_sem_custo', (select coalesce(sum(total), 0) from it where sem_custo),
    'meta_cmv_pct', (select valor from parametros where chave = 'meta_cmv_pct'),
    'por_area', coalesce((select json_agg(x order by x.venda desc) from (select area_x area, sum(total) venda, sum(quantidade * custo_u) custo, count(*) itens from it group by 1) x), '[]'::json),
    'por_grupo', coalesce((select json_agg(x order by x.venda desc) from (select area_x area, grupo_x grupo, sum(total) venda, sum(quantidade * custo_u) custo, sum(quantidade) qtd from it group by 1, 2) x), '[]'::json),
    'por_peca', coalesce((select json_agg(x order by x.venda desc) from (select descricao, area_x area, sum(quantidade) qtd, sum(total) venda, sum(quantidade * custo_u) custo, bool_or(sem_custo) sem_custo from it group by 1, 2) x), '[]'::json),
    'sem_custo_lista', coalesce((select json_agg(x) from (select o.numero, i.descricao, i.quantidade, i.total from it i join o on o.id = i.ordem_id where i.sem_custo order by o.numero) x), '[]'::json),
    'compras', coalesce((select json_agg(x order by x.codigo) from compras x), '[]'::json)
  ) into r;
  return r;
end $$;
revoke execute on function public.fn_cmv(date, date) from public, anon;
grant execute on function public.fn_cmv(date, date) to authenticated;

-- ---------- Taxas de cartão ----------
create or replace view public.vw_vendas_cartao with (security_invoker = true) as
with b as (
  select l.id, l.valor, l.vencimento, l.data_pagamento, l.descricao,
         substring(l.descricao from ' - ([^-]*?) - Nº Venda') modal,
         substring(l.descricao from 'Nº Venda: (\d+)') venda,
         to_date(substring(l.descricao from 'Data: (\d{2}/\d{2}/\d{4})'), 'DD/MM/YYYY') data_venda
  from public.lancamentos l
  where l.tipo = 'entrada' and l.excluido_em is null and l.externo like 'oi:receber:CART:%')
select b.id, b.valor, b.vencimento, b.data_pagamento, b.venda, coalesce(b.data_venda, b.vencimento) data_venda, b.modal,
       case when b.modal ~* 'MERCADO ?PAGO' then 'Mercado Pago' when b.modal ~* 'PAGSEGURO' then 'PagSeguro' when b.modal ~* 'SAFRA' then 'Safra'
            when b.modal ~* 'SANTANDER' then 'Santander' when b.modal ~* 'STONE' then 'Stone' else 'Outra' end maquina,
       case when b.modal ~* 'D[EÉ]BITO' then 'debito' else 'credito' end modalidade,
       coalesce(substring(b.modal from '= ([A-Z]+) \('), 'não informada') bandeira,
       count(*) over (partition by b.modal, b.venda, b.data_venda) parcelas,
       sum(b.valor) over (partition by b.modal, b.venda, b.data_venda) valor_venda
from b;
grant select on public.vw_vendas_cartao to authenticated;

create table if not exists public.taxas_maquininha (
  id uuid primary key default gen_random_uuid(),
  maquina text not null,
  modalidade text not null check (modalidade in ('debito','credito')),
  parcelas_min int not null default 1,
  parcelas_max int not null default 1,
  taxa_pct numeric(6,3) not null default 0,
  observacao text,
  atualizado_em timestamptz not null default now()
);
alter table public.taxas_maquininha enable row level security;
drop policy if exists sessao_obrigatoria on public.taxas_maquininha;
create policy sessao_obrigatoria on public.taxas_maquininha as restrictive for all using (public.fn_sessao_ok()) with check (public.fn_sessao_ok());
drop policy if exists ler on public.taxas_maquininha;
create policy ler on public.taxas_maquininha for select using (public.fn_acessa_tela('ind_taxas','indicadores','financeiro'));
drop policy if exists gravar on public.taxas_maquininha;
create policy gravar on public.taxas_maquininha for all using (public.fn_acessa_tela('ind_taxas','indicadores')) with check (public.fn_acessa_tela('ind_taxas','indicadores'));
grant select, insert, update, delete on public.taxas_maquininha to authenticated;
do $$ begin alter publication supabase_realtime add table public.taxas_maquininha; exception when others then null; end $$;

-- taxas de partida = as do cadastro de formas de pagamento; precisam ser conferidas no contrato de cada maquininha
insert into public.taxas_maquininha (maquina, modalidade, parcelas_min, parcelas_max, taxa_pct, observacao)
select m, v.modalidade, v.pmin, v.pmax, v.taxa, 'Taxa padrão do sistema: confira no contrato da maquininha'
from (values ('Mercado Pago'), ('PagSeguro')) mq(m)
cross join (values ('debito', 1, 1, 1.50), ('credito', 1, 1, 3.50), ('credito', 2, 6, 4.50), ('credito', 7, 12, 4.50)) v(modalidade, pmin, pmax, taxa)
where not exists (select 1 from public.taxas_maquininha);

create or replace function public.fn_taxas_cartao(p_ini date, p_fim date) returns json
language plpgsql stable security definer set search_path = public as $$
declare r json;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('ind_taxas','indicadores','financeiro') then raise exception 'Sem permissão.'; end if;
  with v as (
    select c.*, t.taxa_pct, round(c.valor * coalesce(t.taxa_pct, 0) / 100, 2) taxa,
           case when c.modalidade = 'debito' then 'Débito' when c.parcelas = 1 then 'Crédito à vista' when c.parcelas <= 6 then 'Crédito 2 a 6x' else 'Crédito 7 a 12x' end faixa
    from public.vw_vendas_cartao c
    left join lateral (select taxa_pct from public.taxas_maquininha t where t.maquina = c.maquina and t.modalidade = c.modalidade
                        and c.parcelas between t.parcelas_min and t.parcelas_max order by t.parcelas_max - t.parcelas_min limit 1) t on true
    where c.data_venda between p_ini and p_fim),
  rec as (select l.forma_pagamento, sum(l.valor) v from public.lancamentos l
          where l.tipo = 'entrada' and l.excluido_em is null and l.vencimento between p_ini and p_fim and coalesce(l.externo, '') not like 'oi:receber:CART:%' group by 1)
  select json_build_object(
    'bruto', (select coalesce(sum(valor), 0) from v),
    'taxa', (select coalesce(sum(taxa), 0) from v),
    'vendas', (select count(distinct (modal, venda, data_venda)) from v),
    'sem_taxa', (select coalesce(sum(valor), 0) from v where taxa_pct is null),
    'prazo_medio', (select round(sum((vencimento - data_venda) * valor) / nullif(sum(valor), 0), 1) from v),
    'outros_recebimentos', coalesce((select json_object_agg(coalesce(forma_pagamento, 'outros'), v) from rec), '{}'::json),
    'por_maquina', coalesce((select json_agg(x order by x.bruto desc) from (select maquina, sum(valor) bruto, sum(taxa) taxa, count(distinct (modal, venda, data_venda)) vendas,
        round(sum((vencimento - data_venda) * valor) / nullif(sum(valor), 0), 1) prazo from v group by 1) x), '[]'::json),
    'por_faixa', coalesce((select json_agg(x order by x.maquina, x.faixa) from (select maquina, faixa, max(taxa_pct) taxa_pct, sum(valor) bruto, sum(taxa) taxa,
        count(distinct (modal, venda, data_venda)) vendas from v group by 1, 2) x), '[]'::json),
    'por_bandeira', coalesce((select json_agg(x order by x.bruto desc) from (select maquina, bandeira, modalidade, sum(valor) bruto, sum(taxa) taxa from v group by 1, 2, 3) x), '[]'::json),
    'por_parcelas', coalesce((select json_agg(x order by x.parcelas) from (select parcelas, sum(valor) bruto, sum(taxa) taxa, count(distinct (modal, venda, data_venda)) vendas from v where modalidade = 'credito' group by 1) x), '[]'::json),
    'por_mes', coalesce((select json_agg(x order by x.mes) from (select to_char(data_venda, 'YYYY-MM') mes, sum(valor) bruto, sum(taxa) taxa,
        sum(valor) filter (where modalidade = 'debito') debito, sum(valor) filter (where modalidade = 'credito' and parcelas = 1) credito_vista,
        sum(valor) filter (where modalidade = 'credito' and parcelas > 1) credito_parc from v group by 1) x), '[]'::json)
  ) into r;
  return r;
end $$;
revoke execute on function public.fn_taxas_cartao(date, date) from public, anon;
grant execute on function public.fn_taxas_cartao(date, date) to authenticated;

-- ---------- telas no menu ----------
insert into public.telas (codigo, nome, grupo, ordem, base) values
  ('ind_taxas', 'Taxas de cartão', 'Indicadores', 67, 'indicadores'),
  ('ind_cmv',   'CMV e margem das peças', 'Indicadores', 68, 'indicadores')
on conflict (codigo) do nothing;
insert into public.perfil_telas (perfil, tela)
select pt.perfil, t.codigo from public.perfil_telas pt join public.telas t on t.base = pt.tela and t.codigo in ('ind_taxas','ind_cmv')
on conflict do nothing;
insert into public.usuario_telas_extra (usuario_id, tela, concedido_por)
select ue.usuario_id, t.codigo, 'novo menu' from public.usuario_telas_extra ue join public.telas t on t.base = ue.tela and t.codigo in ('ind_taxas','ind_cmv')
on conflict do nothing;
