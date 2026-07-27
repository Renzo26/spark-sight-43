import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { useDashboard } from "@/context/DashboardContext";
import { ChartCard } from "@/components/ChartCard";
import { DataTable, type DataTableColumn } from "@/components/DataTable";
import { CriativoPreview } from "@/components/CriativoPreview";
import { imagemCriativo } from "@/lib/creative-image";
import {
  aggCampanhas,
  aggCriativos,
  aggPublicos,
  aggQF,
  applyFilters,
  criativosPorObjetivo,
  fmtBRL,
  fmtInt,
  fmtNum,
  fmtPct,
} from "@/utils/metrics";
import type { CampanhaAgg, CriativoAgg, PublicoAgg, QFAgg } from "@/utils/metrics";

export const Route = createFileRoute("/trafego")({
  head: () => ({
    meta: [
      { title: "Tráfego — Dashboard WNBF Brazil" },
      { name: "description", content: "Tabelas de campanhas, criativos e públicos com ranking." },
    ],
  }),
  component: Trafego,
});

/**
 * Colunas de métricas padronizadas para todas as dimensões de detalhamento:
 * Investimento, Impressões, Cliques, CTR, CPM, Frequência, Leads, CPL.
 */
function colsMetricasPadrao<
  T extends {
    investimento: number;
    impressoes: number;
    cliques: number;
    ctr: number | null;
    cpm: number | null;
    frequencia: number | null;
    leads: number;
    cpl: number | null;
  },
>(): DataTableColumn<T>[] {
  return [
    {
      key: "investimento",
      label: "Investimento",
      align: "right",
      render: (r) => fmtBRL(r.investimento),
    },
    { key: "impressoes", label: "Impressões", align: "right", render: (r) => fmtInt(r.impressoes) },
    { key: "cliques", label: "Cliques", align: "right", render: (r) => fmtInt(r.cliques) },
    {
      key: "ctr",
      label: "CTR",
      align: "right",
      render: (r) => fmtPct(r.ctr ?? undefined),
      sortValue: (r) => r.ctr,
    },
    {
      key: "cpm",
      label: "CPM",
      align: "right",
      render: (r) => fmtBRL(r.cpm ?? undefined),
      sortValue: (r) => r.cpm,
    },
    {
      key: "frequencia",
      label: "Freq.",
      align: "right",
      render: (r) => fmtNum(r.frequencia),
      sortValue: (r) => r.frequencia,
    },
    { key: "leads", label: "Leads", align: "right", render: (r) => fmtInt(r.leads) },
    {
      key: "cpl",
      label: "CPL",
      align: "right",
      render: (r) => fmtBRL(r.cpl ?? undefined),
      sortValue: (r) => r.cpl,
    },
  ];
}

/**
 * Colunas comuns aos três rankings de criativos, na ordem pedida:
 * Investimento, Impressões, Alcance, Frequência, CPM, Cliques, CTR, CPC.
 */
function colsCriativoBase(): DataTableColumn<CriativoAgg>[] {
  return [
    {
      key: "investimento",
      label: "Investimento",
      align: "right",
      render: (r) => fmtBRL(r.investimento),
    },
    { key: "impressoes", label: "Impressões", align: "right", render: (r) => fmtInt(r.impressoes) },
    { key: "alcance", label: "Alcance", align: "right", render: (r) => fmtInt(r.alcance) },
    {
      key: "frequencia",
      label: "Freq.",
      align: "right",
      render: (r) => fmtNum(r.frequencia),
      sortValue: (r) => r.frequencia,
    },
    {
      key: "cpm",
      label: "CPM",
      align: "right",
      render: (r) => fmtBRL(r.cpm ?? undefined),
      sortValue: (r) => r.cpm,
    },
    { key: "cliques", label: "Cliques", align: "right", render: (r) => fmtInt(r.cliques) },
    {
      key: "ctr",
      label: "CTR",
      align: "right",
      render: (r) => fmtPct(r.ctr ?? undefined),
      sortValue: (r) => r.ctr,
    },
    {
      key: "cpc",
      label: "CPC",
      align: "right",
      render: (r) => fmtBRL(r.cpc ?? undefined),
      sortValue: (r) => r.cpc,
    },
  ];
}

