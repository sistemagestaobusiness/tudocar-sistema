// Gera app/js/config.js na hora da publicação, a partir das variáveis de ambiente
// cadastradas na Cloudflare Pages (Settings → Variables and Secrets).
// Assim o endereço e a chave do Supabase não ficam no repositório público.
import { writeFileSync } from 'node:fs';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_KEY;
if (!url || !key) {
  console.error('Faltam as variáveis SUPABASE_URL e SUPABASE_KEY na Cloudflare Pages.');
  process.exit(1);
}
if (/service_role|sb_secret_/i.test(key)) {
  console.error('SUPABASE_KEY deve ser a chave publicável (sb_publishable_...), nunca a chave secreta.');
  process.exit(1);
}

const config = {
  url,
  key,
  empresa: process.env.EMPRESA || 'Centro Automotivo Tudocar',
  fuso: process.env.FUSO || 'America/Sao_Paulo'
};
writeFileSync('app/js/config.js', `export const CONFIG = ${JSON.stringify(config, null, 2)};\n`);
console.log('config.js gerado.');
