// Comunicação com os serviços do Ambiente Nacional (SOAP 1.2 com certificado do cliente / mTLS).
// Só CONSULTA (Distribuição DF-e) e o evento de Ciência da Operação. Nada de emissão.
import type { SupabaseClient } from '@supabase/supabase-js';
import { type Certificado, ErroAmigavel } from './cert.ts';

export const URL_DIST = {
  1: 'https://www1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx',
  2: 'https://hom1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx',
} as const;
// Recepção de eventos do Ambiente Nacional (cOrgao 91). Tenta o primeiro endereço; se não conectar, o segundo.
export const URL_EVENTO = {
  1: ['https://www.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx', 'https://www1.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx'],
  2: ['https://hom1.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx'],
} as const;

// O servidor da SEFAZ pede o certificado do cliente por RENEGOCIAÇÃO TLS (depois do pedido HTTP).
// O runtime da Edge Function (rustls) não faz renegociação; por isso o pedido sai pelo PC da loja:
// a função grava o pedido pronto em nfe_fila, o programa do PC envia com o certificado do Windows e devolve a resposta.
// Cada pedido é enviado no máximo uma vez: se o PC não pegar em 30 s, ele expira e não sai mais.
export type Resposta = { status: number; corpo: string; via: string };
const ESPERA_RESPOSTA_MS = 40_000;
const PC_LIGADO_MS = 2.5 * 60_000;   // o PC dá sinal de vida a cada minuto

let db: SupabaseClient;
export function usarBanco(cli: SupabaseClient) { db = cli; }

// Confere se o programa do PC da loja deu sinal de vida há pouco. Se não, nada é reservado nem enviado.
export async function exigirPcLigado() {
  const { data, error } = await db.from('nfe_agente').select('ultimo_contato, chave_criada_em').eq('id', 1).maybeSingle();
  if (error) { console.error('nfe_agente:', error.message); throw new ErroAmigavel('Falha ao ler o sistema. Tente de novo.'); }
  if (!data?.chave_criada_em) throw new ErroAmigavel('O programa do PC da loja ainda não foi instalado. Gere a chave do PC na tela e instale o programa.');
  const ult = data.ultimo_contato ? new Date(data.ultimo_contato).getTime() : 0;
  if (Date.now() - ult > PC_LIGADO_MS) {
    const quando = ult ? new Date(ult).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : 'nunca';
    throw new ErroAmigavel(`O programa do PC da loja não está ligado (último contato: ${quando}). Ligue o PC da loja e tente de novo.`);
  }
}

async function enviar(metodo: 'GET' | 'POST', url: string, corpo: string | null, action: string | null): Promise<Resposta> {
  const { data: t, error } = await db.from('nfe_fila').insert({ metodo, url, action, corpo }).select('id').single();
  if (error || !t) { console.error('nfe_fila insert:', error?.message); throw new ErroAmigavel('Falha ao gravar no sistema. Tente de novo.'); }
  const limite = Date.now() + ESPERA_RESPOSTA_MS;
  while (Date.now() < limite) {
    await new Promise((r) => setTimeout(r, 1000));
    const { data: f } = await db.from('nfe_fila').select('estado, resposta_status, resposta, erro').eq('id', t.id).single();
    if (f?.estado === 'respondido') {
      if (f.erro && !f.resposta_status) { console.error('PC da loja:', f.erro); throw new ErroAmigavel('O PC da loja não conseguiu falar com a SEFAZ: ' + String(f.erro).slice(0, 200)); }
      return { status: f.resposta_status, corpo: f.resposta || '', via: 'PC da loja' };
    }
  }
  // não volta mais: se o PC ainda não pegou, o pedido não sai; se já pegou, a resposta atrasada é ignorada
  await db.from('nfe_fila').update({ estado: 'expirado' }).eq('id', t.id).in('estado', ['pendente', 'enviando']);
  throw new ErroAmigavel('O PC da loja não respondeu a tempo. Confira se ele está ligado e com internet.');
}

export async function postSoap(url: string, envelope: string, action: string | null, _c?: Certificado): Promise<Resposta> {
  return enviar('POST', url, envelope, action);
}

// Teste de conexão com o certificado: só baixa a descrição do serviço (?wsdl). Não é consulta de documentos.
export async function testarConexao(ambiente: 1 | 2, _c?: Certificado) {
  const r = await enviar('GET', URL_DIST[ambiente] + '?wsdl', null, null);
  return { ok: r.status === 200 && r.corpo.includes('nfeDistDFeInteresse'), status: r.status, via: r.via };
}

export function envelopeDist(p: { tpAmb: number; uf: string; cnpj: string; ultNSU?: string; chave?: string }) {
  const doc = /^\d{11}$/.test(p.cnpj) ? `<CPF>${p.cnpj}</CPF>` : `<CNPJ>${p.cnpj}</CNPJ>`;
  const pedido = p.chave ? `<consChNFe><chNFe>${p.chave}</chNFe></consChNFe>` : `<distNSU><ultNSU>${(p.ultNSU || '0').padStart(15, '0')}</ultNSU></distNSU>`;
  const dist = `<distDFeInt xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.01"><tpAmb>${p.tpAmb}</tpAmb><cUFAutor>${p.uf}</cUFAutor>${doc}${pedido}</distDFeInt>`;
  return `<?xml version="1.0" encoding="utf-8"?><soap12:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap12="http://www.w3.org/2003/05/soap-envelope">` +
    `<soap12:Body><nfeDistDFeInteresse xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe"><nfeDadosMsg>${dist}</nfeDadosMsg></nfeDistDFeInteresse></soap12:Body></soap12:Envelope>`;
}
export const ACTION_DIST = 'http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe/nfeDistDFeInteresse';

export function envelopeEvento(eventoXml: string) {
  const idLote = String(Date.now()).slice(-15);
  return `<?xml version="1.0" encoding="utf-8"?><soap12:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap12="http://www.w3.org/2003/05/soap-envelope">` +
    `<soap12:Body><nfeDadosMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4"><envEvento xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.00">` +
    `<idLote>${idLote}</idLote>${eventoXml}</envEvento></nfeDadosMsg></soap12:Body></soap12:Envelope>`;
}
export const ACTION_EVENTO = 'http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4/nfeRecepcaoEventoNF';
