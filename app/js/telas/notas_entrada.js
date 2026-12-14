// Notas de entrada (NF-e de compra) recebidas pela Distribuição DF-e da SEFAZ.
// O Tudocar só CONSULTA as notas recebidas pelo CNPJ da empresa; não emite nota.
import { sb, estado, q, rpc, esc, h, R$, N, numero, dataBR, dataHoraBR, hojeISO, addDias, toast, erro, lista, aoVivo,
  abrirModal, fecharModal, aoFecharModal, tabelaHTML, confirmar, perguntar } from '../core.js';
import { CONFIG } from '../config.js';

const UFS = [['11','RO'],['12','AC'],['13','AM'],['14','RR'],['15','PA'],['16','AP'],['17','TO'],['21','MA'],['22','PI'],['23','CE'],
  ['24','RN'],['25','PB'],['26','PE'],['27','AL'],['28','SE'],['29','BA'],['31','MG'],['32','ES'],['33','RJ'],['35','SP'],
  ['41','PR'],['42','SC'],['43','RS'],['50','MS'],['51','MT'],['52','GO'],['53','DF']];
const ufNome = c => (UFS.find(u => u[0] === c) || [c, c || '—'])[1];
const ehGestor = () => estado.usuario?.perfil === 'GESTOR';
const ST = { nova: ['Nova', 'azul'], conferida: ['Conferida', 'amarelo'], lancada: ['Lançada', 'verde'], ja_lancada: ['Já estava lançada', 'verde'], ignorada: ['Ignorada', 'cinza'] };
const tagSt = s => { const [t, c] = ST[s] || [s, 'cinza']; return `<span class="tag ${c}">${t}</span>`; };
const tagSit = n => n.situacao === 'autorizada' ? '' : `<span class="tag vermelho">${n.situacao === 'cancelada' ? 'Cancelada pelo emitente' : 'Denegada'}</span>`;
const fmtDoc = d => { const s = String(d || ''); return s.length === 14 ? s.replace(/^(\w{2})(\w{3})(\w{3})(\w{4})(\w{2})$/, '$1.$2.$3/$4-$5') : s; };
const aviso = (txt, cor = '#fef3c7', borda = '#f59e0b') => `<div style="background:${cor};border-left:4px solid ${borda};padding:8px 12px;border-radius:6px;margin:8px 0">${txt}</div>`;

// Chama a Edge Function nfe-dfe com o login do usuário
async function funcao(acao, extra = {}) {
  const { data, error } = await sb.functions.invoke('nfe-dfe', { body: { acao, ...extra } });
  if (error) {
    let m = error.message;
    const st = error.context?.status;
    try { const j = await error.context.json(); m = j.motivo || m; } catch (e) { /* */ }
    if (st === 404) m = 'O serviço de consulta de notas (Edge Function nfe-dfe) não foi encontrado.';
    else if (st >= 500) m = 'O serviço de consulta de notas falhou (HTTP ' + st + '). Tente de novo em instantes; se repetir, avise o suporte.';
    else if (/Failed to send|FunctionsFetchError/i.test(m)) m = 'Sem conexão com o serviço de consulta de notas. Confira a internet e tente de novo.';
    throw new Error(m);
  }
  return data;
}

