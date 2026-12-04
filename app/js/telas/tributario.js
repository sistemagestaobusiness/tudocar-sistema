// Grupo Tributário: telas reservadas, a construir.
const emConstrucao = (titulo, itens) => async (ctx) => {
  ctx.el.innerHTML = `<div class="card"><h2>${titulo} <span class="tag amarelo">em construção</span></h2>
    <p class="suave">Esta área do grupo Tributário está reservada e será construída em seguida. Previsto:</p>
    <ul>${itens.map(i => `<li>${i}</li>`).join('')}</ul></div>`;
};

export const trib_apuracao = emConstrucao('Apuração de impostos', [
  'Regime da empresa (Simples Nacional / Lucro Presumido) e anexos por atividade (serviço, peças)',
  'Cálculo do imposto do mês sobre o faturamento das ordens',
  'Comparativo imposto estimado × imposto pago (alimenta o DRE)']);
export const trib_notas = emConstrucao('Notas fiscais', [
  'NFS-e para serviços de oficina e estética', 'NF-e / NFC-e para venda de peças no balcão',
  'Vínculo da nota com a ordem de serviço e a venda do PDV']);
export const trib_obrigacoes = emConstrucao('Guias e obrigações', [
  'Calendário de vencimentos (DAS, INSS, FGTS, ISS)', 'Guias lançadas automaticamente no Financeiro',
  'Arquivos para o contador']);
