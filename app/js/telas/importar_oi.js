// Importação das OS do Oficina Inteligente (relatório "Listagem de OS com produtos e serviços", Excel)
import { rpc, h, esc, toast, erro, abrirModal, N } from '../core.js';

const XLSX_URL = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm';

const txt = v => (v === null || v === undefined) ? '' : String(v).trim();
const num = v => {
  if (typeof v === 'number') return v;
  const s = txt(v); if (!s) return null;
  const n = Number(s.replace(/\./g, '').replace(',', '.'));
  return isNaN(n) ? null : n;
};
const dataISO = v => {
  if (v instanceof Date && !isNaN(v)) return v.getFullYear() + '-' + String(v.getMonth() + 1).padStart(2, '0') + '-' + String(v.getDate()).padStart(2, '0');
  const m = txt(v).match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (!m) return null;
  const a = m[3].length === 2 ? '20' + m[3] : m[3];
  return a + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
};
const norm = s => txt(s).toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ');

// lê as linhas (matriz) do relatório e devolve os itens no formato de fn_importar_os
export function lerListagemOS(matriz) {
  const iCab = matriz.findIndex(l => norm(l[0]) === 'OS' && norm(l[1]).startsWith('DATA OS'));
  if (iCab < 0) throw new Error('Arquivo não reconhecido. Use o relatório "Listagem de Ordens de Serviço com produtos e serviços" do Oficina Inteligente, em Excel.');
  const cab = matriz[iCab].map(norm);
  const col = (...nomes) => { const i = cab.findIndex(c => nomes.some(n => c.startsWith(n))); if (i < 0) throw new Error('Coluna não encontrada: ' + nomes[0]); return i; };
  const c = {
    os: col('OS'), data_os: col('DATA OS'), cliente: col('CLIENTE'), pesquisa: col('PESQUISA'), responsavel: col('RESPONSAVEL'),
    placa: col('PLACA'), veiculo: col('VEICULO'), finalizada_em: col('FINALIZADA'), status: col('STATUS'), data_faturamento: col('DATA DO FATURAMENTO'),
    codigo: col('CODIGO'), descricao: col('DESCRICAO'), grupo: col('GRUPO'), area: col('AREA'), valor_unit: col('RS VENDA', 'R$ VENDA'),
    qtd: col('QTD'), total: col('R$ TOTAL'), custo_unit: col('RS CUSTO', 'R$ CUSTO'), executor: col('EXECUTOR')
  };
  const itens = [];
  for (const l of matriz.slice(iCab + 1)) {
    const os = txt(l[c.os]).replace(/\D/g, '');
    if (!os || !/^\d+$/.test(txt(l[c.os]))) continue;
    itens.push({
      os, data_os: dataISO(l[c.data_os]), cliente: txt(l[c.cliente]), pesquisa: txt(l[c.pesquisa]), responsavel: txt(l[c.responsavel]),
      placa: txt(l[c.placa]), veiculo: txt(l[c.veiculo]), finalizada_em: dataISO(l[c.finalizada_em]), status: txt(l[c.status]),
      data_faturamento: dataISO(l[c.data_faturamento]), codigo: txt(l[c.codigo]), descricao: txt(l[c.descricao]), grupo: txt(l[c.grupo]),
      area: txt(l[c.area]), valor_unit: num(l[c.valor_unit]), qtd: num(l[c.qtd]), total: num(l[c.total]), custo_unit: num(l[c.custo_unit]),
      executor: txt(l[c.executor])
    });
  }
  return itens;
}

async function lerArquivo(arquivo) {
  const XLSX = await import(XLSX_URL);
  const wb = XLSX.read(await arquivo.arrayBuffer(), { type: 'array', cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
}

// envia em lotes de OS inteiras (uma OS nunca fica dividida entre lotes)
export async function enviarOS(itens, aoProgresso = () => {}) {
  const porOS = new Map();
  itens.forEach(i => { if (!porOS.has(i.os)) porOS.set(i.os, []); porOS.get(i.os).push(i); });
  const grupos = [...porOS.values()];
  const tot = { os_novas: 0, os_atualizadas: 0, os_sem_mudanca: 0, itens: 0, clientes_novos: 0, veiculos_novos: 0, recebimentos_ligados_total: 0 };
  for (let i = 0; i < grupos.length; i += 80) {
    const r = await rpc('fn_importar_os', { p_linhas: grupos.slice(i, i + 80).flat() });
    Object.keys(tot).forEach(k => { if (k === 'recebimentos_ligados_total') tot[k] = r[k]; else tot[k] += r[k] || 0; });
    aoProgresso(Math.min(i + 80, grupos.length), grupos.length);
  }
  return tot;
}

export function abrirImportacaoOS() {
  const corpo = h(`<div>
    <p>No Oficina Inteligente: <b>Vendas → Relatórios → Listagem de OS com produtos e serviços</b>, formato <b>Excel</b>,
      pelo período desejado (por data da OS). Baixe em <b>Meus Processamentos</b> e escolha o arquivo aqui.</p>
    <p class="suave">Pode importar o mesmo período várias vezes: OS já importadas são atualizadas (itens, situação), nada é duplicado.
      OS abertas lá ficam abertas aqui. Os valores recebidos vêm do contas a receber do Oficina Inteligente e são ligados à OS pelo número.</p>
    <label>Arquivo (.xls, .xlsx ou .csv)<input type="file" accept=".xls,.xlsx,.csv" data-arq></label>
    <div data-prev style="margin-top:12px"></div></div>`);
  let itens = null;
  corpo.querySelector('[data-arq]').onchange = async ev => {
    const prev = corpo.querySelector('[data-prev]');
    itens = null; prev.innerHTML = '<span class="suave">Lendo arquivo…</span>';
    try {
      itens = lerListagemOS(await lerArquivo(ev.target.files[0]));
      const oss = new Set(itens.map(i => i.os));
      const abertas = new Set(itens.filter(i => norm(i.status) === 'ABERTA').map(i => i.os));
      const total = itens.reduce((s, i) => s + (i.total || 0), 0);
      const datas = itens.map(i => i.data_os).filter(Boolean).sort();
      prev.innerHTML = `<div class="kpis"><div class="kpi"><small>OS</small><b>${N(oss.size)}</b></div>
        <div class="kpi"><small>abertas</small><b>${N(abertas.size)}</b></div><div class="kpi"><small>itens</small><b>${N(itens.length)}</b></div>
        <div class="kpi"><small>valor dos itens</small><b>${total.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</b></div></div>
        <p class="suave">Período das OS: ${esc(datas[0] || '?')} a ${esc(datas[datas.length - 1] || '?')}</p>`;
    } catch (e) { prev.innerHTML = `<span class="neg">${esc(e.message)}</span>`; }
  };
  abrirModal({ titulo: 'Importar OS do Oficina Inteligente', corpo, largo: true, botoes: [{ texto: 'Fechar' }, { texto: 'Importar', classe: 'primario', acao: async c => {
    if (!itens || !itens.length) throw new Error('Escolha o arquivo do relatório.');
    const prev = c.querySelector('[data-prev]');
    const r = await enviarOS(itens, (f, t) => { prev.innerHTML = `<span class="suave">Importando… ${f} de ${t} OS</span>`; });
    toast(`Importação concluída: ${r.os_novas} OS novas, ${r.os_atualizadas} atualizadas, ${r.os_sem_mudanca} sem mudança.`, 'ok');
  } }] });
}
