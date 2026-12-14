-- 24 · Conciliação só com títulos + saldo do extrato no fluxo de caixa (04/12/2026)
-- • Saldo informado pelo banco no OFX (LEDGERBAL) fica guardado em extrato_saldos.
-- • fn_saldo_extrato: saldo do banco num dia (a partir do saldo do OFX; sem ele, saldo inicial da conta + linhas).
-- • Conciliação não cria mais lançamento a partir do extrato: o título tem de existir no contas a pagar/receber.
-- • fn_fluxo_categorias ganha filtro por conta, títulos em aberto/vencidos pelo vencimento (com marca de vencido)
--   e linhas de conferência por conta: saldo no sistema × saldo do extrato.

create table if not exists public.extrato_saldos (
  conta_bancaria_id uuid not null references public.contas_bancarias(id) on delete cascade,
  data date not null,
  saldo numeric(14,2) not null,
  importado_em timestamptz not null default now(),
  primary key (conta_bancaria_id, data)
);
alter table public.extrato_saldos enable row level security;
drop policy if exists sessao_obrigatoria on public.extrato_saldos;
create policy sessao_obrigatoria on public.extrato_saldos as restrictive for all using (public.fn_sessao_ok()) with check (public.fn_sessao_ok());
drop policy if exists ler on public.extrato_saldos;
create policy ler on public.extrato_saldos for select using (public.fn_acessa_tela('conciliacao','fluxo'));
drop policy if exists incluir on public.extrato_saldos;
create policy incluir on public.extrato_saldos for insert with check (public.fn_acessa_tela('conciliacao'));
drop policy if exists alterar on public.extrato_saldos;
create policy alterar on public.extrato_saldos for update using (public.fn_acessa_tela('conciliacao')) with check (public.fn_acessa_tela('conciliacao'));
grant select, insert, update on public.extrato_saldos to authenticated;
do $$ begin
  alter publication supabase_realtime add table public.extrato_saldos;
exception when others then null; end $$;

-- saldo do banco no fim do dia p_data (null se não há extrato que cubra o dia)
create or replace function public.fn_saldo_extrato(p_conta uuid, p_data date) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare a record; v_min date; v_max date; c record;
begin
  select min(data), max(data) into v_min, v_max from public.extrato_linhas where conta_bancaria_id = p_conta;
  -- âncora: saldo do OFX mais próximo (primeiro o de data igual/posterior, senão o anterior)
  select * into a from public.extrato_saldos where conta_bancaria_id = p_conta and data >= p_data order by data limit 1;
  if a is null then select * into a from public.extrato_saldos where conta_bancaria_id = p_conta and data < p_data order by data desc limit 1; end if;
  if a is not null then
    if p_data > greatest(a.data, coalesce(v_max, a.data)) or p_data < least(a.data, coalesce(v_min, a.data)) - 1 then return null; end if;
    return a.saldo
      - coalesce((select sum(valor) from public.extrato_linhas where conta_bancaria_id = p_conta and data > p_data and data <= a.data), 0)
      + coalesce((select sum(valor) from public.extrato_linhas where conta_bancaria_id = p_conta and data > a.data and data <= p_data), 0);
  end if;
  if v_min is null or p_data < v_min - 1 or p_data > v_max then return null; end if;
  select * into c from public.contas_bancarias where id = p_conta;
  return c.saldo_inicial + coalesce((select sum(valor) from public.extrato_linhas
    where conta_bancaria_id = p_conta and data > c.data_saldo_inicial and data <= p_data), 0);
end $$;
revoke execute on function public.fn_saldo_extrato(uuid, date) from public, anon;
grant execute on function public.fn_saldo_extrato(uuid, date) to authenticated;

-- sem título não concilia: o lançamento nasce no contas a pagar / a receber
create or replace function public.fn_extrato_criar_lancamento(p_linha uuid, p_categoria uuid, p_descricao text default null)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  raise exception 'A conciliação só vincula títulos. Lance a conta no Contas a pagar ou no Contas a receber e depois concilie.';
end $$;

