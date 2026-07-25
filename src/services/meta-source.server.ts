// Fonte de dados alternativa — Meta Marketing API (direto na fonte, sem
// Stract.io/Google Sheets no meio.
//
// Vantagens sobre a planilha:
//   - contrato versionado: os campos vêm por nome, em JSON, sem parsing de CSV
//     nem heurística de número pt-BR
//   - `actions`/`action_values` vêm para TODA campanha, não só as de vendas —
//     o funil e o Connect Rate deixam de ser parciais
//   - dá acesso a thumbnail/preview de criativo, que a planilha não exporta
//
// Módulo server-only (.server.ts): o token nunca chega ao bundle do cliente.
import { getMetaConfig } from "@/lib/config.server";
import { build, type NormRow } from "@/services/normalize.server";
import type { SheetsData } from "@/types/sheets";

/** Mapeamento action_type do Meta → campo do NormRow.
 * Usamos os tipos `offsite_conversion.fb_pixel_*` (e não os agregados `omni_*`
 * ou `onsite_web_*`) para manter paridade exata com o que a planilha do Stract
 * exportava — os agregados contam as mesmas conversões por outras janelas e
 * inflariam os números na comparação lado a lado. */
const ACTION_MAP: Record<string, keyof NormRow> = {
  landing_page_view: "pageView",
  "offsite_conversion.fb_pixel_lead": "leads",
  "offsite_conversion.fb_pixel_add_to_cart": "addToCart",
  "offsite_conversion.fb_pixel_initiate_checkout": "initiateCheckout",
  "offsite_conversion.fb_pixel_purchase": "purchase",
};

/** action_type cujo valor monetário (action_values) vira faturamento. */
const REVENUE_ACTION = "offsite_conversion.fb_pixel_purchase";

interface ActionEntry {
  action_type: string;
  value: string;
}

interface InsightRow {
  date_start: string;
  campaign_name?: string;
  objective?: string;
  adset_name?: string;
  ad_name?: string;
  spend?: string;
  impressions?: string;
  reach?: string;
  clicks?: string;
  inline_link_clicks?: string;
  actions?: ActionEntry[];
  action_values?: ActionEntry[];
}

interface InsightsResponse {
  data?: InsightRow[];
  paging?: { next?: string };
  error?: { message: string; code: number; type: string };
}

/**
 * Códigos de erro do Meta que são transitórios (throttling / instabilidade) e
 * valem retry. O código 1 ("An unknown error occurred") aparece na prática
 * quando várias páginas são pedidas em rajada — a conta está no tier
 * `development_access`, cujo limite de tempo de CPU é baixo. Os demais são os
 * códigos oficiais de rate limit.
 */
const RETRIABLE_CODES = new Set([1, 2, 4, 17, 32, 341, 613]);

const MAX_RETRIES = 4;
/** Espera entre páginas: evita estourar o limite do tier de desenvolvimento. */
const PAGE_DELAY_MS = 1_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const FIELDS = [
  "date_start",
  "campaign_name",
  "objective",
  "adset_name",
  "ad_id",
  "ad_name",
  "spend",
  "impressions",
  "reach",
  "clicks",
  "inline_link_clicks",
  "actions",
  "action_values",
].join(",");

function n(raw: string | undefined): number {
  if (!raw) return 0;
  const v = parseFloat(raw);
  return isFinite(v) ? v : 0;
}

/** Soma os valores de um array de actions cujo action_type bate com `type`. */
function actionValue(entries: ActionEntry[] | undefined, type: string): number {
  if (!entries) return 0;
  let total = 0;
  for (const e of entries) {
    if (e.action_type === type) total += n(e.value);
  }
  return total;
}

/**
 * Busca uma página com retry e backoff exponencial. O tier
 * `development_access` derruba requisições em rajada com erros transitórios;
 * sem retry o dashboard falha de forma intermitente.
 */
async function fetchPage(url: string): Promise<InsightsResponse> {
  let lastError = "";

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (attempt > 0) {
      // 2s, 4s, 8s, 16s — dá tempo do Meta liberar a janela de rate limit.
      await sleep(2 ** attempt * 1_000);
    }

    let json: InsightsResponse;
    try {
      const res = await fetch(url);
      json = (await res.json()) as InsightsResponse;
      if (!json.error && !res.ok) {
        lastError = `HTTP ${res.status}`;
        continue;
      }
    } catch (e) {
      // Falha de rede: também vale retry.
      lastError = (e as Error).message;
      continue;
    }

    if (!json.error) return json;

    lastError = `(${json.error.code}) ${json.error.message}`;
    if (!RETRIABLE_CODES.has(json.error.code)) {
      throw new Error(`Meta Marketing API respondeu com erro ${lastError}`);
    }
  }

  throw new Error(
    `Meta Marketing API falhou após ${MAX_RETRIES + 1} tentativas. Último erro: ${lastError}`,
  );
}

