// Leitura de extrato bancário em PDF (14/12/2026 · pedido "ensinar o sistema a ler o extrato em PDF")
// Usa o pdf.js para tirar o texto com a posição de cada pedaço na página, remonta as linhas
// e reconhece o banco pelo cabeçalho. Hoje: Mercado Pago (layout próprio) e um leitor genérico
// (data + descrição + valor + saldo) para os outros bancos.
// Devolve { banco, linhas: [{ fitid, data, valor, descricao, documento, saldo }], saldos: [{ data, saldo }], conferencia }
// A conferência encadeia saldo anterior + valor = saldo de cada linha e compara com o resumo do cabeçalho,
// para não aceitar um extrato lido pela metade.

const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
const PDFJS_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';

const RE_DATA = /^(\d{2})[-/](\d{2})[-/](\d{4})$/;
const RE_VALOR = /^(?:R\$\s*)?(-?)\s*(?:R\$\s*)?(-?)([\d.]+,\d{2})\s*([CD])?$/i;
const iso = m => `${m[3]}-${m[2]}-${m[1]}`;
const valor = s => {
  const m = String(s).trim().match(RE_VALOR); if (!m) return null;
  const v = Number(m[3].replace(/\./g, '').replace(',', '.'));
  return (m[1] || m[2] || (m[4] || '').toUpperCase() === 'D') ? -v : v;
};
const centavos = v => Math.round(v * 100);

// texto de todas as páginas, em linhas ordenadas de cima para baixo, cada pedaço com sua posição x
async function textoPDF(buf) {
  const pdfjs = await import(PDFJS);
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
  const doc = await pdfjs.getDocument({ data: buf }).promise;
  const linhas = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    const grupos = [];
    tc.items.forEach(it => {
      if (!it.str || !it.str.trim()) return;
      const y = it.transform[5], x = it.transform[4];
      let g = grupos.find(g => Math.abs(g.y - y) <= 2);
      if (!g) grupos.push(g = { y, itens: [] });
      g.itens.push({ x, s: it.str.trim() });
    });
    grupos.sort((a, b) => b.y - a.y).forEach(g => linhas.push({ pag: p, y: g.y, itens: g.itens.sort((a, b) => a.x - b.x) }));
  }
  return linhas;
}

// ----- Mercado Pago -----
// Colunas: Data | Descrição | ID da operação | Valor | Saldo. A descrição pode ocupar 1 a 3 linhas,
// centralizadas na linha da data (parte acima, parte abaixo).
function lerMercadoPago(linhas) {
  const txt = linhas.map(l => l.itens.map(i => i.s).join(' '));
  const achar = re => { for (const t of txt) { const m = t.match(re); if (m) return m; } return null; };
  const ini = achar(/Saldo inicial:\s*R\$\s*(-?[\d.]+,\d{2})/), fim = achar(/Saldo final:\s*R\$\s*(-?[\d.]+,\d{2})/);
  const per = achar(/De\s+(\d{2})-(\d{2})-(\d{4})\s+a[l]?\s+(\d{2})-(\d{2})-(\d{4})/);
  const ent = achar(/Entradas:\s*R\$\s*(-?[\d.]+,\d{2})/), sai = achar(/Sa[ií]das:\s*R\$\s*(-?[\d.]+,\d{2})/);
  // linha de movimento: começa com data, tem o ID da operação (só números) e termina com valor e saldo
  const movs = [], soltas = [];
  linhas.forEach(l => {
    const it = l.itens, d = it[0] && it[0].s.match(RE_DATA);
    const vals = it.filter(i => valor(i.s) !== null && /R\$/.test(i.s));
    if (d && vals.length >= 2) {
      const id = it.find(i => /^\d{6,}$/.test(i.s));
      const desc = it.filter(i => i !== it[0] && i !== id && !vals.includes(i)).map(i => i.s).join(' ');
      movs.push({ pag: l.pag, y: l.y, data: iso(d), fitid: id ? 'mp:' + id.s + ':' + centavos(valor(vals[vals.length - 2].s)) : null, documento: id ? id.s : null,
        valor: valor(vals[vals.length - 2].s), saldo: valor(vals[vals.length - 1].s), partes: desc ? [{ y: l.y, s: desc }] : [] });
    } else if (it.length === 1 && it[0].x > 60 && it[0].x < 190 && !/^(Data|Descri|DETALHE DOS MOVIMENTOS|EXTRATO DE CONTA)/i.test(it[0].s)) {
      soltas.push({ pag: l.pag, y: l.y, s: it[0].s });
    }
  });
  // cada pedaço solto de descrição vai para a linha de movimento mais próxima na mesma página (até 15 pontos);
  // na quebra de página a descrição começa no pé de uma página e a linha do movimento está no topo da seguinte
  const PERTO = 15;
  soltas.forEach(s => {
    let melhor = null, dist = Infinity;
    movs.forEach(m => { if (m.pag !== s.pag) return; const d = Math.abs(m.y - s.y); if (d < dist) { dist = d; melhor = m; } });
    if (melhor && dist <= PERTO) return melhor.partes.push({ y: s.y, s: s.s });
    const daPag = movs.filter(m => m.pag === s.pag);
    if (daPag.length && s.y < Math.min(...daPag.map(m => m.y))) {          // sobrou no pé da página: começo do próximo movimento
      const prox = movs.find(m => m.pag > s.pag); if (prox) return prox.partes.push({ y: Infinity, ordem: s.y, s: s.s });
    }
    if (daPag.length && s.y > Math.max(...daPag.map(m => m.y))) {          // sobrou no topo da página: fim do movimento anterior
      const ant = [...movs].reverse().find(m => m.pag < s.pag); if (ant) return ant.partes.push({ y: -Infinity, ordem: s.y, s: s.s });
    }
    if (melhor) melhor.partes.push({ y: s.y, s: s.s });
  });
  movs.forEach(m => { m.descricao = m.partes.sort((a, b) => (b.y - a.y) || ((b.ordem || 0) - (a.ordem || 0))).map(p => p.s).join(' ').replace(/\s+/g, ' ').trim(); });
  return {
    banco: 'Mercado Pago', movs,
    saldoInicial: ini ? valor(ini[1]) : null, saldoFinal: fim ? valor(fim[1]) : null,
    totalEntradas: ent ? valor(ent[1]) : null, totalSaidas: sai ? valor(sai[1]) : null,
    periodo: per ? [`${per[3]}-${per[2]}-${per[1]}`, `${per[6]}-${per[5]}-${per[4]}`] : null
  };
}

