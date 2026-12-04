-- 15 · OS incrementada: área por item (receita por área na DRE), custo e margem, código, executor;
--      importação das OS do Oficina Inteligente (04/12/2026)
-- Regras:
--  * OS importada (origem='importacao') é só informação: NÃO gera recebimentos, comissões nem estoque
--    (o dinheiro vem do contas a receber do OI, já importado e ligado à OS pelo número).
--  * OS importada não se edita no Tudocar: altera-se no OI e importa de novo (o importador atualiza).
--  * OS feita no Tudocar: ao concluir, os recebimentos são divididos pela categoria da área de cada item.

-- ===== Áreas de negócio (modelo Margix: cada área aponta para a categoria de receita) =====
create table if not exists public.areas_negocio (
  codigo text primary key,
  nome text not null,
  cat_servico text not null references public.categorias_financeiras(codigo) on update cascade,
  cat_peca text not null references public.categorias_financeiras(codigo) on update cascade,
  nomes_origem text[] not null default '{}',   -- como a área aparece no sistema antigo
  ordem int not null default 0,
  ativo boolean not null default true
);
insert into public.areas_negocio (codigo, nome, cat_servico, cat_peca, nomes_origem, ordem) values
  ('autocenter','Auto center (mecânica)','1.01','1.03', array['AUTO CENTER','AUTOCENTER','MECANICA','MECÂNICA'], 1),
  ('eletrica','Elétrica','1.01','1.03', array['ELETRICA','ELÉTRICA'], 2),
  ('som','Som e acessórios','1.07','1.03', array['SOM E ACESSORIOS','SOM E ACESSÓRIOS','SOM'], 3),
  ('pelicula','Película','1.06','1.06', array['PELICULA','PELÍCULA'], 4),
  ('funilaria','Funilaria e pintura','1.05','1.05', array['FUNILARIA E PINTIURA','FUNILARIA E PINTURA','FUNILARIA'], 5),
  ('lavagem','Lavagem','1.02','1.02', array['LAVAGEM'], 6),
  ('estetica','Estética automotiva','1.02','1.02', array['ESTÉTICA AUTOMOTIVA','ESTETICA AUTOMOTIVA','ESTÉTICA','ESTETICA'], 7)
on conflict (codigo) do update set nome = excluded.nome, cat_servico = excluded.cat_servico, cat_peca = excluded.cat_peca,
  nomes_origem = excluded.nomes_origem, ordem = excluded.ordem;

alter table public.areas_negocio enable row level security;
drop policy if exists ler on public.areas_negocio;
create policy ler on public.areas_negocio for select to authenticated using (public.fn_sessao_ok());
drop policy if exists editar on public.areas_negocio;
create policy editar on public.areas_negocio for all to authenticated using (public.fn_sessao_ok() and public.fn_eh_gestor())
  with check (public.fn_sessao_ok() and public.fn_eh_gestor());
grant select, insert, update, delete on public.areas_negocio to authenticated;
drop trigger if exists auditar on public.areas_negocio;
create trigger auditar after insert or update or delete on public.areas_negocio for each row execute function public.fn_auditoria_registrar();

-- ===== Colunas novas =====
alter table public.produtos add column if not exists area text references public.areas_negocio(codigo);
alter table public.produtos add column if not exists grupo text;
alter table public.servicos add column if not exists codigo text;
alter table public.servicos add column if not exists area text references public.areas_negocio(codigo);
alter table public.servicos add column if not exists grupo text;
create index if not exists produtos_codigo_idx on public.produtos(upper(trim(codigo)));
create index if not exists servicos_codigo_idx on public.servicos(upper(trim(codigo)));

alter table public.ordens add column if not exists origem text not null default 'tudocar';
alter table public.ordens drop constraint if exists ordens_origem_check;
alter table public.ordens add constraint ordens_origem_check check (origem in ('tudocar','importacao'));
alter table public.ordens add column if not exists externo text;
create unique index if not exists ordens_externo_uq on public.ordens(externo) where externo is not null;
alter table public.ordens add column if not exists placa text;              -- foto do veículo no momento (OS importada)
alter table public.ordens add column if not exists veiculo_desc text;
alter table public.ordens add column if not exists responsavel_nome text;
alter table public.ordens add column if not exists pesquisa text;           -- "Pesquisa" do OI (como conheceu)
alter table public.ordens add column if not exists custo_total numeric(12,2) not null default 0;

