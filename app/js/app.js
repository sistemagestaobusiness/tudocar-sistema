import { sb, estado, q, rpc, esc, h, toast, erro, criarCtx, iniciarTempoReal, pararTempoReal, aoVivo, abrirModal } from './core.js';
import { TELAS } from './telas/index.js';

const $ = s => document.querySelector(s);
let ctxAtual = null, batimento = null, ultimaAtividade = Date.now(), entrando = false;

// ===================== login =====================
function mostrarLogin(msg = '') {
  $('#app').classList.add('hidden');
  $('#login').classList.remove('hidden');
  $('#login-msg').textContent = msg;
  $('#login-mfa').classList.add('hidden');
  $('#btn-entrar').disabled = false;
}

$('#form-login').onsubmit = async ev => {
  ev.preventDefault();
  $('#login-msg').textContent = '';
  $('#btn-entrar').disabled = true;
  try {
    if (!$('#login-mfa').classList.contains('hidden')) { await verificarMfa(); return; }
    const { error } = await sb.auth.signInWithPassword({ email: $('#login-email').value.trim(), password: $('#login-senha').value });
    if (error) throw error;
    $('#login-senha').value = '';
    await iniciarSessao();
  } catch (e) {
    $('#login-msg').textContent = /Invalid login/i.test(e.message) ? 'E-mail ou senha incorretos.' : e.message;
  } finally { $('#btn-entrar').disabled = false; }
};

$('#btn-esqueci').onclick = async () => {
  const email = $('#login-email').value.trim();
  if (!email) { $('#login-msg').textContent = 'Digite seu e-mail acima e clique de novo.'; return; }
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  $('#login-msg').textContent = error ? error.message : 'Enviamos um link para redefinir a senha no seu e-mail.';
};

// ===== MFA (fica desligado ate o gestor ligar em Seguranca) =====
let mfaFator = null;
async function pedirMfa() {
  const { data } = await sb.auth.mfa.listFactors();
  const fator = (data?.totp || []).find(f => f.status === 'verified');
  if (fator) {
    mfaFator = fator.id;
    $('#login').classList.remove('hidden'); $('#app').classList.add('hidden');
    $('#login-mfa').classList.remove('hidden');
    $('#login-msg').textContent = 'Digite o código de 6 dígitos do app autenticador.';
    return;
  }
  // primeiro cadastro do app autenticador
  const { data: en, error } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Tudocar' });
  if (error) throw error;
  mfaFator = en.id;
  $('#login').classList.add('hidden');
  abrirModal({
    titulo: 'Cadastrar app autenticador',
    corpo: `<p>O gestor exigiu o código do app autenticador. Abra o Google Authenticator ou Microsoft Authenticator e leia o QR code:</p>
      <div style="text-align:center"><img src="${en.totp.qr_code}" alt="QR code" style="width:200px"></div>
      <label>Código de 6 dígitos<input id="mfa-cod" inputmode="numeric" maxlength="6"></label>`,
    botoes: [{ texto: 'Confirmar', classe: 'primario', acao: async c => { await verificarMfa(c.querySelector('#mfa-cod').value); } }]
  });
}
async function verificarMfa(codigo) {
  const code = (codigo || $('#login-codigo').value).trim();
  const { data: ch, error: e1 } = await sb.auth.mfa.challenge({ factorId: mfaFator });
  if (e1) throw e1;
  const { error: e2 } = await sb.auth.mfa.verify({ factorId: mfaFator, challengeId: ch.id, code });
  if (e2) throw new Error('Código inválido.');
  $('#login-codigo').value = '';
  $('#login-mfa').classList.add('hidden');
  await iniciarSessao();
}

// ===================== sessao =====================
async function iniciarSessao() {
  if (entrando) return; entrando = true;
  try {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return mostrarLogin();
    estado.user = session.user;
    const bloqueio = await rpc('fn_sessao_sinal');
    if (bloqueio === 'MFA_PENDENTE') { await pedirMfa(); return; }
    if (bloqueio) { await sb.auth.signOut(); return mostrarLogin(bloqueio); }
    await carregarPermissoes();
    $('#login').classList.add('hidden');
    $('#app').classList.remove('hidden');
    iniciarTempoReal();
    iniciarBatimento();
    if (window._tcPerm) window._tcPerm();
    window._tcPerm = aoVivo(['telas', 'usuarios', 'perfil_telas', 'usuario_telas_extra', 'perfis', 'seguranca_config'], async () => {
      try { await carregarPermissoes(); rota(true); } catch (e) { }
    });
    rota();
  } catch (e) {
    erro(e); await sb.auth.signOut(); mostrarLogin(e.message);
  } finally { entrando = false; }
}

async function carregarPermissoes() {
  estado.usuario = await q(sb.from('usuarios').select('*, perfis(nome, pagina_inicial)').eq('id', estado.user.id).single());
  estado.telas = await rpc('fn_minhas_telas');
  estado.listaTelas = await q(sb.from('telas').select('*').order('ordem'));
  // tela "filha" (ex.: Contas a receber) vale como a tela de origem nas verificações pode('financeiro')
  estado.telasBase = [...new Set(estado.listaTelas.filter(t => t.base && estado.telas.includes(t.codigo)).map(t => t.base))];
  const cfg = await q(sb.from('seguranca_config').select('chave, valor'));
  estado.cfg = Object.fromEntries(cfg.map(c => [c.chave, c.valor]));
  $('#usuario-nome').textContent = estado.usuario.nome || estado.usuario.email;
  $('#usuario-perfil').textContent = estado.usuario.perfis?.nome || estado.usuario.perfil;
  montarMenu();
}

