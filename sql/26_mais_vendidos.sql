-- 26 · Serviços e peças mais vendidos, ampliado (04/12/2026)
-- Ranking completo com comparação ao período anterior, curva ABC, margem das peças, por área, grupo,
-- executor e veículo, itens vendidos juntos e o detalhe de cada item (OS e evolução mensal).

create or replace function public.fn_mais_vendidos(p_ini date, p_fim date) returns json
language plpgsql stable security definer set search_path = public as $$
declare r json; a_ini date := p_ini - (p_fim - p_ini + 1); a_fim date := p_ini - 1;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('ind_mais_vendidos','indicadores') then raise exception 'Sem permissão.'; end if;
  with o as (select id, numero, cliente_id, veiculo_desc, (data_conclusao at time zone 'America/Sao_Paulo')::date dia from ordens
             where faturada and (data_conclusao at time zone 'America/Sao_Paulo')::date between a_ini and p_fim),
       it as (select i.ordem_id, i.tipo, upper(trim(i.descricao)) descricao, coalesce(i.area, p.area, s.setor, 'sem área') area,
                     coalesce(nullif(i.grupo, ''), p.categoria, 'Sem grupo') grupo, nullif(trim(i.executor_nome), '') executor,
                     i.quantidade, i.total, case when i.tipo = 'peca' then i.quantidade * coalesce(nullif(i.custo_unit, 0), p.custo, 0) else i.quantidade * coalesce(i.custo_unit, 0) end custo,
                     o.dia, o.cliente_id, o.veiculo_desc, o.dia >= p_ini atual
              from ordem_itens i join o on o.id = i.ordem_id left join produtos p on p.id = i.produto_id left join servicos s on s.id = i.servico_id),
       cur as (select * from it where atual),
       itens as (
         select tipo, descricao, max(area) area, max(grupo) grupo,
                sum(quantidade) filter (where atual) qtd, sum(total) filter (where atual) valor, sum(custo) filter (where atual) custo,
                count(distinct ordem_id) filter (where atual) os, count(distinct cliente_id) filter (where atual) clientes,
                sum(total) filter (where not atual) valor_ant, sum(quantidade) filter (where not atual) qtd_ant,
                (select string_agg(e, ', ') from (select executor e from it x where x.atual and x.tipo = it.tipo and x.descricao = it.descricao and executor is not null
                   group by executor order by sum(total) desc limit 3) z) executores
         from it group by tipo, descricao)
  select json_build_object(
    'total', (select coalesce(sum(total), 0) from cur), 'total_ant', (select coalesce(sum(total), 0) from it where not atual),
    'servicos', (select coalesce(sum(total), 0) from cur where tipo = 'servico'), 'pecas', (select coalesce(sum(total), 0) from cur where tipo = 'peca'),
    'servicos_ant', (select coalesce(sum(total), 0) from it where not atual and tipo = 'servico'), 'pecas_ant', (select coalesce(sum(total), 0) from it where not atual and tipo = 'peca'),
    'os', (select count(distinct ordem_id) from cur), 'os_ant', (select count(distinct ordem_id) from it where not atual),
    'itens_distintos', (select count(*) from itens where coalesce(valor, 0) > 0),
    'itens', coalesce((select json_agg(x order by x.valor desc nulls last) from itens x where coalesce(x.valor, 0) > 0 or coalesce(x.valor_ant, 0) > 0), '[]'::json),
    'por_area', coalesce((select json_agg(x order by x.valor desc) from (select tipo, area, sum(total) valor, sum(quantidade) qtd, count(distinct ordem_id) os, sum(custo) custo from cur group by 1, 2) x), '[]'::json),
    'por_grupo', coalesce((select json_agg(x order by x.valor desc) from (select tipo, area, grupo, sum(total) valor, sum(quantidade) qtd, count(distinct ordem_id) os, sum(custo) custo from cur group by 1, 2, 3) x), '[]'::json),
    'por_executor', coalesce((select json_agg(x order by x.valor desc) from (select coalesce(executor, 'Não informado') executor,
        sum(total) filter (where tipo = 'servico') servicos, sum(total) filter (where tipo = 'peca') pecas, sum(total) valor, count(distinct ordem_id) os from cur group by 1) x), '[]'::json),
    'por_veiculo', coalesce((select json_agg(x order by x.valor desc) from (select coalesce(nullif(upper(trim(veiculo_desc)), ''), 'Não informado') marca,
        sum(total) valor, count(distinct ordem_id) os from cur group by 1 order by 2 desc limit 15) x), '[]'::json),
    'juntos', coalesce((select json_agg(x) from (
        select a.descricao a, b.descricao b, count(distinct a.ordem_id) os from cur a join cur b on a.ordem_id = b.ordem_id and a.descricao < b.descricao
        group by 1, 2 having count(distinct a.ordem_id) >= 2 order by 3 desc limit 15) x), '[]'::json)
  ) into r;
  return r;
end $$;
revoke execute on function public.fn_mais_vendidos(date, date) from public, anon;
grant execute on function public.fn_mais_vendidos(date, date) to authenticated;

-- detalhe de um item: OS em que foi vendido e evolução por mês
create or replace function public.fn_mais_vendidos_item(p_tipo text, p_descricao text, p_ini date, p_fim date) returns json
language plpgsql stable security definer set search_path = public as $$
declare r json;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('ind_mais_vendidos','indicadores') then raise exception 'Sem permissão.'; end if;
  with x as (select o.numero, (o.data_conclusao at time zone 'America/Sao_Paulo')::date dia, o.placa, o.veiculo_desc, nullif(trim(i.executor_nome), '') executor,
                    i.quantidade, i.valor_unit, i.total, case when i.tipo = 'peca' then i.quantidade * coalesce(nullif(i.custo_unit, 0), p.custo, 0) else i.quantidade * coalesce(i.custo_unit, 0) end custo
             from ordem_itens i join ordens o on o.id = i.ordem_id left join produtos p on p.id = i.produto_id
             where o.faturada and i.tipo = p_tipo and upper(trim(i.descricao)) = upper(trim(p_descricao)))
  select json_build_object(
    'os', coalesce((select json_agg(y order by y.dia desc, y.numero desc) from x y where y.dia between p_ini and p_fim), '[]'::json),
    'por_mes', coalesce((select json_agg(y order by y.mes) from (select to_char(dia, 'YYYY-MM') mes, sum(quantidade) qtd, sum(total) valor, avg(valor_unit) preco from x group by 1) y), '[]'::json)
  ) into r;
  return r;
end $$;
revoke execute on function public.fn_mais_vendidos_item(text, text, date, date) from public, anon;
grant execute on function public.fn_mais_vendidos_item(text, text, date, date) to authenticated;
