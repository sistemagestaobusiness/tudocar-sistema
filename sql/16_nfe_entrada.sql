-- 16 · Notas fiscais de entrada (NF-e de compra) pela Distribuição DF-e do Ambiente Nacional (04/12/2026)
-- O Tudocar NÃO emite nota: só consulta as NF-e recebidas pelo CNPJ da empresa, com o certificado A1.
-- O certificado (.pfx) e a senha ficam no Supabase Vault (criptografados). Nenhuma tela ou usuário lê de volta;
-- só a Edge Function nfe-dfe, com a chave de serviço, usa o certificado.
-- Limite da SEFAZ (erro 656 - consumo indevido): sem documento novo, no máximo 1 consulta por hora; o último NSU fica salvo.

-- ===================== tabelas =====================
create table if not exists public.nfe_config (
  id int primary key default 1 check (id = 1),
  cnpj text,                                   -- CNPJ da empresa (vem do certificado)
  uf text,                                     -- UF da empresa (cUFAutor), escolhida pelo gestor
  ambiente int not null default 1 check (ambiente in (1,2)),  -- 1 produção, 2 homologação
  ativo boolean not null default false,        -- consulta automática de hora em hora (liga depois da 1a consulta conferida)
  ult_nsu text not null default '000000000000000',
  max_nsu text,
  proxima_consulta timestamptz not null default now(),
  ultima_consulta timestamptz,
  ultimo_cstat text,
  ultimo_motivo text,
  consultando_desde timestamptz,               -- trava para não haver duas consultas ao mesmo tempo
  cert_titular text,
  cert_cnpj text,
  cert_validade timestamptz,
  cert_instalado_em timestamptz,
  cert_instalado_por text,
  atualizado_em timestamptz not null default now()
);
insert into public.nfe_config (id) values (1) on conflict do nothing;

create table if not exists public.nfe_recebidas (
  id uuid primary key default gen_random_uuid(),
  chave text not null unique check (length(chave) = 44),
  nsu text,
  cnpj_emitente text,
  emitente text,
  ie_emitente text,
  numero text,
  serie text,
  emissao timestamptz,
  valor numeric(14,2),
  natureza text,
  situacao text not null default 'autorizada' check (situacao in ('autorizada','denegada','cancelada')),
  completa boolean not null default false,     -- true = XML completo (procNFe); false = só o resumo (resNFe)
  dados jsonb not null default '{}'::jsonb,    -- itens, duplicatas, CFOPs, totais (lidos do XML)
  manifestacao text check (manifestacao in ('ciencia','erro')),
  manifestacao_em timestamptz,
  manifestacao_msg text,
  xml_pedido_em timestamptz,
  status text not null default 'nova' check (status in ('nova','conferida','lancada','ja_lancada','ignorada')),
  categoria_id uuid references public.categorias_financeiras(id),
  fornecedor_id uuid references public.fornecedores(id) on delete set null,
  conferida_por text,
  lancado_em timestamptz,
  lancado_por text,
  estoque_lancado boolean not null default false,
  observacao text,
  recebida_em timestamptz not null default now(),
  atualizada_em timestamptz not null default now()
);
create index if not exists nfe_rec_status_idx on public.nfe_recebidas(status, emissao desc);
create index if not exists nfe_rec_cnpj_idx on public.nfe_recebidas(cnpj_emitente);

-- XML bruto fora da tabela principal: não passa pelo "ao vivo" nem pela auditoria (é grande)
create table if not exists public.nfe_xml (
  chave text primary key,
  tipo text not null,                           -- procNFe ou resNFe
  xml text not null,
  gravado_em timestamptz not null default now()
);

create table if not exists public.nfe_eventos (
  id uuid primary key default gen_random_uuid(),
  chave text not null,
  nsu text,
  tp_evento text not null,
  n_seq int not null default 1,
  descricao text,
  data_evento timestamptz,
  cnpj_autor text,
  recebido_em timestamptz not null default now(),
  unique (chave, tp_evento, n_seq)
);
create index if not exists nfe_ev_chave_idx on public.nfe_eventos(chave);

create table if not exists public.nfe_consultas (
  id uuid primary key default gen_random_uuid(),
  em timestamptz not null default now(),
  origem text not null,                         -- automatica, manual, chave, manifestacao, certificado
  cstat text,
  motivo text,
  documentos int not null default 0,
  ult_nsu text,
  max_nsu text,
  usuario text
);
create index if not exists nfe_cons_em_idx on public.nfe_consultas(em desc);

-- Código do produto no fornecedor -> produto do Tudocar (para dar entrada no estoque sem perguntar de novo)
create table if not exists public.nfe_produto_vinculo (
  id uuid primary key default gen_random_uuid(),
  fornecedor_id uuid not null references public.fornecedores(id) on delete cascade,
  codigo_fornecedor text not null,
  produto_id uuid not null references public.produtos(id) on delete cascade,
  fator numeric(14,4) not null default 1 check (fator > 0),  -- quantas unidades do Tudocar vêm em 1 unidade da nota
  criado_em timestamptz not null default now(),
  unique (fornecedor_id, codigo_fornecedor)
);

