-- 21 · Ciência da Operação (manifestar) só para o gestor; funções de trigger sem acesso de API.
-- Já aplicado em produção em 05/12/2026 (migração nfe_manifestar_so_gestor_21).

create or replace function public.fn_nfe_pode(p_acao text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.fn_sessao_ok() then return false; end if;
  if p_acao in ('certificado','ativar','manifestar') then return public.fn_eh_gestor(); end if;
  return public.fn_acessa_tela('notas_entrada');
end $$;

revoke execute on function public.trg_item_completar() from public, anon, authenticated;
revoke execute on function public.trg_lancamento_rateio_valor() from public, anon, authenticated;
