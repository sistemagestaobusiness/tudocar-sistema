# Centro Automotivo Tudocar · Gestão

Sistema de gestão web (oficina, autopeças/balcão e estética) sobre Supabase.

- `app/` – telas (HTML + JavaScript, sem framework). É a pasta publicada.
- `sql/` – estrutura do banco, regras de segurança (RLS) e funções, na ordem de aplicação.
- `build.mjs` – gera `app/js/config.js` a partir das variáveis de ambiente na publicação.

## Publicação (Cloudflare Pages)

- Build command: `node build.mjs`
- Build output directory: `app`
- Variáveis (Settings → Variables and Secrets): `SUPABASE_URL` e `SUPABASE_KEY` (chave **publicável**).

Nenhuma senha, token ou chave secreta fica neste repositório. A proteção dos dados é feita no banco
(Row Level Security), não no navegador.
