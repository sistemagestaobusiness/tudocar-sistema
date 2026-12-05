// Certificado A1 (.pfx) e assinatura XML (XMLDSig RSA-SHA1, C14N) do evento de manifestação.
// Nada aqui grava ou registra a senha nem a chave privada.
import forge from 'node-forge';

// Erro cuja mensagem pode ir para a tela. Qualquer outro erro vira mensagem genérica (sem detalhe interno).
export class ErroAmigavel extends Error {}

export type Certificado = {
  keyPem: string;      // chave privada PKCS#8 (só em memória)
  certPem: string;     // certificado da empresa
  chainPem: string;    // certificado + cadeia, para o TLS
  certB64: string;     // DER em base64, para o KeyInfo da assinatura
  cnpj: string | null;
  titular: string;
  validade: string;    // ISO
  inicio: string;
  privateKey: forge.pki.rsa.PrivateKey;
};

const OID_CNPJ = '2.16.76.1.3.3'; // ICP-Brasil: CNPJ da pessoa jurídica titular

function cnpjDoCertificado(cert: forge.pki.Certificate): string | null {
  const cn = String(cert.subject.getField('CN')?.value || '');
  const m = cn.match(/:([0-9A-Z]{14})\s*$/);
  if (m) return m[1];
  const ext: any = cert.getExtension('subjectAltName');
  if (ext?.value) {
    // procura o OID 2.16.76.1.3.3 nos bytes do SAN e pega o texto de 14 posições que vem logo depois
    const oid = forge.asn1.oidToDer(OID_CNPJ).getBytes();
    const pos = ext.value.indexOf(oid);
    if (pos >= 0) {
      const resto = ext.value.slice(pos + oid.length, pos + oid.length + 40);
      const mm = resto.match(/[0-9A-Z]{14}/);
      if (mm) return mm[0];
    }
  }
  return null;
}

export function abrirPfx(pfxBase64: string, senha: string): Certificado {
  let p12: forge.pkcs12.Pkcs12Pfx;
  try {
    const der = forge.util.decode64(pfxBase64.replace(/\s/g, ''));
    p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(der), false, senha);
  } catch (_e) {
    throw new ErroAmigavel('Não foi possível abrir o certificado: confira se o arquivo é o .pfx (A1) e se a senha está correta.');
  }
  const chaves = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] || []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || []),
  ];
  const certs = (p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || []).map((b) => b.cert!).filter(Boolean);
  const key = chaves.map((b) => b.key as forge.pki.rsa.PrivateKey).find(Boolean);
  if (!key) throw new ErroAmigavel('O arquivo não tem a chave privada do certificado.');
  const meu = certs.find((c) => (c.publicKey as forge.pki.rsa.PublicKey).n.equals(key.n));
  if (!meu) throw new ErroAmigavel('O arquivo não tem o certificado da chave privada.');
  const cadeia = [meu, ...certs.filter((c) => c !== meu)];
  const keyPem = forge.pki.privateKeyInfoToPem(forge.pki.wrapRsaPrivateKey(forge.pki.privateKeyToAsn1(key)));
  const certPem = forge.pki.certificateToPem(meu);
  return {
    keyPem,
    certPem,
    chainPem: cadeia.map((c) => forge.pki.certificateToPem(c)).join(''),
    certB64: forge.util.encode64(forge.asn1.toDer(forge.pki.certificateToAsn1(meu)).getBytes()),
    cnpj: cnpjDoCertificado(meu),
    titular: String(meu.subject.getField('CN')?.value || ''),
    validade: meu.validity.notAfter.toISOString(),
    inicio: meu.validity.notBefore.toISOString(),
    privateKey: key,
  };
}

const escTexto = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#xD;');

// Hora oficial com fuso, no formato AAAA-MM-DDThh:mm:ss-03:00 (Brasília)
export function agoraBrasilia(d = new Date()): string {
  const t = new Date(d.getTime() - 3 * 3600_000).toISOString().slice(0, 19);
  return t + '-03:00';
}

// Monta o evento 210210 (Ciência da Operação) já assinado. O infEvento é escrito na forma canônica (C14N),
// com o namespace da NF-e declarado nele mesmo, para o hash bater com o que a SEFAZ calcula.
export function eventoCienciaAssinado(cert: Certificado, p: { chave: string; cnpj: string; tpAmb: number; dhEvento?: string; nSeq?: number }) {
  const nSeq = p.nSeq ?? 1;
  const id = `ID210210${p.chave}${String(nSeq).padStart(2, '0')}`;
  const doc = /^\d{11}$/.test(p.cnpj) ? `<CPF>${p.cnpj}</CPF>` : `<CNPJ>${p.cnpj}</CNPJ>`;
  const infEvento = `<infEvento xmlns="http://www.portalfiscal.inf.br/nfe" Id="${id}"><cOrgao>91</cOrgao><tpAmb>${p.tpAmb}</tpAmb>${doc}` +
    `<chNFe>${p.chave}</chNFe><dhEvento>${p.dhEvento ?? agoraBrasilia()}</dhEvento><tpEvento>210210</tpEvento><nSeqEvento>${nSeq}</nSeqEvento>` +
    `<verEvento>1.00</verEvento><detEvento versao="1.00"><descEvento>${escTexto('Ciencia da Operacao')}</descEvento></detEvento></infEvento>`;
  const md = forge.md.sha1.create();
  md.update(infEvento, 'utf8');
  const digest = forge.util.encode64(md.digest().getBytes());
  const signedInfoCorpo = `<CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"></CanonicalizationMethod>` +
    `<SignatureMethod Algorithm="http://www.w3.org/2000/09/xmldsig#rsa-sha1"></SignatureMethod>` +
    `<Reference URI="#${id}"><Transforms><Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"></Transform>` +
    `<Transform Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"></Transform></Transforms>` +
    `<DigestMethod Algorithm="http://www.w3.org/2000/09/xmldsig#sha1"></DigestMethod><DigestValue>${digest}</DigestValue></Reference>`;
  // forma canônica do SignedInfo: herda o namespace xmldsig do elemento Signature
  const signedInfoC14n = `<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#">${signedInfoCorpo}</SignedInfo>`;
  const mdS = forge.md.sha1.create();
  mdS.update(signedInfoC14n, 'utf8');
  const assinatura = forge.util.encode64(cert.privateKey.sign(mdS));
  const signature = `<Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignedInfo>${signedInfoCorpo}</SignedInfo>` +
    `<SignatureValue>${assinatura}</SignatureValue><KeyInfo><X509Data><X509Certificate>${cert.certB64}</X509Certificate></X509Data></KeyInfo></Signature>`;
  return { id, xml: `<evento xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.00">${infEvento}${signature}</evento>` };
}