alter table public.ordem_itens add column if not exists area text references public.areas_negocio(codigo);
alter table public.ordem_itens add column if not exists codigo text;
alter table public.ordem_itens add column if not exists grupo text;
alter table public.ordem_itens add column if not exists custo_unit numeric(12,2) not null default 0;
alter table public.ordem_itens add column if not exists executor_nome text;

do $$
declare t text;
begin
  foreach t in array array['areas_negocio'] loop
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ===== Funções auxiliares =====
create or replace function public.fn_importando() returns boolean language sql stable as $$
  select coalesce(current_setting('tc.importacao', true), '') = 'on';
$$;

create or replace function public.fn_area_de(p_nome text) returns text language sql stable set search_path = public as $$
  select coalesce((select a.codigo from public.areas_negocio a where upper(trim(p_nome)) = any(a.nomes_origem) limit 1), 'autocenter');
$$;

create or replace function public.fn_area_categoria(p_area text, p_tipo text) returns text language sql stable set search_path = public as $$
  select coalesce((select case when p_tipo = 'servico' then a.cat_servico else a.cat_peca end from public.areas_negocio a where a.codigo = p_area),
                  case when p_tipo = 'servico' then '1.01' else '1.03' end);
$$;

-- partes da receita de uma OS por categoria (peso = soma dos itens daquela categoria)
create or replace function public.fn_ordem_partes(p_ordem uuid)
returns table(categoria_id uuid, nome text, peso numeric) language sql stable set search_path = public as $$
  with it as (
    select public.fn_area_categoria(coalesce(i.area, case when o.tipo = 'estetica' then 'estetica' else 'autocenter' end), i.tipo) cod, i.total
    from public.ordem_itens i join public.ordens o on o.id = i.ordem_id where i.ordem_id = p_ordem)
  select public.fn_categoria(it.cod), (select c.nome from public.categorias_financeiras c where c.codigo = it.cod), sum(it.total)
  from it group by it.cod having sum(it.total) > 0 order by sum(it.total) desc;
$$;

-- lança um valor de recebimento da OS dividido pelas categorias das áreas
create or replace function public.fn_ordem_lancar(p_o public.ordens, p_valor numeric, p_conta uuid, p_venc date, p_pago date,
  p_forma text, p_caixa uuid, p_parcela text, p_sufixo text default '')
returns void language plpgsql security definer set search_path = public as $$
declare r record; v_base numeric; v_n int; v_k int := 0; v_acum numeric := 0; v_parte numeric; v_rot text;
begin
  v_rot := case p_o.tipo when 'balcao' then 'Venda #' when 'estetica' then 'Estética #' else 'OS #' end || p_o.numero;
  select sum(peso), count(*) into v_base, v_n from public.fn_ordem_partes(p_o.id);
  if coalesce(v_n, 0) = 0 or coalesce(v_base, 0) <= 0 then
    insert into public.lancamentos (tipo, descricao, categoria_id, conta_bancaria_id, valor, vencimento, data_pagamento, forma_pagamento, cliente_id, ordem_id, caixa_id, origem, parcela)
    values ('entrada', v_rot || p_sufixo, public.fn_categoria('1.01'), p_conta, p_valor, p_venc, p_pago, p_forma, p_o.cliente_id, p_o.id, p_caixa, 'ordem', p_parcela);
    return;
  end if;
  for r in select * from public.fn_ordem_partes(p_o.id) loop
    v_k := v_k + 1;
    v_parte := case when v_k < v_n then round(p_valor * r.peso / v_base, 2) else p_valor - v_acum end;
    v_acum := v_acum + v_parte;
    continue when v_parte <= 0;
    insert into public.lancamentos (tipo, descricao, categoria_id, conta_bancaria_id, valor, vencimento, data_pagamento, forma_pagamento, cliente_id, ordem_id, caixa_id, origem, parcela)
    values ('entrada', left(v_rot || ' - ' || r.nome || p_sufixo, 300), r.categoria_id, p_conta, v_parte, p_venc, p_pago, p_forma, p_o.cliente_id, p_o.id, p_caixa, 'ordem', p_parcela);
  end loop;
