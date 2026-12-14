-- 24 · Permissões da Edge Function nfe-dfe nas tabelas de NF-e e importação de XML à mão (14/12/2026)
-- A função usa a chave de serviço (service_role) para ler e gravar algumas tabelas direto (não só por funções).
-- Sem estas permissões a leitura de nfe_agente dava HTTP 403 e a tela mostrava "Falha ao ler o sistema".
-- Só o servidor tem a service_role: nada aqui abre acesso para quem usa a tela ou para o público.

grant select                 on public.nfe_agente    to service_role;  -- confere se o PC da loja está ligado
grant select, insert, update on public.nfe_fila      to service_role;  -- pedidos para o PC da loja levar à SEFAZ
grant usage on sequence public.nfe_fila_id_seq       to service_role;
grant select                 on public.nfe_recebidas to service_role;  -- manifestar / importar XML
grant insert                 on public.nfe_consultas to service_role;  -- histórico (pedido por chave, XML importado)

-- Importar XML (ação importar_xml da nfe-dfe): grava pela mesma fn_nfe_srv_documento das consultas à SEFAZ,
-- com nsu nulo e origem 'xml' no histórico (nfe_consultas). Não precisa de tabela nova.
