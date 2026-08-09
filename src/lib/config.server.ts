import process from "node:process";

// Server-only config. The .server.ts suffix prevents Vite from bundling
// this file into the client — values here never reach the browser.
//
// On Cloudflare Workers, env binds at REQUEST time. Module-scope reads
// (e.g. `const x = process.env.X`) resolve to undefined — always read
// process.env INSIDE a function or handler.
//
// When to use which env-access pattern:
//   - .server.ts module (this file): server-only helpers reused across
//     handlers. Wrap reads in a function so they run per-request.
//   - inline process.env inside a createServerFn handler: one-off reads
//     not reused elsewhere.
//   - import.meta.env.VITE_FOO: PUBLIC config readable from both client
//     and server (analytics IDs, public URLs). Define in .env with the
//     VITE_ prefix. Never put secrets here — they ship to the browser.

/**
 * Lê uma env tratando string vazia como ausente. Painéis de deploy (EasyPanel,
 * Docker Compose com `${VAR:-}`) entregam "" quando a variável não foi
 * preenchida — e `??` não substitui "" porque string vazia não é nullish.
 */
function env(name: string): string | undefined {
  const raw = process.env[name];
  return raw && raw.trim() !== "" ? raw.trim() : undefined;
}

export function getServerConfig() {
  return {
    nodeEnv: process.env.NODE_ENV,
    // Add server-only values here, e.g.:
    //   databaseUrl: process.env.DATABASE_URL,
    //   stripeSecretKey: process.env.STRIPE_SECRET_KEY,
  };
}

/**
 * Configuração da planilha oficial do dashboard (Google Sheets alimentado
 * pelo Stract.io). Todos os valores podem ser sobrescritos por variáveis de
 * ambiente para apontar para outra planilha sem recompilar.
 *
 * Abas (gids) da planilha atual:
 *   - vendas        (OUTCOME_SALES)      → funil completo: leads, carrinho, compra, faturamento
 *   - engajamento   (OUTCOME_ENGAGEMENT) → vídeo/thruplay
 *   - reconhecimento(OUTCOME_AWARENESS)  → alcance
 */
export function getSheetsConfig() {
  return {
    spreadsheetId: env("SHEETS_SPREADSHEET_ID") ?? "1lm-JkDC1BEFYcVwKOnTFGlE9n3AJX8_FVkMGdfsUyU8",
    gids: {
      vendas: env("SHEETS_GID_VENDAS") ?? "1740879822",
      engajamento: env("SHEETS_GID_ENGAJAMENTO") ?? "1531908467",
      reconhecimento: env("SHEETS_GID_RECONHECIMENTO") ?? "987627349",
    },
  };
}

/**
 * Fonte de dados ativa do dashboard:
 *   - "sheets" (padrão): Google Sheets alimentado pelo Stract.io
 *   - "meta": Meta Marketing API direto na fonte
 */
export function getDataSource(): "sheets" | "meta" {
  return env("DATA_SOURCE")?.toLowerCase() === "meta" ? "meta" : "sheets";
}

/**
 * Credenciais da Meta Marketing API. O token é de system user (não expira,
 * escopo ads_read) — configurado no .env local e nas variáveis do EasyPanel
 * em produção. Nunca usar prefixo VITE_ aqui: isso vazaria o token pro browser.
 */
/**
 * Banco de vendas do site (Supabase/Postgres) — SOMENTE LEITURA.
 *
 * A Meta só enxerga as vendas que consegue atribuir a um anúncio; o total real
 * de ingressos vendidos vive no banco do checkout. Ler os dois lado a lado é o
 * que revela o tamanho da diferença entre venda paga e venda orgânica.
 *
 * Sem `SALES_DATABASE_URL` o card simplesmente não aparece — o resto do
 * dashboard continua funcionando normalmente.
 */
export function getSalesDatabaseUrl(): string | undefined {
  return env("SALES_DATABASE_URL");
}

export function getMetaConfig() {
  const accessToken = env("META_ACCESS_TOKEN");
  // Aceita tanto "act_123..." quanto só o número — a URL monta o prefixo.
  const adAccountId = env("META_AD_ACCOUNT_ID")?.replace(/^act_/, "");
  const faltando = [
    !accessToken && "META_ACCESS_TOKEN",
    !adAccountId && "META_AD_ACCOUNT_ID",
  ].filter(Boolean);
  if (faltando.length > 0) {
    throw new Error(
      `Meta Marketing API não configurada: defina ${faltando.join(" e ")}. ` +
        `Com DATA_SOURCE=meta essas variáveis são obrigatórias (ver .env.example).`,
    );
  }
  return {
    accessToken: accessToken as string,
    adAccountId: adAccountId as string,
    apiVersion: env("META_API_VERSION") ?? "v23.0",
    /** Data inicial da busca. Sem isso o Meta devolve só os últimos ~30 dias. */
    since: env("META_SINCE") ?? "2026-01-01",
  };
}
