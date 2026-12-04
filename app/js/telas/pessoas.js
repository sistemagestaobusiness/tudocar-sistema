import { sb, q, rpc, esc, h, R$, N, numero, dataBR, dataHoraBR, hojeISO, inicioMes, mesBR, toast, erro, lista, pode,
  abrirModal, formulario, lerFormulario, tabelaHTML, confirmar, imprimirModal } from '../core.js';

const compAtual = () => inicioMes(hojeISO());
const compInput = (v) => `<input type="month" data-comp value="${v.slice(0, 7)}">`;

// ===================== FOLHA =====================
export async function folha(ctx) {
  const el = ctx.el;
  let comp = compAtual();
  el.innerHTML = `<div class="barra"><label>Competência${compInput(comp)}</label><span data-st></span><span class="espaco"></span>
    <button class="btn" data-lanc>+ Lançamento (HE, prêmio, falta…)</button><button class="btn" data-adiant>+ Adiantamento</button>
    <button class="btn" data-empr>+ Empréstimo</button><span data-acoes></span></div>
    <div class="abas"><button class="aba ativa" data-aba="folha">Folha do mês</button><button class="aba" data-aba="lanc">Lançamentos do mês</button><button class="aba" data-aba="empr">Empréstimos</button></div>
    <div data-cont></div>`;
  let aba = 'folha', fol = null;
  const carregar = async () => {
    try {
      fol = (await q(sb.from('folhas').select('*').eq('competencia', comp)))[0] || null;
      el.querySelector('[data-st]').innerHTML = fol ? `<span class="tag ${fol.status === 'fechada' ? 'verde' : 'azul'}">${fol.status === 'fechada' ? 'Fechada em ' + dataHoraBR(fol.fechada_em) : 'Aberta'}</span>` : '<span class="tag cinza">Não calculada</span>';
      el.querySelector('[data-acoes]').innerHTML = !fol || fol.status === 'aberta'
        ? `<button class="btn" data-gerar>${fol ? 'Recalcular' : 'Calcular folha'}</button>${fol ? '<button class="btn verde" data-fechar>Fechar folha</button>' : ''}`
        : `<button class="btn" data-holerites>Imprimir holerites</button><button class="btn perigo" data-reabrir>Reabrir</button>`;
      ligarAcoes();
      if (aba === 'folha') await abaFolha(); else if (aba === 'lanc') await abaLanc(); else await abaEmpr();
    } catch (e) { erro(e); }
  };
  const ligarAcoes = () => {
    const g = el.querySelector('[data-gerar]'); if (g) g.onclick = async () => { try { await rpc('gerar_folha', { p_competencia: comp }); toast('Folha calculada.', 'ok'); } catch (e) { erro(e); } };
    const f = el.querySelector('[data-fechar]'); if (f) f.onclick = async () => {
      if (!(await confirmar(`Fechar a folha de ${mesBR(comp)}? Serão lançados no Financeiro os salários (5º dia útil), as comissões e a guia de INSS/IRRF. Depois de fechada não aceita lançamentos.`))) return;
      try { await rpc('fechar_folha', { p_folha: fol.id }); toast('Folha fechada e lançada no Financeiro.', 'ok'); } catch (e) { erro(e); } };
    const r = el.querySelector('[data-reabrir]'); if (r) r.onclick = async () => {
      if (!(await confirmar('Reabrir a folha? Os lançamentos previstos no Financeiro serão apagados (só é possível se nada foi pago ainda).'))) return;
      try { await rpc('reabrir_folha', { p_folha: fol.id }); toast('Folha reaberta.', 'ok'); } catch (e) { erro(e); } };
    const ho = el.querySelector('[data-holerites]'); if (ho) ho.onclick = () => holerites(fol, comp);
  };
  const abaFolha = async () => {
    const cont = el.querySelector('[data-cont]');
    if (!fol) { cont.innerHTML = '<div class="card vazio">A folha deste mês ainda não foi calculada. Clique em "Calcular folha".</div>'; return; }
    const itens = await q(sb.from('folha_itens').select('*, funcionarios(nome, cargo)').eq('folha_id', fol.id));
    itens.sort((a, b) => (a.funcionarios?.nome || '').localeCompare(b.funcionarios?.nome || ''));
    const soma = k => l => R$(l.reduce((s, x) => s + Number(x[k]), 0));
    cont.innerHTML = tabelaHTML(itens, [
      { t: 'Funcionário', v: i => `<b>${esc(i.funcionarios?.nome)}</b><br><small class="suave">${esc(i.funcionarios?.cargo || '')}</small>` },
      { t: 'Salário', v: i => R$(i.salario_base), num: true, total: soma('salario_base') }, { t: 'Comissões', v: i => R$(i.comissoes), num: true, total: soma('comissoes') },
      { t: 'HE / prêmios', v: i => R$(i.horas_extras), num: true, total: soma('horas_extras') }, { t: 'Outros prov.', v: i => R$(i.outros_proventos), num: true, total: soma('outros_proventos') },
      { t: 'INSS', v: i => R$(i.inss), num: true, total: soma('inss') }, { t: 'IRRF', v: i => R$(i.irrf), num: true, total: soma('irrf') },
      { t: 'Adiant.', v: i => R$(i.adiantamentos), num: true, total: soma('adiantamentos') }, { t: 'Outros desc.', v: i => R$(i.outros_descontos), num: true, total: soma('outros_descontos') },
      { t: 'Líquido', v: i => `<b>${R$(i.liquido)}</b>`, num: true, total: soma('liquido') }
    ], { rodape: true, clicavel: true, vazio: 'Nenhum funcionário ativo com salário.' })
      + '<p class="suave">INSS e IRRF calculados pelas tabelas oficiais vigentes (cálculo gerencial: confira com o contador). Clique numa linha para ver o holerite.</p>';
    cont.querySelectorAll('tbody tr').forEach(tr => tr.onclick = () => holerites(fol, comp, itens[tr.dataset.i].funcionario_id));
  };
  const abaLanc = async () => {
    const ls = await q(sb.from('folha_lancamentos').select('*, funcionarios(nome), eventos_folha(descricao, tipo)').eq('competencia', comp).order('criado_em'));
    const cont = el.querySelector('[data-cont]');
    const travada = fol?.status === 'fechada';
    cont.innerHTML = tabelaHTML(ls, [
      { t: 'Funcionário', v: l => esc(l.funcionarios?.nome) }, { t: 'Evento', v: l => esc(l.eventos_folha?.descricao || l.evento) },
      { t: 'Tipo', v: l => l.eventos_folha?.tipo === 'PROVENTO' ? '<span class="tag verde">provento</span>' : '<span class="tag vermelho">desconto</span>' },
      { t: 'Referência', v: l => esc(l.referencia || '') }, { t: 'Obs.', v: l => esc(l.observacao || '') }, { t: 'Origem', v: l => l.origem },
      { t: 'Valor', v: l => R$(l.valor), num: true },
      { t: '', v: l => !travada && l.origem === 'manual' ? `<button class="btn peq perigo" data-del="${l.id}">✕</button>` : '' }
    ], { vazio: 'Nenhum lançamento neste mês.' }) + (fol && !travada ? '<p class="suave">Depois de lançar, clique em "Recalcular" para atualizar a folha.</p>' : '');
    cont.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { try { await q(sb.from('folha_lancamentos').delete().eq('id', b.dataset.del)); } catch (e) { erro(e); } });
  };
  const abaEmpr = async () => {
    const es = await q(sb.from('emprestimos').select('*, funcionarios(nome)').order('criado_em', { ascending: false }));
    el.querySelector('[data-cont]').innerHTML = tabelaHTML(es, [
      { t: 'Funcionário', v: e => esc(e.funcionarios?.nome) }, { t: 'Valor', v: e => R$(e.valor_total), num: true }, { t: 'Parcelas', v: e => e.parcelas + 'x de ' + R$(e.valor_total / e.parcelas) },
      { t: 'Desconta a partir de', v: e => mesBR(e.competencia_inicio) }, { t: 'Obs.', v: e => esc(e.observacao || '') }, { t: 'Lançado por', v: e => esc(e.criado_por || '') + ' ' + dataBR(e.criado_em) }
    ], { vazio: 'Nenhum empréstimo.' });
  };
  const funcsOpc = async () => (await lista('funcionarios', { filtro: { ativo: true } })).map(f => ({ v: f.id, t: f.nome }));
  el.querySelector('[data-lanc]').onclick = async () => {
    const evs = (await lista('eventos_folha', { ordem: 'descricao', filtro: { ativo: true } })).filter(e => !e.automatico && e.codigo !== 'ADIANT' && e.codigo !== 'EMPREST');
    const campos = [{ nome: 'funcionario_id', rotulo: 'Funcionário', tipo: 'select', opcoes: await funcsOpc(), req: true },
      { nome: 'evento', rotulo: 'Evento', tipo: 'select', opcoes: evs.map(e => ({ v: e.codigo, t: e.descricao + (e.tipo === 'DESCONTO' ? ' (desconto)' : '') })), req: true },
      { nome: 'valor', rotulo: 'Valor (R$)', tipo: 'money', req: true }, { nome: 'referencia', rotulo: 'Referência (ex.: 10h, 2 dias)' },
      { nome: 'observacao', rotulo: 'Observação', inteiro: true }];
    abrirModal({ titulo: 'Lançamento na folha de ' + mesBR(comp), corpo: formulario(campos), botoes: [{ texto: 'Cancelar' }, { texto: 'Lançar', classe: 'primario', acao: async c => {
      await q(sb.from('folha_lancamentos').insert({ ...lerFormulario(c, campos), competencia: comp })); toast('Lançado.', 'ok');
    } }] });
  };
  el.querySelector('[data-adiant]').onclick = async () => {
    const campos = [{ nome: 'f', rotulo: 'Funcionário', tipo: 'select', opcoes: await funcsOpc(), req: true }, { nome: 'v', rotulo: 'Valor (R$)', tipo: 'money', req: true },
      { nome: 'd', rotulo: 'Data do pagamento', tipo: 'date', padrao: hojeISO(), req: true }];
    abrirModal({ titulo: 'Adiantamento salarial (' + mesBR(comp) + ')', corpo: formulario(campos), botoes: [{ texto: 'Cancelar' }, { texto: 'Lançar', classe: 'primario', acao: async c => {
      const d = lerFormulario(c, campos);
      await rpc('fn_adiantamento_lancar', { p_funcionario: d.f, p_competencia: comp, p_valor: d.v, p_pagamento: d.d });
      toast('Adiantamento lançado na folha e no Financeiro (a pagar).', 'ok');
    } }] });
  };
  el.querySelector('[data-empr]').onclick = async () => {
    const campos = [{ nome: 'funcionario_id', rotulo: 'Funcionário', tipo: 'select', opcoes: await funcsOpc(), req: true }, { nome: 'valor_total', rotulo: 'Valor total (R$)', tipo: 'money', req: true },
      { nome: 'parcelas', rotulo: 'Parcelas', tipo: 'number', padrao: 1, req: true }, { nome: 'competencia_inicio', rotulo: 'Primeiro desconto (mês)', tipo: 'date', padrao: comp, req: true },
      { nome: 'observacao', rotulo: 'Observação', inteiro: true }];
    abrirModal({ titulo: 'Empréstimo ao funcionário', corpo: formulario(campos), botoes: [{ texto: 'Cancelar' }, { texto: 'Lançar', classe: 'primario', acao: async c => {
      const d = lerFormulario(c, campos); d.competencia_inicio = inicioMes(d.competencia_inicio);
      await q(sb.from('emprestimos').insert(d)); toast('Empréstimo lançado: parcelas na folha e saída no Financeiro.', 'ok');
    } }] });
  };
  el.querySelector('[data-comp]').onchange = e => { comp = e.target.value + '-01'; carregar(); };
  el.querySelectorAll('[data-aba]').forEach(b => b.onclick = () => { aba = b.dataset.aba; el.querySelectorAll('[data-aba]').forEach(x => x.classList.toggle('ativa', x === b)); carregar(); });
  ctx.vivo(['folhas', 'folha_itens', 'folha_lancamentos', 'emprestimos', 'funcionarios'], carregar);
  await carregar();
}

