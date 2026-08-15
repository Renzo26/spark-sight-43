import { Film, Image as ImageIcon, Images, MessageSquareQuote, Video } from "lucide-react";
import { useEffect, useState, type ComponentType, type SVGProps } from "react";
import { useQuery } from "@tanstack/react-query";

import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { VideoPlayer } from "@/components/VideoPlayer";
import { loadCreativeVideo } from "@/services/creative-video";
import { ehBaixaResolucao, imagemCriativo } from "@/lib/creative-image";
import { fmtBRL, fmtInt, fmtPct } from "@/utils/metrics";
import type { CriativoAgg } from "@/utils/metrics";

interface Formato {
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  color: string;
}

function detectarFormato(nome: string): Formato {
  const n = nome.toLowerCase();
  if (n.includes("vsl") || n.includes("video") || n.includes("vídeo"))
    return { label: "Vídeo (VSL)", icon: Video, color: "var(--chart-blue)" };
  if (n.includes("reels")) return { label: "Reels", icon: Film, color: "var(--chart-lilac)" };
  if (n.includes("carrossel"))
    return { label: "Carrossel", icon: Images, color: "var(--chart-mint)" };
  if (n.includes("depoimento"))
    return { label: "Depoimento", icon: MessageSquareQuote, color: "var(--chart-coral)" };
  return { label: "Imagem estática", icon: ImageIcon, color: "var(--chart-yellow)" };
}