export async function notas_entrada(ctx) {
  const el = ctx.el;
  el.innerHTML = `<div class="card" data-cfg><div class="vazio">Carregando…</div></div>
    <div class="barra">
      <label>Situação<select data-st><option value="pend">Para conferir / lançar</option><option value="lancada">Lançadas</option><option value="ignorada">Ignoradas</option><option value="">Todas</option></select></label>
      <label>Emitidas de<input type="date" data-de value="${addDias(hojeISO(), -120)}"></label><label>até<input type="date" data-ate value="${hojeISO()}"></label>
      <label style="min-width:240px">Buscar<input type="search" data-busca placeholder="Fornecedor, CNPJ, número, chave"></label>
      <span class="espaco"></span>
      <button class="btn" data-importar title="Lançar uma nota a partir do arquivo XML (Oficina Inteligente, e-mail do fornecedor, portal)">Importar XML</button>
    </div>
    <div class="kpis" data-kpis></div><div data-lista><div class="vazio">Carregando…</div></div>
    <details class="card" style="margin-top:12px"><summary><b>Últimas consultas à SEFAZ</b></summary><div data-hist></div></details>`;
  let linhas = [], suspeitas = new Set(), cfg = null, ag = null;

  const desenharCfg = () => {
    const c = cfg || {};
    const cont = el.querySelector('[data-cfg]');
    const instalado = !!c.cert_instalado_em;
    const vence = c.cert_validade ? Math.ceil((new Date(c.cert_validade) - new Date()) / 86400000) : null;
    const prox = c.proxima_consulta ? new Date(c.proxima_consulta) : null;
    const liberada = !prox || prox <= new Date();
    const emAndamento = c.consultando_desde && (new Date() - new Date(c.consultando_desde)) < 5 * 60000;
    const a = ag || {};
    const ultPc = a.ultimo_contato ? new Date(a.ultimo_contato) : null;
    const pcLigado = ultPc && (new Date() - ultPc) < 2.5 * 60000;
    cont.innerHTML = `<div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start">
      <div style="flex:1;min-width:280px">
        <h3 style="margin:0 0 6px">Certificado digital A1</h3>
        ${instalado ? `<div><b>${esc(c.cert_titular)}</b></div>
          <div class="suave">CNPJ ${esc(fmtDoc(c.cnpj))} · UF ${esc(ufNome(c.uf))} · válido até ${dataBR(c.cert_validade)}
          ${vence !== null && vence <= 30 ? ` <span class="tag ${vence <= 0 ? 'vermelho' : 'amarelo'}">${vence <= 0 ? 'vencido' : 'vence em ' + vence + ' dias'}</span>` : ''}</div>
          <div class="suave">Instalado em ${dataHoraBR(c.cert_instalado_em)} por ${esc(c.cert_instalado_por || '')}</div>`
        : `<p>Ainda não instalado. ${ehGestor() ? 'Clique em <b>Instalar certificado</b>.' : 'Peça ao gestor para instalar o certificado.'}</p>`}
      </div>
      <div style="flex:1;min-width:280px">
        <h3 style="margin:0 0 6px">Consulta de notas na SEFAZ</h3>
        <div>Última: ${c.ultima_consulta ? dataHoraBR(c.ultima_consulta) + ` <span class="suave">(${esc(c.ultimo_cstat || '')} ${esc(c.ultimo_motivo || '')})</span>` : 'nunca'}</div>
        <div>${emAndamento ? '<span class="tag laranja">consultando agora…</span>' : liberada ? 'Próxima: <b>liberada</b>' : `Próxima liberada às <b>${prox.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</b> <span class="suave">(limite da SEFAZ: 1 por hora sem nota nova)</span>`}</div>
        <div>Automática de hora em hora: ${c.ativo ? '<span class="tag verde">ligada</span>' : '<span class="tag cinza">desligada</span>'}
          <span class="suave">· último NSU ${esc(String(Number(c.ult_nsu || 0)))}</span></div>
      </div>
      <div style="flex:1;min-width:280px">
        <h3 style="margin:0 0 6px">PC da loja <span class="suave" style="font-weight:normal;font-size:.85em">(ponte com a SEFAZ)</span></h3>
        ${!a.chave_criada_em ? `<p>Programa ainda não instalado. ${ehGestor() ? 'Clique em <b>Instalar no PC da loja</b>.' : 'Peça ao gestor para instalar.'}</p>`
          : `<div>${pcLigado ? '<span class="tag verde">conectado</span>' : '<span class="tag vermelho">desligado</span>'}
              <span class="suave">último sinal: ${ultPc ? dataHoraBR(a.ultimo_contato) : 'nunca'}</span></div>
            ${a.maquina ? `<div class="suave">PC ${esc(a.maquina)} · versão ${esc(a.versao || '')}</div>` : ''}
            ${a.certificado ? `<div class="suave">Certificado no PC: ${esc(a.certificado)}</div>` : ''}
            ${!pcLigado ? '<div class="suave">As consultas só saem com o PC da loja ligado.</div>' : ''}`}
      </div></div>
      <div class="barra" style="margin-top:10px;margin-bottom:0">
        ${instalado ? `<button class="btn primario" data-consultar ${!liberada || emAndamento ? 'disabled' : ''}>Buscar notas novas agora</button>
          <button class="btn" data-testar>Testar certificado e conexão</button>` : ''}
        ${ehGestor() ? `<button class="btn" data-instalar>${instalado ? 'Trocar certificado' : 'Instalar certificado'}</button>` : ''}
        ${ehGestor() && instalado ? `<button class="btn" data-auto>${c.ativo ? 'Desligar' : 'Ligar'} consulta automática</button>
          <button class="btn fantasma" data-uf>UF: ${esc(ufNome(c.uf))}</button>` : ''}
        ${ehGestor() && instalado ? `<button class="btn" data-pc>${a.chave_criada_em ? 'Reinstalar PC da loja' : 'Instalar no PC da loja'}</button>` : ''}
      </div>`;
    const b = s => cont.querySelector(s);
    const ocupado = (bt, txt) => { const antes = bt.textContent; bt.disabled = true; bt.textContent = txt; return () => { bt.disabled = false; bt.textContent = antes; }; };
    if (b('[data-consultar]')) b('[data-consultar]').onclick = async (ev) => {
      const solta = ocupado(ev.target, 'Buscando… (até 1 min)');
      try {
        const r = await funcao('consultar');
        if (!r.ok) toast(r.motivo || `${r.cstat} ${r.motivo}`, r.cstat === '137' ? '' : 'erro');
        else toast(r.documentos ? `${r.documentos} documento(s) recebido(s).` : 'Nenhuma nota nova na SEFAZ.', 'ok');
      } catch (e) { erro(e); } finally { solta(); }
    };
    if (b('[data-testar]')) b('[data-testar]').onclick = async (ev) => {
      const solta = ocupado(ev.target, 'Testando… (até 1 min)');
      try {
        const r = await funcao('status');
        if (!r.ok) throw new Error(r.motivo);
        const cx = r.conexao || {};
        abrirModal({ titulo: 'Teste do certificado', corpo: `<p>Certificado aberto com sucesso: <b>${esc(r.certificado.titular)}</b><br>
          CNPJ ${esc(fmtDoc(r.certificado.cnpj))} · válido até ${dataBR(r.certificado.validade)}</p>
          ${cx.ok ? aviso(`Conexão com a SEFAZ (Ambiente Nacional) funcionando <span class="suave">(${esc(cx.via)})</span>. Nenhuma nota foi consultada neste teste.`, '#dcfce7', '#16a34a')
                  : aviso('Não foi possível conectar à SEFAZ com o certificado: ' + esc(cx.erro || ('HTTP ' + cx.status)), '#fee2e2', '#dc2626')}`,
          botoes: [{ texto: 'Fechar' }] });
      } catch (e) { erro(e); } finally { solta(); }
    };
    if (b('[data-pc]')) b('[data-pc]').onclick = () => instalarPc(c, !!a.chave_criada_em);
    if (b('[data-instalar]')) b('[data-instalar]').onclick = () => instalarCertificado(cfg);
    if (b('[data-auto]')) b('[data-auto]').onclick = async () => {
      if (!c.ativo && !(await confirmar('Ligar a busca automática de notas de hora em hora? Ela respeita o limite da SEFAZ e guarda o último NSU.'))) return;
      try { await rpc('fn_nfe_configurar', { p_uf: null, p_ativo: !c.ativo }); toast('Salvo.', 'ok'); } catch (e) { erro(e); }
    };
    if (b('[data-uf]')) b('[data-uf]').onclick = () => escolherUF(c.uf);
  };

  const desenhar = () => {
    const t = el.querySelector('[data-busca]').value.toLowerCase().trim();
    const f = linhas.filter(n => !t || [n.emitente, n.cnpj_emitente, n.numero, n.chave].some(x => String(x || '').toLowerCase().includes(t)));
    const pend = f.filter(n => ['nova', 'conferida'].includes(n.status) && n.situacao === 'autorizada');
    el.querySelector('[data-kpis]').innerHTML = `<div class="kpi"><small>Notas no filtro</small><b>${f.length}</b></div>
      <div class="kpi amarelo"><small>Para lançar</small><b>${pend.length} · ${R$(pend.reduce((s, n) => s + Number(n.valor || 0), 0))}</b></div>
      <div class="kpi vermelho"><small>Parecem já lançadas (OI)</small><b>${f.filter(n => suspeitas.has(n.id)).length}</b></div>
      <div class="kpi"><small>Só resumo (sem XML)</small><b>${f.filter(n => !n.completa).length}</b></div>`;
    const cont = el.querySelector('[data-lista]');
    cont.innerHTML = tabelaHTML(f, [
      { t: 'Emissão', v: n => dataBR(n.emissao) },
      { t: 'Fornecedor', v: n => `${esc(n.emitente)}<br><small class="suave">${esc(fmtDoc(n.cnpj_emitente))}</small>` },
      { t: 'NF', v: n => `${esc(n.numero)}<small class="suave">/${esc(n.serie)}</small>` },
      { t: 'XML', v: n => n.completa ? '<span class="tag verde">completo</span>' : n.manifestacao === 'ciencia' ? '<span class="tag amarelo">ciência dada</span>' : '<span class="tag cinza">resumo</span>' },
      { t: 'Situação', v: n => `${tagSt(n.status)} ${tagSit(n)} ${suspeitas.has(n.id) ? '<span class="tag vermelho" title="Mesmo fornecedor, valor e vencimento de um lançamento do histórico">⚠ já no OI?</span>' : ''}` },
      { t: 'Valor', v: n => `<b>${R$(n.valor)}</b>`, num: true, total: ls => R$(ls.reduce((s, n) => s + Number(n.valor || 0), 0)) }
    ], { clicavel: true, rodape: true, vazio: cfg?.cert_instalado_em ? 'Nenhuma nota no filtro.' : 'Instale o certificado para começar a receber as notas.' });
    cont.querySelectorAll('tbody tr').forEach(tr => tr.onclick = () => abrirNota(f[tr.dataset.i].id));
  };

  const carregar = async () => {
    try {
      const st = el.querySelector('[data-st]').value;
      let qb = sb.from('nfe_recebidas').select('id, chave, emitente, cnpj_emitente, numero, serie, emissao, valor, situacao, completa, manifestacao, status')
        .gte('emissao', el.querySelector('[data-de]').value).lte('emissao', el.querySelector('[data-ate]').value + 'T23:59:59');
      if (st === 'pend') qb = qb.in('status', ['nova', 'conferida']);
      else if (st === 'lancada') qb = qb.in('status', ['lancada', 'ja_lancada']);
      else if (st) qb = qb.eq('status', st);
      const [ls, c, sus, hist, agente] = await Promise.all([
        q(qb.order('emissao', { ascending: false }).limit(2000)),
        q(sb.from('nfe_config').select('*').eq('id', 1).maybeSingle()),
        rpc('fn_nfe_suspeitas').catch(() => []),
        q(sb.from('nfe_consultas').select('*').order('em', { ascending: false }).limit(15)),
        q(sb.from('nfe_agente').select('chave_criada_em, ultimo_contato, maquina, versao, certificado').eq('id', 1).maybeSingle()).catch(() => null)
      ]);
      linhas = ls; cfg = c; ag = agente; suspeitas = new Set((sus || []).map(x => typeof x === 'string' ? x : x.fn_nfe_suspeitas));
      desenharCfg(); desenhar();
      el.querySelector('[data-hist]').innerHTML = tabelaHTML(hist, [
        { t: 'Quando', v: x => dataHoraBR(x.em) }, { t: 'Tipo', v: x => esc(x.origem) }, { t: 'Retorno', v: x => esc([x.cstat, x.motivo].filter(Boolean).join(' ')) },
        { t: 'Docs', v: x => x.documentos, num: true }, { t: 'Quem', v: x => esc(x.usuario || '') }], { vazio: 'Nenhuma consulta ainda.' });
    } catch (e) { erro(e); }
  };
  el.querySelectorAll('select, input[type=date]').forEach(i => i.onchange = carregar);
  el.querySelector('[data-busca]').oninput = desenhar;
  el.querySelector('[data-importar]').onclick = () => importarXml(id => abrirNota(id));
  ctx.vivo(['nfe_recebidas', 'nfe_config', 'nfe_consultas', 'nfe_eventos', 'nfe_agente', 'lancamentos'], carregar);
  const relogio = setInterval(() => { if (cfg) desenharCfg(); }, 30000);   // libera o botão quando passar a hora
  ctx.aoSair(() => clearInterval(relogio));
  await carregar();
}

// ===================== certificado =====================
function instalarCertificado(cfg) {
  abrirModal({ titulo: 'Instalar certificado digital A1', corpo: `
    <p>Escolha o arquivo do certificado A1 da empresa (<b>.pfx</b> ou <b>.p12</b>) e digite a senha dele.
    O arquivo e a senha vão direto para o cofre criptografado do servidor (Supabase Vault). Depois de salvos, ninguém consegue ver a senha pelo sistema.</p>
    <p class="suave">Pode ser o mesmo certificado usado no Oficina Inteligente: usar nos dois sistemas não bloqueia nada lá.</p>
    <div class="grade g2">
      <label style="grid-column:1/-1">Arquivo do certificado<input type="file" accept=".pfx,.p12" data-arq></label>
      <label>Senha do certificado<input type="password" data-senha autocomplete="new-password"></label>
      <label>UF da empresa<select data-uf>${UFS.map(([c, s]) => `<option value="${c}" ${c === (cfg?.uf || '') ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
    </div>`,
    botoes: [{ texto: 'Cancelar' }, { texto: 'Instalar', classe: 'primario', acao: async c => {
      const arq = c.querySelector('[data-arq]').files[0];
      if (!arq) throw new Error('Escolha o arquivo .pfx.');
      if (arq.size > 100000) throw new Error('Arquivo grande demais para um certificado A1.');
      const b64 = await new Promise((ok, falha) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = falha; r.readAsDataURL(arq); });
      const senhaEl = c.querySelector('[data-senha]');
      let r;
      try { r = await funcao('instalar_certificado', { pfx: b64, senha: senhaEl.value, uf: c.querySelector('[data-uf]').value }); }
      finally { senhaEl.value = ''; }
      if (!r.ok) throw new Error(r.motivo);
      toast(`Certificado instalado: ${r.titular}`, 'ok');
    } }] });
}

function escolherUF(atual) {
  abrirModal({ titulo: 'UF da empresa', corpo: `<label>UF (usada na consulta à SEFAZ)<select data-uf>${UFS.map(([c, s]) => `<option value="${c}" ${c === atual ? 'selected' : ''}>${s}</option>`).join('')}</select></label>`,
    botoes: [{ texto: 'Cancelar' }, { texto: 'Salvar', classe: 'primario', acao: async c => { await rpc('fn_nfe_configurar', { p_uf: c.querySelector('[data-uf]').value, p_ativo: null }); toast('Salvo.', 'ok'); } }] });
}

// ===================== conferir e lançar =====================
async function abrirNota(id) {
  let cancelarVivo = null, assinatura = null;
  const montar = async () => {
    const n = await q(sb.from('nfe_recebidas').select('*').eq('id', id).single());
    const novaAssinatura = [n.status, n.situacao, n.completa, n.manifestacao, n.estoque_lancado].join('|');
    if (assinatura && assinatura === novaAssinatura) return;      // nada relevante mudou
    const mudouPorOutro = assinatura !== null;
    assinatura = novaAssinatura;
    const corpo = await corpoNota(n, mudouPorOutro);
    // só troca o conteúdo se o modal aberto ainda for o desta nota (não o de uma confirmação)
    const m = document.querySelector('#modal .modal-corpo');
    if (m && m.querySelector(`[data-nota="${id}"]`)) { corpo.dataset.nota = id; m.innerHTML = ''; m.appendChild(corpo); }
  };
  abrirModal({ titulo: 'Nota fiscal de entrada', corpo: `<div class="vazio" data-nota="${id}">Carregando…</div>`, largo: true });
  aoFecharModal(() => { if (cancelarVivo) cancelarVivo(); });
  cancelarVivo = aoVivo(['nfe_recebidas', 'nfe_eventos'], () => montar().catch(erro));
  try { await montar(); } catch (e) { erro(e); }
}

async function corpoNota(n, mudouPorOutro) {
  const d = n.dados || {};
  const [cats, sug, dups, parcelasLanc, vinc, prods] = await Promise.all([
    lista('categorias_financeiras', { ordem: 'codigo', filtro: { ativo: true } }),
    ['nova', 'conferida'].includes(n.status) ? rpc('fn_nfe_sugerir_categoria', { p_id: n.id }) : Promise.resolve({}),
    ['nova', 'conferida'].includes(n.status) ? rpc('fn_nfe_duplicidades', { p_id: n.id }) : Promise.resolve([]),
    ['lancada'].includes(n.status) ? q(sb.from('lancamentos').select('id, parcela, valor, vencimento, status, excluido_em').like('externo', `nfe:${n.chave}:%`).order('vencimento')) : Promise.resolve([]),
    n.completa ? q(sb.from('nfe_produto_vinculo').select('codigo_fornecedor, produto_id, fator, fornecedores!inner(cnpj)')) : Promise.resolve([]),
    n.completa && !n.estoque_lancado ? lista('produtos', { colunas: 'id, codigo, descricao, unidade', ordem: 'descricao', filtro: { ativo: true } }) : Promise.resolve([])
  ]);
  const aberta = ['nova', 'conferida'].includes(n.status);
  const c = h('<div></div>');
  const catDesp = cats.filter(x => x.tipo === 'despesa');
  const catSel = n.categoria_id || sug?.categoria_id || '';
  const dupsNota = Array.isArray(d.duplicatas) ? d.duplicatas : [];
  let parcelas = dupsNota.length ? dupsNota.map(x => ({ numero: x.numero, vencimento: x.vencimento, valor: Number(x.valor) }))
    : [{ numero: '', vencimento: (n.emissao || '').slice(0, 10) || hojeISO(), valor: Number(n.valor || 0) }];

  c.innerHTML = `
    ${mudouPorOutro ? aviso('Esta nota acabou de ser alterada (por você ou outra pessoa). Os dados abaixo já estão atualizados.', '#dbeafe', '#2563eb') : ''}
    ${n.situacao !== 'autorizada' ? aviso(`<b>Nota ${n.situacao === 'cancelada' ? 'CANCELADA pelo emitente' : 'DENEGADA'}.</b> ${n.status === 'lancada' ? 'Ela já foi lançada: confira e exclua as parcelas em aberto no contas a pagar.' : 'Não lance esta nota.'}`, '#fee2e2', '#dc2626') : ''}
    <div class="grade g2">
      <div><small class="suave">Fornecedor</small><div><b>${esc(n.emitente)}</b>${d.fantasia ? ` <span class="suave">(${esc(d.fantasia)})</span>` : ''}</div><div class="suave">CNPJ ${esc(fmtDoc(n.cnpj_emitente))}${n.ie_emitente ? ' · IE ' + esc(n.ie_emitente) : ''}${d.uf_emitente ? ' · ' + esc(d.uf_emitente) : ''}</div></div>
      <div><small class="suave">Nota</small><div><b>NF ${esc(n.numero)}</b> série ${esc(n.serie)} · emitida ${dataBR(n.emissao)}</div><div class="suave">${esc(n.natureza || '')}</div></div>
      <div><small class="suave">Valor total</small><div style="font-size:1.3em"><b>${R$(n.valor)}</b></div>
        ${d.totais ? `<div class="suave">Produtos ${R$(d.totais.produtos)}${d.totais.frete ? ' · frete ' + R$(d.totais.frete) : ''}${d.totais.ipi ? ' · IPI ' + R$(d.totais.ipi) : ''}${d.totais.st ? ' · ST ' + R$(d.totais.st) : ''}${d.totais.desconto ? ' · desc. ' + R$(d.totais.desconto) : ''}</div>` : ''}</div>
      <div><small class="suave">Situação no Tudocar</small><div>${tagSt(n.status)} ${n.lancado_por ? `<span class="suave">por ${esc(n.lancado_por)} em ${dataHoraBR(n.lancado_em)}</span>` : ''}</div>
        ${d.cfops?.length ? `<div class="suave">CFOP ${esc(d.cfops.join(', '))}</div>` : ''}</div>
      <div style="grid-column:1/-1"><small class="suave">Chave de acesso</small><div style="font-family:monospace;font-size:.9em">${esc(n.chave.replace(/(\d{4})/g, '$1 '))}</div></div>
    </div>
    <div data-xml></div><div data-dups></div><div data-form></div><div data-itens></div>
    ${n.observacao ? `<p class="suave" style="white-space:pre-line">${esc(n.observacao)}</p>` : ''}
    <div class="barra" style="margin-top:12px" data-acoes></div>`;

  // --- XML completo / ciência
  const xmlBox = c.querySelector('[data-xml]');
  if (!n.completa) {
    xmlBox.innerHTML = aviso(n.manifestacao === 'ciencia'
      ? `Ciência da Operação registrada ${n.manifestacao_em ? 'em ' + dataHoraBR(n.manifestacao_em) : ''}. O XML completo (itens e duplicatas) chega na próxima busca, ou peça agora.
         <div style="margin-top:6px"><button class="btn" data-baixar>Buscar XML completo agora</button></div>`
      : `Por enquanto só temos o <b>resumo</b> desta nota (sem itens e sem duplicatas). Para baixar o XML completo é preciso registrar a <b>Ciência da Operação</b> na SEFAZ
         (só informa que a empresa sabe da nota; não confirma nem recusa a compra).
         ${n.manifestacao === 'erro' ? `<div class="suave">Última tentativa: ${esc(n.manifestacao_msg || '')}</div>` : ''}
         ${ehGestor() ? '<div style="margin-top:6px"><button class="btn" data-ciencia>Dar ciência e liberar o XML</button></div>' : '<div class="suave" style="margin-top:6px">Peça ao gestor para dar a ciência.</div>'}`);
    const bc = xmlBox.querySelector('[data-ciencia]');
    if (bc) bc.onclick = async ev => {
      if (!(await confirmar('Registrar a Ciência da Operação desta nota na SEFAZ? Isso libera o download do XML completo.'))) return;
      ev.target.disabled = true;
      try { const r = await funcao('manifestar', { chave: n.chave }); toast(r.motivo, r.ok ? 'ok' : 'erro'); } catch (e) { erro(e); } finally { ev.target.disabled = false; }
    };
    const bb = xmlBox.querySelector('[data-baixar]');
    if (bb) bb.onclick = async ev => {
      ev.target.disabled = true;
      try { const r = await funcao('baixar_xml', { chave: n.chave }); toast(r.ok ? 'XML completo recebido.' : (r.motivo || 'XML ainda não disponível.'), r.ok ? 'ok' : 'erro'); }
      catch (e) { erro(e); } finally { ev.target.disabled = false; }
    };
  } else {
    xmlBox.innerHTML = `<p><button class="btn fantasma" data-arqxml>Baixar arquivo XML</button></p>`;
    xmlBox.querySelector('[data-arqxml]').onclick = async () => {
      try {
        // pela função (confere a tela e grava quem baixou na auditoria)
        const xml = await rpc('fn_nfe_baixar_xml', { p_chave: n.chave });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([xml], { type: 'application/xml' }));
        a.download = `NFe${n.chave}.xml`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      } catch (e) { erro(e); }
    };
  }

  // --- duplicidade com o histórico do Oficina Inteligente
  if (dups.length) {
    const fortes = dups.filter(x => x.forte).length;
    c.querySelector('[data-dups]').innerHTML = aviso(`<b>${fortes ? 'Atenção: esta nota parece já estar no contas a pagar' : 'Lançamentos parecidos no contas a pagar'}</b>
      (histórico do Oficina Inteligente ou lançados à mão). Confira para não pagar duas vezes:` +
      tabelaHTML(dups, [
        { t: '', v: x => x.forte ? '<span class="tag vermelho">forte</span>' : '<span class="tag amarelo">fraco</span>' },
        { t: 'Vencimento', v: x => dataBR(x.vencimento) }, { t: 'Descrição', v: x => esc(x.descricao) + (x.documento ? ` <small class="suave">doc ${esc(x.documento)}</small>` : '') },
        { t: 'Origem', v: x => x.origem === 'importacao' ? 'Oficina Inteligente' : esc(x.origem) },
        { t: 'Situação', v: x => x.status === 'PREVISTO' ? 'Em aberto' : 'Pago' }, { t: 'Por quê', v: x => esc(x.motivo) },
        { t: 'Valor', v: x => R$(x.valor), num: true }]), fortes ? '#fee2e2' : '#fef3c7', fortes ? '#dc2626' : '#f59e0b');
  }

  // --- lançada: parcelas geradas
  const form = c.querySelector('[data-form]');
  if (n.status === 'lancada') {
    form.innerHTML = `<h4>Parcelas no contas a pagar</h4>` + tabelaHTML(parcelasLanc, [
      { t: 'Parcela', v: l => esc(l.parcela || 'única') }, { t: 'Vencimento', v: l => dataBR(l.vencimento) },
      { t: 'Situação', v: l => l.excluido_em ? '<span class="tag cinza">Excluída</span>' : l.status === 'PREVISTO' ? (l.vencimento < hojeISO() ? '<span class="tag vermelho">Vencida</span>' : '<span class="tag azul">Em aberto</span>') : '<span class="tag verde">Paga</span>' },
      { t: 'Valor', v: l => R$(l.valor), num: true }], { vazio: 'Nenhuma parcela encontrada.' }) + `<p class="suave">Para pagar, use a tela Contas a pagar e receber.</p>`;
  }

  // --- aberta: categoria + parcelas
  if (aberta && n.situacao === 'autorizada') {
    form.innerHTML = `<h4>Lançar no contas a pagar</h4>
      <div class="grade g2"><label>Categoria *<select data-cat><option value="">—</option>${catDesp.map(x => `<option value="${x.id}" ${x.id === catSel ? 'selected' : ''}>${esc(x.codigo + ' ' + x.nome)}</option>`).join('')}</select></label>
      <div class="suave" style="align-self:end">${sug?.motivo ? 'Sugestão: ' + esc(sug.motivo) : 'Sem sugestão: escolha a categoria.'}</div></div>
      <div data-parc></div>`;
    const desenharParc = () => {
      const tot = parcelas.reduce((s, p) => s + Number(p.valor || 0), 0);
      const dif = Math.round((tot - Number(n.valor || 0)) * 100) / 100;
      const box = form.querySelector('[data-parc]');
      box.innerHTML = `<div class="tabela-wrap"><table><thead><tr><th>Parcela</th><th>Duplicata</th><th>Vencimento</th><th class="num">Valor</th><th></th></tr></thead><tbody>
        ${parcelas.map((p, i) => `<tr><td>${i + 1}/${parcelas.length}</td><td><input data-k="numero" data-i="${i}" value="${esc(p.numero || '')}" style="width:80px"></td>
          <td><input type="date" data-k="vencimento" data-i="${i}" value="${esc(p.vencimento || '')}"></td>
          <td class="num"><input data-k="valor" data-i="${i}" inputmode="decimal" value="${Number(p.valor || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}" style="width:110px;text-align:right"></td>
          <td>${parcelas.length > 1 ? `<button class="btn fantasma" data-rem="${i}">✕</button>` : ''}</td></tr>`).join('')}
        </tbody><tfoot><tr><td colspan="3">${dupsNota.length ? `${dupsNota.length} duplicata(s) na nota` : 'A nota não tem duplicatas (cobrança): confira o vencimento'}</td><td class="num"><b>${R$(tot)}</b></td><td></td></tr></tfoot></table></div>
        ${Math.abs(dif) >= 0.01 ? aviso(`A soma das parcelas (${R$(tot)}) é diferente do total da nota (${R$(n.valor)}): diferença de ${R$(dif)}.`) : ''}
        <button class="btn fantasma" data-add>+ parcela</button>`;
      box.querySelectorAll('input[data-k]').forEach(inp => inp.onchange = () => {
        const p = parcelas[inp.dataset.i];
        p[inp.dataset.k] = inp.dataset.k === 'valor' ? numero(inp.value) : inp.value;
        desenharParc();
      });
      box.querySelectorAll('[data-rem]').forEach(b => b.onclick = () => { parcelas.splice(Number(b.dataset.rem), 1); desenharParc(); });
      box.querySelector('[data-add]').onclick = () => { parcelas.push({ numero: '', vencimento: addDias(parcelas.at(-1)?.vencimento || hojeISO(), 30), valor: 0 }); desenharParc(); };
    };
    desenharParc();
  }

  // --- itens / estoque
  const itensBox = c.querySelector('[data-itens]');
  const itens = Array.isArray(d.itens) ? d.itens : [];
  let estoqueLigado = false;
  const escolhas = {};
  if (itens.length) {
    const cnpjN = String(n.cnpj_emitente || '').replace(/\W/g, '').toUpperCase();
    const meusVinc = vinc.filter(v => String(v.fornecedores?.cnpj || '').replace(/\W/g, '').toUpperCase() === cnpjN);
    const porCodigo = new Map(prods.filter(p => p.codigo).map(p => [String(p.codigo).trim().toUpperCase(), p]));
    itens.forEach(it => {
      const v = meusVinc.find(x => x.codigo_fornecedor === it.codigo);
      const p = v ? prods.find(x => x.id === v.produto_id) : porCodigo.get(String(it.codigo || '').trim().toUpperCase());
      const f = v ? { fator: Number(v.fator) || 1, origem: 'vinculo' } : fatorSugerido(it);
      escolhas[it.n] = { n: it.n, entrar: true, produto_id: p?.id || '', criar: !p, codigo: it.codigo, descricao: it.descricao,
        unidade: unidadeProduto(it, f.fator), fator: f.fator, origemFator: f.origem, precisaFator: !!f.precisa, fatorConferido: !f.precisa };
    });
    const podeEstoque = n.situacao === 'autorizada' && !n.estoque_lancado && ['nova', 'conferida', 'lancada', 'ja_lancada'].includes(n.status);
    const desenharItens = () => {
      itensBox.innerHTML = `<h4>Itens da nota (${itens.length})</h4>
        ${n.estoque_lancado ? '<p><span class="tag verde">Estoque já lançado</span></p>' : podeEstoque ? `<label class="check"><input type="checkbox" data-est ${estoqueLigado ? 'checked' : ''}> Dar entrada destes itens no estoque</label>` : ''}
        <datalist id="dl-prod">${estoqueLigado ? prods.map(p => `<option value="${esc((p.codigo ? p.codigo + ' · ' : '') + p.descricao)}"></option>`).join('') : ''}</datalist>
        <div class="tabela-wrap"><table><thead><tr>${estoqueLigado ? '<th>Entrar</th>' : ''}<th>Código</th><th>Descrição</th><th>CFOP</th><th class="num">Qtd</th><th>Un</th><th class="num">Custo total</th>
          ${estoqueLigado ? '<th>Produto no Tudocar</th><th class="num">Fator</th>' : ''}</tr></thead><tbody>
        ${itens.map(it => { const e = escolhas[it.n]; const p = prods.find(x => x.id === e.produto_id);
          return `<tr>${estoqueLigado ? `<td><input type="checkbox" data-ent="${esc(it.n)}" ${e.entrar ? 'checked' : ''}></td>` : ''}
          <td>${esc(it.codigo)}</td><td>${esc(it.descricao)}</td><td>${esc(it.cfop)}</td><td class="num">${N(it.quantidade)}</td><td>${esc(it.unidade)}</td><td class="num">${R$(it.custo_total ?? it.valor)}</td>
          ${estoqueLigado ? `<td><input list="dl-prod" data-prod="${esc(it.n)}" placeholder="Novo: ${esc(it.descricao)}" value="${p ? esc((p.codigo ? p.codigo + ' · ' : '') + p.descricao) : ''}" style="min-width:240px">
            <div class="suave" style="font-size:.85em">${p ? 'ligado ao produto existente' : 'será cadastrado como produto novo'}</div></td>
            <td class="num"><input data-fat="${esc(it.n)}" value="${e.precisaFator && !e.fatorConferido ? '' : N(e.fator)}" style="width:60px;text-align:right${e.precisaFator && !e.fatorConferido ? ';border-color:#dc2626' : ''}" title="Quantas unidades do Tudocar vêm em 1 unidade da nota">
              ${notaFator(it, e)}</td>` : ''}</tr>`; }).join('')}
        </tbody></table></div>
        ${!n.estoque_lancado && podeEstoque && ['lancada', 'ja_lancada'].includes(n.status) && estoqueLigado ? '<button class="btn primario" data-so-est>Dar entrada no estoque</button>' : ''}`;
      const ch = itensBox.querySelector('[data-est]');
      if (ch) ch.onchange = () => { estoqueLigado = ch.checked; desenharItens(); };
      itensBox.querySelectorAll('[data-ent]').forEach(x => x.onchange = () => { escolhas[x.dataset.ent].entrar = x.checked; });
      itensBox.querySelectorAll('[data-fat]').forEach(x => x.onchange = () => {
        const e = escolhas[x.dataset.fat], it = itens.find(i => i.n === x.dataset.fat);
        Object.assign(e, { fator: numero(x.value) || 1, origemFator: 'manual', fatorConferido: true });
        if (!e.produto_id) e.unidade = unidadeProduto(it, e.fator);
        desenharItens();
      });
      itensBox.querySelectorAll('[data-prod]').forEach(x => x.onchange = () => {
        const p = prods.find(pp => (pp.codigo ? pp.codigo + ' · ' : '') + pp.descricao === x.value);
        Object.assign(escolhas[x.dataset.prod], { produto_id: p?.id || '', criar: !p });
        desenharItens();
      });
      const so = itensBox.querySelector('[data-so-est]');
      if (so) so.onclick = async () => {
        const sel = Object.values(escolhas).filter(e => e.entrar);
        try { exigirFatores(sel, itens); } catch (e) { return erro(e); }
        if (!(await confirmarEstoque(sel))) return;
        try { const k = await rpc('fn_nfe_entrada_estoque', { p_id: n.id, p_itens: sel }); toast(`${k} item(ns) com entrada no estoque.`, 'ok'); } catch (e) { erro(e); }
      };
    };
    desenharItens();
  }

  // --- ações
  const acoes = c.querySelector('[data-acoes]');
  const botao = (txt, cls, fn) => { const b = h(`<button class="btn ${cls}">${esc(txt)}</button>`); b.onclick = async () => { b.disabled = true; try { await fn(); } catch (e) { erro(e); } finally { b.disabled = false; } }; acoes.appendChild(b); };
  if (aberta) {
    botao('Ignorar nota', 'perigo', async () => {
      const m = await perguntar('Ignorar nota', 'Motivo (ex.: nota de outra empresa, devolução, remessa em garantia):', { minimo: 5 });
      if (m) { await rpc('fn_nfe_marcar', { p_id: n.id, p_status: 'ignorada', p_obs: 'Ignorada: ' + m }); toast('Nota ignorada.', 'ok'); }
    });
    botao('Já está lançada (OI)', '', async () => {
      const m = await perguntar('Já está no contas a pagar', 'Onde ela já está lançada? (ex.: histórico do Oficina Inteligente, parcela de 10/12)', { minimo: 5 });
      if (m) { await rpc('fn_nfe_ja_lancada', { p_id: n.id, p_categoria: c.querySelector('[data-cat]')?.value || null, p_obs: m }); toast('Marcada como já lançada. Nenhuma parcela nova foi criada.', 'ok'); }
    });
    if (n.status === 'nova') botao('Marcar como conferida', '', async () => { await rpc('fn_nfe_marcar', { p_id: n.id, p_status: 'conferida' }); toast('Conferida.', 'ok'); });
    if (n.situacao === 'autorizada') botao('Lançar no contas a pagar', 'primario', async () => {
      const cat = c.querySelector('[data-cat]').value;
      if (!cat) throw new Error('Escolha a categoria.');
      const parc = parcelas.map(p => ({ numero: p.numero || '', vencimento: p.vencimento, valor: Number(p.valor) }));
      if (parc.some(p => !p.vencimento || !(p.valor > 0))) throw new Error('Confira vencimento e valor de todas as parcelas.');
      const sel = estoqueLigado ? Object.values(escolhas).filter(e => e.entrar) : [];
      if (dups.some(x => x.forte) && !(await confirmar('Esta nota parece já estar no contas a pagar (histórico do Oficina Inteligente). Lançar mesmo assim e gerar parcelas novas?', 'Possível pagamento em dobro'))) return;
      exigirFatores(sel, itens);
      if (sel.length && !(await confirmarEstoque(sel))) return;
      const total = parc.reduce((s, p) => s + p.valor, 0);
      if (!sel.length && !(await confirmar(`Gerar ${parc.length} parcela(s) no contas a pagar, total ${R$(total)}, para ${n.emitente}?`))) return;
      const r = await rpc('fn_nfe_lancar', { p_id: n.id, p_categoria: cat, p_parcelas: parc, p_itens: sel });
      toast(`Lançada: ${r.parcelas} parcela(s)${r.itens_estoque ? `, ${r.itens_estoque} item(ns) no estoque` : ''}.`, 'ok');
    });
  }
  if (n.status === 'ignorada') botao('Voltar para conferir', '', async () => { await rpc('fn_nfe_marcar', { p_id: n.id, p_status: 'nova', p_obs: 'Voltou para conferir' }); toast('Ok.', 'ok'); });
  botao('Fechar', 'fantasma', async () => fecharModal());
  return c;
}

// ===================== fator de conversão (caixa -> unidade) =====================
// Unidade de caixa/pacote com a quantidade junto: CX24, CX 12, CX/24, CX C/24, PCT10, FD6, KIT4, DZ (12)...
const UN_EMBALAGEM = /^(CX|CXA|CAIXA|PCT|PC|PT|PACOTE|FD|FARDO|EMB|KIT|JG|BD|BALDE|GL|DP|DS|DISPLAY)$/;
function fatorSugerido(it) {
  const un = String(it.unidade || '').toUpperCase().replace(/\s+/g, ' ').trim();
  const m = un.match(/^([A-Z]+)\s*(?:[\/\-.]|C\/|COM)?\s*(\d{1,4})$/);
  if (m && UN_EMBALAGEM.test(m[1]) && Number(m[2]) > 1) return { fator: Number(m[2]), origem: `unidade ${un}` };
  if (un === 'DZ' || un === 'DUZIA') return { fator: 12, origem: 'dúzia' };
  // unidade tributável diferente da comercial (ex.: 1 CX comercial = 24 UN tributáveis)
  const qc = Number(it.quantidade), qt = Number(it.quantidade_trib);
  if (it.unidade_trib && String(it.unidade_trib).toUpperCase() !== un && qc > 0 && qt > qc) {
    const r = qt / qc;
    if (Math.abs(r - Math.round(r)) < 0.0001) return { fator: Math.round(r), origem: `${N(qc)} ${un} = ${N(qt)} ${String(it.unidade_trib).toUpperCase()}` };
  }
  if (/^(CX|CXA|CAIXA|PCT|PACOTE|FD|FARDO|DISPLAY)$/.test(un)) return { fator: 1, origem: '', precisa: true };   // caixa sem quantidade: perguntar (jogo e kit ficam como 1)
  return { fator: 1, origem: '' };
}
// Produto novo cadastrado pela unidade de venda: se a nota vem em caixa e o fator é > 1, o produto é por unidade.
const unidadeProduto = (it, fator) => (fator > 1 ? 'UN' : (it.unidade || 'UN'));
function notaFator(it, e) {
  const custo = Number(it.custo_total ?? it.valor ?? 0), qtd = Number(it.quantidade || 0) * (e.fator || 1);
  const unit = qtd > 0 ? `<div class="suave" style="font-size:.85em;white-space:nowrap">${N(qtd)} un · ${R$(custo / qtd)}/un</div>` : '';
  if (e.precisaFator && !e.fatorConferido) return `<div style="font-size:.85em;color:#dc2626;white-space:nowrap">unidade ${esc(it.unidade)}: informe quantas vêm</div>`;
  if (e.fator > 1 && e.origemFator && e.origemFator !== 'manual') {
    return `<div style="font-size:.85em;color:#b45309;white-space:nowrap">${e.origemFator === 'vinculo' ? 'fator das notas anteriores' : 'sugerido: ' + esc(e.origemFator)}</div>` + unit;
  }
  return e.fator > 1 ? unit : '';
}
function exigirFatores(sel, itens) {
  const faltam = sel.filter(e => e.precisaFator && !e.fatorConferido);
  if (faltam.length) {
    throw new Error('Informe o fator (quantas unidades vêm em cada caixa) dos itens: ' +
      faltam.map(e => itens.find(i => i.n === e.n)?.descricao || e.n).join('; ') + '. Se for 1 mesmo, digite 1 no campo Fator.');
  }
}

function confirmarEstoque(sel) {
  const novos = sel.filter(e => !e.produto_id).length;
  return confirmar(`Dar entrada de ${sel.length} item(ns) no estoque?${novos ? ` ${novos} produto(s) novo(s) serão cadastrados.` : ''}`, 'Entrada no estoque');
}

// ===================== XML enviado à mão =====================
// O usuário escolhe um ou mais arquivos .xml de NF-e autorizada. A função nfe-dfe confere (nota autorizada,
// destinatário = CNPJ da empresa) e grava como nota completa; daí segue a conferência e o lançamento normais.
// Não consulta a SEFAZ e não precisa do PC da loja.
const SIT_XML = { nova: ['Nova', 'verde'], completada: ['XML completou o resumo', 'verde'], ja_existia: ['Já estava no sistema', 'cinza'], erro: ['Não entrou', 'vermelho'] };
function importarXml(abrir) {
  const resultados = [];
  abrirModal({ titulo: 'Importar XML de nota de compra', largo: true, corpo: `
    <p>Escolha o(s) arquivo(s) <b>.xml</b> da NF-e de compra. Serve o XML baixado do <b>Oficina Inteligente</b> (Monitor SEFAZ),
    o que o fornecedor manda por e-mail ou o do portal da NF-e.</p>
    <p class="suave">Só entram notas <b>autorizadas</b> e emitidas <b>para o CNPJ da Tudocar</b>. Se a nota já estiver aqui, nada é duplicado.
    A importação não consulta a SEFAZ, então não gasta o limite de 1 consulta por hora.</p>
    <label>Arquivos XML<input type="file" accept=".xml,text/xml,application/xml" multiple data-arqs></label>
    <div data-res style="margin-top:10px"></div>`,
    botoes: [{ texto: 'Fechar' }, { texto: 'Importar', classe: 'primario', acao: async c => {
      const arqs = [...c.querySelector('[data-arqs]').files];
      if (!arqs.length) throw new Error('Escolha pelo menos um arquivo .xml.');
      const box = c.querySelector('[data-res]');
      for (const [i, arq] of arqs.entries()) {
        box.innerHTML = `<div class="suave">Importando ${i + 1} de ${arqs.length}: ${esc(arq.name)}…</div>` + tabela();
        try {
          if (arq.size > 2_500_000) throw new Error('Arquivo grande demais para um XML de NF-e.');
          const r = await funcao('importar_xml', { xml: await arq.text() });
          if (!r.ok) throw new Error(r.motivo || 'Não foi possível importar.');
          resultados.unshift({ arquivo: arq.name, ...r });
        } catch (e) { resultados.unshift({ arquivo: arq.name, situacao: 'erro', motivo: e.message }); }
      }
      c.querySelector('[data-arqs]').value = '';
      const ok = resultados.filter(x => x.situacao !== 'erro').length;
      box.innerHTML = tabela() + (ok ? `<p class="suave">Clique numa nota para conferir e lançar. Se ela não aparecer na lista, confira o filtro de datas (emissão).</p>` : '');
      ligar(box);
      toast(`${ok} de ${arqs.length} XML importado(s).`, ok === arqs.length ? 'ok' : 'erro');
      return false;   // deixa a janela aberta com o resultado
    } }] });
  function tabela() {
    return tabelaHTML(resultados, [
      { t: 'Arquivo', v: x => esc(x.arquivo) },
      { t: 'Resultado', v: x => { const [t, cor] = SIT_XML[x.situacao] || [x.situacao, 'cinza']; return `<span class="tag ${cor}">${t}</span>${x.motivo ? `<div class="suave" style="font-size:.85em">${esc(x.motivo)}</div>` : ''}`; } },
      { t: 'Fornecedor', v: x => esc(x.emitente || '') }, { t: 'NF', v: x => esc(x.numero || '') },
      { t: 'Emissão', v: x => x.emissao ? dataBR(x.emissao) : '' }, { t: 'Valor', v: x => x.valor != null ? R$(x.valor) : '', num: true }
    ], { clicavel: true, vazio: 'Nenhum arquivo importado ainda.' });
  }
  function ligar(box) {
    box.querySelectorAll('tbody tr').forEach(tr => tr.onclick = async () => {
      const x = resultados[tr.dataset.i];
      if (!x?.chave) return;
      try { const n = await q(sb.from('nfe_recebidas').select('id').eq('chave', x.chave).single()); abrir(n.id); } catch (e) { erro(e); }
    });
  }
}

// Gera a chave do PC da loja (mostrada uma vez) e mostra como instalar o programa-ponte.
async function instalarPc(c, reinstalar) {
  if (!(await confirmar(reinstalar ? 'Gerar um novo código? O programa já instalado no PC da loja para de funcionar até ser instalado de novo com o código novo.'
    : 'Gerar o código de instalação do programa do PC da loja?'))) return;
  let chave;
  try { chave = await rpc('fn_nfe_agente_gerar_chave'); } catch (e) { return erro(e); }
  const codigo = btoa(JSON.stringify({ u: CONFIG.url, k: CONFIG.key, c: chave, cnpj: c.cnpj }));
  const comando = 'powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://tudocar.pages.dev/agente/instalar.ps1 | iex"';
  abrirModal({ titulo: 'Instalar no PC da loja', largo: true, corpo: `
    <p>Faça no <b>PC da loja</b> (o que fica ligado durante o expediente), entrando no Windows com o usuário de sempre:</p>
    <ol>
      <li>Aperte <b>Windows + R</b>, digite <b>powershell</b> e aperte Enter.</li>
      <li>Copie e cole este comando na janela azul e aperte Enter:
        <div style="display:flex;gap:6px;margin:6px 0"><input readonly value="${esc(comando)}" style="flex:1;font-family:monospace;font-size:12px" data-cmd>
        <button class="btn" data-copiar-cmd>Copiar</button></div></li>
      <li>Quando ele pedir, cole o <b>código de instalação</b> abaixo e aperte Enter:
        <div style="display:flex;gap:6px;margin:6px 0"><input readonly value="${esc(codigo)}" style="flex:1;font-family:monospace;font-size:12px" data-cod>
        <button class="btn" data-copiar-cod>Copiar</button></div></li>
      <li>Se o certificado da empresa ainda não estiver no Windows desse PC, ele pede o arquivo <b>.pfx</b> e a senha (digitada lá, no PC).</li>
    </ol>
    ${aviso('O código vale como uma senha do PC: aparece só agora e não deve ser enviado por WhatsApp ou e-mail. Se perder, gere outro.')}
    <p class="suave">O programa só leva os pedidos de consulta do Tudocar até a SEFAZ com o certificado da empresa. Não emite nota e não mexe no Oficina Inteligente.
    Quando estiver ligado, aparece "PC da loja: conectado" nesta tela.</p>`,
    botoes: [{ texto: 'Fechar' }],
    aoAbrir: (m) => {
      const copiar = async (sel) => { try { await navigator.clipboard.writeText(m.querySelector(sel).value); toast('Copiado.', 'ok'); } catch (e) { m.querySelector(sel).select(); } };
      m.querySelector('[data-copiar-cmd]').onclick = () => copiar('[data-cmd]');
      m.querySelector('[data-copiar-cod]').onclick = () => copiar('[data-cod]');
    } });
}
