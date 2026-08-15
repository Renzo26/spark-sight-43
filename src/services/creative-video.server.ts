// Vídeo do criativo, sob demanda — a Meta não expõe o arquivo de vídeo em
// `/insights` nem na busca em massa de thumbnails (ver meta-source.server.ts):
// seria uma chamada extra por criativo, e o ranking tem mais de cem. Em vez
// disso, busca só quando o usuário abre o preview de um anúncio específico.
//
// Módulo server-only (.server.ts): o token nunca chega ao bundle do cliente.
import { getMetaConfig } from "@/lib/config.server";

interface AdCreativeRef {
  video_id?: string;
  object_story_spec?: { video_data?: { video_id?: string } };
  asset_feed_spec?: { videos?: { video_id?: string }[] };
}

interface AdResponse {
  creative?: AdCreativeRef;
  error?: { message: string; code: number };
}

interface VideoResponse {
  source?: string;
  error?: { message: string; code: number };
}

interface PreviewsResponse {
  data?: { body?: string }[];
  error?: { message: string; code: number };
}

export interface CreativeVideoResult {
  /**
   * URL direta do arquivo MP4, que alimenta o nosso player.
   *
   * Hoje vem `null` para todos os criativos desta conta: os vídeos pertencem à
   * Página/Instagram, e o system user só tem escopo `ads_read` — o Meta recusa
   * com código 10 ("Application does not have permission"). Medido em 08/2026:
   * 139 anúncios com vídeo, 0 com MP4 acessível. Passa a funcionar sozinho se o
   * token ganhar acesso à Página dona dos vídeos.
   */
  videoUrl: string | null;
  /**
   * URL do preview oficial da Meta, para embutir em iframe — mesma coisa que o
   * botão "Visualizar" do Ads Manager. É o caminho que funciona com `ads_read`.
   * Reproduz o vídeo, mas com os controles nativos do Facebook: por ser outro
   * domínio, o navegador não permite que o nosso código controle a reprodução.
   */
  embedUrl: string | null;
  /** Dimensões nativas do preview, para dimensionar o iframe sem sobra nem
   * barra de rolagem interna. */
  largura: number | null;
  altura: number | null;
}

const SEM_VIDEO: CreativeVideoResult = {
  videoUrl: null,
  embedUrl: null,
  largura: null,
  altura: null,
};

/** Cache curto: o mesmo anúncio pode ser reaberto várias vezes na sessão. */
const TTL_MS = 30 * 60 * 1_000;
const cache = new Map<string, { result: CreativeVideoResult; at: number }>();

function extrairVideoId(creative: AdCreativeRef | undefined): string | undefined {
  return (
    creative?.video_id ??
    creative?.object_story_spec?.video_data?.video_id ??
    creative?.asset_feed_spec?.videos?.find((v) => v.video_id)?.video_id
  );
}

async function buscarUrlDireta(
  videoId: string,
  base: string,
  accessToken: string,
): Promise<string | null> {
  const res = await fetch(`${base}/${videoId}?fields=source&access_token=${accessToken}`);
  const body = (await res.json()) as VideoResponse;
  if (body.error) throw new Error(`(${body.error.code}) ${body.error.message}`);
  return body.source ?? null;
}

/** Hosts aceitos no `src` do preview — só o que a própria Meta serve. */
const HOSTS_PREVIEW = new Set(["business.facebook.com", "www.facebook.com", "facebook.com"]);

interface PreviewEmbed {
  url: string;
  largura: number | null;
  altura: number | null;
}

/**
 * URL e dimensões do iframe de preview do anúncio.
 *
 * A Meta devolve o `<iframe>` montado; extraímos `src`/`width`/`height` e
 * montamos o iframe do nosso lado — assim nada de HTML de terceiro é injetado
 * na página. O host é conferido para garantir que a URL veio mesmo da Meta.
 *
 * As dimensões importam: o conteúdo do preview tem tamanho fixo, e um iframe
 * maior ou menor que ele deixa sobra em branco e barra de rolagem interna.
 */
async function buscarPreviewUrl(
  adId: string,
  base: string,
  accessToken: string,
): Promise<PreviewEmbed | null> {
  const res = await fetch(
    `${base}/${adId}/previews?ad_format=INSTAGRAM_STANDARD&access_token=${accessToken}`,
  );
  const body = (await res.json()) as PreviewsResponse;
  if (body.error) throw new Error(`(${body.error.code}) ${body.error.message}`);

  const html = body.data?.[0]?.body;
  const src = html?.match(/<iframe[^>]+src="([^"]+)"/i)?.[1];
  if (!html || !src) return null;

  // O `src` vem com entidades HTML (&amp;) por estar dentro de um atributo.
  const url = src.replace(/&amp;/g, "&");
  try {
    if (!HOSTS_PREVIEW.has(new URL(url).hostname)) return null;
  } catch {
    return null;
  }

  const num = (attr: string): number | null => {
    const v = Number(html.match(new RegExp(`${attr}="(\\d+)"`, "i"))?.[1]);
    return Number.isFinite(v) && v > 0 ? v : null;
  };
  return { url, largura: num("width"), altura: num("height") };
}

/** Vídeo de um anúncio: URL direta quando o token permite, senão o preview
 * embutido da Meta. `null`/`null` quando o criativo não é vídeo. */
export async function fetchCreativeVideo(adId: string): Promise<CreativeVideoResult> {
  const cached = cache.get(adId);
  if (cached && Date.now() - cached.at < TTL_MS) return cached.result;

  const { accessToken, apiVersion } = getMetaConfig();
  const base = `https://graph.facebook.com/${apiVersion}`;

  try {
    const adRes = await fetch(
      `${base}/${adId}?fields=creative{video_id,object_story_spec,asset_feed_spec}&access_token=${accessToken}`,
    );
    const ad = (await adRes.json()) as AdResponse;
    if (ad.error) throw new Error(`(${ad.error.code}) ${ad.error.message}`);

    const videoId = extrairVideoId(ad.creative);
    if (!videoId) {
      cache.set(adId, { result: SEM_VIDEO, at: Date.now() });
      return SEM_VIDEO;
    }

    // A URL direta falha por permissão nesta conta (ver CreativeVideoResult);
    // o preview embutido é o caminho que funciona com `ads_read`. Buscar os
    // dois em paralelo evita pagar o tempo de um antes de tentar o outro.
    const [videoUrl, embed] = await Promise.all([
      buscarUrlDireta(videoId, base, accessToken).catch(() => null),
      buscarPreviewUrl(adId, base, accessToken).catch(() => null),
    ]);

    const result: CreativeVideoResult = {
      videoUrl,
      embedUrl: embed?.url ?? null,
      largura: embed?.largura ?? null,
      altura: embed?.altura ?? null,
    };
    cache.set(adId, { result, at: Date.now() });
    return result;
  } catch (e) {
    console.error("[meta] falha ao buscar vídeo do criativo:", (e as Error).message);
    return cached?.result ?? SEM_VIDEO;
  }
}
