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
  // Engajamento: métrica principal das campanhas OUTCOME_ENGAGEMENT.
  page_engagement: "pageEngagement",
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
  ad_id?: string;
  ad_name?: string;
  spend?: string;
  impressions?: string;
  reach?: string;
  clicks?: string;
  inline_link_clicks?: string;
  actions?: ActionEntry[];
  action_values?: ActionEntry[];
  /** ThruPlays: campo próprio, não vem dentro de `actions`. */
  video_thruplay_watched_actions?: ActionEntry[];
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
  "video_thruplay_watched_actions",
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

/**
 * Fatia o período em janelas MENSAIS.
 *
 * Por que: `/insights` com level=ad e time_increment=1 devolve uma linha por
 * anúncio por dia. Com a conta em ~370 anúncios, pedir vários meses de uma vez
 * estoura o limite do Meta e a resposta vem com o erro 1 ("Please reduce the
 * amount of data you're asking for") — que o `fetchPage` trata como transitório
 * e reenvia 5 vezes, gastando ~2,5 min antes de desistir e deixar o dashboard
 * em branco. Diminuir o `limit` NÃO resolve: o limite é do intervalo pedido,
 * não do tamanho da página (medido em 09/08/2026 — falha com limit de 25 a 500,
 * passa com o período recortado).
 *
 * Meses sem veiculação voltam vazios e rápido, então o custo é baixo.
 */
function janelasMensais(since: string, until: string): { since: string; until: string }[] {
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const fim = new Date(`${until}T00:00:00Z`);
  const janelas: { since: string; until: string }[] = [];

  let ini = new Date(`${since}T00:00:00Z`);
  while (ini <= fim) {
    // último dia do mês de `ini` (dia 0 do mês seguinte)
    const ultimoDoMes = new Date(Date.UTC(ini.getUTCFullYear(), ini.getUTCMonth() + 1, 0));
    const ate = ultimoDoMes > fim ? fim : ultimoDoMes;
    janelas.push({ since: iso(ini), until: iso(ate) });
    ini = new Date(Date.UTC(ate.getUTCFullYear(), ate.getUTCMonth(), ate.getUTCDate() + 1));
  }
  return janelas;
}

