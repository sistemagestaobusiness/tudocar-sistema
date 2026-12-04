import { clientes, produtos, servicos, fornecedores, funcionarios, estoque } from './cadastros.js';
import { ordens, agenda, pdv, caixa } from './operacao.js';
import { folha, comissoes } from './pessoas.js';
import { financeiro, fluxo, conciliacao, dre } from './financeiro.js';
import { painel, indicadores, marketing } from './gestao.js';
import { usuarios, seguranca, auditoria } from './sistema.js';
import { trib_apuracao, trib_notas, trib_obrigacoes } from './tributario.js';
import { notas_entrada } from './notas_entrada.js';

export const TELAS = {
  painel, ordens, agenda, pdv, caixa,
  clientes, produtos, servicos, fornecedores, estoque, funcionarios,
  folha, comissoes,
  financeiro, fluxo, conciliacao, dre, notas_entrada,
  indicadores, marketing,
  trib_apuracao, trib_notas, trib_obrigacoes,
  usuarios, seguranca, auditoria
};
