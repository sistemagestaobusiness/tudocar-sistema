import { clientes, produtos, servicos, fornecedores, funcionarios, estoque, inventario } from './cadastros.js';
import { ordens, agenda, pdv, caixa } from './operacao.js';
import { folha, comissoes } from './pessoas.js';
import { financeiro, receber, contas_bancarias, categorias, formas_pagamento, fluxo, conciliacao, dre } from './financeiro.js';
import { painel, indicadores, marketing, mkt_diario, mkt_campanhas, mkt_canais, mkt_integracoes } from './gestao.js';
import { usuarios, seguranca, auditoria } from './sistema.js';
import { trib_apuracao, trib_notas, trib_obrigacoes } from './tributario.js';
import { notas_entrada } from './notas_entrada.js';
import { ind_faturamento, ind_resultado, ind_caixa, ind_mais_vendidos, ind_equipe, ind_marketing, ind_taxas, ind_cmv } from './indicadores.js';

export const TELAS = {
  painel, ordens, agenda, pdv, caixa,
  clientes, produtos, servicos, fornecedores, estoque, inventario, funcionarios,
  folha, comissoes,
  financeiro, receber, contas_bancarias, categorias, formas_pagamento, fluxo, conciliacao, dre, notas_entrada,
  ind_faturamento, ind_resultado, ind_caixa, ind_mais_vendidos, ind_equipe, ind_marketing, ind_taxas, ind_cmv,
  indicadores, marketing, mkt_diario, mkt_campanhas, mkt_canais, mkt_integracoes,
  trib_apuracao, trib_notas, trib_obrigacoes,
  usuarios, seguranca, auditoria
};
