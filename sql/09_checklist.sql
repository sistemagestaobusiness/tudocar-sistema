-- TUDOCAR - 09 CHECKLIST DE INSPECAO NO ORCAMENTO / OS
-- Modelos (entrada do veiculo, revisao da oficina, estetica) aplicados na OS.
-- Cada item: OK / Atencao / Urgente / Nao se aplica + observacao + valor estimado.
-- Item com problema aprovado pelo cliente vira item da OS (servico ou peca) na hora.

create table if not exists public.checklist_modelos (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  tipo text not null default 'oficina' check (tipo in ('entrada','oficina','estetica')),
  ativo boolean not null default true,
  ordem int not null default 0
);

create table if not exists public.checklist_modelo_itens (
  id uuid primary key default gen_random_uuid(),
  modelo_id uuid not null references public.checklist_modelos(id) on delete cascade,
  grupo text not null default 'Geral',
  descricao text not null,
  ordem int not null default 0,
  servico_id uuid references public.servicos(id) on delete set null,   -- servico sugerido quando houver problema
  unique (modelo_id, grupo, descricao)
);

create table if not exists public.ordem_checklist (
  id uuid primary key default gen_random_uuid(),
  ordem_id uuid not null references public.ordens(id) on delete cascade,
  modelo text not null default 'Avulso',
  grupo text not null default 'Geral',
  descricao text not null,
  ordem int not null default 0,
  status text not null default 'pendente' check (status in ('pendente','ok','atencao','urgente','na')),
  observacao text,
  servico_id uuid references public.servicos(id) on delete set null,
  produto_id uuid references public.produtos(id) on delete set null,
  valor_estimado numeric(12,2) not null default 0 check (valor_estimado >= 0),
  decisao text check (decisao in ('aprovado','recusado')),
  decisao_em timestamptz,
  ordem_item_id uuid references public.ordem_itens(id) on delete set null,
  verificado_por text,
  verificado_em timestamptz,
  criado_em timestamptz not null default now()
);
create index if not exists ordem_checklist_ordem_idx on public.ordem_checklist(ordem_id, modelo, ordem);

-- ===== Regras =====
create or replace function public.trg_checklist_regras() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_ordem uuid := coalesce(new.ordem_id, old.ordem_id); o record;
begin
  select faturada, status into o from public.ordens where id = v_ordem;
  if coalesce(current_setting('tc.sistema', true),'') <> 'on' and (o.faturada or o.status = 'cancelada') then
    raise exception 'OS faturada ou cancelada: o checklist fica travado (reabra a OS para alterar).';
  end if;
  if tg_op = 'DELETE' then
    if old.decisao = 'aprovado' and coalesce(current_setting('tc.checklist', true),'') <> 'on' then
      raise exception 'Item aprovado pelo cliente: desfaça a aprovação antes de apagar.';
    end if;
    return old;
  end if;
  if coalesce(current_setting('tc.checklist', true),'') <> 'on' then
    if tg_op = 'INSERT' and (new.decisao is not null or new.ordem_item_id is not null) then
      raise exception 'Aprovação só pelo botão Aprovar/Recusar.'; end if;
    if tg_op = 'UPDATE' and (new.decisao is distinct from old.decisao or new.ordem_item_id is distinct from old.ordem_item_id) then
      raise exception 'Aprovação só pelo botão Aprovar/Recusar.'; end if;
    if tg_op = 'UPDATE' and old.decisao = 'aprovado'
       and (new.valor_estimado <> old.valor_estimado or new.servico_id is distinct from old.servico_id or new.produto_id is distinct from old.produto_id or new.descricao <> old.descricao) then
      raise exception 'Item já aprovado e lançado na OS: desfaça a aprovação para mudar valor ou item.'; end if;
  end if;
  if tg_op = 'INSERT' or new.status is distinct from old.status or new.observacao is distinct from old.observacao then
    if new.status <> 'pendente' then
      new.verificado_por := lower(coalesce(auth.jwt() ->> 'email', new.verificado_por));
      new.verificado_em := now();
    else
      new.verificado_por := null; new.verificado_em := null;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists checklist_regras on public.ordem_checklist;