end $$;
revoke execute on function public.fn_ordem_lancar(public.ordens, numeric, uuid, date, date, text, uuid, text, text) from public, anon, authenticated;

-- ===== Itens: completa área, custo e código pelo cadastro =====
create or replace function public.trg_item_completar() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_tipo_ordem text;
begin
  if new.produto_id is not null then
    select coalesce(new.area, p.area), coalesce(new.codigo, p.codigo), coalesce(new.grupo, p.grupo),
           case when tg_op = 'INSERT' and new.custo_unit = 0 then p.custo else new.custo_unit end
      into new.area, new.codigo, new.grupo, new.custo_unit from public.produtos p where p.id = new.produto_id;
  elsif new.servico_id is not null then
    select coalesce(new.area, s.area, case when s.setor = 'estetica' then 'estetica' end), coalesce(new.codigo, s.codigo), coalesce(new.grupo, s.grupo)
      into new.area, new.codigo, new.grupo from public.servicos s where s.id = new.servico_id;
  end if;
  if new.area is null then
    select tipo into v_tipo_ordem from public.ordens where id = new.ordem_id;
    new.area := case when v_tipo_ordem = 'estetica' then 'estetica' else 'autocenter' end;
  end if;
  return new;
end $$;
drop trigger if exists item_completar on public.ordem_itens;
create trigger item_completar before insert or update on public.ordem_itens for each row execute function public.trg_item_completar();