// menu em grupos recolhíveis; o que fica aberto é guardado neste navegador
const GRUPOS_KEY = 'tc_menu_grupos';
const gruposAbertos = () => { try { return JSON.parse(localStorage.getItem(GRUPOS_KEY)) || {}; } catch (e) { return {}; } };
function montarMenu() {
  const menu = $('#menu'); menu.innerHTML = '';
  const abertos = gruposAbertos();
  const visiveis = estado.listaTelas.filter(t => !t.oculta && estado.telas.includes(t.codigo) && TELAS[t.codigo]);
  const grupos = [];
  visiveis.forEach(t => { let g = grupos.find(x => x.nome === t.grupo); if (!g) grupos.push(g = { nome: t.grupo, telas: [] }); g.telas.push(t); });
  grupos.forEach(g => {
    const sozinho = g.telas.length === 1 && g.nome === 'Início';
    const bloco = h(`<div class="menu-bloco${abertos[g.nome] === false ? ' fechado' : ''}" data-grupo="${esc(g.nome)}">
      ${sozinho ? '' : `<button type="button" class="menu-grupo"><span>${esc(g.nome)}</span><i class="seta">▾</i></button>`}
      <div class="menu-itens">${g.telas.map(t => `<a class="menu-item" href="#/${t.codigo}" data-tela="${t.codigo}">${esc(t.nome)}</a>`).join('')}</div></div>`);
    const b = bloco.querySelector('.menu-grupo');
    if (b) b.onclick = () => {
      const fechado = bloco.classList.toggle('fechado');
      const a = gruposAbertos(); a[g.nome] = !fechado; localStorage.setItem(GRUPOS_KEY, JSON.stringify(a));
    };
    menu.appendChild(bloco);
  });
}

function iniciarBatimento() {
  clearInterval(batimento);
  const minutos = () => Number(estado.cfg.sessao_inativa_min || 30);
  batimento = setInterval(async () => {
    if (Date.now() - ultimaAtividade > minutos() * 60000) return sair('Você saiu por inatividade.');
    try {
      const r = await rpc('fn_sessao_sinal');
      if (r) sair(r === 'MFA_PENDENTE' ? 'Entre novamente com o código do app.' : r);
    } catch (e) { /* sem internet: tenta no proximo */ }
  }, 60000);
}
['mousemove', 'keydown', 'click', 'touchstart', 'scroll'].forEach(ev => window.addEventListener(ev, () => { ultimaAtividade = Date.now(); }, { passive: true }));
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible' && estado.usuario) {
    ultimaAtividade = Date.now();
    try { const r = await rpc('fn_sessao_sinal'); if (r) sair(r); } catch (e) { }
  }
});

async function sair(msg = '') {
  clearInterval(batimento);
  if (ctxAtual) ctxAtual.destruir();
  pararTempoReal();
  try { await sb.rpc('fn_sessao_liberar'); } catch (e) { }
  await sb.auth.signOut();
  estado.usuario = null;
  mostrarLogin(msg);
}
$('#btn-sair').onclick = () => sair();
$('#btn-menu').onclick = () => document.querySelector('.lateral').classList.toggle('aberta');

// ===================== rotas =====================
async function rota(soPermissao = false) {
  if (!estado.usuario) return;
  let cod = location.hash.replace('#/', '').split('?')[0];
  if (!cod || !estado.telas.includes(cod) || !TELAS[cod]) {
    const ini = estado.usuario.perfis?.pagina_inicial;
    cod = estado.telas.includes(ini) ? ini : estado.telas.find(t => TELAS[t]);
    if (!cod) { $('#tela').innerHTML = '<div class="card">Seu perfil ainda não tem telas liberadas. Fale com o gestor.</div>'; return; }
    if (location.hash !== '#/' + cod) { location.hash = '#/' + cod; return; }
  }
  if (soPermissao && ctxAtual && ctxAtual.cod === cod) return;
  document.querySelectorAll('.menu-item').forEach(a => a.classList.toggle('ativo', a.dataset.tela === cod));
  document.querySelector(`.menu-item[data-tela="${cod}"]`)?.closest('.menu-bloco')?.classList.remove('fechado');
  document.querySelector('.lateral').classList.remove('aberta');
  const t = estado.listaTelas.find(x => x.codigo === cod);
  $('#titulo-tela').textContent = t?.nome || 'Centro Automotivo Tudocar';
  if (ctxAtual) ctxAtual.destruir();
  const cont = $('#tela'); cont.innerHTML = '<div class="vazio">Carregando…</div>';
  ctxAtual = criarCtx(cont); ctxAtual.cod = cod;
  try { await TELAS[cod](ctxAtual); } catch (e) { erro(e); }
}
window.addEventListener('hashchange', () => rota());

// ===================== inicio =====================
sb.auth.onAuthStateChange((ev) => {
  if (ev === 'SIGNED_OUT' && estado.usuario) { estado.usuario = null; mostrarLogin('Sessão encerrada.'); }
  if (ev === 'PASSWORD_RECOVERY') {
    abrirModal({ titulo: 'Nova senha', corpo: `<label>Digite a nova senha<input type="password" id="nova-senha" autocomplete="new-password"></label>`,
      botoes: [{ texto: 'Salvar', classe: 'primario', acao: async c => {
        const { error } = await sb.auth.updateUser({ password: c.querySelector('#nova-senha').value });
        if (error) throw error; toast('Senha alterada.', 'ok');
      } }] });
  }
});
(async () => {
  const { data: { session } } = await sb.auth.getSession();
  if (session) iniciarSessao(); else mostrarLogin();
})();