create trigger checklist_regras before insert or update or delete on public.ordem_checklist
  for each row execute function public.trg_checklist_regras();

-- Aplica um modelo na OS (nao duplica itens ja presentes)
create or replace function public.fn_checklist_aplicar(p_ordem uuid, p_modelo uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_nome text; n int;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('ordens','agenda') then raise exception 'Sem permissão.'; end if;
  select nome into v_nome from public.checklist_modelos where id = p_modelo and ativo;
  if v_nome is null then raise exception 'Modelo não encontrado.'; end if;
  insert into public.ordem_checklist (ordem_id, modelo, grupo, descricao, ordem, servico_id, valor_estimado)
  select p_ordem, v_nome, i.grupo, i.descricao, i.ordem, i.servico_id, coalesce(s.preco, 0)
  from public.checklist_modelo_itens i left join public.servicos s on s.id = i.servico_id
  where i.modelo_id = p_modelo
    and not exists (select 1 from public.ordem_checklist c where c.ordem_id = p_ordem and c.modelo = v_nome and c.grupo = i.grupo and c.descricao = i.descricao);
  get diagnostics n = row_count;
  return n;
end $$;

-- Cliente decide: 'aprovado' lanca o item na OS; 'recusado' ou null tira da OS
create or replace function public.fn_checklist_decidir(p_item uuid, p_decisao text) returns void
language plpgsql security definer set search_path = public as $$
declare c record; v_item uuid; v_desc text;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('ordens','agenda') then raise exception 'Sem permissão.'; end if;
  if p_decisao is not null and p_decisao not in ('aprovado','recusado') then raise exception 'Decisão inválida.'; end if;
  select * into c from public.ordem_checklist where id = p_item for update;
  if c.id is null then raise exception 'Item não encontrado.'; end if;
  if c.decisao is not distinct from p_decisao then return; end if;
  perform set_config('tc.checklist','on', true);
  if p_decisao = 'aprovado' then
    if c.valor_estimado <= 0 then raise exception 'Informe o valor estimado antes de aprovar.'; end if;
    v_desc := coalesce((select descricao from public.produtos where id = c.produto_id),
                       (select descricao from public.servicos where id = c.servico_id),
                       c.descricao);
    insert into public.ordem_itens (ordem_id, tipo, descricao, quantidade, valor_unit, servico_id, produto_id)
    values (c.ordem_id, case when c.produto_id is not null then 'peca' else 'servico' end, v_desc, 1, c.valor_estimado, c.servico_id, c.produto_id)
    returning id into v_item;
    update public.ordem_checklist set decisao = 'aprovado', decisao_em = now(), ordem_item_id = v_item where id = c.id;
  else
    if c.ordem_item_id is not null then delete from public.ordem_itens where id = c.ordem_item_id; end if;
    update public.ordem_checklist set decisao = p_decisao, decisao_em = case when p_decisao is null then null else now() end, ordem_item_id = null where id = c.id;
  end if;
  perform set_config('tc.checklist','off', true);
end $$;

-- Se alguem apagar o item direto na OS, o checklist volta para "sem decisao"
create or replace function public.trg_item_checklist_sync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('tc.checklist', true),'') <> 'on' then
    perform set_config('tc.checklist','on', true);
    update public.ordem_checklist set decisao = null, decisao_em = null, ordem_item_id = null where ordem_item_id = old.id;
    perform set_config('tc.checklist','off', true);
  end if;
  return old;
end $$;
drop trigger if exists item_checklist_sync on public.ordem_itens;
create trigger item_checklist_sync before delete on public.ordem_itens
  for each row execute function public.trg_item_checklist_sync();

