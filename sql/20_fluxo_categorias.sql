-- 20 · Fluxo de caixa por grupo e categoria (04/12/2026)
-- Mesma regra do fn_fluxo_caixa (alimentado só pelas contas a pagar e a receber):
--   pago → dia do pagamento (realizado); em aberto → vencimento; vencido em aberto → hoje (previsto).
-- Devolve uma linha por dia × categoria, já com o rateio (vw_lancamento_categorias),
-- e o saldo das contas na véspera do período (linha tipo 'saldo_inicial').

create or replace function public.fn_fluxo_categorias(p_ini date, p_fim date)
returns table(dia date, tipo text, grupo integer, grupo_nome text, categoria_id uuid, categoria text, valor numeric, previsto boolean)
language plpgsql stable security definer set search_path = public as $$
declare v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('fluxo','financeiro','indicadores') then raise exception 'Sem permissão.'; end if;
  if p_fim < p_ini or p_fim - p_ini > 800 then raise exception 'Período inválido (máximo de 800 dias).'; end if;
  return query
  select p_ini - 1, 'saldo_inicial'::text, null::int, null::text, null::uuid, null::text,
         coalesce(sum(public.fn_saldo_conta(c.id, p_ini - 1)), 0), false
    from public.contas_bancarias c where c.ativa and c.no_fluxo
  union all
  select m.d, m.tipo, g.numero, g.nome, cf.id, coalesce(cf.codigo || ' ' || cf.nome, 'Sem categoria'), sum(m.valor), m.d >= v_hoje and bool_and(m.aberto)
  from (
    select case when l.data_pagamento is not null then l.data_pagamento
                when l.vencimento < v_hoje then v_hoje else l.vencimento end d,
           l.tipo, l.cat_id, l.valor_cat valor, l.data_pagamento is null aberto
    from public.vw_lancamento_categorias l
    left join public.categorias_financeiras cf0 on cf0.id = l.cat_id
    left join public.contas_bancarias cb on cb.id = l.conta_bancaria_id
    where l.excluido_em is null and coalesce(cf0.fora_fluxo, false) = false
      and (l.data_pagamento is not null and coalesce(cb.no_fluxo, true) or l.data_pagamento is null)
  ) m
  left join public.categorias_financeiras cf on cf.id = m.cat_id
  left join public.grupos_financeiros g on g.numero = cf.grupo
  where m.d between p_ini and p_fim
  group by m.d, m.tipo, g.numero, g.nome, cf.id, cf.codigo, cf.nome;
end $$;
revoke execute on function public.fn_fluxo_categorias(date, date) from public, anon;
grant execute on function public.fn_fluxo_categorias(date, date) to authenticated;