async function holerites(fol, comp, soFuncionario = null) {
  let qb = sb.from('folha_itens').select('*, funcionarios(nome, cargo, admissao)').eq('folha_id', fol.id);
  if (soFuncionario) qb = qb.eq('funcionario_id', soFuncionario);
  const [itens, lancs] = await Promise.all([q(qb), q(sb.from('folha_lancamentos').select('*, eventos_folha(descricao, tipo)').eq('competencia', comp))]);
  const html = itens.map(i => {
    const meus = lancs.filter(l => l.funcionario_id === i.funcionario_id);
    const prov = [['Salário base', i.salario_base], ['Comissões', i.comissoes], ...meus.filter(l => l.eventos_folha?.tipo === 'PROVENTO').map(l => [l.eventos_folha.descricao + (l.referencia ? ' (' + l.referencia + ')' : ''), l.valor])].filter(x => Number(x[1]) > 0);
    const desc = [['INSS', i.inss], ['IRRF', i.irrf], ...meus.filter(l => l.eventos_folha?.tipo === 'DESCONTO').map(l => [l.eventos_folha.descricao + (l.referencia ? ' (' + l.referencia + ')' : ''), l.valor])].filter(x => Number(x[1]) > 0);
    const tp = prov.reduce((s, x) => s + Number(x[1]), 0), td = desc.reduce((s, x) => s + Number(x[1]), 0);
    return `<div class="holerite"><img src="img/logo-escuro.png" class="marca-impressao" alt="Centro Automotivo Tudocar"><h3>Recibo de pagamento · ${mesBR(comp)}</h3>
      <p><b>${esc(i.funcionarios?.nome)}</b> · ${esc(i.funcionarios?.cargo || '')}${i.funcionarios?.admissao ? ' · admissão ' + dataBR(i.funcionarios.admissao) : ''}</p>
      <table><thead><tr><th>Descrição</th><th class="num">Proventos</th><th class="num">Descontos</th></tr></thead><tbody>
      ${prov.map(p => `<tr><td>${esc(p[0])}</td><td class="num">${R$(p[1])}</td><td></td></tr>`).join('')}
      ${desc.map(d => `<tr><td>${esc(d[0])}</td><td></td><td class="num">${R$(d[1])}</td></tr>`).join('')}
      </tbody><tfoot><tr><td>Totais</td><td class="num">${R$(tp)}</td><td class="num">${R$(td)}</td></tr>
      <tr><td colspan="2"><b>Líquido a receber</b></td><td class="num total-grande">${R$(i.liquido)}</td></tr></tfoot></table>
      <p style="margin-top:30px">______________________________________<br>Assinatura do funcionário</p></div>`;
  }).join('<div class="quebra"></div>');
  abrirModal({ titulo: soFuncionario ? 'Holerite' : 'Holerites', largo: true, corpo: html || '<div class="vazio">Nada para imprimir.</div>', botoes: [{ texto: 'Fechar' }, { texto: 'Imprimir', classe: 'primario', acao: () => { imprimirModal(); return false; } }] });
}