-- ===================== lançamentos: nova origem 'nfe' =====================
-- Lê a regra atual na hora (outra frente pode ter acrescentado origens) e só acrescenta 'nfe'.
do $$
declare v_nome text; v_def text; v_vals text[];
begin
  select conname, pg_get_constraintdef(oid) into v_nome, v_def
  from pg_constraint where conrelid = 'public.lancamentos'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%origem%';
  if v_def is null or v_def like '%''nfe''%' then return; end if;
  select array_agg(m[1]) into v_vals from regexp_matches(v_def, '''([a-z_]+)''', 'g') m;
  v_vals := v_vals || array['nfe'];
  execute format('alter table public.lancamentos drop constraint %I', v_nome);
  execute format('alter table public.lancamentos add constraint %I check (origem = any (%L::text[]))', v_nome, v_vals);
end $$;

-- ===================== tela e permissões =====================
insert into public.telas (codigo, nome, grupo, ordem) values ('notas_entrada','Notas de entrada (NF-e)','Financeiro',54)
on conflict (codigo) do update set nome = excluded.nome, grupo = excluded.grupo, ordem = excluded.ordem;
insert into public.perfil_telas (perfil, tela) values ('FINANCEIRO','notas_entrada') on conflict do nothing;

create or replace function public._tc_regras(p_tab text, p_sel text, p_ins text, p_upd text, p_del text) returns void
language plpgsql as $$
declare pol record;
begin
  execute format('alter table public.%I enable row level security', p_tab);
  execute format('alter table public.%I replica identity full', p_tab);
  for pol in select policyname from pg_policies where schemaname = 'public' and tablename = p_tab loop
    execute format('drop policy %I on public.%I', pol.policyname, p_tab);
  end loop;
  execute format('create policy sessao_obrigatoria on public.%I as restrictive for all to authenticated using (public.fn_sessao_ok()) with check (public.fn_sessao_ok())', p_tab);
  if p_sel is not null then execute format('create policy ler on public.%I for select to authenticated using (%s)', p_tab, p_sel); end if;
  if p_ins is not null then execute format('create policy incluir on public.%I for insert to authenticated with check (%s)', p_tab, p_ins); end if;
  if p_upd is not null then execute format('create policy alterar on public.%I for update to authenticated using (%s) with check (%s)', p_tab, p_upd, p_upd); end if;
  if p_del is not null then execute format('create policy apagar on public.%I for delete to authenticated using (%s)', p_tab, p_del); end if;
end $$;
-- Tudo só leitura pela API; gravação só pelas funções abaixo e pela Edge Function (chave de serviço).
select public._tc_regras('nfe_config', 'public.fn_acessa_tela(''notas_entrada'')', null, null, null);
select public._tc_regras('nfe_recebidas', 'public.fn_acessa_tela(''notas_entrada'')', null, null, null);
select public._tc_regras('nfe_xml', 'public.fn_acessa_tela(''notas_entrada'')', null, null, null);
select public._tc_regras('nfe_eventos', 'public.fn_acessa_tela(''notas_entrada'')', null, null, null);
select public._tc_regras('nfe_consultas', 'public.fn_acessa_tela(''notas_entrada'')', null, null, null);
select public._tc_regras('nfe_produto_vinculo', 'public.fn_acessa_tela(''notas_entrada'',''estoque'',''produtos'')', null, null, 'public.fn_acessa_tela(''notas_entrada'')');
drop function public._tc_regras(text, text, text, text, text);
revoke all on public.nfe_xml from anon;

-- auditoria (nfe_xml e nfe_consultas ficam de fora: XML grande / registro técnico)
do $$
declare t text;
begin
  foreach t in array array['nfe_config','nfe_recebidas','nfe_eventos','nfe_produto_vinculo'] loop
    execute format('drop trigger if exists auditar on public.%I', t);
    execute format('create trigger auditar after insert or update or delete on public.%I for each row execute function public.fn_auditoria_registrar()', t);
  end loop;
end $$;

-- ao vivo (nfe_xml fora de propósito)
do $$
declare t text;
begin
  foreach t in array array['nfe_config','nfe_recebidas','nfe_eventos','nfe_consultas','nfe_produto_vinculo'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

create or replace function public.trg_nfe_atualizada() returns trigger language plpgsql set search_path = public as $$
begin new.atualizada_em := now(); return new; end $$;
drop trigger if exists nfe_atualizada on public.nfe_recebidas;
create trigger nfe_atualizada before update on public.nfe_recebidas for each row execute function public.trg_nfe_atualizada();

-- ===================== segredo do agendamento (gerado no servidor; ninguém digita) =====================
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'nfe_cron_token') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'nfe_cron_token', 'Token do agendamento da consulta de NF-e (pg_cron -> Edge Function nfe-dfe)');
  end if;
end $$;

