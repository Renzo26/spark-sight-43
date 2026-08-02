import type { ReactNode } from "react";

export type TileColor = "blue" | "mint" | "lilac" | "coral" | "yellow";

const COLORS: Record<TileColor, string> = {
  blue: "var(--chart-blue)",
  mint: "var(--chart-mint)",
  lilac: "var(--chart-lilac)",
  coral: "var(--chart-coral)",
  yellow: "var(--chart-yellow)",
};

/**
 * Tile compacto de métrica derivada (taxas e custos).
 *
 * O rótulo mostra a sigla/nome curto em destaque e a descrição por extenso
 * abaixo do valor — em vez de "CPL (Custo por Lead)" numa linha só, que
 * quebrava em duas linhas e desalinhava a grade.
 */
export function StatTile({
  label,
  desc,
  value,
  color = "blue",
  badge,
}: {
  label: string;
  desc?: string;
  value: string;
  color?: TileColor;
  /** Etiqueta curta de escopo (ex.: "Vendas") quando o tile não usa a conta toda. */
  badge?: string;
}) {
  return (
    <div className="rounded-xl bg-card border border-border p-3 flex flex-col justify-between min-w-0">
      <div className="flex items-center gap-1.5">
        <span
          className="w-1.5 h-1.5 rounded-full shrink-0"
          style={{ background: COLORS[color] }}
          aria-hidden
        />
        <span className="text-[11px] font-semibold text-foreground leading-tight truncate">
          {label}
        </span>
        {badge && (
          <span
            className="ml-auto shrink-0 rounded-full px-1.5 py-px text-[9px] font-semibold uppercase tracking-wide"
            style={{
              background: `color-mix(in srgb, ${COLORS[color]} 15%, transparent)`,
              color: COLORS[color],
            }}
          >
            {badge}
          </span>
        )}
      </div>
      <div className="mt-1.5 font-display text-lg font-bold text-foreground tabular-nums leading-none">
        {value}
      </div>
      {desc && (
        <div className="mt-1 text-[10px] text-muted-foreground leading-tight line-clamp-2">
          {desc}
        </div>
      )}
    </div>
  );
}

/** Agrupa tiles sob um título, para separar visualmente taxas de custos. */
export function StatGroup({
  title,
  subtitle,
  children,
  className = "",
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={[
        "rounded-2xl bg-card/40 border border-border p-4",
        "shadow-[var(--shadow-card)]",
        className,
      ].join(" ")}
    >
      <header className="mb-3">
        <h3 className="font-display text-sm font-bold text-foreground">{title}</h3>
        {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
      </header>
      {children}
    </section>
  );
}
