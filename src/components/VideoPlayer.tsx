import { useEffect, useRef, useState } from "react";
import { Maximize, Pause, Play, RotateCcw, RotateCw, Volume2, VolumeX } from "lucide-react";

const VELOCIDADES = [1, 1.5, 2, 0.5];

function fmtTempo(s: number): string {
  if (!isFinite(s) || s < 0) return "0:00";
  const min = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${min}:${sec.toString().padStart(2, "0")}`;
}

/**
 * Player de vídeo com controles próprios (play/pausa, voltar/avançar 10s,
 * velocidade, mudo, tela cheia) — o mesmo repertório do preview de anúncio
 * de referência, para conferir o criativo sem sair do dashboard.
 */
export function VideoPlayer({ src, poster }: { src: string; poster?: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [tocando, setTocando] = useState(false);
  const [atual, setAtual] = useState(0);
  const [duracao, setDuracao] = useState(0);
  const [mudo, setMudo] = useState(false);
  const [velocidade, setVelocidade] = useState(1);

  // Troca de criativo: reseta o player em vez de continuar do estado antigo.
  useEffect(() => {
    setTocando(false);
    setAtual(0);
    setDuracao(0);
    setVelocidade(1);
  }, [src]);

  const alternarPlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play();
    else v.pause();
  };

  const pular = (delta: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.min(Math.max(0, v.currentTime + delta), v.duration || 0);
  };

  const alternarMudo = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMudo(v.muted);
  };

  const alternarVelocidade = () => {
    const v = videoRef.current;
    if (!v) return;
    const prox = VELOCIDADES[(VELOCIDADES.indexOf(velocidade) + 1) % VELOCIDADES.length];
    v.playbackRate = prox;
    setVelocidade(prox);
  };

  const alternarTelaCheia = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      containerRef.current?.requestFullscreen();
    }
  };

  const buscar = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = videoRef.current;
    if (!v) return;
    const t = Number(e.target.value);
    v.currentTime = t;
    setAtual(t);
  };

  return (
    <div
      ref={containerRef}
      className="w-full overflow-hidden rounded-xl border border-border bg-black"
    >
      <video
        ref={videoRef}
        src={src}
        poster={poster}
        className="aspect-video w-full cursor-pointer bg-black"
        onClick={alternarPlay}
        onTimeUpdate={(e) => setAtual(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuracao(e.currentTarget.duration)}
        onPlay={() => setTocando(true)}
        onPause={() => setTocando(false)}
        onEnded={() => setTocando(false)}
      />

      <div className="px-3 pt-2">
        <input
          type="range"
          min={0}
          max={duracao || 0}
          step={0.1}
          value={atual}
          onChange={buscar}
          className="h-1 w-full cursor-pointer accent-[var(--chart-mint)]"
          aria-label="Progresso do vídeo"
        />
        <div className="-mt-1 flex justify-between text-[11px] tabular-nums text-white/60">
          <span>{fmtTempo(atual)}</span>
          <span>{fmtTempo(duracao)}</span>
        </div>
      </div>

      <div className="flex items-center justify-between px-2 pb-2">
        <div className="flex items-center gap-1">
          <BotaoPlayer onClick={alternarPlay} label={tocando ? "Pausar" : "Reproduzir"}>
            {tocando ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </BotaoPlayer>
          <BotaoPlayer onClick={() => pular(-10)} label="Voltar 10 segundos">
            <RotateCcw className="w-4 h-4" />
          </BotaoPlayer>
          <BotaoPlayer onClick={() => pular(10)} label="Avançar 10 segundos">
            <RotateCw className="w-4 h-4" />
          </BotaoPlayer>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={alternarVelocidade}
            className="rounded-md px-2 py-1 text-xs font-semibold text-white/80 tabular-nums hover:bg-white/10"
          >
            {velocidade}x
          </button>
          <BotaoPlayer onClick={alternarMudo} label={mudo ? "Ativar som" : "Silenciar"}>
            {mudo ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </BotaoPlayer>
          <BotaoPlayer onClick={alternarTelaCheia} label="Tela cheia">
            <Maximize className="w-4 h-4" />
          </BotaoPlayer>
        </div>
      </div>
    </div>
  );
}

function BotaoPlayer({
  onClick,
  label,
  children,
}: {
  onClick: () => void;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className="flex h-8 w-8 items-center justify-center rounded-lg text-white/80 hover:bg-white/10 hover:text-white"
    >
      {children}
    </button>
  );
}