-- ===================== funções usadas pela Edge Function (só chave de serviço) =====================
create or replace function public.fn_nfe_pode(p_acao text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.fn_sessao_ok() then return false; end if;
  if p_acao in ('certificado','ativar') then return public.fn_eh_gestor(); end if;
  return public.fn_acessa_tela('notas_entrada');
end $$;

create or replace function public.fn_nfe_srv_cron_ok(p_token text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(p_token,'') <> '' and exists (select 1 from vault.decrypted_secrets where name = 'nfe_cron_token' and decrypted_secret = p_token);
$$;

create or replace function public.fn_nfe_srv_certificado() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'pfx', (select decrypted_secret from vault.decrypted_secrets where name = 'nfe_cert_pfx'),
    'senha', (select decrypted_secret from vault.decrypted_secrets where name = 'nfe_cert_senha'),
    'config', (select to_jsonb(c) from public.nfe_config c where id = 1));
$$;

create or replace function public.fn_nfe_srv_certificado_gravar(p_pfx text, p_senha text, p_titular text, p_cnpj text,
  p_validade timestamptz, p_uf text, p_usuario text) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from vault.secrets where name = 'nfe_cert_pfx';
  if v_id is null then perform vault.create_secret(p_pfx, 'nfe_cert_pfx', 'Certificado A1 da empresa (.pfx em base64)');
  else perform vault.update_secret(v_id, p_pfx); end if;
  select id into v_id from vault.secrets where name = 'nfe_cert_senha';
  if v_id is null then perform vault.create_secret(p_senha, 'nfe_cert_senha', 'Senha do certificado A1');
  else perform vault.update_secret(v_id, p_senha); end if;
  update public.nfe_config set cert_titular = p_titular, cert_cnpj = p_cnpj, cert_validade = p_validade,
    cnpj = coalesce(cnpj, p_cnpj), uf = coalesce(p_uf, uf),
    cert_instalado_em = now(), cert_instalado_por = p_usuario, atualizado_em = now() where id = 1;
  -- se trocou de CNPJ, recomeça do NSU zero
  update public.nfe_config set cnpj = p_cnpj, ult_nsu = '000000000000000', max_nsu = null where id = 1 and cnpj is distinct from p_cnpj;
  insert into public.nfe_consultas (origem, motivo, usuario) values ('certificado', 'Certificado instalado: ' || coalesce(p_titular,'') , p_usuario);
end $$;

-- Reserva a vez de consultar a SEFAZ. Devolve {ok, motivo, config}. Aqui fica a trava do limite de consultas.
create or replace function public.fn_nfe_srv_reservar(p_origem text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.nfe_config;
begin
  select * into c from public.nfe_config where id = 1 for update;
  if c.cert_instalado_em is null and not exists (select 1 from vault.secrets where name = 'nfe_cert_pfx') then
    return jsonb_build_object('ok', false, 'motivo', 'Certificado ainda não instalado.');
  end if;
  if c.cnpj is null or c.uf is null then return jsonb_build_object('ok', false, 'motivo', 'Falta o CNPJ ou a UF da empresa na configuração.'); end if;
  if p_origem = 'automatica' and not c.ativo then return jsonb_build_object('ok', false, 'motivo', 'Consulta automática desligada.'); end if;
  if c.consultando_desde is not null and c.consultando_desde > now() - interval '5 minutes' then
    return jsonb_build_object('ok', false, 'motivo', 'Já existe uma consulta em andamento.');
  end if;
  if now() < c.proxima_consulta then
    return jsonb_build_object('ok', false, 'motivo', 'Limite da SEFAZ: próxima consulta liberada às ' ||
      to_char(c.proxima_consulta at time zone 'America/Sao_Paulo', 'HH24:MI') || '.', 'proxima', c.proxima_consulta);
  end if;
  update public.nfe_config set consultando_desde = now() where id = 1;
  return jsonb_build_object('ok', true, 'config', to_jsonb(c));
end $$;

-- Fecha a consulta: grava o último NSU e marca quando pode consultar de novo.
create or replace function public.fn_nfe_srv_finalizar(p_origem text, p_cstat text, p_motivo text, p_ult text, p_max text,
  p_docs int, p_espera_min int, p_usuario text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.nfe_config set
    ult_nsu = case when coalesce(p_ult,'') ~ '^\d{1,15}$' and p_ult::numeric > ult_nsu::numeric then lpad(p_ult, 15, '0') else ult_nsu end,
    max_nsu = coalesce(nullif(p_max,''), max_nsu),
    ultima_consulta = case when p_cstat is not null then now() else ultima_consulta end,
    ultimo_cstat = p_cstat, ultimo_motivo = p_motivo,
    proxima_consulta = greatest(proxima_consulta, now() + make_interval(mins => greatest(coalesce(p_espera_min,0),0))),
    consultando_desde = null, atualizado_em = now()
  where id = 1;
  insert into public.nfe_consultas (origem, cstat, motivo, documentos, ult_nsu, max_nsu, usuario)
  values (p_origem, p_cstat, p_motivo, coalesce(p_docs,0), p_ult, p_max, p_usuario);
end $$;

-- Grava um documento recebido (resNFe, procNFe, resEvento, procEventoNFe). p_d vem já lido pela Edge Function.
create or replace function public.fn_nfe_srv_documento(p_tipo text, p_nsu text, p_d jsonb, p_xml text) returns void
language plpgsql security definer set search_path = public as $$
declare v_chave text := p_d->>'chave'; v_sit text;
begin
  if coalesce(v_chave,'') !~ '^\w{44}$' then return; end if;
  if p_tipo in ('resNFe','procNFe') then
    v_sit := case p_d->>'situacao' when '2' then 'denegada' when '3' then 'cancelada' else 'autorizada' end;
    insert into public.nfe_recebidas as n (chave, nsu, cnpj_emitente, emitente, ie_emitente, numero, serie, emissao, valor, natureza, situacao, completa, dados)
    values (v_chave, p_nsu, p_d->>'cnpj_emitente', p_d->>'emitente', p_d->>'ie_emitente', p_d->>'numero', p_d->>'serie',
            (p_d->>'emissao')::timestamptz, (p_d->>'valor')::numeric, p_d->>'natureza', v_sit, p_tipo = 'procNFe',
            coalesce(p_d->'dados', '{}'::jsonb))
    on conflict (chave) do update set
      nsu = coalesce(excluded.nsu, n.nsu),
      cnpj_emitente = coalesce(excluded.cnpj_emitente, n.cnpj_emitente),
      emitente = coalesce(excluded.emitente, n.emitente),
      ie_emitente = coalesce(excluded.ie_emitente, n.ie_emitente),
      numero = coalesce(excluded.numero, n.numero), serie = coalesce(excluded.serie, n.serie),
      emissao = coalesce(excluded.emissao, n.emissao), valor = coalesce(excluded.valor, n.valor),
      natureza = coalesce(excluded.natureza, n.natureza),
      situacao = case when n.situacao = 'cancelada' then 'cancelada' else excluded.situacao end,
      completa = n.completa or excluded.completa,
      dados = case when excluded.completa then excluded.dados else n.dados end;
    if p_xml is not null and (p_tipo = 'procNFe' or not exists (select 1 from public.nfe_xml where chave = v_chave)) then
      insert into public.nfe_xml (chave, tipo, xml) values (v_chave, p_tipo, p_xml)
      on conflict (chave) do update set tipo = excluded.tipo, xml = excluded.xml, gravado_em = now();
    end if;
    -- cancelamento que chegou antes da nota
    if exists (select 1 from public.nfe_eventos where chave = v_chave and tp_evento in ('110111','110112')) then
      update public.nfe_recebidas set situacao = 'cancelada' where chave = v_chave;
    end if;
  else
    insert into public.nfe_eventos (chave, nsu, tp_evento, n_seq, descricao, data_evento, cnpj_autor)
    values (v_chave, p_nsu, p_d->>'tp_evento', coalesce((p_d->>'n_seq')::int, 1), p_d->>'descricao',
            (p_d->>'data_evento')::timestamptz, p_d->>'cnpj_autor')
    on conflict (chave, tp_evento, n_seq) do nothing;
    if p_d->>'tp_evento' in ('110111','110112') then
      update public.nfe_recebidas set situacao = 'cancelada' where chave = v_chave;
    elsif p_d->>'tp_evento' = '210210' then
      update public.nfe_recebidas set manifestacao = 'ciencia', manifestacao_em = coalesce(manifestacao_em, (p_d->>'data_evento')::timestamptz)
      where chave = v_chave and manifestacao is distinct from 'ciencia';
    end if;
  end if;
end $$;

create or replace function public.fn_nfe_srv_manifestada(p_chave text, p_ok boolean, p_msg text, p_usuario text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.nfe_recebidas set manifestacao = case when p_ok then 'ciencia' else 'erro' end,
    manifestacao_em = case when p_ok then now() else manifestacao_em end, manifestacao_msg = p_msg
  where chave = p_chave;
  insert into public.nfe_consultas (origem, motivo, usuario) values ('manifestacao', left(p_chave || ': ' || coalesce(p_msg,''), 500), p_usuario);
end $$;

-- Pedido do XML completo de uma nota (consulta por chave): no máximo 1 por nota a cada hora
create or replace function public.fn_nfe_srv_reservar_chave(p_chave text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n public.nfe_recebidas; c public.nfe_config;
begin
  select * into c from public.nfe_config where id = 1;
  select * into n from public.nfe_recebidas where chave = p_chave for update;
  if n.id is null then return jsonb_build_object('ok', false, 'motivo', 'Nota não encontrada.'); end if;
  if n.completa then return jsonb_build_object('ok', false, 'motivo', 'O XML completo desta nota já está no sistema.'); end if;
  if n.manifestacao is distinct from 'ciencia' then return jsonb_build_object('ok', false, 'motivo', 'Primeiro dê a Ciência da Operação.'); end if;
  if n.xml_pedido_em > now() - interval '1 hour' then
    return jsonb_build_object('ok', false, 'motivo', 'XML já pedido há menos de 1 hora. Ele também chega sozinho na próxima consulta.');
  end if;
  if (select count(*) from public.nfe_consultas where origem = 'chave' and em > now() - interval '1 hour') >= 20 then
    return jsonb_build_object('ok', false, 'motivo', 'Muitos pedidos de XML na última hora. Aguarde a próxima consulta automática.');
  end if;
  update public.nfe_recebidas set xml_pedido_em = now() where id = n.id;
  return jsonb_build_object('ok', true, 'config', to_jsonb(c));
end $$;

revoke execute on function public.fn_nfe_srv_cron_ok(text) from public, anon, authenticated;
revoke execute on function public.fn_nfe_srv_certificado() from public, anon, authenticated;
revoke execute on function public.fn_nfe_srv_certificado_gravar(text, text, text, text, timestamptz, text, text) from public, anon, authenticated;
revoke execute on function public.fn_nfe_srv_reservar(text) from public, anon, authenticated;
revoke execute on function public.fn_nfe_srv_finalizar(text, text, text, text, text, int, int, text) from public, anon, authenticated;
revoke execute on function public.fn_nfe_srv_documento(text, text, jsonb, text) from public, anon, authenticated;
revoke execute on function public.fn_nfe_srv_manifestada(text, boolean, text, text) from public, anon, authenticated;
revoke execute on function public.fn_nfe_srv_reservar_chave(text) from public, anon, authenticated;
grant execute on function public.fn_nfe_srv_cron_ok(text) to service_role;
grant execute on function public.fn_nfe_srv_certificado() to service_role;
grant execute on function public.fn_nfe_srv_certificado_gravar(text, text, text, text, timestamptz, text, text) to service_role;
grant execute on function public.fn_nfe_srv_reservar(text) to service_role;
grant execute on function public.fn_nfe_srv_finalizar(text, text, text, text, text, int, int, text) to service_role;
grant execute on function public.fn_nfe_srv_documento(text, text, jsonb, text) to service_role;
grant execute on function public.fn_nfe_srv_manifestada(text, boolean, text, text) to service_role;
grant execute on function public.fn_nfe_srv_reservar_chave(text) to service_role;

-- ===================== funções da tela (usuário logado) =====================
create or replace function public._fn_nfe_so_digitos(p text) returns text language sql immutable as $$ select upper(regexp_replace(coalesce(p,''), '[^0-9A-Za-z]', '', 'g')) $$;

-- Fornecedor pelo CNPJ; se não houver, pelo nome igual sem CNPJ (cadastros vindos do Oficina Inteligente) e grava o CNPJ; senão cria.
create or replace function public._fn_nfe_fornecedor(p_cnpj text, p_nome text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_cnpj text := public._fn_nfe_so_digitos(p_cnpj);
begin
  if v_cnpj <> '' then
    select id into v_id from public.fornecedores where public._fn_nfe_so_digitos(cnpj) = v_cnpj order by ativo desc, created_at limit 1;
    if v_id is not null then return v_id; end if;
  end if;
  select id into v_id from public.fornecedores
  where upper(trim(nome)) = upper(trim(p_nome)) and coalesce(cnpj,'') = '' order by ativo desc, created_at limit 1;
  if v_id is not null then
    update public.fornecedores set cnpj = nullif(v_cnpj,'') where id = v_id;
    return v_id;
  end if;
  insert into public.fornecedores (nome, cnpj) values (upper(trim(p_nome)), nullif(v_cnpj,'')) returning id into v_id;
  return v_id;
end $$;

-- Sugestão de categoria: 1) última nota deste CNPJ; 2) categoria mais usada com este fornecedor; 3) pelo CFOP
create or replace function public.fn_nfe_sugerir_categoria(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare n public.nfe_recebidas; v_cat uuid; v_cfops text[];
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('notas_entrada') then raise exception 'Sem permissão.'; end if;
  select * into n from public.nfe_recebidas where id = p_id;
  if n.categoria_id is not null then return jsonb_build_object('categoria_id', n.categoria_id, 'motivo', 'Escolhida antes nesta nota'); end if;
  select categoria_id into v_cat from public.nfe_recebidas
  where cnpj_emitente = n.cnpj_emitente and id <> n.id and categoria_id is not null and status in ('lancada','ja_lancada')
  order by lancado_em desc nulls last limit 1;
  if v_cat is not null then return jsonb_build_object('categoria_id', v_cat, 'motivo', 'Mesma categoria da última nota deste fornecedor'); end if;
  select l.categoria_id into v_cat from public.lancamentos l join public.fornecedores f on f.id = l.fornecedor_id
  where l.tipo = 'saida' and l.excluido_em is null and l.categoria_id is not null
    and (public._fn_nfe_so_digitos(f.cnpj) = public._fn_nfe_so_digitos(n.cnpj_emitente) or upper(trim(f.nome)) = upper(trim(n.emitente)))
  group by l.categoria_id order by count(*) desc limit 1;
  if v_cat is not null then return jsonb_build_object('categoria_id', v_cat, 'motivo', 'Categoria mais usada com este fornecedor'); end if;
  select array_agg(distinct right(x->>'cfop', 3)) into v_cfops from jsonb_array_elements(coalesce(n.dados->'itens','[]'::jsonb)) x;
  if v_cfops && array['933','949'] and not v_cfops && array['102','101','403','405','401'] then
    return jsonb_build_object('categoria_id', public.fn_categoria('3.03'), 'motivo', 'CFOP de serviço / outras saídas');
  elsif v_cfops && array['551','406'] then
    return jsonb_build_object('categoria_id', public.fn_categoria('9.01'), 'motivo', 'CFOP de compra de ativo imobilizado');
  elsif v_cfops && array['556','407'] then
    return jsonb_build_object('categoria_id', public.fn_categoria('6.04'), 'motivo', 'CFOP de uso e consumo');
  elsif v_cfops && array['102','101','403','405','401','104'] then
    return jsonb_build_object('categoria_id', public.fn_categoria('3.01'), 'motivo', 'CFOP de compra para revenda (peças)');
  end if;
  return jsonb_build_object('categoria_id', null, 'motivo', null);
end $$;

-- Possíveis duplicidades com o histórico do Oficina Inteligente (e com lançamentos manuais do mesmo fornecedor)
create or replace function public.fn_nfe_duplicidades(p_id uuid)
returns table (lancamento_id uuid, descricao text, fornecedor text, valor numeric, vencimento date, status text,
               documento text, origem text, motivo text, forte boolean)
language plpgsql stable security definer set search_path = public as $$
declare n public.nfe_recebidas; v_dups jsonb;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('notas_entrada') then raise exception 'Sem permissão.'; end if;
  select * into n from public.nfe_recebidas x where x.id = p_id;
  v_dups := coalesce(n.dados->'duplicatas', '[]'::jsonb);
  return query
  with alvo as (
    select (d->>'valor')::numeric as v, (d->>'vencimento')::date as dt from jsonb_array_elements(v_dups) d
    union all select n.valor, n.emissao::date where n.valor is not null
  ), cand as (
    select l.id as lid, l.descricao as ldesc, l.valor as lval, l.vencimento as lvenc, l.status as lst, l.documento as ldoc, l.origem as lorig,
      f.nome as fnome,
      (upper(trim(coalesce(f.nome,''))) = upper(trim(coalesce(n.emitente,'')))
        or (public._fn_nfe_so_digitos(f.cnpj) <> '' and public._fn_nfe_so_digitos(f.cnpj) = public._fn_nfe_so_digitos(n.cnpj_emitente))
        or (length(split_part(trim(coalesce(f.nome,'')), ' ', 1)) >= 4
            and upper(coalesce(n.emitente,'')) like '%' || upper(split_part(trim(f.nome), ' ', 1)) || '%')) as mesmo_forn,
      (coalesce(ltrim(n.numero,'0'),'') <> '' and coalesce(l.documento,'') ~ ('(^|[^0-9])0*' || ltrim(n.numero,'0') || '([^0-9]|$)')) as mesmo_doc,
      exists (select 1 from alvo a where abs(l.valor - a.v) <= 0.01 and abs(l.vencimento - a.dt) <= 5) as mesmo_valor_venc,
      exists (select 1 from alvo a where abs(l.valor - a.v) <= 0.01) as mesmo_valor
    from public.lancamentos l left join public.fornecedores f on f.id = l.fornecedor_id
    where l.tipo = 'saida' and l.excluido_em is null and l.origem <> 'nfe'
      and l.vencimento between coalesce(n.emissao::date, current_date) - 15 and coalesce(n.emissao::date, current_date) + 200
  )
  select c.lid, c.ldesc, c.fnome, c.lval, c.lvenc, c.lst, c.ldoc, c.lorig,
    concat_ws(', ', case when c.mesmo_forn then 'mesmo fornecedor' end, case when c.mesmo_valor_venc then 'mesmo valor e vencimento'
              when c.mesmo_valor then 'mesmo valor' end, case when c.mesmo_doc then 'mesmo número de nota' end),
    (c.mesmo_forn and (c.mesmo_valor_venc or c.mesmo_doc)) or (c.mesmo_doc and c.mesmo_valor)
  from cand c
  where (c.lorig = 'importacao' and (c.mesmo_valor_venc or (c.mesmo_forn and (c.mesmo_valor or c.mesmo_doc))))
     or (c.lorig <> 'importacao' and c.mesmo_forn and (c.mesmo_valor_venc or c.mesmo_doc))
  order by 10 desc, 5 limit 30;
end $$;

-- Notas ainda não lançadas que parecem já existir no contas a pagar (para o aviso na lista)
create or replace function public.fn_nfe_suspeitas() returns setof uuid
language plpgsql stable security definer set search_path = public as $$
declare r record;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('notas_entrada') then raise exception 'Sem permissão.'; end if;
  for r in select x.id from public.nfe_recebidas x where x.status in ('nova','conferida') and x.situacao = 'autorizada' loop
    if exists (select 1 from public.fn_nfe_duplicidades(r.id) d where d.forte) then return next r.id; end if;
  end loop;
end $$;

create or replace function public.fn_nfe_marcar(p_id uuid, p_status text, p_obs text default null) returns void
language plpgsql security definer set search_path = public as $$
declare n public.nfe_recebidas;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('notas_entrada') then raise exception 'Sem permissão.'; end if;
  if p_status not in ('nova','conferida','ignorada') then raise exception 'Situação inválida.'; end if;
  select * into n from public.nfe_recebidas where id = p_id for update;
  if n.id is null then raise exception 'Nota não encontrada.'; end if;
  if n.status in ('lancada','ja_lancada') then raise exception 'Nota já lançada: para mudar, exclua as parcelas no contas a pagar e fale com o gestor.'; end if;
  if p_status = 'ignorada' and length(trim(coalesce(p_obs,''))) < 5 then raise exception 'Escreva o motivo (mínimo 5 letras).'; end if;
  update public.nfe_recebidas set status = p_status,
    conferida_por = case when p_status = 'conferida' then lower(coalesce(auth.jwt()->>'email','')) else conferida_por end,
    observacao = case when p_obs is not null then concat_ws(E'\n', observacao, p_obs) else observacao end
  where id = p_id;
end $$;

-- Entrada dos itens no estoque. p_itens: [{n, entrar, produto_id, criar, codigo, descricao, unidade, fator}]
-- Só insere em estoque_movimentos (o saldo é atualizado pelos gatilhos que já existem no estoque).
create or replace function public._fn_nfe_estoque(n public.nfe_recebidas, p_fornecedor uuid, p_itens jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare it jsonb; x jsonb; v_prod uuid; v_fator numeric; v_qtd numeric; v_custo numeric; v_cnt int := 0;
begin
  for it in select * from jsonb_array_elements(coalesce(p_itens, '[]'::jsonb)) loop
    continue when not coalesce((it->>'entrar')::boolean, false);
    select e into x from jsonb_array_elements(coalesce(n.dados->'itens','[]'::jsonb)) e where (e->>'n') = (it->>'n');
    if x is null then raise exception 'Item % não existe na nota.', it->>'n'; end if;
    v_fator := coalesce(nullif((it->>'fator')::numeric, 0), 1);
    v_qtd := (x->>'quantidade')::numeric * v_fator;
    if coalesce(v_qtd,0) <= 0 then raise exception 'Item %: quantidade inválida.', it->>'n'; end if;
    v_custo := round(coalesce((x->>'custo_total')::numeric, (x->>'valor')::numeric) / v_qtd, 4);
    v_prod := nullif(it->>'produto_id','')::uuid;
    if v_prod is null then
      if not coalesce((it->>'criar')::boolean, false) then raise exception 'Escolha o produto do item % (%).', it->>'n', x->>'descricao'; end if;
      insert into public.produtos (codigo, descricao, unidade, custo)
      values (nullif(trim(coalesce(it->>'codigo', x->>'codigo')),''), upper(trim(coalesce(nullif(it->>'descricao',''), x->>'descricao'))),
              coalesce(nullif(it->>'unidade',''), x->>'unidade', 'UN'), v_custo)
      returning id into v_prod;
    end if;
    insert into public.nfe_produto_vinculo (fornecedor_id, codigo_fornecedor, produto_id, fator)
    values (p_fornecedor, x->>'codigo', v_prod, v_fator)
    on conflict (fornecedor_id, codigo_fornecedor) do update set produto_id = excluded.produto_id, fator = excluded.fator;
    insert into public.estoque_movimentos (produto_id, tipo, quantidade, custo_unit, fornecedor_id, observacao, created_by)
    values (v_prod, 'entrada', v_qtd, v_custo, p_fornecedor, left('NF-e ' || coalesce(n.numero,'') || ' ' || coalesce(n.emitente,'') || ' - item ' || (it->>'n'), 300), auth.uid());
    v_cnt := v_cnt + 1;
  end loop;
  return v_cnt;
end $$;

-- Lança a nota: fornecedor pelo CNPJ, parcelas do contas a pagar e, se pedido, estoque.
-- Cada parcela leva externo = 'nfe:<chave>:<001..>' (o índice único de externo impede lançar a mesma nota duas vezes).
-- p_parcelas: [{numero, vencimento, valor}]
create or replace function public.fn_nfe_lancar(p_id uuid, p_categoria uuid, p_parcelas jsonb, p_itens jsonb default '[]'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n public.nfe_recebidas; v_forn uuid; p jsonb; i int := 0; tot int; v_est int := 0; v_email text := lower(coalesce(auth.jwt()->>'email',''));
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('notas_entrada') then raise exception 'Sem permissão.'; end if;
  select * into n from public.nfe_recebidas where id = p_id for update;
  if n.id is null then raise exception 'Nota não encontrada.'; end if;
  if n.status in ('lancada','ja_lancada') then raise exception 'Esta nota já foi lançada.'; end if;
  if n.situacao <> 'autorizada' then raise exception 'Nota %: não pode ser lançada.', n.situacao; end if;
  if p_categoria is null then raise exception 'Escolha a categoria.'; end if;
  if exists (select 1 from public.lancamentos where externo like 'nfe:' || n.chave || ':%') then raise exception 'Já existem parcelas desta nota no contas a pagar.'; end if;
  tot := jsonb_array_length(coalesce(p_parcelas,'[]'::jsonb));
  if tot = 0 then raise exception 'Informe pelo menos uma parcela.'; end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_itens,'[]'::jsonb)) e where (e->>'entrar')::boolean) and not n.completa then
    raise exception 'Para dar entrada no estoque é preciso o XML completo da nota.';
  end if;
  v_forn := public._fn_nfe_fornecedor(n.cnpj_emitente, n.emitente);
  for p in select * from jsonb_array_elements(p_parcelas) loop
    i := i + 1;
    if coalesce((p->>'valor')::numeric, 0) <= 0 then raise exception 'Parcela %: valor inválido.', i; end if;
    if (p->>'vencimento') is null then raise exception 'Parcela %: informe o vencimento.', i; end if;
    insert into public.lancamentos (tipo, descricao, categoria_id, valor, vencimento, fornecedor_id, parcela, origem, documento, observacao, externo)
    values ('saida', left(coalesce(n.emitente,'') || ' - NF ' || coalesce(n.numero,''), 300), p_categoria, round((p->>'valor')::numeric, 2),
            (p->>'vencimento')::date, v_forn, case when tot > 1 then i || '/' || tot end, 'nfe',
            'NF ' || coalesce(n.numero,'') || coalesce(' dup ' || nullif(p->>'numero',''), ''),
            'Lançado pela NF-e de entrada ' || n.chave, 'nfe:' || n.chave || ':' || lpad(i::text, 3, '0'));
  end loop;
  v_est := public._fn_nfe_estoque(n, v_forn, p_itens);
  update public.nfe_recebidas set status = 'lancada', categoria_id = p_categoria, fornecedor_id = v_forn,
    lancado_em = now(), lancado_por = v_email, estoque_lancado = v_est > 0 where id = p_id;
  return jsonb_build_object('parcelas', tot, 'itens_estoque', v_est, 'fornecedor_id', v_forn);
end $$;

-- A nota já está no contas a pagar (ex.: veio do histórico do Oficina Inteligente): marca sem gerar parcelas.
create or replace function public.fn_nfe_ja_lancada(p_id uuid, p_categoria uuid, p_obs text) returns void
language plpgsql security definer set search_path = public as $$
declare n public.nfe_recebidas;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('notas_entrada') then raise exception 'Sem permissão.'; end if;
  select * into n from public.nfe_recebidas where id = p_id for update;
  if n.id is null then raise exception 'Nota não encontrada.'; end if;
  if n.status in ('lancada','ja_lancada') then raise exception 'Esta nota já foi lançada.'; end if;
  if length(trim(coalesce(p_obs,''))) < 5 then raise exception 'Escreva onde ela já está lançada (mínimo 5 letras).'; end if;
  update public.nfe_recebidas set status = 'ja_lancada', categoria_id = p_categoria,
    fornecedor_id = public._fn_nfe_fornecedor(n.cnpj_emitente, n.emitente),
    lancado_em = now(), lancado_por = lower(coalesce(auth.jwt()->>'email','')), observacao = concat_ws(E'\n', observacao, 'Já lançada: ' || p_obs)
  where id = p_id;
end $$;

-- Entrada no estoque depois (nota já lançada sem estoque)
create or replace function public.fn_nfe_entrada_estoque(p_id uuid, p_itens jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare n public.nfe_recebidas; v int; v_forn uuid;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('notas_entrada') then raise exception 'Sem permissão.'; end if;
  select * into n from public.nfe_recebidas where id = p_id for update;
  if n.id is null then raise exception 'Nota não encontrada.'; end if;
  if n.status not in ('lancada','ja_lancada') then raise exception 'Lance a nota antes.'; end if;
  if n.estoque_lancado then raise exception 'O estoque desta nota já foi lançado.'; end if;
  if not n.completa then raise exception 'É preciso o XML completo da nota.'; end if;
  v_forn := coalesce(n.fornecedor_id, public._fn_nfe_fornecedor(n.cnpj_emitente, n.emitente));
  v := public._fn_nfe_estoque(n, v_forn, p_itens);
  if v = 0 then raise exception 'Marque pelo menos um item.'; end if;
  update public.nfe_recebidas set estoque_lancado = true, fornecedor_id = v_forn where id = p_id;
  return v;
end $$;

-- UF da empresa (código IBGE, ex.: 35 = SP) e liga/desliga a consulta automática. Só o gestor.
create or replace function public.fn_nfe_configurar(p_uf text, p_ativo boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.fn_sessao_ok() or not public.fn_eh_gestor() then raise exception 'Só o gestor configura a consulta de notas.'; end if;
  if p_uf is not null and p_uf !~ '^\d{2}$' then raise exception 'UF inválida.'; end if;
  update public.nfe_config set uf = coalesce(p_uf, uf), ativo = coalesce(p_ativo, ativo), atualizado_em = now() where id = 1;
end $$;

revoke execute on function public._fn_nfe_fornecedor(text, text) from public, anon, authenticated;
revoke execute on function public._fn_nfe_estoque(public.nfe_recebidas, uuid, jsonb) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['fn_nfe_pode(text)','fn_nfe_sugerir_categoria(uuid)','fn_nfe_duplicidades(uuid)','fn_nfe_suspeitas()',
    'fn_nfe_marcar(uuid,text,text)','fn_nfe_lancar(uuid,uuid,jsonb,jsonb)','fn_nfe_ja_lancada(uuid,uuid,text)',
    'fn_nfe_entrada_estoque(uuid,jsonb)','fn_nfe_configurar(text,boolean)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Salva o NSU a cada página durante a consulta (se a função cair no meio, não perde o que já foi gravado)
create or replace function public.fn_nfe_srv_salvar_nsu(p_ult text, p_max text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.nfe_config set
    ult_nsu = case when coalesce(p_ult,'') ~ '^\d{1,15}$' and p_ult::numeric > ult_nsu::numeric then lpad(p_ult, 15, '0') else ult_nsu end,
    max_nsu = coalesce(nullif(p_max,''), max_nsu), consultando_desde = now(), atualizado_em = now()
  where id = 1;
end $$;
revoke execute on function public.fn_nfe_srv_salvar_nsu(text, text) from public, anon, authenticated;
grant execute on function public.fn_nfe_srv_salvar_nsu(text, text) to service_role;
