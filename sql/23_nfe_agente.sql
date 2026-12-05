-- 23 · NF-e de entrada: "ponte" no PC da loja (agente)
-- O servidor da SEFAZ pede o certificado do cliente por renegociação TLS, que o servidor da Edge Function não faz.
-- Por isso a conversa com a SEFAZ sai pelo PC da loja (Windows faz a renegociação).
-- Toda a regra (NSU, limite de 1 hora/erro 656, leitura e gravação das notas) continua na Edge Function nfe-dfe:
-- ela põe o pedido SOAP pronto em nfe_fila; o programa do PC pega, envia à SEFAZ com o certificado do Windows
-- e devolve a resposta aqui. O PC nunca decide o que enviar e nunca reenvia sozinho.
--
-- Chave do PC: o gestor gera na tela (aparece uma vez só); aqui fica só o hash (sha256).

create table if not exists public.nfe_agente (
  id int primary key default 1 check (id = 1),
  chave_criada_em timestamptz,
  chave_criada_por text,
  ultimo_contato timestamptz,      -- atualizado no máximo 1 vez por minuto (aparece ao vivo na tela)
  maquina text,
  versao text,
  certificado text                 -- titular/validade do certificado que o PC está usando (só texto)
);
insert into public.nfe_agente (id) values (1) on conflict do nothing;
alter table public.nfe_agente enable row level security;
drop policy if exists nfe_agente_ler on public.nfe_agente;
create policy nfe_agente_ler on public.nfe_agente for select to authenticated using (public.fn_nfe_pode('ler'));
revoke all on public.nfe_agente from anon;
revoke insert, update, delete on public.nfe_agente from authenticated;

-- hash da chave do PC em tabela separada, sem acesso pela tela (a chave em si não fica guardada)
create table if not exists public.nfe_agente_chave (
  id int primary key default 1 check (id = 1),
  chave_hash text not null
);
alter table public.nfe_agente_chave enable row level security;   -- sem política
revoke all on public.nfe_agente_chave from anon, authenticated;

create table if not exists public.nfe_fila (
  id bigserial primary key,
  criado_em timestamptz not null default now(),
  metodo text not null check (metodo in ('GET','POST')),
  url text not null check (url ~ '^https://[a-z0-9.]+\.nfe\.fazenda\.gov\.br/'),
  action text,
  corpo text,
  estado text not null default 'pendente' check (estado in ('pendente','enviando','respondido','expirado')),
  pego_em timestamptz,
  respondido_em timestamptz,
  resposta_status int,
  resposta text,
  erro text
);
create index if not exists nfe_fila_pendente on public.nfe_fila (criado_em) where estado = 'pendente';
alter table public.nfe_fila enable row level security;   -- sem política: só funções do servidor
revoke all on public.nfe_fila from anon, authenticated;

-- ao vivo + auditoria do registro do PC
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'nfe_agente') then
    alter publication supabase_realtime add table public.nfe_agente;
  end if;
end $$;
drop trigger if exists auditar on public.nfe_agente;
create trigger auditar after insert or update or delete on public.nfe_agente for each row execute function public.fn_auditoria_registrar();

-- ===== tela: gestor gera a chave do PC (mostrada uma vez) =====
create or replace function public.fn_nfe_agente_gerar_chave() returns text
language plpgsql volatile security definer set search_path = public as $$
declare v_chave text; v_user text;
begin
  if not public.fn_nfe_pode('certificado') then raise exception 'Só o gestor gera a chave do PC da loja.'; end if;
  v_user := lower(coalesce(auth.jwt() ->> 'email', auth.uid()::text));
  v_chave := 'TC1' || encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.nfe_agente_chave (id, chave_hash) values (1, encode(extensions.digest(v_chave, 'sha256'), 'hex'))
    on conflict (id) do update set chave_hash = excluded.chave_hash;
  update public.nfe_agente set chave_criada_em = now(), chave_criada_por = v_user, ultimo_contato = null, maquina = null, versao = null, certificado = null
  where id = 1;
  insert into public.nfe_consultas (origem, motivo, usuario) values ('certificado', 'Nova chave do PC da loja gerada (a anterior deixou de valer)', v_user);
  return v_chave;
end $$;
revoke execute on function public.fn_nfe_agente_gerar_chave() from public, anon;
grant execute on function public.fn_nfe_agente_gerar_chave() to authenticated;

-- ===== programa do PC (chamado com a chave pública do projeto + a chave do PC) =====
create or replace function public._fn_nfe_agente_ok(p_chave text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_chave is not null and length(p_chave) between 20 and 100 and exists (
    select 1 from public.nfe_agente_chave where id = 1 and chave_hash = encode(extensions.digest(p_chave, 'sha256'), 'hex'))
$$;
revoke execute on function public._fn_nfe_agente_ok(text) from public, anon, authenticated;

-- Pega UM pedido novo (menos de 30 s de idade) e marca como "enviando". Também registra o contato do PC.
create or replace function public.fn_nfe_agente_pegar(p_chave text, p_maquina text default null, p_versao text default null,
  p_certificado text default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare t public.nfe_fila;
begin
  if not public._fn_nfe_agente_ok(p_chave) then return jsonb_build_object('ok', false, 'motivo', 'Chave do PC inválida.'); end if;
  update public.nfe_agente set ultimo_contato = now(), maquina = left(p_maquina, 60), versao = left(p_versao, 20),
    certificado = left(p_certificado, 200)
  where id = 1 and (ultimo_contato is null or ultimo_contato < now() - interval '1 minute'
    or maquina is distinct from left(p_maquina, 60) or certificado is distinct from left(p_certificado, 200));
  -- pedido que ninguém pegou a tempo não sai mais (evita consulta atrasada/em dobro na SEFAZ)
  update public.nfe_fila set estado = 'expirado' where estado = 'pendente' and criado_em < now() - interval '30 seconds';
  delete from public.nfe_fila where criado_em < now() - interval '2 days';
  update public.nfe_fila set estado = 'enviando', pego_em = now()
  where id = (select id from public.nfe_fila where estado = 'pendente' order by id limit 1 for update skip locked)
  returning * into t;
  if t.id is null then return jsonb_build_object('ok', true, 'tarefa', null); end if;
  return jsonb_build_object('ok', true, 'tarefa', jsonb_build_object('id', t.id, 'metodo', t.metodo, 'url', t.url, 'action', t.action, 'corpo', t.corpo));
end $$;

create or replace function public.fn_nfe_agente_responder(p_chave text, p_id bigint, p_status int, p_resposta text, p_erro text default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public._fn_nfe_agente_ok(p_chave) then return jsonb_build_object('ok', false, 'motivo', 'Chave do PC inválida.'); end if;
  if length(coalesce(p_resposta, '')) > 8000000 then p_resposta := null; p_erro := 'Resposta grande demais'; end if;
  update public.nfe_fila set estado = 'respondido', respondido_em = now(), resposta_status = p_status,
    resposta = p_resposta, erro = left(p_erro, 500)
  where id = p_id and estado = 'enviando';
  return jsonb_build_object('ok', found);
end $$;
revoke execute on function public.fn_nfe_agente_pegar(text, text, text, text) from public;
revoke execute on function public.fn_nfe_agente_responder(text, bigint, int, text, text) from public;
grant execute on function public.fn_nfe_agente_pegar(text, text, text, text) to anon, authenticated;
grant execute on function public.fn_nfe_agente_responder(text, bigint, int, text, text) to anon, authenticated;
