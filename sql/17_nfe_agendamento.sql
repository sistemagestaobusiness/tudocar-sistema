-- 17 · Agendamento da busca de NF-e de entrada (aplicar DEPOIS de publicar a Edge Function nfe-dfe)
-- Roda a cada hora (minuto 7). A Edge Function só consulta a SEFAZ se:
--   - a consulta automática estiver ligada (nfe_config.ativo, liga o gestor na tela), e
--   - já tiver passado a hora de espera (nfe_config.proxima_consulta) — regra do erro 656 da SEFAZ.
-- O token vem do Vault (nfe_cron_token, gerado no servidor no sql/16); ninguém digita nem vê.
create extension if not exists pg_net;
create extension if not exists pg_cron;

select cron.unschedule('nfe-dfe-consulta') where exists (select 1 from cron.job where jobname = 'nfe-dfe-consulta');
select cron.schedule('nfe-dfe-consulta', '7 * * * *', $$
  select net.http_post(
    url := 'https://otcntvowwvmpybumdxji.supabase.co/functions/v1/nfe-dfe',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-token', (select decrypted_secret from vault.decrypted_secrets where name = 'nfe_cron_token')),
    body := '{"acao":"consultar"}'::jsonb,
    timeout_milliseconds := 120000);
$$);