/**
 * Percorre todas as páginas de insights. O Meta devolve no máximo `limit`
 * linhas por página e um cursor em `paging.next` — que já vem com o token e
 * todos os parâmetros embutidos, então basta seguir a URL.
 */
async function fetchAllPages(firstUrl: string): Promise<InsightRow[]> {
  const rows: InsightRow[] = [];
  let url: string | undefined = firstUrl;
  let page = 0;
  // Guarda contra loop infinito caso o cursor não avance.
  const MAX_PAGES = 200;

  while (url && page < MAX_PAGES) {
    if (page > 0) await sleep(PAGE_DELAY_MS);
    const json = await fetchPage(url);
    rows.push(...(json.data ?? []));
    url = json.paging?.next;
    page++;
  }

  return rows;
}

/** Converte uma linha de insight (nível anúncio, 1 dia) em NormRow. */
function toNormRow(r: InsightRow): NormRow {
  const row: NormRow = {
    data: r.date_start,
    campanha: r.campaign_name?.trim() || "(sem campanha)",
    objetivo: r.objective?.trim() ?? "",
    conjunto: r.adset_name?.trim() || "(sem conjunto)",
    anuncio: r.ad_name?.trim() || "(sem anúncio)",
    investimento: n(r.spend),
    impressoes: n(r.impressions),
    alcance: n(r.reach),
    cliques: n(r.clicks),
    linkClicks: n(r.inline_link_clicks),
    leads: 0,
    pageView: 0,
    addToCart: 0,
    initiateCheckout: 0,
    purchase: 0,
    faturamento: actionValue(r.action_values, REVENUE_ACTION),
    // A API entrega actions/action_values para toda campanha, então nenhuma
    // linha é parcial como acontecia com as abas da planilha.
    temFunil: true,
    temSessao: true,
  };

  for (const [actionType, field] of Object.entries(ACTION_MAP)) {
    const value = actionValue(r.actions, actionType);
    if (value > 0) (row[field] as number) = value;
  }

  return row;
}

// Cache em memória. Sem ele, cada carga de página dispara a busca completa
// (~35s e várias chamadas), o que estoura o rate limit do tier de
// desenvolvimento rapidamente. `inFlight` garante que requisições
// concorrentes compartilhem a mesma busca em vez de multiplicá-la.
const CACHE_TTL_MS = 15 * 60 * 1_000;
let cache: { data: SheetsData; at: number } | null = null;
let inFlight: Promise<SheetsData> | null = null;

async function fetchAndBuild(): Promise<SheetsData> {
  const { accessToken, adAccountId, apiVersion, since } = getMetaConfig();

  const until = new Date().toISOString().slice(0, 10);
  const params = new URLSearchParams({
    level: "ad",
    time_increment: "1",
    time_range: JSON.stringify({ since, until }),
    fields: FIELDS,
    limit: "500",
    access_token: accessToken,
  });

  const url = `https://graph.facebook.com/${apiVersion}/act_${adAccountId}/insights?${params}`;
  const rows = await fetchAllPages(url);

  if (rows.length === 0) {
    throw new Error(
      `A Meta Marketing API não retornou dados para a conta act_${adAccountId} no período ${since} → ${until}.`,
    );
  }

  return build(rows.map(toNormRow));
}

/**
 * Busca os insights no nível de anúncio, um registro por dia, e monta o
 * SheetsData oficial do dashboard — o mesmo formato que a planilha produz,
 * de modo que nada a jusante (contexto, métricas, componentes) precisa mudar.
 *
 * O resultado fica em cache por 15 min; em caso de falha na atualização, um
 * cache expirado ainda é servido (dado levemente velho é melhor que um
 * dashboard quebrado por throttling transitório).
 */
export async function buildMetaData(): Promise<SheetsData> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.data;
  if (inFlight) return inFlight;

  inFlight = fetchAndBuild()
    .then((data) => {
      cache = { data, at: Date.now() };
      return data;
    })
    .catch((e: Error) => {
      if (cache) {
        console.error("[meta] atualização falhou, servindo cache expirado:", e.message);
        return cache.data;
      }
      throw e;
    })
    .finally(() => {
      inFlight = null;
    });

  return inFlight;
}