-- totais incluem o custo (margem da OS)
create or replace function public.recalcular_ordem(p_ordem uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.ordens o set
    total_servicos = coalesce((select sum(total) from public.ordem_itens where ordem_id = p_ordem and tipo = 'servico'),0),
    total_pecas    = coalesce((select sum(total) from public.ordem_itens where ordem_id = p_ordem and tipo = 'peca'),0),
    custo_total    = coalesce((select sum(round(quantidade * custo_unit, 2)) from public.ordem_itens where ordem_id = p_ordem),0)
  where o.id = p_ordem;
end $$;

-- ===== Travas: OS importada só muda pelo importador =====
create or replace function public.trg_itens_bloqueio() returns trigger
language plpgsql security definer set search_path = public as $$
declare o record;
begin
  if public.fn_importando() then return coalesce(new, old); end if;
  select faturada, origem into o from public.ordens where id = coalesce(new.ordem_id, old.ordem_id);
  if o.origem = 'importacao' then
    raise exception 'OS importada do Oficina Inteligente: altere lá e importe de novo.';
  end if;
  if o.faturada then
    raise exception 'Esta ordem já foi concluída/faturada. Reabra a ordem para alterar os itens.';
  end if;
  return coalesce(new, old);
end $$;

create or replace function public.trg_pagamentos_bloqueio() returns trigger
language plpgsql security definer set search_path = public as $$
declare o record;
begin
  if public.fn_importando() then return coalesce(new, old); end if;
  select faturada, origem into o from public.ordens where id = coalesce(new.ordem_id, old.ordem_id);
  if o.origem = 'importacao' then
    raise exception 'OS importada do Oficina Inteligente: os pagamentos vêm do contas a receber de lá.';
  end if;
  if o.faturada then
    raise exception 'Ordem já concluída: reabra a ordem para alterar os pagamentos.';
  end if;
  return coalesce(new, old);
end $$;

create or replace function public.trg_ordem_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_pago numeric;
begin
  new.total := greatest(new.total_servicos + new.total_pecas - coalesce(new.desconto,0), 0);

  if new.origem = 'importacao' or (tg_op = 'UPDATE' and old.origem = 'importacao') then
    if not public.fn_importando() then
      if tg_op = 'INSERT' or new.origem is distinct from old.origem or new.externo is distinct from old.externo
         or new.status is distinct from old.status or new.faturada is distinct from old.faturada
         or new.desconto is distinct from old.desconto or new.cliente_id is distinct from old.cliente_id
         or new.data_conclusao is distinct from old.data_conclusao then
        raise exception 'OS importada do Oficina Inteligente: altere lá e importe de novo.';
      end if;
    end if;
    return new;
  end if;

  if new.status in ('concluida','entregue') and not new.faturada then
    if not exists (select 1 from public.ordem_itens where ordem_id = new.id) then
      raise exception 'Inclua ao menos um item antes de concluir.';
    end if;
    select coalesce(sum(valor),0) into v_pago from public.ordem_pagamentos where ordem_id = new.id;
    if v_pago > new.total + 0.009 then
      raise exception 'Pagamentos (%) maiores que o total da ordem (%). Corrija os pagamentos (troco não entra).', v_pago, new.total;
    end if;
    new.faturada := true;
    new.data_conclusao := coalesce(new.data_conclusao, now());
  elsif tg_op = 'UPDATE' and old.faturada and new.status not in ('concluida','entregue') then
    if exists (select 1 from public.lancamentos where ordem_id = new.id and status <> 'PREVISTO' and excluido_em is null) then
      raise exception 'Esta ordem tem recebimentos baixados. Use "Cancelar/Reabrir com estorno" ou estorne no Financeiro antes.';
    end if;
    if exists (select 1 from public.comissoes where ordem_id = new.id and folha_id is not null) then
      raise exception 'As comissões desta ordem já entraram em uma folha fechada. Reabra a folha antes.';
    end if;
    new.faturada := false;
    new.data_conclusao := null;
  end if;
  return new;
end $$;

-- ===== Faturamento da OS do Tudocar: recebimentos por área =====
create or replace function public.trg_ordem_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  it record; p record; f record;
  v_func uuid; v_pct numeric; v_rotulo text;
  v_parc numeric; v_i int; v_venc date; v_pago_total numeric := 0; v_resto numeric;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date; v_conta uuid; v_realizado boolean;
begin
  if new.origem = 'importacao' then return null; end if;   -- histórico do OI: só informação

  if new.faturada and (tg_op = 'INSERT' or not old.faturada) then
    v_rotulo := case new.tipo when 'balcao' then 'Venda #' when 'estetica' then 'Estética #' else 'OS #' end || new.numero;

    -- baixa de estoque (custo do item, ou do cadastro)
    insert into public.estoque_movimentos (produto_id, tipo, quantidade, custo_unit, ordem_id, observacao)
    select i.produto_id, 'saida', i.quantidade, coalesce(nullif(i.custo_unit, 0), pr.custo), new.id, v_rotulo
    from public.ordem_itens i join public.produtos pr on pr.id = i.produto_id
    where i.ordem_id = new.id and i.tipo = 'peca' and i.produto_id is not null;

    -- recebimentos: cada pagamento vira lançamento(s), divididos pela categoria da área de cada item (DRE por área)
    for p in select * from public.ordem_pagamentos where ordem_id = new.id loop
      select * into f from public.formas_pagamento where codigo = p.forma;
      v_pago_total := v_pago_total + p.valor;
      v_conta := case when p.forma = 'dinheiro' and p.caixa_id is not null
                      then (select conta_bancaria_id from public.caixas where id = p.caixa_id) else f.conta_bancaria_id end;
      for v_i in 1..p.parcelas loop
        v_parc := case when v_i < p.parcelas then round(p.valor / p.parcelas, 2) else p.valor - round(p.valor / p.parcelas, 2) * (p.parcelas - 1) end;
        if f.a_prazo then
          v_venc := coalesce(p.vencimento, v_hoje + 30) + (v_i - 1) * 30; v_realizado := false;
        else
          v_venc := public.fn_dia_util(v_hoje + f.prazo_dias + (v_i - 1) * 30);
          v_realizado := f.prazo_dias = 0;
        end if;
        perform public.fn_ordem_lancar(new, v_parc, v_conta, v_venc, case when v_realizado then v_hoje end, p.forma, p.caixa_id,
                                       case when p.parcelas > 1 then v_i || '/' || p.parcelas end);
        if f.taxa_pct > 0 then
          insert into public.lancamentos (tipo, descricao, categoria_id, conta_bancaria_id, valor, vencimento, data_pagamento, forma_pagamento, ordem_id, origem, parcela)
          values ('saida', 'Taxa ' || f.nome || ' - ' || v_rotulo, public.fn_categoria('2.02'), v_conta, round(v_parc * f.taxa_pct / 100, 2), v_venc,
                  case when v_realizado then v_hoje end, p.forma, new.id, 'taxa', case when p.parcelas > 1 then v_i || '/' || p.parcelas end);
        end if;
      end loop;
    end loop;

    -- sem pagamento informado (ou parcial): saldo fica a receber
    v_resto := new.total - v_pago_total;
    if v_resto > 0.009 then
      perform public.fn_ordem_lancar(new, v_resto, null, v_hoje, null, 'prazo', null, null, ' (a receber)');
    end if;

    -- comissões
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
    insert into public.estoque_movimentos (produto_id, tipo, quantidade, custo_unit, ordem_id, observacao)
    select m.produto_id, 'entrada', sum(case when m.tipo='saida' then m.quantidade else -m.quantidade end), null, new.id,
           'Estorno ' || case new.tipo when 'balcao' then 'Venda #' when 'estetica' then 'Estética #' else 'OS #' end || new.numero
    from public.estoque_movimentos m
    where m.ordem_id = new.id and (m.tipo = 'saida' or (m.tipo = 'entrada' and m.observacao like 'Estorno %'))
    group by m.produto_id
    having sum(case when m.tipo='saida' then m.quantidade else -m.quantidade end) > 0;
    perform set_config('tc.sistema','on', true);
    delete from public.lancamentos where ordem_id = new.id and status = 'PREVISTO';
    perform set_config('tc.sistema','off', true);
    delete from public.comissoes where ordem_id = new.id and folha_id is null;
  end if;
  return null;
end $$;

-- ===== Importação das OS do Oficina Inteligente =====
create index if not exists imp_reg_receber_doc_idx on public.importacao_registros ((dados->>'documento')) where tipo = 'receber';

-- p_linhas: itens do relatório "Listagem de OS com produtos e serviços" já lidos pela tela
--  {os, data_os, cliente, pesquisa, responsavel, placa, veiculo, finalizada_em, status, data_faturamento,
--   codigo, descricao, grupo, area, valor_unit, qtd, total, custo_unit, executor}
create or replace function public.fn_importar_os(p_linhas jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r record; it jsonb; v_ordem uuid; v_cli uuid; v_vei uuid; v_resp uuid; v_func uuid; v_prod uuid; v_serv uuid;
  v_placa text; v_tipo_item text; v_area text; v_status text; v_tipo text; v_canal text; v_balcao boolean;
  v_novas int := 0; v_atual int := 0; v_iguais int := 0; v_itens int := 0; v_cli_novos int := 0; v_vei_novos int := 0; v_lig int := 0;
  v_ant jsonb; v_existe boolean;
begin
  if not public.fn_sessao_ok() or not (public.fn_acessa_tela('financeiro') or public.fn_acessa_tela('ordens')) then raise exception 'Sem permissão.'; end if;
  perform set_config('tc.importacao', 'on', true);

  for r in
    select e->>'os' os, jsonb_agg(e order by coalesce(e->>'codigo',''), e->>'descricao') itens, (array_agg(e))[1] cab
    from jsonb_array_elements(p_linhas) e where coalesce(e->>'os','') ~ '^\d+$' group by e->>'os'
  loop
    -- guarda a OS bruta; se nada mudou desde a última importação, pula
    select dados into v_ant from public.importacao_registros where sistema='oi' and tipo='os' and chave = r.os;
    v_existe := exists (select 1 from public.ordens where externo = 'oi:os:' || r.os);
    if v_existe and v_ant = jsonb_build_object('itens', r.itens) then v_iguais := v_iguais + 1; continue; end if;
    insert into public.importacao_registros (sistema, tipo, chave, dados, situacao) values ('oi','os', r.os, jsonb_build_object('itens', r.itens), 'importado')
    on conflict (sistema, tipo, chave) do update set dados = excluded.dados, atualizado_em = now(), situacao = 'importado';

    -- cliente / veículo
    v_balcao := upper(coalesce(r.cab->>'cliente','')) like 'BALC%';
    v_placa := upper(regexp_replace(coalesce(r.cab->>'placa',''), '[^A-Za-z0-9]', '', 'g'));
    if v_placa ~ '^AAA111' or length(v_placa) < 7 then v_placa := null; end if;
    v_canal := case upper(trim(coalesce(r.cab->>'pesquisa','')))
      when 'INSTAGRAM' then 'instagram' when 'FACEBOOK' then 'facebook' when 'GOOGLE' then 'google_perfil'
      when 'INDICAÇÃO' then 'indicacao' when 'INDICACAO' then 'indicacao' when 'FRENTE' then 'passante'
      when 'WHATTSAP' then 'whatsapp' when 'WHATSAPP' then 'whatsapp' when 'CLIENTE' then 'retorno' when '' then null else 'outros' end;
    v_cli := null; v_vei := null;
    if v_balcao then
      select id into v_cli from public.clientes where nome = 'BALCÃO (sem cadastro)' limit 1;
      if v_cli is null then
        insert into public.clientes (nome, observacoes) values ('BALCÃO (sem cadastro)', 'Vendas e serviços de balcão importados do Oficina Inteligente') returning id into v_cli;
        v_cli_novos := v_cli_novos + 1;
      end if;
    else
      if v_placa is not null then
        select v.id, v.cliente_id into v_vei, v_cli from public.veiculos v
        where upper(regexp_replace(v.placa, '[^A-Za-z0-9]', '', 'g')) = v_placa order by v.created_at limit 1;
      end if;
      if v_cli is null then
        select id into v_cli from public.clientes where upper(trim(nome)) = upper(trim(r.cab->>'cliente')) order by created_at limit 1;
      end if;
      if v_cli is null then
        insert into public.clientes (nome, origem_canal, observacoes)
        values (coalesce(nullif(trim(r.cab->>'cliente'),''), 'Cliente OS ' || r.os), v_canal, 'Importado do Oficina Inteligente')
        returning id into v_cli;
        v_cli_novos := v_cli_novos + 1;
      end if;
      if v_vei is null and v_placa is not null then
        insert into public.veiculos (cliente_id, placa, modelo) values (v_cli, v_placa, nullif(trim(r.cab->>'veiculo'),'')) returning id into v_vei;
        v_vei_novos := v_vei_novos + 1;
      end if;
    end if;

    select id into v_resp from public.funcionarios where upper(trim(nome)) = upper(trim(r.cab->>'responsavel')) limit 1;
    v_status := case upper(trim(coalesce(r.cab->>'status',''))) when 'FINALIZADA' then 'concluida' when 'ABERTA' then 'aberta'
                 when 'FECHADA' then 'concluida' else 'cancelada' end;
    select case when bool_and(public.fn_area_de(x->>'area') in ('lavagem','estetica')) then 'estetica' else 'oficina' end
      into v_tipo from jsonb_array_elements(r.itens) x;

    -- ordem (número igual ao do OI)
    select id into v_ordem from public.ordens where externo = 'oi:os:' || r.os;
    if v_ordem is null then
      insert into public.ordens (numero, tipo, status, origem, externo, cliente_id, veiculo_id, responsavel_id, responsavel_nome,
        data_abertura, data_conclusao, faturada, placa, veiculo_desc, pesquisa, origem_canal, observacoes)
      values (case when exists (select 1 from public.ordens where numero = r.os::bigint) then nextval(pg_get_serial_sequence('public.ordens','numero')) else r.os::bigint end,
        v_tipo, v_status, 'importacao', 'oi:os:' || r.os, v_cli, v_vei, v_resp, nullif(trim(r.cab->>'responsavel'),''),
        coalesce((r.cab->>'data_os')::date, current_date)::timestamp at time zone 'America/Sao_Paulo',
        case when v_status = 'concluida' then (coalesce(r.cab->>'data_faturamento', r.cab->>'finalizada_em'))::date::timestamp at time zone 'America/Sao_Paulo' end,
        v_status = 'concluida', v_placa, nullif(trim(r.cab->>'veiculo'),''), nullif(trim(r.cab->>'pesquisa'),''), v_canal,
        'Importada do Oficina Inteligente (OS ' || r.os || ')')
      returning id into v_ordem;
      v_novas := v_novas + 1;
    else
      update public.ordens set tipo = v_tipo, status = v_status, cliente_id = v_cli, veiculo_id = coalesce(v_vei, veiculo_id),
        responsavel_id = v_resp, responsavel_nome = nullif(trim(r.cab->>'responsavel'),''),
        data_conclusao = case when v_status = 'concluida' then (coalesce(r.cab->>'data_faturamento', r.cab->>'finalizada_em'))::date::timestamp at time zone 'America/Sao_Paulo' end,
        faturada = v_status = 'concluida', placa = v_placa, veiculo_desc = nullif(trim(r.cab->>'veiculo'),''),
        pesquisa = nullif(trim(r.cab->>'pesquisa'),''), origem_canal = v_canal
      where id = v_ordem;
      delete from public.ordem_itens where ordem_id = v_ordem;
      v_atual := v_atual + 1;
    end if;

    -- itens (+ catálogo de peças e serviços pelo código do OI; estoque não é movimentado)
    for it in select * from jsonb_array_elements(r.itens) loop
      v_area := public.fn_area_de(it->>'area');
      v_tipo_item := case when upper(coalesce(it->>'grupo','')) ~ '(M[ÃA]O DE OBRA|SERVI[ÇC]|LAVAGEM|CAMBAGEM|ALINHAMENTO|BALANCEAMENTO|FUNILARIA|PINTURA|RETIFICA)'
                          then 'servico' else 'peca' end;
      v_prod := null; v_serv := null;
      if nullif(trim(it->>'codigo'),'') is not null then
        if v_tipo_item = 'peca' then
          select id into v_prod from public.produtos where upper(trim(codigo)) = upper(trim(it->>'codigo')) limit 1;
          if v_prod is null then
            insert into public.produtos (codigo, descricao, categoria, custo, preco_venda, area, grupo)
            values (trim(it->>'codigo'), coalesce(nullif(trim(it->>'descricao'),''), trim(it->>'codigo')), nullif(trim(it->>'grupo'),''),
                    coalesce((it->>'custo_unit')::numeric, 0), coalesce((it->>'valor_unit')::numeric, 0), v_area, nullif(trim(it->>'grupo'),''))
            returning id into v_prod;
          end if;
        else
          select id into v_serv from public.servicos where upper(trim(codigo)) = upper(trim(it->>'codigo')) limit 1;
          if v_serv is null then
            insert into public.servicos (codigo, descricao, setor, preco, area, grupo)
            values (trim(it->>'codigo'), coalesce(nullif(trim(it->>'descricao'),''), trim(it->>'codigo')),
                    case when v_area in ('lavagem','estetica') then 'estetica' else 'oficina' end,
                    coalesce((it->>'valor_unit')::numeric, 0), v_area, nullif(trim(it->>'grupo'),''))
            returning id into v_serv;
          end if;
        end if;
      end if;
      select id into v_func from public.funcionarios where upper(trim(nome)) = upper(trim(it->>'executor')) limit 1;
      continue when coalesce((it->>'qtd')::numeric, 0) <= 0;
      insert into public.ordem_itens (ordem_id, tipo, produto_id, servico_id, funcionario_id, executor_nome, descricao, quantidade, valor_unit,
                                      area, codigo, grupo, custo_unit)
      values (v_ordem, v_tipo_item, v_prod, v_serv, v_func, nullif(trim(it->>'executor'),''),
              coalesce(nullif(trim(it->>'descricao'),''), 'Item'), (it->>'qtd')::numeric,
              case when (it->>'qtd')::numeric > 0 and (it->>'total') is not null then round((it->>'total')::numeric / (it->>'qtd')::numeric, 2)
                   else coalesce((it->>'valor_unit')::numeric, 0) end,
              v_area, nullif(trim(it->>'codigo'),''), nullif(trim(it->>'grupo'),''), coalesce((it->>'custo_unit')::numeric, 0));
      v_itens := v_itens + 1;
    end loop;

    -- liga os recebimentos já importados do contas a receber do OI (mesmo número de OS)
    update public.lancamentos l set ordem_id = v_ordem, cliente_id = coalesce(l.cliente_id, v_cli)
    from public.importacao_registros ir
    where ir.sistema = 'oi' and ir.tipo = 'receber' and ir.dados->>'documento' = r.os and ir.lancamento_id = l.id
      and l.ordem_id is distinct from v_ordem;
  end loop;

  select count(*) into v_lig from public.lancamentos l join public.ordens o on o.id = l.ordem_id where o.origem = 'importacao';
  perform set_config('tc.importacao', 'off', true);
  return jsonb_build_object('os_novas', v_novas, 'os_atualizadas', v_atual, 'os_sem_mudanca', v_iguais, 'itens', v_itens,
    'clientes_novos', v_cli_novos, 'veiculos_novos', v_vei_novos, 'recebimentos_ligados_total', v_lig);
end $$;
revoke execute on function public.fn_importar_os(jsonb) from public, anon;
grant execute on function public.fn_importar_os(jsonb) to authenticated;
