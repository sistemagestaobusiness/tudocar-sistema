-- 14 · Contas a pagar do histórico do Oficina Inteligente que estavam em aberto lá (04/12/2026)
-- Decisão do usuário: vencidas (ATR) ficam vencidas e a vencer (AND) ficam a vencer; o restante segue quitado.
-- Contas a receber: tudo quitado; só as OS em aberto continuam em aberto (tratado na importação de OS).
do $$ begin
  perform set_config('tc.estorno','on', true);
  update public.lancamentos l set data_pagamento = null, conta_bancaria_id = null,
    observacao = 'Histórico importado do Oficina Inteligente (situação lá: ' || (r.dados->>'status') || ') - em aberto, como estava no sistema antigo'
  from public.importacao_registros r
  where r.lancamento_id = l.id and r.sistema = 'oi' and r.tipo = 'pagar' and r.dados->>'status' in ('AND','ATR');
end $$;
