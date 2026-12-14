-- 21 · Categoria financeira no cadastro do produto (04/12/2026)
-- Um fornecedor vende vários tipos de produto: a categoria vem do PRODUTO, não do fornecedor.
-- Ao lançar uma NF-e, cada parcela do contas a pagar continua um título só, mas é rateada pelas
-- categorias dos produtos da nota (lancamento_rateios), e DRE, fluxo e indicadores leem a divisão.

alter table public.areas_negocio add column if not exists cat_compra uuid references public.categorias_financeiras(id);
update public.areas_negocio a set cat_compra = public.fn_categoria(v.cod)
from (values ('autocenter','3.01'), ('eletrica','3.01'), ('som','3.05'), ('pelicula','3.07'),
             ('funilaria','3.06'), ('lavagem','3.02'), ('estetica','3.02')) v(area, cod)
where a.codigo = v.area and a.cat_compra is null;

alter table public.produtos add column if not exists categoria_financeira_id uuid references public.categorias_financeiras(id);
update public.produtos p set categoria_financeira_id = a.cat_compra
from public.areas_negocio a where a.codigo = p.area and p.categoria_financeira_id is null;

-- produto novo (ou que mudou de área) sem categoria: usa a categoria de compra da área
create or replace function public.trg_produto_categoria() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.categoria_financeira_id is null and new.area is not null then
    select cat_compra into new.categoria_financeira_id from public.areas_negocio where codigo = new.area;
  end if;
  return new;
end $$;
drop trigger if exists produto_categoria on public.produtos;
create trigger produto_categoria before insert or update of area, categoria_financeira_id on public.produtos
for each row execute function public.trg_produto_categoria();

-- rateio das parcelas da NF-e pelas categorias dos produtos (roda quando a nota vira 'lancada')
create or replace function public.trg_nfe_ratear_por_produto() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_n int; l record; v_maior uuid;
begin
  if new.status <> 'lancada' or old.status = 'lancada' then return null; end if;
  -- peso de cada categoria = valor dos itens da nota (produto vinculado → categoria do produto; senão a da nota)
  create temp table if not exists _nfe_rat (categoria_id uuid, peso numeric) on commit drop;
  truncate _nfe_rat;
  insert into _nfe_rat
  select coalesce(p.categoria_financeira_id, new.categoria_id), sum(coalesce((x->>'custo_total')::numeric, (x->>'valor')::numeric, 0))
  from jsonb_array_elements(coalesce(new.dados->'itens', '[]'::jsonb)) x
  left join public.nfe_produto_vinculo v on v.fornecedor_id = new.fornecedor_id and v.codigo_fornecedor = x->>'codigo'
  left join public.produtos p on p.id = v.produto_id
  group by 1;
  delete from _nfe_rat where categoria_id is null or coalesce(peso, 0) <= 0;
  select count(*) into v_n from _nfe_rat;
  if v_n < 2 then return null; end if;   -- uma categoria só: o título já está certo
  select categoria_id into v_maior from _nfe_rat order by peso desc limit 1;
  for l in select id, valor from public.lancamentos where externo like 'nfe:' || new.chave || ':%' and excluido_em is null loop
    delete from public.lancamento_rateios where lancamento_id = l.id;
    with base as (select categoria_id, peso, sum(peso) over () tot, row_number() over (order by peso desc, categoria_id) rn from _nfe_rat),
         parte as (select categoria_id, rn, round(l.valor * peso / tot, 2) v from base),
         ajuste as (select categoria_id, case when rn = 1 then v + (l.valor - sum(v) over ()) else v end v from parte)
    insert into public.lancamento_rateios (lancamento_id, categoria_id, valor) select l.id, categoria_id, v from ajuste where v > 0;
    update public.lancamentos set categoria_id = v_maior where id = l.id and categoria_id is distinct from v_maior;
  end loop;
  return null;
end $$;
drop trigger if exists nfe_ratear_por_produto on public.nfe_recebidas;
create trigger nfe_ratear_por_produto after update of status on public.nfe_recebidas
for each row execute function public.trg_nfe_ratear_por_produto();