// ===================== COMISSOES =====================
export async function comissoes(ctx) {
  const el = ctx.el;
  let comp = compAtual();
  el.innerHTML = `<div class="barra"><label>Competência${compInput(comp)}</label><label>Funcionário<select data-f><option value="">Todos</option></select></label></div>
    <div data-resumo></div><h2 style="margin-top:16px">Detalhe</h2><div data-det></div>`;
  const funcs = await lista('funcionarios');
  el.querySelector('[data-f]').innerHTML += funcs.map(f => `<option value="${f.id}">${esc(f.nome)}</option>`).join('');
  const carregar = async () => {
    try {
      let qb = sb.from('comissoes').select('*, funcionarios(nome), ordens(numero, tipo), ordem_itens(descricao)').eq('competencia', comp).order('created_at');
      const f = el.querySelector('[data-f]').value; if (f) qb = qb.eq('funcionario_id', f);
      const cs = await q(qb);
      const por = {};
      cs.forEach(c => { const k = c.funcionarios?.nome || '?'; por[k] = por[k] || { nome: k, serv: 0, peca: 0, base: 0, n: 0, folha: true }; por[k][c.tipo === 'servico' ? 'serv' : 'peca'] += Number(c.valor); por[k].base += Number(c.base); por[k].n++; if (!c.folha_id) por[k].folha = false; });
      const res = Object.values(por).sort((a, b) => (b.serv + b.peca) - (a.serv + a.peca));
      el.querySelector('[data-resumo]').innerHTML = tabelaHTML(res, [
        { t: 'Funcionário', v: r => `<b>${esc(r.nome)}</b>` }, { t: 'Itens', v: r => r.n, num: true }, { t: 'Base vendida', v: r => R$(r.base), num: true, total: l => R$(l.reduce((s, x) => s + x.base, 0)) },
        { t: 'Serviços', v: r => R$(r.serv), num: true, total: l => R$(l.reduce((s, x) => s + x.serv, 0)) }, { t: 'Peças', v: r => R$(r.peca), num: true, total: l => R$(l.reduce((s, x) => s + x.peca, 0)) },
        { t: 'Total', v: r => `<b>${R$(r.serv + r.peca)}</b>`, num: true, total: l => R$(l.reduce((s, x) => s + x.serv + x.peca, 0)) },
        { t: 'Folha', v: r => r.folha ? '<span class="tag verde">na folha fechada</span>' : '<span class="tag azul">a pagar</span>' }
      ], { rodape: true, vazio: 'Nenhuma comissão neste mês. As comissões nascem quando a OS é concluída.' });
      el.querySelector('[data-det]').innerHTML = tabelaHTML(cs, [
        { t: 'Data', v: c => dataBR(c.created_at) }, { t: 'Funcionário', v: c => esc(c.funcionarios?.nome) }, { t: 'OS', v: c => c.ordens ? `<a href="#/ordens?id=${c.ordem_id}">${c.ordens.numero}</a>` : '' },
        { t: 'Item', v: c => esc(c.ordem_itens?.descricao || '') }, { t: 'Tipo', v: c => c.tipo === 'servico' ? 'Serviço' : 'Peça' },
        { t: 'Base', v: c => R$(c.base), num: true }, { t: '%', v: c => N(c.percentual) + '%', num: true }, { t: 'Comissão', v: c => R$(c.valor), num: true }
      ], { vazio: '' });
    } catch (e) { erro(e); }
  };
  el.querySelector('[data-comp]').onchange = e => { comp = e.target.value + '-01'; carregar(); };
  el.querySelector('[data-f]').onchange = carregar;
  ctx.vivo(['comissoes', 'ordens'], carregar);
  await carregar();
}