export function CriativoPreview({
  criativo,
  open,
  onOpenChange,
}: {
  criativo: CriativoAgg | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const fmt = criativo ? detectarFormato(criativo.criativo) : null;
  const Icon = fmt?.icon;

  // URLs do CDN do Meta expiram; sem resetar ao trocar de criativo, um erro de
  // carga anterior deixaria o próximo preview preso no estado de fallback.
  const [imgErro, setImgErro] = useState(false);
  useEffect(() => setImgErro(false), [criativo?.previewUrl]);

  // Vídeo do anúncio, buscado sob demanda só quando o painel abre — ver
  // creative-video.server.ts. Sem adId (fonte "sheets") ou sem vídeo no
  // criativo, cai de volta no preview de imagem abaixo.
  const adId = criativo?.adId;
  const { data: video, isLoading: carregandoVideo } = useQuery({
    queryKey: ["creative-video", adId],
    queryFn: () => loadCreativeVideo({ data: { adId: adId! } }),
    enabled: open && !!adId,
    staleTime: 30 * 60_000,
  });
  const temVideo = !!(video?.videoUrl || video?.embedUrl);

  // O Meta só expõe imagem em tamanho cheio para parte dos criativos; o resto
  // tem apenas o thumbnail de 64×64. Buscar resolução maior exigiria
  // permissões além de `ads_read`.
  const baixaRes = ehBaixaResolucao(criativo?.previewUrl);
  const src = imagemCriativo(criativo?.previewUrl);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="pr-6">{criativo?.criativo ?? "Criativo"}</SheetTitle>
          <SheetDescription>{fmt?.label ?? "Pré-visualização do anúncio"}</SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-4">
          {/* Vídeo do anúncio quando disponível; senão, a imagem do criativo.
              Com a URL direta usamos nosso player; sem ela (o normal com o
              escopo `ads_read`), o preview embutido da Meta, que traz o vídeo
              com os controles nativos do Facebook. */}
          {video?.videoUrl ? (
            <VideoPlayer src={video.videoUrl} poster={src} />
          ) : video?.embedUrl ? (
            <div className="space-y-2">
              {/* O conteúdo do preview tem tamanho fixo: o iframe usa as
                  dimensões que a própria Meta informou, centralizado, para não
                  sobrar faixa em branco nem criar rolagem interna. */}
              <div className="flex justify-center overflow-hidden rounded-xl border border-border bg-card">
                <iframe
                  src={video.embedUrl}
                  title={`Preview do anúncio ${criativo?.criativo ?? ""}`}
                  width={video.largura ?? 320}
                  height={video.altura ?? 525}
                  className="border-0"
                  scrolling="no"
                  allow="autoplay; encrypted-media; fullscreen"
                />
              </div>
              <p className="text-[11px] text-muted-foreground text-center">
                Preview oficial da Meta — a reprodução usa os controles do próprio Facebook.
              </p>
            </div>
          ) : (
            <div
              className="relative aspect-video w-full overflow-hidden rounded-xl border border-border flex items-center justify-center"
              style={{
                background: fmt
                  ? `linear-gradient(135deg, ${fmt.color}22, ${fmt.color}55)`
                  : "var(--secondary)",
              }}
            >
              {carregandoVideo ? (
                <div className="flex flex-col items-center gap-2 text-center px-4">
                  <div className="h-7 w-7 animate-spin rounded-full border-2 border-current border-t-transparent text-muted-foreground" />
                  <span className="text-xs text-muted-foreground">Carregando vídeo…</span>
                </div>
              ) : src && !imgErro ? (
                baixaRes ? (
                  // Só existe o thumbnail de 64×64: ampliar até preencher deixa a
                  // imagem visivelmente borrada. Exibe no tamanho nativo sobre um
                  // fundo desfocado dela mesma, que preenche o card sem esticar o
                  // conteúdo principal.
                  <>
                    <img
                      src={src}
                      alt=""
                      aria-hidden
                      className="absolute inset-0 h-full w-full object-cover scale-110 blur-xl opacity-60"
                    />
                    <img
                      src={src}
                      alt={criativo?.criativo ?? ""}
                      className="relative w-32 h-32 rounded-lg object-cover shadow-lg"
                      onError={() => setImgErro(true)}
                    />
                  </>
                ) : (
                  <img
                    src={src}
                    alt={criativo?.criativo ?? ""}
                    className="h-full w-full object-contain"
                    onError={() => setImgErro(true)}
                  />
                )
              ) : (
                <div className="flex flex-col items-center gap-2 text-center px-4">
                  {Icon && (
                    <div
                      className="w-14 h-14 rounded-2xl flex items-center justify-center"
                      style={{ background: fmt ? `${fmt.color}33` : "var(--card)" }}
                    >
                      <Icon className="w-7 h-7" style={{ color: fmt?.color }} />
                    </div>
                  )}
                  <span className="text-xs text-muted-foreground">
                    Pré-visualização não disponível
                  </span>
                </div>
              )}
            </div>
          )}

          {baixaRes && !imgErro && !temVideo && !carregandoVideo && (
            <p className="-mt-2 text-[11px] text-muted-foreground text-center">
              O Meta só disponibiliza a miniatura deste criativo em baixa resolução.
            </p>
          )}

          {/* Métricas conforme o objetivo da campanha */}
          <div className="grid grid-cols-3 gap-3">
            <Metric label="Investimento" value={fmtBRL(criativo?.investimento)} />
            <Metric label="Impressões" value={fmtInt(criativo?.impressoes)} />
            <Metric label="CPM" value={fmtBRL(criativo?.cpm ?? undefined)} />

            {criativo?.objetivo === "vendas" && (
              <>
                <Metric label="Leads" value={fmtInt(criativo.leads)} />
                <Metric label="Compras" value={fmtInt(criativo.purchase)} />
                <Metric label="CPL" value={fmtBRL(criativo.cpl ?? undefined)} />
              </>
            )}

            {criativo?.objetivo === "alcance" && (
              <>
                <Metric label="Alcance" value={fmtInt(criativo.alcance)} />
                <Metric label="Page Views" value={fmtInt(criativo.pageView)} />
                <Metric label="Connect Rate" value={fmtPct(criativo.connectRate ?? undefined)} />
              </>
            )}

            {criativo?.objetivo === "engajamento" && (
              <>
                <Metric label="ThruPlays" value={fmtInt(criativo.thruPlays)} />
                <Metric label="Engajamentos" value={fmtInt(criativo.pageEngagement)} />
                <Metric label="CPC" value={fmtBRL(criativo.cpc ?? undefined)} />
              </>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3 text-center">
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 text-base font-bold text-foreground tabular-nums">{value}</div>
    </div>
  );
}
