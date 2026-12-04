-- TUDOCAR - 02 FUNCOES E REGRAS AUTOMATICAS

-- ===== Perfis / permissoes =====
create or replace function public.is_ativo() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and ativo);
$$;

create or replace function public.is_gestor() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and ativo and papel in ('admin','gerente'));
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and ativo and papel = 'admin');
$$;

-- Primeiro usuario cadastrado vira admin ativo; os demais aguardam liberacao
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare primeiro boolean;
begin
  select not exists (select 1 from public.profiles) into primeiro;
  insert into public.profiles (id, nome, email, papel, ativo)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'nome', split_part(new.email,'@',1)),
          new.email,
          case when primeiro then 'admin' else 'atendente' end,
          primeiro);
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ===== Totais da ordem =====
create or replace function public.recalcular_ordem(p_ordem uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.ordens o set
    total_servicos = coalesce((select sum(total) from public.ordem_itens where ordem_id = p_ordem and tipo = 'servico'),0),
    total_pecas    = coalesce((select sum(total) from public.ordem_itens where ordem_id = p_ordem and tipo = 'peca'),0)
  where o.id = p_ordem;
end $$;

create or replace function public.trg_itens_bloqueio() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_faturada boolean;
begin
  select faturada into v_faturada from public.ordens where id = coalesce(new.ordem_id, old.ordem_id);
  if v_faturada then
    raise exception 'Esta ordem já foi concluída/faturada. Reabra a ordem para alterar os itens.';
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists itens_bloqueio on public.ordem_itens;
create trigger itens_bloqueio before insert or update or delete on public.ordem_itens
  for each row execute function public.trg_itens_bloqueio();

create or replace function public.trg_itens_totais() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.recalcular_ordem(coalesce(new.ordem_id, old.ordem_id));
  if tg_op = 'UPDATE' and new.ordem_id <> old.ordem_id then
    perform public.recalcular_ordem(old.ordem_id);
  end if;
  return null;
end $$;

drop trigger if exists itens_totais on public.ordem_itens;
create trigger itens_totais after insert or update or delete on public.ordem_itens
  for each row execute function public.trg_itens_totais();

-- ===== Estoque: cada movimento atualiza o saldo do produto =====
create or replace function public.trg_estoque_saldo() returns trigger
language plpgsql security definer set search_path = public as $$
declare delta numeric;
begin
  if tg_op in ('UPDATE','DELETE') then
    delta := case old.tipo when 'entrada' then old.quantidade when 'saida' then -old.quantidade else old.quantidade end;
    update public.produtos set estoque = estoque - delta where id = old.produto_id;
  end if;
  if tg_op in ('INSERT','UPDATE') then
    delta := case new.tipo when 'entrada' then new.quantidade when 'saida' then -new.quantidade else new.quantidade end;
    update public.produtos set estoque = estoque + delta,
      custo = case when new.tipo = 'entrada' and coalesce(new.custo_unit,0) > 0 then new.custo_unit else custo end
    where id = new.produto_id;
  end if;
  return null;
end $$;

drop trigger if exists estoque_saldo on public.estoque_movimentos;
create trigger estoque_saldo after insert or update or delete on public.estoque_movimentos
  for each row execute function public.trg_estoque_saldo();

-- ===== Faturamento da ordem =====
-- BEFORE: calcula total, marca faturada ao concluir, valida estorno ao reabrir/cancelar
create or replace function public.trg_ordem_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.total := greatest(new.total_servicos + new.total_pecas - coalesce(new.desconto,0), 0);

  if new.status in ('concluida','entregue') and not new.faturada then
    if not exists (select 1 from public.ordem_itens where ordem_id = new.id) then
      raise exception 'Inclua ao menos um item antes de concluir.';
    end if;
    new.faturada := true;
    new.data_conclusao := coalesce(new.data_conclusao, now());
  elsif tg_op = 'UPDATE' and old.faturada and new.status not in ('concluida','entregue') then
    if exists (select 1 from public.contas where ordem_id = new.id and tipo = 'receber' and pago) then
      raise exception 'Esta ordem já tem recebimento baixado. Estorne o recebimento no Financeiro antes de reabrir/cancelar.';
    end if;
    if exists (select 1 from public.comissoes where ordem_id = new.id and folha_id is not null) then
      raise exception 'As comissões desta ordem já entraram em uma folha fechada. Reabra a folha antes.';
    end if;
    new.faturada := false;
    new.data_conclusao := null;
  end if;
  return new;
end $$;

drop trigger if exists ordem_before on public.ordens;
create trigger ordem_before before insert or update on public.ordens
  for each row execute function public.trg_ordem_before();

-- AFTER: gera baixa de estoque, conta a receber e comissoes (ou desfaz)
create or replace function public.trg_ordem_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  it record;
  v_func uuid;
  v_pct numeric;
  v_rotulo text;
  v_pago boolean;
begin
  if new.faturada and (tg_op = 'INSERT' or not old.faturada) then
    v_rotulo := case new.tipo when 'balcao' then 'Venda #' when 'estetica' then 'Estética #' else 'OS #' end || new.numero;

    -- baixa de estoque das pecas
    insert into public.estoque_movimentos (produto_id, tipo, quantidade, custo_unit, ordem_id, observacao)
    select i.produto_id, 'saida', i.quantidade, p.custo, new.id, v_rotulo
    from public.ordem_itens i join public.produtos p on p.id = i.produto_id
    where i.ordem_id = new.id and i.tipo = 'peca' and i.produto_id is not null;

    -- conta a receber
    if new.total > 0 then
      v_pago := coalesce(new.forma_pagamento,'') in ('dinheiro','pix','debito','credito');
      insert into public.contas (tipo, descricao, categoria, cliente_id, ordem_id, valor, vencimento, pago, data_pagamento, forma_pagamento)
      values ('receber', v_rotulo, case new.tipo when 'balcao' then 'Venda de peças' when 'estetica' then 'Estética' else 'Oficina' end,
              new.cliente_id, new.id, new.total, current_date, v_pago, case when v_pago then current_date end, new.forma_pagamento);
    end if;

    -- comissoes
    for it in select * from public.ordem_itens where ordem_id = new.id loop
      v_func := coalesce(it.funcionario_id, new.responsavel_id);
      continue when v_func is null;
      select case when it.tipo = 'servico' then comissao_servico_pct else comissao_peca_pct end
        into v_pct from public.funcionarios_pagamento where funcionario_id = v_func;
      continue when coalesce(v_pct,0) <= 0;
      insert into public.comissoes (funcionario_id, ordem_id, ordem_item_id, tipo, base, percentual, valor, competencia)
      values (v_func, new.id, it.id, it.tipo, it.total, v_pct, round(it.total * v_pct / 100, 2),
              date_trunc('month', coalesce(new.data_conclusao, now()))::date);
    end loop;

  elsif tg_op = 'UPDATE' and old.faturada and not new.faturada then
    -- estorno: apagar a saida devolve o saldo ao estoque (trigger de saldo)
    delete from public.estoque_movimentos where ordem_id = new.id and tipo = 'saida';
    delete from public.contas where ordem_id = new.id and tipo = 'receber' and not pago;
    delete from public.comissoes where ordem_id = new.id and folha_id is null;
  end if;
  return null;
end $$;

drop trigger if exists ordem_after on public.ordens;
create trigger ordem_after after insert or update on public.ordens
  for each row execute function public.trg_ordem_after();

-- ===== Folha de pagamento =====
create or replace function public.calc_inss(p_valor numeric) returns numeric
language plpgsql stable set search_path = public as $$
declare f record; anterior numeric := 0; total numeric := 0;
begin
  for f in select * from public.faixas_impostos where imposto = 'inss' order by ordem loop
    exit when p_valor <= anterior;
    total := total + (least(p_valor, coalesce(f.ate, p_valor)) - anterior) * f.aliquota / 100;
    anterior := coalesce(f.ate, p_valor);
  end loop;
  return round(total, 2);
end $$;

create or replace function public.calc_irrf(p_base numeric) returns numeric
language plpgsql stable set search_path = public as $$
declare f record;
begin
  for f in select * from public.faixas_impostos where imposto = 'irrf' order by ordem loop
    if f.ate is null or p_base <= f.ate then
      return greatest(round(p_base * f.aliquota / 100 - f.deducao, 2), 0);
    end if;
  end loop;
  return 0;
end $$;

create or replace function public.gerar_folha(p_competencia date) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_comp date := date_trunc('month', p_competencia)::date; v_id uuid; v_status text; f record; v_com numeric; v_inss numeric;
begin
  if not public.is_gestor() then raise exception 'Sem permissão.'; end if;
  select id, status into v_id, v_status from public.folhas where competencia = v_comp;
  if v_id is null then
    insert into public.folhas (competencia) values (v_comp) returning id into v_id;
  elsif v_status = 'fechada' then
    raise exception 'A folha deste mês já está fechada.';
  end if;

  for f in select fu.id, coalesce(fp.salario_base,0) sal
           from public.funcionarios fu left join public.funcionarios_pagamento fp on fp.funcionario_id = fu.id
           where fu.ativo loop
    select coalesce(sum(valor),0) into v_com from public.comissoes
      where funcionario_id = f.id and competencia = v_comp and (folha_id is null or folha_id = v_id);
    v_inss := public.calc_inss(f.sal + v_com);
    insert into public.folha_itens (folha_id, funcionario_id, salario_base, comissoes, inss, irrf)
    values (v_id, f.id, f.sal, v_com, v_inss, public.calc_irrf(f.sal + v_com - v_inss))
    on conflict (folha_id, funcionario_id) do update set
      salario_base = excluded.salario_base,
      comissoes = excluded.comissoes,
      inss = public.calc_inss(excluded.salario_base + excluded.comissoes + folha_itens.horas_extras + folha_itens.outros_proventos),
      irrf = public.calc_irrf(excluded.salario_base + excluded.comissoes + folha_itens.horas_extras + folha_itens.outros_proventos
             - public.calc_inss(excluded.salario_base + excluded.comissoes + folha_itens.horas_extras + folha_itens.outros_proventos));
  end loop;
  return v_id;
end $$;

create or replace function public.fechar_folha(p_folha uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_comp date; v_status text;
begin
  if not public.is_gestor() then raise exception 'Sem permissão.'; end if;
  select competencia, status into v_comp, v_status from public.folhas where id = p_folha;
  if v_status is distinct from 'aberta' then raise exception 'Folha não está aberta.'; end if;

  update public.comissoes c set folha_id = p_folha
  where c.competencia = v_comp and c.folha_id is null
    and exists (select 1 from public.folha_itens fi where fi.folha_id = p_folha and fi.funcionario_id = c.funcionario_id);

  insert into public.contas (tipo, descricao, categoria, funcionario_id, folha_id, valor, vencimento)
  select 'pagar', 'Salário ' || to_char(v_comp,'MM/YYYY') || ' - ' || fu.nome, 'Folha de pagamento',
         fi.funcionario_id, p_folha, fi.liquido, (v_comp + interval '1 month' + interval '4 days')::date
  from public.folha_itens fi join public.funcionarios fu on fu.id = fi.funcionario_id
  where fi.folha_id = p_folha and fi.liquido > 0;

  update public.folhas set status = 'fechada', fechada_em = now() where id = p_folha;
end $$;

create or replace function public.reabrir_folha(p_folha uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_gestor() then raise exception 'Sem permissão.'; end if;
  if exists (select 1 from public.contas where folha_id = p_folha and pago) then
    raise exception 'Há salários desta folha já pagos. Estorne os pagamentos no Financeiro antes.';
  end if;
  delete from public.contas where folha_id = p_folha;
  update public.comissoes set folha_id = null where folha_id = p_folha;
  update public.folhas set status = 'aberta', fechada_em = null where id = p_folha;
end $$;

-- Bloqueia edicao de itens de folha fechada
create or replace function public.trg_folha_itens_bloqueio() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select status from public.folhas where id = coalesce(new.folha_id, old.folha_id)) = 'fechada' then
    raise exception 'Folha fechada. Reabra para alterar.';
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists folha_itens_bloqueio on public.folha_itens;
create trigger folha_itens_bloqueio before insert or update or delete on public.folha_itens
  for each row execute function public.trg_folha_itens_bloqueio();

-- ===== Indicadores =====
create or replace function public.painel_indicadores(p_ini date, p_fim date) returns json
language plpgsql stable security definer set search_path = public as $$
declare r json;
begin
  if not public.is_gestor() then raise exception 'Sem permissão.'; end if;
  select json_build_object(
    'faturamento', coalesce((select sum(total) from ordens where faturada and data_conclusao::date between p_ini and p_fim),0),
    'qtd_faturadas', (select count(*) from ordens where faturada and data_conclusao::date between p_ini and p_fim),
    'por_tipo', coalesce((select json_object_agg(tipo, v) from (select tipo, sum(total) v from ordens where faturada and data_conclusao::date between p_ini and p_fim group by tipo) x), '{}'::json),
    'servicos', coalesce((select sum(total_servicos) from ordens where faturada and data_conclusao::date between p_ini and p_fim),0),
    'pecas', coalesce((select sum(total_pecas) from ordens where faturada and data_conclusao::date between p_ini and p_fim),0),
    'custo_pecas', coalesce((select sum(quantidade * coalesce(custo_unit,0)) from estoque_movimentos where tipo = 'saida' and ordem_id is not null and created_at::date between p_ini and p_fim),0),
    'recebido', coalesce((select sum(valor) from contas where tipo='receber' and pago and data_pagamento between p_ini and p_fim),0),
    'pago', coalesce((select sum(valor) from contas where tipo='pagar' and pago and data_pagamento between p_ini and p_fim),0),
    'receber_aberto', coalesce((select sum(valor) from contas where tipo='receber' and not pago),0),
    'pagar_aberto', coalesce((select sum(valor) from contas where tipo='pagar' and not pago),0),
    'receber_vencido', coalesce((select sum(valor) from contas where tipo='receber' and not pago and vencimento < current_date),0),
    'pagar_vencido', coalesce((select sum(valor) from contas where tipo='pagar' and not pago and vencimento < current_date),0),
    'comissoes', coalesce((select sum(valor) from comissoes c join ordens o on o.id = c.ordem_id where o.data_conclusao::date between p_ini and p_fim),0),
    'ordens_abertas', coalesce((select json_object_agg(status, n) from (select status, count(*) n from ordens where status not in ('concluida','entregue','cancelada') group by status) x), '{}'::json),
    'estoque_baixo', (select count(*) from produtos where ativo and estoque <= estoque_minimo),
    'por_dia', coalesce((select json_agg(json_build_object('dia', d, 'valor', v) order by d) from (select data_conclusao::date d, sum(total) v from ordens where faturada and data_conclusao::date between p_ini and p_fim group by 1) x), '[]'::json),
    'top_servicos', coalesce((select json_agg(json_build_object('descricao', descricao, 'qtd', q, 'valor', v)) from (
        select i.descricao, sum(i.quantidade) q, sum(i.total) v from ordem_itens i join ordens o on o.id = i.ordem_id
        where o.faturada and i.tipo='servico' and o.data_conclusao::date between p_ini and p_fim
        group by i.descricao order by v desc limit 5) x), '[]'::json),
    'top_pecas', coalesce((select json_agg(json_build_object('descricao', descricao, 'qtd', q, 'valor', v)) from (
        select i.descricao, sum(i.quantidade) q, sum(i.total) v from ordem_itens i join ordens o on o.id = i.ordem_id
        where o.faturada and i.tipo='peca' and o.data_conclusao::date between p_ini and p_fim
        group by i.descricao order by v desc limit 5) x), '[]'::json),
    'por_funcionario', coalesce((select json_agg(json_build_object('nome', nome, 'valor', v, 'comissao', c) order by v desc) from (
        select f.nome, sum(i.total) v,
          coalesce((select sum(cm.valor) from comissoes cm join ordens o2 on o2.id = cm.ordem_id where cm.funcionario_id = f.id and o2.data_conclusao::date between p_ini and p_fim),0) c
        from ordem_itens i join ordens o on o.id = i.ordem_id
        join funcionarios f on f.id = coalesce(i.funcionario_id, o.responsavel_id)
        where o.faturada and o.data_conclusao::date between p_ini and p_fim
        group by f.id, f.nome) x), '[]'::json)
  ) into r;
  return r;
end $$;
