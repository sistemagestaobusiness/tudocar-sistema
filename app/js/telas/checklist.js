import { sb, q, rpc, esc, h, R$, N, numero, dataBR, dataHoraBR, toast, erro, lista, abrirModal, formulario, lerFormulario, confirmar, imprimirModal,
  aoVivo, aoFecharModal, tabelaHTML, pode } from '../core.js';

// ===== Cadastro dos modelos (tela Servicos) =====
const TIPOS_MOD = { entrada: 'Entrada do veículo', oficina: 'Oficina', estetica: 'Estética' };
export function gerenciarModelos() {
  const podeEditar = pode('servicos');
  let atual = null;
  const corpo = h(`<div class="grade" style="grid-template-columns:230px 1fr;gap:16px;align-items:start">
    <div><div data-mods></div>${podeEditar ? '<button class="btn largo" data-novo-mod style="margin-top:8px">+ Novo modelo</button>' : ''}</div>
    <div data-itens><div class="vazio">Escolha um modelo.</div></div></div>`);
  const carregar = async () => {
    try {
      const [mods, todos] = await Promise.all([q(sb.from('checklist_modelos').select('*').order('ordem').order('nome')), q(sb.from('checklist_modelo_itens').select('modelo_id'))]);
      mods.forEach(m => { m.checklist_modelo_itens = [{ count: todos.filter(t => t.modelo_id === m.id).length }]; });
      if (!atual && mods.length) atual = mods[0].id;
      corpo.querySelector('[data-mods]').innerHTML = mods.map(m => `<div class="card ${m.id === atual ? 'ativo-sel' : ''}" data-mod="${m.id}" style="cursor:pointer;padding:10px;margin-bottom:6px;${m.id === atual ? 'outline:2px solid #f07b16' : ''}">
        <b>${esc(m.nome)}</b><br><small class="suave">${TIPOS_MOD[m.tipo]} · ${m.checklist_modelo_itens?.[0]?.count || 0} itens${m.ativo ? '' : ' · inativo'}</small></div>`).join('');
      corpo.querySelectorAll('[data-mod]').forEach(d => d.onclick = () => { atual = d.dataset.mod; carregar(); });
      const m = mods.find(x => x.id === atual);
      const box = corpo.querySelector('[data-itens]');
      if (!m) { box.innerHTML = '<div class="vazio">Nenhum modelo.</div>'; return; }
      const [its, servs] = await Promise.all([q(sb.from('checklist_modelo_itens').select('*, servicos(descricao)').eq('modelo_id', m.id).order('ordem').order('grupo')),
        lista('servicos', { ordem: 'descricao', filtro: { ativo: true } })]);
      const dis = podeEditar ? '' : 'disabled';
      box.innerHTML = `<div class="grade g3"><label>Nome<input data-m="nome" value="${esc(m.nome)}" ${dis}></label>
        <label>Tipo<select data-m="tipo" ${dis}>${Object.entries(TIPOS_MOD).map(([v, t]) => `<option value="${v}" ${v === m.tipo ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="check" style="align-self:end"><input type="checkbox" data-m="ativo" ${m.ativo ? 'checked' : ''} ${dis}> Ativo</label></div>
        <div style="margin-top:10px">${tabelaHTML(its, [{ t: 'Ordem', v: i => `<input data-ord="${i.id}" type="number" value="${i.ordem}" style="width:60px" ${dis}>` },
          { t: 'Grupo', v: i => esc(i.grupo) }, { t: 'Item a verificar', v: i => esc(i.descricao) },
          { t: 'Serviço sugerido se tiver problema', v: i => `<select data-serv="${i.id}" ${dis}><option value="">—</option>${servs.map(s => `<option value="${s.id}" ${s.id === i.servico_id ? 'selected' : ''}>${esc(s.descricao)}</option>`).join('')}</select>` },
          { t: '', v: i => podeEditar ? `<button class="btn peq perigo" data-del-it="${i.id}">✕</button>` : '' }], { vazio: 'Modelo sem itens.' })}</div>
        ${podeEditar ? `<div class="grade g3" style="margin-top:8px;grid-template-columns:1fr 2fr auto"><label>Grupo<input data-n="grupo" placeholder="Ex.: Freios" list="dl-grupos"><datalist id="dl-grupos">${[...new Set(its.map(i => i.grupo))].map(g => `<option value="${esc(g)}"></option>`).join('')}</datalist></label>
          <label>Item a verificar<input data-n="descricao" placeholder="Ex.: Pastilhas dianteiras"></label><label>&nbsp;<button class="btn primario" data-add-it>Adicionar</button></label></div>
          <p class="suave">Mudanças valem para os próximos checklists aplicados; os já feitos nas OS ficam como estavam (histórico).</p>` : ''}`;
      if (!podeEditar) return;
      box.querySelectorAll('[data-m]').forEach(i => i.onchange = async () => {
        try { await q(sb.from('checklist_modelos').update({ [i.dataset.m]: i.type === 'checkbox' ? i.checked : i.value.trim() }).eq('id', m.id)); } catch (e) { erro(e); carregar(); }
      });
      box.querySelectorAll('[data-ord]').forEach(i => i.onchange = async () => { try { await q(sb.from('checklist_modelo_itens').update({ ordem: Number(i.value) || 0 }).eq('id', i.dataset.ord)); } catch (e) { erro(e); } });
      box.querySelectorAll('[data-serv]').forEach(s => s.onchange = async () => { try { await q(sb.from('checklist_modelo_itens').update({ servico_id: s.value || null }).eq('id', s.dataset.serv)); } catch (e) { erro(e); } });
      box.querySelectorAll('[data-del-it]').forEach(b => b.onclick = async () => { try { await q(sb.from('checklist_modelo_itens').delete().eq('id', b.dataset.delIt)); } catch (e) { erro(e); } });
      box.querySelector('[data-add-it]').onclick = async () => {
        const g = box.querySelector('[data-n=grupo]').value.trim() || 'Geral', d = box.querySelector('[data-n=descricao]').value.trim();
        if (!d) return toast('Informe o item.', 'erro');
        try { await q(sb.from('checklist_modelo_itens').insert({ modelo_id: m.id, grupo: g, descricao: d, ordem: (its.reduce((x, i) => Math.max(x, i.ordem), 0) + 1) })); }
        catch (e) { erro(e); }
      };
    } catch (e) { erro(e); }
  };
  abrirModal({ titulo: 'Modelos de checklist', corpo, largo: true });
  const novo = corpo.querySelector('[data-novo-mod]');
  if (novo) novo.onclick = async () => {
    const nome = prompt('Nome do novo modelo (ex.: Revisão de 10.000 km):'); if (!nome) return;
    try { const m = await q(sb.from('checklist_modelos').insert({ nome: nome.trim(), tipo: 'oficina', ordem: 10 }).select().single()); atual = m.id; carregar(); } catch (e) { erro(e); }
  };
  const parar = aoVivo(['checklist_modelos', 'checklist_modelo_itens'], carregar);
  aoFecharModal(parar);
  carregar();
}

export const ST_CK = { pendente: 'Pendente', ok: 'OK', atencao: 'Atenção', urgente: 'Urgente', na: 'Não se aplica' };
const PROBLEMA = s => s === 'atencao' || s === 'urgente';

// Checklist de inspecao dentro da OS. Mantem os dados em memoria e redesenha no container atual
// (a tela da OS redesenha tudo quando a OS muda; o checklist volta na hora, sem nova consulta).
export function montarChecklist(ctx, ordemId) {
  let itens = [], cont = null, ordem = null, trav = false, soProblemas = false, editando = false, pendenteDesenho = false;

  const carregar = async () => {
    try {
      itens = await q(sb.from('ordem_checklist').select('*, servicos(descricao), produtos(descricao)').eq('ordem_id', ordemId).order('modelo').order('ordem').order('criado_em'));
      if (editando) { pendenteDesenho = true; return; }
      desenhar();
    } catch (e) { erro(e); }
  };
  ctx.vivo(['ordem_checklist'], carregar);

  const salvar = async (id, dados) => { try { await q(sb.from('ordem_checklist').update(dados).eq('id', id)); } catch (e) { erro(e); carregar(); } };

  const desenhar = async () => {
    if (!cont || !document.body.contains(cont)) return;
    const modelos = await lista('checklist_modelos', { ordem: 'ordem', filtro: { ativo: true } });
    const conta = s => itens.filter(i => i.status === s).length;
    const probl = itens.filter(i => PROBLEMA(i.status));
    const soma = f => probl.filter(f).reduce((s, i) => s + Number(i.valor_estimado), 0);
    const porModelo = {};
    itens.forEach(i => { (porModelo[i.modelo] = porModelo[i.modelo] || []).push(i); });
    const dis = trav ? 'disabled' : '';
    cont.innerHTML = `
      <div class="linha" style="flex-wrap:wrap;gap:8px"><h2 style="margin:0">Checklist de inspeção</h2>
        ${itens.length ? `<span class="ck-st ok">${conta('ok')} OK</span><span class="ck-st atencao">${conta('atencao')} atenção</span><span class="ck-st urgente">${conta('urgente')} urgente</span><span class="ck-st pendente">${conta('pendente')} pendente</span>` : ''}
        <span class="espaco"></span>
        ${itens.length ? `<label class="check"><input type="checkbox" data-so ${soProblemas ? 'checked' : ''}> Só com problema</label>
          <button class="btn" data-imprimir-ck>Imprimir para o cliente</button><button class="btn" data-whats>Enviar pelo WhatsApp</button>` : ''}
      </div>
      ${!trav ? `<div class="barra" style="margin:10px 0"><label>Modelo<select data-modelo>${modelos.map(m => `<option value="${m.id}">${esc(m.nome)}</option>`).join('')}</select></label>
        <button class="btn primario" data-aplicar>Aplicar modelo</button><button class="btn" data-avulso>+ Item avulso</button>
        <span class="suave">Marque cada item. O que tiver problema ganha valor e o cliente aprova ou recusa: o aprovado entra na OS na hora.</span></div>` : ''}
      ${probl.length ? `<div class="kpis"><div class="kpi verde"><small>Aprovado (já na OS)</small><b>${R$(soma(i => i.decisao === 'aprovado'))}</b></div>
        <div class="kpi laranja"><small>Aguardando o cliente</small><b>${R$(soma(i => !i.decisao))}</b></div>
        <div class="kpi"><small>Recusado (oportunidade futura)</small><b>${R$(soma(i => i.decisao === 'recusado'))}</b></div></div>` : ''}
      ${!itens.length ? '<div class="vazio">Nenhum checklist nesta OS. Escolha um modelo e clique em "Aplicar modelo".</div>' : ''}
      ${Object.entries(porModelo).map(([mod, lst]) => {
        const vis = soProblemas ? lst.filter(i => PROBLEMA(i.status)) : lst;
        let grupo = '';
        return `<h3 style="margin:14px 0 6px">${esc(mod)} <small class="suave">${lst.filter(i => i.status !== 'pendente').length}/${lst.length} verificados</small></h3>
        <div class="tabela-wrap"><table class="ck-tabela"><thead><tr><th>Item</th><th>Situação</th><th>Observação</th><th class="num">Valor</th><th>Serviço / peça</th><th>Cliente</th><th></th></tr></thead><tbody>
        ${vis.map(i => {
          const cab = i.grupo !== grupo ? (grupo = i.grupo, `<tr class="ck-grupo"><td colspan="7">${esc(i.grupo)}</td></tr>`) : '';
          const travItem = trav || i.decisao === 'aprovado';
          return cab + `<tr data-id="${i.id}">
            <td>${esc(i.descricao)}${i.verificado_por ? `<br><small class="suave">${esc(i.verificado_por.split('@')[0])} ${dataHoraBR(i.verificado_em).slice(0, 16)}</small>` : ''}</td>
            <td><div class="seg">${['ok', 'atencao', 'urgente', 'na'].map(s => `<button class="${i.status === s ? 'on ' + s : ''}" data-st="${s}" ${dis} title="${ST_CK[s]}">${{ ok: 'OK', atencao: 'Atenção', urgente: 'Urgente', na: 'N/A' }[s]}</button>`).join('')}</div></td>
            <td><input data-obs value="${esc(i.observacao || '')}" placeholder="${PROBLEMA(i.status) ? 'Descreva o que encontrou' : ''}" ${dis} style="min-width:160px"></td>
            <td class="num">${PROBLEMA(i.status) ? `<input data-valor inputmode="decimal" value="${Number(i.valor_estimado).toFixed(2).replace('.', ',')}" ${travItem ? 'disabled' : ''} style="width:90px;text-align:right">` : ''}</td>
            <td>${PROBLEMA(i.status) ? `${esc(i.produtos?.descricao || i.servicos?.descricao || '')} ${travItem ? '' : `<button class="btn peq" data-vinc>${i.servico_id || i.produto_id ? 'trocar' : 'vincular'}</button>`}` : ''}</td>
            <td>${!PROBLEMA(i.status) ? '' : i.decisao === 'aprovado' ? `<span class="tag verde">aprovado · na OS</span>${trav ? '' : ' <button class="btn peq fantasma" data-dec="">desfazer</button>'}`
              : i.decisao === 'recusado' ? `<span class="tag cinza">recusou</span>${trav ? '' : ' <button class="btn peq fantasma" data-dec="">desfazer</button>'}`
              : trav ? '<span class="tag laranja">sem resposta</span>' : `<button class="btn peq verde" data-dec="aprovado">Aprovar</button> <button class="btn peq" data-dec="recusado">Recusar</button>`}</td>
            <td>${!travItem ? `<button class="btn peq fantasma" data-del title="Tirar item">✕</button>` : ''}</td></tr>`;
        }).join('') || '<tr><td colspan="7" class="suave">Nenhum item com problema.</td></tr>'}
        </tbody></table></div>`;
      }).join('')}`;
    ligar();
  };

  const ligar = () => {
    const so = cont.querySelector('[data-so]'); if (so) so.onchange = () => { soProblemas = so.checked; desenhar(); };
    const bi = cont.querySelector('[data-imprimir-ck]'); if (bi) bi.onclick = () => relatorio();
    const bw = cont.querySelector('[data-whats]'); if (bw) bw.onclick = () => whatsapp();
    if (trav) return;
    cont.querySelector('[data-aplicar]').onclick = async () => {
      try { const n = await rpc('fn_checklist_aplicar', { p_ordem: ordemId, p_modelo: cont.querySelector('[data-modelo]').value }); toast(n ? `${n} item(ns) incluído(s).` : 'Esse modelo já está na OS.', n ? 'ok' : ''); } catch (e) { erro(e); }
    };
    cont.querySelector('[data-avulso]').onclick = () => {
      const campos = [{ nome: 'grupo', rotulo: 'Grupo', padrao: 'Geral' }, { nome: 'descricao', rotulo: 'Item / problema encontrado', req: true },
        { nome: 'status', rotulo: 'Situação', tipo: 'select', vazio: false, opcoes: Object.entries(ST_CK).map(([v, t]) => ({ v, t })), padrao: 'atencao' },
        { nome: 'observacao', rotulo: 'Observação', inteiro: true }, { nome: 'valor_estimado', rotulo: 'Valor estimado (R$)', tipo: 'money' }];
      abrirModal({ titulo: 'Item avulso no checklist', corpo: formulario(campos, { grupo: 'Geral', status: 'atencao' }), botoes: [{ texto: 'Cancelar' }, { texto: 'Incluir', classe: 'primario', acao: async c => {
        const d = lerFormulario(c, campos);
        await q(sb.from('ordem_checklist').insert({ ...d, grupo: d.grupo || 'Geral', valor_estimado: d.valor_estimado || 0, ordem_id: ordemId, modelo: 'Avulso', ordem: 999 }));
      } }] });
    };
    cont.querySelectorAll('tr[data-id]').forEach(tr => {
      const id = tr.dataset.id, it = itens.find(x => x.id === id);
      tr.querySelectorAll('[data-st]').forEach(b => b.onclick = () => {
        const st = it.status === b.dataset.st ? 'pendente' : b.dataset.st;   // clicar de novo desmarca
        if (it.decisao === 'aprovado' && !PROBLEMA(st)) return toast('Item aprovado e lançado na OS: desfaça a aprovação antes.', 'erro');
        it.status = st; desenhar(); salvar(id, { status: st });
      });
      const obs = tr.querySelector('[data-obs]'); if (obs) obs.onchange = () => salvar(id, { observacao: obs.value.trim() || null });
      const val = tr.querySelector('[data-valor]'); if (val) val.onchange = () => salvar(id, { valor_estimado: numero(val.value) });
      const vinc = tr.querySelector('[data-vinc]'); if (vinc) vinc.onclick = () => vincular(it);
      tr.querySelectorAll('[data-dec]').forEach(b => b.onclick = async () => {
        try { await rpc('fn_checklist_decidir', { p_item: id, p_decisao: b.dataset.dec || null }); if (b.dataset.dec === 'aprovado') toast('Aprovado: incluído nos serviços e peças da OS.', 'ok'); } catch (e) { erro(e); }
      });
      const del = tr.querySelector('[data-del]'); if (del) del.onclick = async () => {
        if (!(await confirmar(`Tirar "${it.descricao}" do checklist desta OS?`))) return;
        try { await q(sb.from('ordem_checklist').delete().eq('id', id)); } catch (e) { erro(e); }
      };
    });
  };

  const vincular = async (it) => {
    const [servs, prods] = await Promise.all([lista('servicos', { ordem: 'descricao', filtro: { ativo: true } }), lista('produtos', { ordem: 'descricao', filtro: { ativo: true } })]);
    const corpo = h(`<div class="grade g2"><label>Tipo<select data-t><option value="servico">Serviço</option><option value="peca">Peça</option></select></label>
      <label>Item do cadastro<input data-i list="dl-ck-vinc" placeholder="Digite para buscar"><datalist id="dl-ck-vinc"></datalist></label>
      <label>Valor (R$)<input data-v inputmode="decimal" value="${Number(it.valor_estimado).toFixed(2).replace('.', ',')}"></label></div>`);
    const t = corpo.querySelector('[data-t]'), inp = corpo.querySelector('[data-i]'), dl = corpo.querySelector('datalist');
    const fonte = () => t.value === 'servico' ? servs.map(s => ({ id: s.id, nome: s.descricao, preco: s.preco })) : prods.map(p => ({ id: p.id, nome: p.descricao + (p.codigo ? ' [' + p.codigo + ']' : ''), preco: p.preco_venda }));
    const montar = () => { dl.innerHTML = fonte().map(f => `<option value="${esc(f.nome)}"></option>`).join(''); };
    t.onchange = () => { inp.value = ''; montar(); }; montar();
    if (it.produto_id) { t.value = 'peca'; montar(); inp.value = fonte().find(f => f.id === it.produto_id)?.nome || ''; }
    else if (it.servico_id) inp.value = fonte().find(f => f.id === it.servico_id)?.nome || '';
    inp.onchange = () => { const f = fonte().find(x => x.nome === inp.value); if (f) corpo.querySelector('[data-v]').value = Number(f.preco).toFixed(2).replace('.', ','); };
    abrirModal({ titulo: 'Vincular a serviço ou peça · ' + it.descricao, corpo, botoes: [{ texto: 'Cancelar' }, { texto: 'Salvar', classe: 'primario', acao: async () => {
      const f = fonte().find(x => x.nome === inp.value);
      if (inp.value && !f) throw new Error('Escolha um item da lista do cadastro.');
      await q(sb.from('ordem_checklist').update({ servico_id: t.value === 'servico' ? f?.id || null : null, produto_id: t.value === 'peca' ? f?.id || null : null,
        valor_estimado: numero(corpo.querySelector('[data-v]').value) }).eq('id', it.id));
    } }] });
  };

  const textoProblemas = (lst) => lst.map(i => `- ${i.descricao}${i.observacao ? ' (' + i.observacao + ')' : ''}${Number(i.valor_estimado) > 0 ? ' — ' + R$(i.valor_estimado) : ''}${i.decisao === 'aprovado' ? ' [aprovado]' : i.decisao === 'recusado' ? ' [recusado]' : ''}`).join('\n');

  const whatsapp = () => {
    const tel = (ordem.clientes?.telefone || '').replace(/\D/g, '');
    if (tel.length < 10) return toast('O cliente desta OS não tem telefone com DDD cadastrado.', 'erro');
    const urg = itens.filter(i => i.status === 'urgente'), at = itens.filter(i => i.status === 'atencao');
    const total = [...urg, ...at].filter(i => i.decisao !== 'recusado').reduce((s, i) => s + Number(i.valor_estimado), 0);
    const veic = [ordem.veiculos?.modelo, ordem.veiculos?.placa].filter(Boolean).join(' placa ');
    const txt = `Olá, ${(ordem.clientes?.nome || '').split(' ')[0]}! Aqui é do Centro Automotivo Tudocar.\nFizemos a avaliação do seu veículo${veic ? ' (' + veic + ')' : ''} na OS nº ${ordem.numero}:\n\n`
      + (urg.length ? `🔴 URGENTE (recomendamos fazer agora):\n${textoProblemas(urg)}\n\n` : '')
      + (at.length ? `🟡 ATENÇÃO (programar em breve):\n${textoProblemas(at)}\n\n` : '')
      + (!urg.length && !at.length ? '✅ Todos os itens verificados estão OK.\n\n' : `Total sugerido: ${R$(total)}\n\n`)
      + `${itens.filter(i => i.status === 'ok').length} itens verificados e OK. Posso seguir com os serviços? É só responder por aqui.`;
    window.open(`https://wa.me/${tel.length <= 11 ? '55' + tel : tel}?text=${encodeURIComponent(txt)}`, '_blank', 'noopener');
  };

  const relatorio = () => {
    const porModelo = {}; itens.forEach(i => { (porModelo[i.modelo] = porModelo[i.modelo] || []).push(i); });
    const v = ordem.veiculos || {};
    const html = `<div class="ck-relatorio">
      <img src="img/logo-escuro.png" class="marca-impressao" alt="Centro Automotivo Tudocar">
      <h2 style="margin:0">Relatório de inspeção</h2>
      <p>OS nº <b>${ordem.numero}</b> · ${dataHoraBR(ordem.data_abertura)}<br>Cliente: <b>${esc(ordem.clientes?.nome || '—')}</b> ${esc(ordem.clientes?.telefone || '')}<br>
      Veículo: <b>${esc([v.marca, v.modelo, v.ano].filter(Boolean).join(' ') || '—')}</b> · placa <b>${esc(v.placa || '—')}</b>${ordem.km ? ' · ' + N(ordem.km) + ' km' : ''}</p>
      ${Object.entries(porModelo).map(([mod, lst]) => {
        const pr = lst.filter(i => PROBLEMA(i.status)).sort((a, b) => (a.status === 'urgente' ? 0 : 1) - (b.status === 'urgente' ? 0 : 1));
        return `<h3>${esc(mod)}</h3>
        ${pr.length ? `<table><thead><tr><th>Problema encontrado</th><th>Situação</th><th>Observação</th><th class="num">Valor</th><th>Cliente</th></tr></thead><tbody>
          ${pr.map(i => `<tr><td>${esc(i.descricao)}</td><td><span class="ck-st ${i.status}">${ST_CK[i.status]}</span></td><td>${esc(i.observacao || '')}</td>
            <td class="num">${Number(i.valor_estimado) > 0 ? R$(i.valor_estimado) : ''}</td><td>${i.decisao === 'aprovado' ? 'Aprovado' : i.decisao === 'recusado' ? 'Recusado' : '☐ Aprovo ☐ Recuso'}</td></tr>`).join('')}
          </tbody></table>` : '<p>Nenhum problema encontrado.</p>'}
        <p style="font-size:12px;margin-top:6px"><b>Itens verificados:</b> ${lst.map(i => `${esc(i.descricao)}: <b>${ST_CK[i.status]}</b>${i.observacao && !PROBLEMA(i.status) ? ' (' + esc(i.observacao) + ')' : ''}`).join(' · ')}</p>`;
      }).join('')}
      <p style="margin-top:16px">Total dos itens com problema: <b>${R$(itens.filter(i => PROBLEMA(i.status) && i.decisao !== 'recusado').reduce((s, i) => s + Number(i.valor_estimado), 0))}</b>
        · Aprovado: <b>${R$(itens.filter(i => i.decisao === 'aprovado').reduce((s, i) => s + Number(i.valor_estimado), 0))}</b></p>
      <p style="font-size:12px" class="suave">Valores estimados, sujeitos à confirmação após desmontagem. Itens recusados ficam registrados para acompanhamento.</p>
      <div class="grade g2" style="margin-top:40px"><div>______________________________<br>Cliente</div><div>______________________________<br>Responsável · Centro Automotivo Tudocar</div></div></div>`;
    abrirModal({ titulo: 'Relatório de inspeção', largo: true, corpo: html, botoes: [{ texto: 'Fechar' }, { texto: 'Imprimir', classe: 'primario', acao: () => { imprimirModal(); return false; } }] });
  };

  let primeira = null;
  return {
    async render(container, o, travada) {
      cont = container; ordem = o; trav = travada;
      cont.addEventListener('focusin', e => { if (e.target.matches('input,textarea')) editando = true; });
      cont.addEventListener('focusout', () => { editando = false; if (pendenteDesenho) { pendenteDesenho = false; setTimeout(desenhar, 50); } });
      if (!primeira) primeira = carregar(); else desenhar();
      await primeira;
    }
  };
}