-- ===== Permissoes, auditoria e tempo real =====
do $$
declare t text; pol record;
begin
  foreach t in array array['checklist_modelos','checklist_modelo_itens','ordem_checklist'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I replica identity full', t);
    for pol in select policyname from pg_policies where schemaname='public' and tablename=t loop
      execute format('drop policy %I on public.%I', pol.policyname, t);
    end loop;
    execute format('create policy sessao_obrigatoria on public.%I as restrictive for all to authenticated using (public.fn_sessao_ok()) with check (public.fn_sessao_ok())', t);
    execute format('drop trigger if exists auditar on public.%I', t);
    execute format('create trigger auditar after insert or update or delete on public.%I for each row execute function public.fn_auditoria_registrar()', t);
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
grant select, insert, update, delete on public.checklist_modelos, public.checklist_modelo_itens, public.ordem_checklist to authenticated;
revoke all on public.checklist_modelos, public.checklist_modelo_itens, public.ordem_checklist from anon;
revoke execute on function public.fn_checklist_aplicar(uuid, uuid), public.fn_checklist_decidir(uuid, text) from public, anon;
grant execute on function public.fn_checklist_aplicar(uuid, uuid), public.fn_checklist_decidir(uuid, text) to authenticated;

create policy ler on public.checklist_modelos for select to authenticated using (public.fn_acessa_tela('ordens','agenda','servicos'));
create policy incluir on public.checklist_modelos for insert to authenticated with check (public.fn_acessa_tela('servicos'));
create policy alterar on public.checklist_modelos for update to authenticated using (public.fn_acessa_tela('servicos')) with check (public.fn_acessa_tela('servicos'));
create policy apagar on public.checklist_modelos for delete to authenticated using (public.fn_eh_gestor());
create policy ler on public.checklist_modelo_itens for select to authenticated using (public.fn_acessa_tela('ordens','agenda','servicos'));
create policy incluir on public.checklist_modelo_itens for insert to authenticated with check (public.fn_acessa_tela('servicos'));
create policy alterar on public.checklist_modelo_itens for update to authenticated using (public.fn_acessa_tela('servicos')) with check (public.fn_acessa_tela('servicos'));
create policy apagar on public.checklist_modelo_itens for delete to authenticated using (public.fn_acessa_tela('servicos'));
create policy ler on public.ordem_checklist for select to authenticated using (public.fn_acessa_tela('ordens','agenda','indicadores'));
create policy incluir on public.ordem_checklist for insert to authenticated with check (public.fn_acessa_tela('ordens','agenda'));
create policy alterar on public.ordem_checklist for update to authenticated using (public.fn_acessa_tela('ordens','agenda')) with check (public.fn_acessa_tela('ordens','agenda'));
create policy apagar on public.ordem_checklist for delete to authenticated using (public.fn_acessa_tela('ordens','agenda'));

-- ===== Modelos iniciais =====
insert into public.checklist_modelos (nome, tipo, ordem) values
  ('Entrada do veículo','entrada',1), ('Inspeção da oficina','oficina',2), ('Avaliação de estética','estetica',3)
on conflict (nome) do nothing;

insert into public.checklist_modelo_itens (modelo_id, grupo, descricao, ordem)
select m.id, v.g, v.d, v.o from public.checklist_modelos m join (values
  ('Entrada do veículo','Recebimento','Nível de combustível',1),
  ('Entrada do veículo','Recebimento','Luzes de alerta acesas no painel',2),
  ('Entrada do veículo','Recebimento','Documento do veículo',3),
  ('Entrada do veículo','Lataria e vidros','Riscos e amassados',4),
  ('Entrada do veículo','Lataria e vidros','Para-brisa e vidros (trincas)',5),
  ('Entrada do veículo','Lataria e vidros','Retrovisores',6),
  ('Entrada do veículo','Lataria e vidros','Faróis e lanternas (quebrados)',7),
  ('Entrada do veículo','Rodas','Rodas e calotas (riscos/amassados)',8),
  ('Entrada do veículo','Rodas','Estepe, macaco, chave de roda e triângulo',9),
  ('Entrada do veículo','Interior','Bancos e forros',10),
  ('Entrada do veículo','Interior','Som e multimídia',11),
  ('Entrada do veículo','Interior','Objetos de valor deixados no veículo',12),

  ('Inspeção da oficina','Motor','Nível e estado do óleo',1),
  ('Inspeção da oficina','Motor','Filtro de óleo',2),
  ('Inspeção da oficina','Motor','Filtro de ar',3),
  ('Inspeção da oficina','Motor','Filtro de combustível',4),
  ('Inspeção da oficina','Motor','Correia dentada e correia de acessórios',5),
  ('Inspeção da oficina','Motor','Velas e cabos de ignição',6),
  ('Inspeção da oficina','Motor','Vazamentos (óleo, água, combustível)',7),
  ('Inspeção da oficina','Arrefecimento','Nível do líquido de arrefecimento',8),
  ('Inspeção da oficina','Arrefecimento','Mangueiras e radiador',9),
  ('Inspeção da oficina','Freios','Pastilhas dianteiras',10),
  ('Inspeção da oficina','Freios','Discos de freio',11),
  ('Inspeção da oficina','Freios','Lonas / pastilhas traseiras',12),
  ('Inspeção da oficina','Freios','Fluido de freio',13),
  ('Inspeção da oficina','Suspensão e direção','Amortecedores',14),
  ('Inspeção da oficina','Suspensão e direção','Bandejas, buchas e coxins',15),
  ('Inspeção da oficina','Suspensão e direção','Terminais, pivôs e barra axial',16),
  ('Inspeção da oficina','Suspensão e direção','Alinhamento e balanceamento',17),
  ('Inspeção da oficina','Pneus','Desgaste dos pneus',18),
  ('Inspeção da oficina','Pneus','Calibragem e estepe',19),
  ('Inspeção da oficina','Elétrica','Bateria',20),
  ('Inspeção da oficina','Elétrica','Faróis, lanternas e setas',21),
  ('Inspeção da oficina','Elétrica','Palhetas do limpador',22),
  ('Inspeção da oficina','Ar-condicionado','Filtro de cabine',23),
  ('Inspeção da oficina','Ar-condicionado','Refrigeração / gás',24),
  ('Inspeção da oficina','Transmissão','Embreagem',25),
  ('Inspeção da oficina','Transmissão','Óleo do câmbio',26),
  ('Inspeção da oficina','Escapamento','Escapamento e catalisador',27),

  ('Avaliação de estética','Pintura','Riscos superficiais',1),
  ('Avaliação de estética','Pintura','Manchas, chuva ácida e seiva',2),
  ('Avaliação de estética','Pintura','Brilho / oxidação',3),
  ('Avaliação de estética','Faróis','Faróis amarelados ou opacos',4),
  ('Avaliação de estética','Vidros','Vidros (manchas e chuva ácida)',5),
  ('Avaliação de estética','Rodas','Rodas e pneus (sujeira impregnada)',6),
  ('Avaliação de estética','Interior','Bancos (manchas)',7),
  ('Avaliação de estética','Interior','Carpete e teto',8),
  ('Avaliação de estética','Interior','Odor',9),
  ('Avaliação de estética','Motor','Limpeza do cofre do motor',10)
) v(m, g, d, o) on v.m = m.nome
on conflict (modelo_id, grupo, descricao) do nothing;

select (select count(*) from public.checklist_modelos) modelos, (select count(*) from public.checklist_modelo_itens) itens,
  (select count(*) from pg_policies where schemaname='public' and tablename in ('checklist_modelos','checklist_modelo_itens','ordem_checklist')) politicas;