/** Connect Rate + Page views — usados nos rankings de Vendas e Alcance. */
function colsConexao(): DataTableColumn<CriativoAgg>[] {
  return [
    {
      key: "connectRate",
      label: "Connect Rate",
      align: "right",
      render: (r) => fmtPct(r.connectRate ?? undefined),
      sortValue: (r) => r.connectRate,
    },
    { key: "pageView", label: "Page Views", align: "right", render: (r) => fmtInt(r.pageView) },
  ];
}

/** Primeira coluna: thumbnail do criativo + nome, clicável para o preview. */
function colCriativo(): DataTableColumn<CriativoAgg> {
  return {
    key: "criativo",
    label: "Criativo",
    render: (r) => (
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-10 h-10 shrink-0 rounded-lg overflow-hidden border border-border bg-secondary">
          {r.previewUrl ? (
            <img
              src={imagemCriativo(r.previewUrl)}
              alt=""
              loading="lazy"
              className="w-full h-full object-cover"
              // Criativo sem imagem (ou URL do CDN expirada): esconde o <img>
              // e deixa o fundo neutro, em vez do ícone de imagem quebrada.
              onError={(e) => {
                e.currentTarget.style.display = "none";
              }}
            />
          ) : null}
        </div>
        <span className="font-medium text-foreground underline-offset-2 hover:underline truncate">
          {r.criativo}
        </span>
      </div>
    ),
  };
}

