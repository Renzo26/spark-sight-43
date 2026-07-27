/**
 * URL da imagem de um criativo, servida pelo próprio domínio.
 *
 * Parte das imagens do Meta vem de `facebook.com/ads/image/?d=...`. Esse
 * caminho casa com as listas de filtro de bloqueadores de anúncio, que
 * cancelam a requisição no navegador — o preview cai no fallback "não
 * disponível" mesmo com a URL respondendo normalmente. Passando pela rota
 * `/img/criativo` (ver src/server.ts) a imagem chega pelo mesmo host da
 * aplicação e carrega em qualquer navegador.
 */
export function imagemCriativo(previewUrl: string | undefined): string | undefined {
  if (!previewUrl) return undefined;
  return `/img/criativo?u=${encodeURIComponent(previewUrl)}`;
}

/** true quando o Meta só expôs o thumbnail de 64×64 (ampliar deixa borrado). */
export function ehBaixaResolucao(previewUrl: string | undefined): boolean {
  return previewUrl?.includes("p64x64") ?? false;
}
