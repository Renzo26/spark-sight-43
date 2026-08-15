import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { fetchCreativeVideo, type CreativeVideoResult } from "@/services/creative-video.server";

/**
 * Vídeo de um anúncio, buscado sob demanda ao abrir o preview. `videoUrl` e
 * `embedHtml` vêm nulos quando o criativo não é vídeo ou a busca falha — o
 * preview cai de volta na imagem estática.
 */
export const loadCreativeVideo = createServerFn({ method: "GET" })
  .inputValidator(z.object({ adId: z.string().min(1) }))
  .handler(async ({ data }): Promise<CreativeVideoResult> => fetchCreativeVideo(data.adId));