/** Converte uma linha de insight (nível anúncio, 1 dia) em NormRow. */
function toNormRow(r: InsightRow, thumbs: Map<string, string>): NormRow {
  const adId = r.ad_id?.trim();
  const row: NormRow = {
    data: r.date_start,
    campanha: r.campaign_name?.trim() || "(sem campanha)",
    objetivo: r.objective?.trim() ?? "",
    conjunto: r.adset_name?.trim() || "(sem conjunto)",
    anuncio: r.ad_name?.trim() || "(sem anúncio)",
    adId,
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
    // ThruPlays vêm num campo próprio, agregando todos os action_types dele.
    thruPlays: (r.video_thruplay_watched_actions ?? []).reduce((s, e) => s + n(e.value), 0),
    pageEngagement: 0,
    previewUrl: adId ? thumbs.get(adId) : undefined,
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

interface AdCreative {
  id: string;
  /** Imagem em tamanho cheio — só em criativos de imagem estática. */
  image_url?: string;
  /** Hash na biblioteca de imagens da conta (`/adimages`), onde está o original. */
  image_hash?: string;
  /** 64×64 sempre; o Meta ignora pedidos de thumbnail maior. Último recurso. */
  thumbnail_url?: string;
  object_story_spec?: {
    /** Criativos de vídeo: a capa em tamanho cheio fica aqui. */
    video_data?: { image_url?: string; picture?: string };
    link_data?: { picture?: string; image_url?: string };
    photo_data?: { url?: string; image_url?: string };
  };
  asset_feed_spec?: {
    images?: { url?: string; hash?: string }[];
    videos?: { thumbnail_url?: string; video_id?: string }[];
  };
}

interface GraphList<T> {
  data?: T[];
  paging?: { next?: string };
  error?: { message: string; code: number; type: string };
}

/**
 * Percorre uma edge paginada de metadados (ads, criativos, imagens).
 *
 * Usa um delay bem menor que `PAGE_DELAY_MS`: aquele é calibrado para
 * `/insights`, que consome CPU no lado do Meta e é o que dispara o rate limit
 * do tier de desenvolvimento. Estas edges só leem metadados e são baratas —
 * com 1s por página, a carga inicial passava de 2 minutos.
 */
const META_EDGE_DELAY_MS = 150;

async function fetchEdge<T>(firstUrl: string, maxPages = 60): Promise<T[]> {
  const out: T[] = [];
  let url: string | undefined = firstUrl;
  let page = 0;
  while (url && page < maxPages) {
    if (page > 0) await sleep(META_EDGE_DELAY_MS);

    // Erros transitórios (throttling do tier de desenvolvimento) derrubariam a
    // busca inteira e deixariam o ranking sem nenhum preview — retry por página.
    let json: GraphList<T> | undefined;
    for (let tentativa = 0; tentativa <= 3; tentativa++) {
      if (tentativa > 0) await sleep(2 ** tentativa * 1_000);
      const res = await fetch(url);
      const body = (await res.json()) as GraphList<T>;
      if (!body.error) {
        json = body;
        break;
      }
      if (!RETRIABLE_CODES.has(body.error.code)) {
        throw new Error(`(${body.error.code}) ${body.error.message}`);
      }
    }
    if (!json) throw new Error("edge de metadados falhou após 4 tentativas");

    out.push(...(json.data ?? []));
    url = json.paging?.next;
    page++;
  }
  return out;
}

/**
 * Melhor imagem disponível para o criativo, da maior resolução para a menor.
 *
 * `thumbnail_url` fica por último de propósito: é sempre 64×64 e aparece
 * visivelmente borrado ao ser ampliado. O Meta ignora `thumbnail_width` e
 * `thumbnail_url.width(N)` — a única forma de obter resolução real é pelas
 * URLs de tamanho cheio, que ficam em lugares diferentes conforme o tipo de
 * criativo. Os `image_hash` são resolvidos contra a biblioteca de imagens da
 * conta, onde estão os originais (1080×1920, 1600×1600...).
 */
function melhorImagem(c: AdCreative | undefined, porHash: Map<string, string>): string | undefined {
  if (!c) return undefined;
  const spec = c.object_story_spec;
  const afImg = c.asset_feed_spec?.images?.find((i) => i.hash ?? i.url);
  return (
    (c.image_hash ? porHash.get(c.image_hash) : undefined) ??
    c.image_url ??
    spec?.video_data?.image_url ??
    spec?.video_data?.picture ??
    spec?.link_data?.image_url ??
    spec?.link_data?.picture ??
    spec?.photo_data?.image_url ??
    spec?.photo_data?.url ??
    (afImg?.hash ? porHash.get(afImg.hash) : undefined) ??
    afImg?.url ??
    c.asset_feed_spec?.videos?.find((v) => v.thumbnail_url)?.thumbnail_url ??
    c.thumbnail_url
  );
}

/**
 * Mapa adId → URL da melhor imagem do criativo, para o preview no ranking.
 *
 * Os specs do criativo vêm aninhados em `/ads` (`creative{...}`). Listar
 * `/adcreatives` da conta inteira não funciona: mesmo com limit 100, os specs
 * completos pesam o bastante para o Meta recusar a página com o erro 1
 * ("Please reduce the amount of data you're asking for") — o catch abaixo
 * engolia a falha e o ranking ficava sem nenhum preview. A edge aninhada
 * devolve `object_story_spec`/`asset_feed_spec`/`thumbnail_url` (só omite o
 * `image_hash`/`image_url` de topo, que os specs já cobrem), com páginas
 * pequenas o suficiente para não estourar o limite.
 *
 * `/adimages` entra para resolver os hashes nas imagens originais da conta.
 *
 * Uma falha aqui não derruba o dashboard: sem imagens o ranking continua
 * funcionando, apenas sem os previews.
 */
async function fetchThumbnails(
  apiVersion: string,
  adAccountId: string,
  accessToken: string,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const base = `https://graph.facebook.com/${apiVersion}/act_${adAccountId}`;
  const q = (fields: string, limit: string) =>
    new URLSearchParams({ fields, limit, access_token: accessToken }).toString();

  try {
    const [ads, images] = await Promise.all([
      fetchEdge<{ id: string; creative?: AdCreative }>(
        `${base}/ads?${q(
          "id,creative{id,image_hash,image_url,thumbnail_url,object_story_spec,asset_feed_spec}",
          "50",
        )}`,
      ),
      fetchEdge<{ hash?: string; url?: string }>(`${base}/adimages?${q("hash,url", "500")}`),
    ]);

    const porHash = new Map<string, string>();
    for (const i of images) if (i.hash && i.url) porHash.set(i.hash, i.url);

    for (const ad of ads) {
      const src = melhorImagem(ad.creative, porHash);
      if (src) out.set(ad.id, src);
    }
  } catch (e) {
    console.error("[meta] falha ao buscar imagens dos criativos:", (e as Error).message);
  }

  return out;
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

  // Uma requisição por MÊS (ver janelasMensais): o período inteiro de uma vez
  // estoura o limite do Meta e derruba a carga.
  const buscarInsights = async (): Promise<InsightRow[]> => {
    const todas: InsightRow[] = [];
    const janelas = janelasMensais(since, until);
    // Só espera depois de uma janela que trouxe dados: mês sem veiculação
    // devolve vazio na hora e não pesa no limite do Meta. Com `since` no início
    // do ano isso economiza vários segundos de espera à toa.
    let ultimaTeveDados = false;
    for (const janela of janelas) {
      if (ultimaTeveDados) await sleep(PAGE_DELAY_MS);
      const params = new URLSearchParams({
        level: "ad",
        time_increment: "1",
        time_range: JSON.stringify(janela),
        fields: FIELDS,
        limit: "500",
        access_token: accessToken,
      });
      const url = `https://graph.facebook.com/${apiVersion}/act_${adAccountId}/insights?${params}`;
      const linhas = await fetchAllPages(url);
      todas.push(...linhas);
      ultimaTeveDados = linhas.length > 0;
    }
    return todas;
  };

  // Insights e imagens dos criativos são independentes — em série a carga
  // inicial somava os dois tempos. Em paralelo custa o maior dos dois.
  const [rows, thumbs] = await Promise.all([
    buscarInsights(),
    fetchThumbnails(apiVersion, adAccountId, accessToken),
  ]);

  if (rows.length === 0) {
    throw new Error(
      `A Meta Marketing API não retornou dados para a conta act_${adAccountId} no período ${since} → ${until}.`,
    );
  }

  return build(rows.map((r) => toNormRow(r, thumbs)));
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