-- títulos pagos na conta que não estão em nenhuma linha do extrato
create or replace function public.fn_titulos_fora_extrato(p_conta uuid, p_ini date, p_fim date)
returns table(id uuid, tipo text, descricao text, documento text, vencimento date, data_pagamento date, valor numeric)
language sql stable security definer set search_path = public as $$
  select l.id, l.tipo, l.descricao, l.documento, l.vencimento, l.data_pagamento, l.valor
  from public.lancamentos l
  where public.fn_sessao_ok() and public.fn_acessa_tela('conciliacao')
    and l.conta_bancaria_id = p_conta and l.excluido_em is null
    and l.data_pagamento between p_ini and p_fim
    and not exists (select 1 from public.extrato_linhas e where e.lancamento_id = l.id)
  order by l.data_pagamento, l.descricao;
$$;
revoke execute on function public.fn_titulos_fora_extrato(uuid, date, date) from public, anon;
grant execute on function public.fn_titulos_fora_extrato(uuid, date, date) to authenticated;

-- fluxo por conta (ou consolidado) com conferência do extrato
drop function if exists public.fn_fluxo_categorias(date, date);
create or replace function public.fn_fluxo_categorias(p_ini date, p_fim date, p_conta uuid default null)
returns table(dia date, tipo text, grupo integer, grupo_nome text, categoria_id uuid, categoria text, valor numeric, previsto boolean, vencido boolean)
language plpgsql stable security definer set search_path = public as $$
declare v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('fluxo','financeiro','indicadores') then raise exception 'Sem permissão.'; end if;
  if p_fim < p_ini or p_fim - p_ini > 800 then raise exception 'Período inválido (máximo de 800 dias).'; end if;
  return query
  -- saldo das contas na véspera (só o que foi pago)
  select p_ini - 1, 'saldo_inicial'::text, null::int, null::text, null::uuid, null::text,
         coalesce(sum(public.fn_saldo_conta(c.id, p_ini - 1)), 0), false, false
    from public.contas_bancarias c where c.ativa and c.no_fluxo and (p_conta is null or c.id = p_conta)
  union all
  -- movimentos: pago → data da liquidação (= data do extrato quando conciliado); em aberto/vencido → vencimento
  select m.d, m.tipo, g.numero, g.nome, cf.id, coalesce(cf.codigo || ' ' || cf.nome, 'Sem categoria'), sum(m.valor),
         bool_and(m.aberto), bool_or(m.aberto and m.d < v_hoje)
  from (
    select coalesce(l.data_pagamento, l.vencimento) d, l.tipo, l.cat_id, l.valor_cat valor, l.data_pagamento is null aberto
    from public.vw_lancamento_categorias l
    left join public.categorias_financeiras cf0 on cf0.id = l.cat_id
    left join public.contas_bancarias cb on cb.id = l.conta_bancaria_id
    where l.excluido_em is null and coalesce(cf0.fora_fluxo, false) = false
      and (l.data_pagamento is not null and coalesce(cb.no_fluxo, true) or l.data_pagamento is null)
      and (p_conta is null or l.conta_bancaria_id = p_conta)
  ) m
  left join public.categorias_financeiras cf on cf.id = m.cat_id
  left join public.grupos_financeiros g on g.numero = cf.grupo
  where m.d between p_ini and p_fim
  group by m.d, m.tipo, m.aberto, g.numero, g.nome, cf.id, cf.codigo, cf.nome
  union all
  -- conferência por conta e dia: saldo no sistema (pago) e saldo do extrato, só nos dias cobertos por extrato
  select x.dia, 'conferencia'::text, null::int, c.nome, c.id, null::text, public.fn_saldo_conta(c.id, x.dia), false, false
    from public.contas_bancarias c cross join lateral (select gs::date dia, public.fn_saldo_extrato(c.id, gs::date) se from generate_series(p_ini, least(p_fim, v_hoje), interval '1 day') gs) x
   where c.ativa and c.no_fluxo and (p_conta is null or c.id = p_conta) and x.se is not null
  union all
  select x.dia, 'extrato'::text, null::int, c.nome, c.id, null::text, x.se, false, false
    from public.contas_bancarias c cross join lateral (select gs::date dia, public.fn_saldo_extrato(c.id, gs::date) se from generate_series(p_ini, least(p_fim, v_hoje), interval '1 day') gs) x
   where c.ativa and c.no_fluxo and (p_conta is null or c.id = p_conta) and x.se is not null;
end $$;
revoke execute on function public.fn_fluxo_categorias(date, date, uuid) from public, anon;
grant execute on function public.fn_fluxo_categorias(date, date, uuid) to authenticated;