function Trafego() {
  const { data, isLoading, filters } = useDashboard();
  const [criativoSel, setCriativoSel] = useState<CriativoAgg | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  const filtered = useMemo(() => (data ? applyFilters(data, filters) : null), [data, filters]);
  const campanhas = useMemo(() => (filtered ? aggCampanhas(filtered) : []), [filtered]);
  const criativos = useMemo(
    () => (data ? aggCriativos(data.fbCriativos, filters) : []),
    [data, filters],
  );
  const criativosVendas = useMemo(() => criativosPorObjetivo(criativos, "vendas"), [criativos]);
  const criativosAlcance = useMemo(() => criativosPorObjetivo(criativos, "alcance"), [criativos]);
  const criativosEngajamento = useMemo(
    () => criativosPorObjetivo(criativos, "engajamento"),
    [criativos],
  );
  const publicos = useMemo(
    () => (data ? aggPublicos(data.fbPublicos, filters).sort((a, b) => b.leads - a.leads) : []),
    [data, filters],
  );
  const qf = useMemo(() => (data ? aggQF(data, filters) : []), [data, filters]);

  if (isLoading || !data) {
    return <div className="h-96 rounded-2xl border border-border bg-card animate-pulse" />;
  }

  const abrirPreview = (c: CriativoAgg) => {
    setCriativoSel(c);
    setPreviewOpen(true);
  };

  const colsCamp: DataTableColumn<CampanhaAgg>[] = [
    {
      key: "campanha",
      label: "Campanha",
      render: (r) => (
        <div>
          <div className="font-medium text-foreground">{r.campanha}</div>
          <div className="text-[11px] text-muted-foreground">{r.plataforma}</div>
        </div>
      ),
    },
    ...colsMetricasPadrao<CampanhaAgg>(),
  ];

  // Um ranking por objetivo: as métricas relevantes mudam conforme a campanha.
  const colsVendas: DataTableColumn<CriativoAgg>[] = [
    colCriativo(),
    ...colsCriativoBase(),
    ...colsConexao(),
    { key: "leads", label: "Leads", align: "right", render: (r) => fmtInt(r.leads) },
    { key: "addToCart", label: "Carrinho", align: "right", render: (r) => fmtInt(r.addToCart) },
    {
      key: "initiateCheckout",
      label: "Checkout",
      align: "right",
      render: (r) => fmtInt(r.initiateCheckout),
    },
    { key: "purchase", label: "Compras", align: "right", render: (r) => fmtInt(r.purchase) },
  ];

  const colsAlcance: DataTableColumn<CriativoAgg>[] = [
    colCriativo(),
    ...colsCriativoBase(),
    ...colsConexao(),
  ];

  const colsEngajamento: DataTableColumn<CriativoAgg>[] = [
    colCriativo(),
    ...colsCriativoBase(),
    { key: "thruPlays", label: "ThruPlays", align: "right", render: (r) => fmtInt(r.thruPlays) },
    {
      key: "pageEngagement",
      label: "Engajamentos",
      align: "right",
      render: (r) => fmtInt(r.pageEngagement),
    },
  ];

  const colsPublicos: DataTableColumn<PublicoAgg>[] = [
    { key: "publico", label: "Público" },
    ...colsMetricasPadrao<PublicoAgg>(),
  ];

  const tStyle = {
    contentStyle: {
      background: "var(--card)",
      border: "1px solid var(--border)",
      borderRadius: 12,
      fontSize: 12,
      color: "var(--foreground)",
    } as const,
  };

  return (
    <div className="space-y-6">
      <ChartCard title="Campanhas" subtitle="Facebook Ads + Google Ads — métricas padronizadas">
        <DataTable
          columns={colsCamp}
          rows={campanhas}
          initialSort={{ key: "investimento", dir: "desc" }}
        />
      </ChartCard>

      <ChartCard
        title="Ranking de Criativos — Vendas"
        subtitle="Campanhas de conversão · clique em um criativo para ver o preview"
      >
        <DataTable
          columns={colsVendas}
          rows={criativosVendas}
          initialSort={{ key: "investimento", dir: "desc" }}
          highlightBest={{ key: "purchase", better: "higher" }}
          onRowClick={abrirPreview}
          emptyMessage="Sem criativos de campanhas de vendas no período."
        />
      </ChartCard>

      <ChartCard
        title="Ranking de Criativos — Alcance"
        subtitle="Campanhas de reconhecimento · clique em um criativo para ver o preview"
      >
        <DataTable
          columns={colsAlcance}
          rows={criativosAlcance}
          initialSort={{ key: "investimento", dir: "desc" }}
          highlightBest={{ key: "cpm", better: "lower" }}
          onRowClick={abrirPreview}
          emptyMessage="Sem criativos de campanhas de alcance no período."
        />
      </ChartCard>

      <ChartCard
        title="Ranking de Criativos — Engajamento"
        subtitle="Campanhas de engajamento · clique em um criativo para ver o preview"
      >
        <DataTable
          columns={colsEngajamento}
          rows={criativosEngajamento}
          initialSort={{ key: "investimento", dir: "desc" }}
          highlightBest={{ key: "thruPlays", better: "higher" }}
          onRowClick={abrirPreview}
          emptyMessage="Sem criativos de campanhas de engajamento no período."
        />
      </ChartCard>

      <ChartCard title="Ranking de Públicos" subtitle="Aba Fb_Publicos">
        <DataTable
          columns={colsPublicos}
          rows={publicos}
          initialSort={{ key: "leads", dir: "desc" }}
          highlightBest={{ key: "cpl", better: "lower" }}
        />
      </ChartCard>

      <ChartCard title="Público Quente × Frio" subtitle="Investimento, Leads e CPL">
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={qf as QFAgg[]} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis
                dataKey="tipo"
                tickLine={false}
                axisLine={false}
                fontSize={12}
                stroke="var(--muted-foreground)"
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                fontSize={11}
                stroke="var(--muted-foreground)"
                tickFormatter={(v: number) => `R$${(v / 1000).toFixed(0)}k`}
              />
              <Tooltip
                {...tStyle}
                formatter={(v: number, n: string) => {
                  if (n === "Investimento") return [fmtBRL(v), n];
                  if (n === "CPL") return [fmtBRL(v), n];
                  return [fmtInt(v), n];
                }}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar
                dataKey="investimento"
                name="Investimento"
                fill="var(--chart-blue)"
                radius={[8, 8, 0, 0]}
              />
              <Bar dataKey="leads" name="Leads" fill="var(--chart-mint)" radius={[8, 8, 0, 0]} />
              <Bar dataKey="cpl" name="CPL" fill="var(--chart-coral)" radius={[8, 8, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </ChartCard>

      <CriativoPreview criativo={criativoSel} open={previewOpen} onOpenChange={setPreviewOpen} />
    </div>
  );
}
