import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!body.includes('"unhandled":true') || !body.includes('"message":"HTTPError"')) {
    return response;
  }

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

// Só o CDN do Meta. Sem essa checagem a rota abaixo viraria um proxy aberto
// (SSRF): qualquer um poderia usar o servidor para buscar URLs arbitrárias,
// inclusive endereços internos da rede.
const HOSTS_IMAGEM = /(^|\.)(facebook\.com|fbcdn\.net)$/;

/**
 * Serve as imagens dos criativos pelo próprio domínio.
 *
 * O Meta entrega parte das imagens em `facebook.com/ads/image/?d=...`, e esse
 * caminho casa com as listas de filtro de bloqueadores de anúncio — no
 * navegador a requisição é cancelada e o preview cai no fallback, mesmo com a
 * URL respondendo 200 no servidor. Reservindo pelo mesmo host o caminho deixa
 * de parecer um anúncio de terceiro e a imagem carrega.
 */
async function serveCreativeImage(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== "/img/criativo") return null;

  const alvo = url.searchParams.get("u");
  if (!alvo) return new Response("parâmetro 'u' ausente", { status: 400 });

  let destino: URL;
  try {
    destino = new URL(alvo);
  } catch {
    return new Response("URL inválida", { status: 400 });
  }
  if (destino.protocol !== "https:" || !HOSTS_IMAGEM.test(destino.hostname)) {
    return new Response("host não permitido", { status: 403 });
  }

  try {
    const upstream = await fetch(destino, { redirect: "follow" });
    const tipo = upstream.headers.get("content-type") ?? "";
    if (!upstream.ok || !tipo.startsWith("image/")) {
      return new Response("imagem indisponível", { status: 502 });
    }
    return new Response(upstream.body, {
      status: 200,
      headers: {
        "content-type": tipo,
        // As URLs de origem do Meta expiram em semanas; um dia de cache é
        // seguro e evita rebuscar a mesma imagem a cada navegação.
        "cache-control": "public, max-age=86400",
      },
    });
  } catch {
    return new Response("falha ao buscar a imagem", { status: 502 });
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const imagem = await serveCreativeImage(request);
      if (imagem) return imagem;

      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