// ----- genérico: linha com data no começo e valores no fim (valor e, se houver, saldo) -----
function lerGenerico(linhas) {
  const movs = [];
  linhas.forEach(l => {
    const it = l.itens, d = it[0] && it[0].s.match(RE_DATA); if (!d) return;
    const vals = it.filter(i => valor(i.s) !== null);
    if (!vals.length) return;
    const temSaldo = vals.length >= 2;
    const v = valor(vals[temSaldo ? vals.length - 2 : vals.length - 1].s);
    const desc = it.filter(i => i !== it[0] && !vals.includes(i)).map(i => i.s).join(' ').trim();
    if (!desc || /saldo (anterior|do dia|inicial|final)/i.test(desc)) return;
    const doc = (desc.match(/\b\d{5,}\b/) || [])[0] || null;
    movs.push({ data: iso(d), valor: v, saldo: temSaldo ? valor(vals[vals.length - 1].s) : null, descricao: desc, documento: doc, fitid: null });
  });
  return { banco: 'Genérico', movs, saldoInicial: null, saldoFinal: null, totalEntradas: null, totalSaidas: null, periodo: null };
}

export async function lerExtratoPDF(buf) {
  const linhas = await textoPDF(buf);
  if (!linhas.length) throw new Error('Este PDF não tem texto (parece imagem escaneada). Baixe o extrato em PDF direto do banco ou em OFX.');
  const topo = linhas.slice(0, 40).map(l => l.itens.map(i => i.s).join(' ')).join(' ');
  const r = /ID da opera[çc][ãa]o/i.test(linhas.slice(0, 80).map(l => l.itens.map(i => i.s).join(' ')).join(' ')) || /mercado ?pago/i.test(topo)
    ? lerMercadoPago(linhas) : lerGenerico(linhas);
  if (!r.movs.length) throw new Error('Não encontrei movimentos neste PDF. Se for de outro banco, mande um exemplo para ensinar o sistema a ler esse modelo.');

  // identificador único de cada linha (para importar o mesmo extrato de novo sem duplicar)
  const vistos = {};
  r.movs.forEach(m => {
    if (!m.fitid) { const base = `pdf:${m.data}:${centavos(m.valor)}:${m.saldo != null ? centavos(m.saldo) : ''}:${m.descricao.slice(0, 40)}`; vistos[base] = (vistos[base] || 0) + 1; m.fitid = vistos[base] > 1 ? base + ':' + vistos[base] : base; }
  });

  // conferência: saldo encadeado linha a linha e totais do cabeçalho
  const avisos = []; let quebras = 0;
  let ant = r.saldoInicial;
  r.movs.forEach((m, i) => {
    if (m.saldo == null) return;
    if (ant != null && centavos(ant + m.valor) !== centavos(m.saldo)) quebras++;
    ant = m.saldo;
  });
  if (quebras) avisos.push(`${quebras} linha(s) em que saldo anterior + valor não bate com o saldo do extrato`);
  const ent = r.movs.filter(m => m.valor > 0).reduce((a, m) => a + m.valor, 0), sai = r.movs.filter(m => m.valor < 0).reduce((a, m) => a + m.valor, 0);
  if (r.totalEntradas != null && centavos(ent) !== centavos(r.totalEntradas)) avisos.push(`entradas lidas ${ent.toFixed(2)} × cabeçalho ${r.totalEntradas.toFixed(2)}`);
  if (r.totalSaidas != null && centavos(sai) !== centavos(r.totalSaidas)) avisos.push(`saídas lidas ${sai.toFixed(2)} × cabeçalho ${r.totalSaidas.toFixed(2)}`);
  const ultimo = [...r.movs].reverse().find(m => m.saldo != null);
  if (r.saldoFinal != null && ultimo && centavos(ultimo.saldo) !== centavos(r.saldoFinal)) avisos.push(`saldo da última linha ${ultimo.saldo.toFixed(2)} × saldo final ${r.saldoFinal.toFixed(2)}`);

  // saldo de fechamento de cada dia (última linha do dia), para o fluxo conferir com o sistema
  const porDia = new Map(); r.movs.forEach(m => { if (m.saldo != null) porDia.set(m.data, m.saldo); });
  const saldos = [...porDia.entries()].map(([data, saldo]) => ({ data, saldo }));
  if (r.periodo && r.saldoFinal != null && !porDia.has(r.periodo[1])) saldos.push({ data: r.periodo[1], saldo: r.saldoFinal });

  return {
    banco: r.banco, periodo: r.periodo, saldoInicial: r.saldoInicial, saldoFinal: r.saldoFinal,
    linhas: r.movs.map(m => ({ fitid: m.fitid, data: m.data, valor: m.valor, descricao: m.descricao, documento: m.documento })),
    saldos, conferencia: { ok: !avisos.length, avisos, entradas: ent, saidas: sai, quantidade: r.movs.length }
  };
}
