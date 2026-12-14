-- 29 · Títulos importados do Oficina Inteligente aparecem no fluxo de caixa (05/12/2026, pedido do usuário)
-- A conta "Histórico - Oficina Inteligente" continua inativa (não entra no saldo das contas nem no "saldo hoje"),
-- mas suas movimentações passam a aparecer no fluxo, para comparar valores mês a mês.
-- O saldo fica certo a partir do saldo inicial de 01/12/2026, informado conta a conta pela equipe
-- (saldo de abertura de 01/12 = fechamento de 30/11; fn_saldo_conta soma o que foi pago depois dessa data).
update public.contas_bancarias set no_fluxo = true where nome = 'Histórico - Oficina Inteligente';
update public.contas_bancarias c set data_saldo_inicial = date '2026-11-30'
 where c.ativa and c.saldo_inicial = 0
   and not exists (select 1 from public.lancamentos l where l.conta_bancaria_id = c.id and l.excluido_em is null);
-- desfazer: update public.contas_bancarias set no_fluxo = false where nome = 'Histórico - Oficina Inteligente';
