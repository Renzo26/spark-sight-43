import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  DollarSign,
  Eye,
  MousePointerClick,
  Receipt,
  ShoppingCart,
  Ticket,
  Users,
  UserPlus,
} from "lucide-react";

import { useDashboard } from "@/context/DashboardContext";
import { loadVendasReais } from "@/services/sales";
// Só o tipo: `import type` é apagado na compilação, então o módulo server-only
// (e a credencial do banco) não entra no bundle do cliente.
import type { VendasReais } from "@/services/sales-source.server";
import { KpiCard } from "@/components/KpiCard";
import { ChartCard } from "@/components/ChartCard";
import { FunnelChart } from "@/components/FunnelChart";
import { StatGroup, StatTile } from "@/components/StatTile";
import {
  applyFilters,
  computeKpis,
  fmtBRL,
  fmtInt,
  fmtNum,
  fmtPct,
  kpisPorObjetivo,
  metricDesc,
  seriePorObjetivo,
  serieTemporal,
} from "@/utils/metrics";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Visão Geral — Dashboard WNBF Brazil" },
      {
        name: "description",
        content: "Resumo de investimento, leads, alcance e funil do lançamento WNBF Brazil.",
      },
    ],
  }),
  component: VisaoGeral,
});

function tooltipStyle() {
  return {
    contentStyle: {
      background: "var(--card)",
      border: "1px solid var(--border)",
      borderRadius: 12,
      fontSize: 12,
      color: "var(--foreground)",
      boxShadow: "0 8px 24px -12px rgba(15,23,42,0.18)",
    } as const,
    labelStyle: { color: "var(--muted-foreground)", fontWeight: 500 } as const,
  };
}

function SkeletonGrid() {
  return (
    <div className="grid gap-4 grid-cols-2 md:grid-cols-4 xl:grid-cols-7">
      {Array.from({ length: 7 }).map((_, i) => (
        <div key={i} className="h-32 rounded-2xl bg-card border border-border animate-pulse" />
      ))}
    </div>
  );
}

/**
 * Vendas reais do checkout — o número do negócio, não o do anunciante.
 *
 * Renderiza independente da Meta (inclusive enquanto ela carrega ou se
 * falhar): o valor destes cards é justamente não depender da atribuição.
 * `atribuidas` chega null quando os dados de anúncio ainda não vieram.
 */
function CardsVendasReais({ v, atribuidas }: { v: VendasReais; atribuidas: number | null }) {
  const rastreadas = v.viaAnuncio + v.organico;
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <KpiCard
        title="Vendas totais (site)"
        value={fmtInt(v.total)}
        hint={
          atribuidas != null
            ? `Meta atribui ${fmtInt(atribuidas)} · ${fmtInt(Math.max(0, v.total - atribuidas))} fora do relatório`
            : "todos os ingressos pagos"
        }
        icon={Ticket}
        accent="mint"
        series={v.porDia.map((d) => d.vendas)}
      />
      <KpiCard
        title="Faturamento real"
        value={fmtBRL(v.faturamento / 100)}
        hint={`Ticket médio ${fmtBRL(v.total ? v.faturamento / 100 / v.total : 0)}`}
        icon={Receipt}
        accent="blue"
      />
      <KpiCard
        title="Vieram de anúncio"
        value={fmtInt(v.viaAnuncio)}
        hint={
          rastreadas > 0
            ? `${fmtPct((v.viaAnuncio / rastreadas) * 100)} das vendas rastreadas`
            : "aguardando as primeiras vendas rastreadas"
        }
        icon={MousePointerClick}
        accent="lilac"
      />
      <KpiCard
        title="Orgânicas"
        value={fmtInt(v.organico)}
        hint={
          v.semRastreio > 0
            ? `+ ${fmtInt(v.semRastreio)} sem origem rastreada`
            : "sem clique em anúncio"
        }
        icon={Users}
        accent="yellow"
      />
    </div>
  );
}

function VisaoGeral() {
  const { data, isLoading, isError, filters } = useDashboard();

  // Vendas reais do checkout. Independe dos filtros de data e da fonte de
  // anúncios: é o total do evento, o denominador honesto contra o qual ler o
  // que a Meta conseguiu atribuir.
  const { data: vendasReais } = useQuery({
    queryKey: ["vendas-reais"],
    queryFn: () => loadVendasReais(),
    staleTime: 5 * 60_000,
  });

  const filtered = useMemo(() => (data ? applyFilters(data, filters) : null), [data, filters]);
  const kpis = useMemo(
    () =>
      data && filtered
        ? computeKpis(filtered, data.ga4, data.conversoes, data.connectRate, filters)
        : null,
    [data, filtered, filters],
  );
  const serie = useMemo(() => (filtered ? serieTemporal(filtered) : []), [filtered]);
  // Métricas de conversão vêm só das campanhas de vendas — ver kpisPorObjetivo.
  const kpisVendas = useMemo(
    () => (data ? kpisPorObjetivo(data.diarioObjetivo, filters, "vendas") : null),
    [data, filters],
  );
  const serieVendas = useMemo(
    () => (data ? seriePorObjetivo(data.diarioObjetivo, filters, "vendas") : []),
    [data, filters],
  );

  // As vendas do site não dependem da Meta — aparecem mesmo se os dados de
  // anúncio falharem ou ainda estiverem carregando.
  if (isError) {
    return (
      <div className="space-y-6">
        {vendasReais && <CardsVendasReais v={vendasReais} atribuidas={null} />}
        <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-6 text-sm text-destructive">
          Erro ao carregar os dados de anúncio. Tente atualizar.
        </div>
      </div>
    );
  }

  if (isLoading || !kpis || !kpisVendas || !filtered || !data) {
    return (
      <div className="space-y-6">
        {vendasReais && <CardsVendasReais v={vendasReais} atribuidas={null} />}
        <SkeletonGrid />
        <div className="h-72 rounded-2xl bg-card border border-border animate-pulse" />
      </div>
    );
  }

  const sparkInv = serie.map((s) => s.investimento);
  const sparkLeads = serie.map((s) => s.leads);
  const sparkCli = serie.map((s) => s.cliques);
  const sparkAlc = serie.map((s) => s.alcance);
  const sparkImp = serie.map((s) => s.impressoes);

  const funilStages = [
    { label: "Impressões", value: kpis.impressoes },
    { label: "Alcance", value: kpis.alcance },
    { label: "Cliques", value: kpis.cliques },
    { label: "Sessões", value: kpis.sessoes },
    { label: "Leads", value: kpis.leads },
    { label: "Compras", value: kpis.compras ?? 0 },
  ];

  const t = tooltipStyle();

  // Custos ordenados pela jornada do funil (impressão → clique → sessão →
  // lead → carrinho → checkout → compra), para que a leitura acompanhe onde
  // o custo cresce a cada etapa. Os marcados com `vendas` saem só das
  // campanhas de conversão (etiqueta "Vendas" no tile).
  const custos = [
    { label: "CPM", value: fmtBRL(kpis.cpm), color: "coral" as const },
    { label: "CPC", value: fmtBRL(kpis.cpc), color: "lilac" as const },
    {
      label: "Custo por Sessão",
      value: fmtBRL(kpisVendas.custoPorSessao),
      color: "mint" as const,
      vendas: true,
    },
    { label: "CPL", value: fmtBRL(kpis.cpl), color: "blue" as const },
    {
      label: "Custo por Carrinho",
      value: fmtBRL(kpisVendas.custoPorAddToCart),
      color: "yellow" as const,
      vendas: true,
    },
    {
      label: "Custo por Checkout",
      value: fmtBRL(kpisVendas.custoPorCheckout),
      color: "coral" as const,
      vendas: true,
    },
    { label: "CPA", value: fmtBRL(kpisVendas.cpa), color: "mint" as const, vendas: true },
  ];

  const taxas = [
    { label: "CTR", value: fmtPct(kpisVendas.ctr), color: "lilac" as const, vendas: true },
    {
      label: "Connect Rate",
      value: fmtPct(kpisVendas.connectRate),
      color: "mint" as const,
      vendas: true,
    },
    { label: "Frequência", value: fmtNum(kpis.frequencia), color: "coral" as const },
  ];

  return (
    <div className="space-y-6">
      {/* ---- Vendas reais do checkout (todas, não só as atribuídas) ----
          Fica acima da linha de KPIs de anúncio de propósito: é o número do
          negócio. Os KPIs abaixo mostram só a parte que a Meta atribuiu. */}
      {vendasReais && <CardsVendasReais v={vendasReais} atribuidas={kpis.compras ?? 0} />}

      {/* Linha de KPIs */}
      <div className="kpi-grid grid gap-4 grid-cols-2 md:grid-cols-4 xl:grid-cols-7">
        <KpiCard
          title="Faturamento atribuído"
          value={fmtBRL(kpis.faturamento)}
          hint={`ROAS ${fmtNum(kpis.roas)}x · só o que a Meta credita`}
          icon={Receipt}
          accent="mint"
          delta={9.2}
        />
        <KpiCard
          title="Vendas atribuídas"
          value={fmtInt(kpis.compras)}
          hint={`Ticket médio ${fmtBRL(kpis.ticketMedio)}`}
          icon={ShoppingCart}
          accent="lilac"
          delta={7.5}
        />
        <KpiCard
          title="Investimento"
          value={fmtBRL(kpis.investimento)}
          hint={`Período: ${serie.length} dia(s)`}
          icon={DollarSign}
          accent="blue"
          series={sparkInv}
          delta={4.8}
        />
        <KpiCard
          title="Leads"
          value={fmtInt(kpis.leads)}
          hint={`CPL ${fmtBRL(kpis.cpl)}`}
          icon={UserPlus}
          accent="lilac"
          series={sparkLeads}
          delta={12.3}
        />
        <KpiCard
          title="Cliques"
          value={fmtInt(kpis.cliques)}
          hint={`CTR ${fmtPct(kpis.ctr)}`}
          icon={MousePointerClick}
          accent="blue"
          series={sparkCli}
          delta={3.4}
        />
        <KpiCard
          title="Alcance"
          value={fmtInt(kpis.alcance)}
          hint={`Freq. ${fmtNum(kpis.frequencia)}`}
          icon={Users}
          accent="coral"
          series={sparkAlc}
          delta={-1.6}
          deltaInverse
        />
        <KpiCard
          title="Impressões"
          value={fmtInt(kpis.impressoes)}
          hint={`CPM ${fmtBRL(kpis.cpm)}`}
          icon={Eye}
          accent="yellow"
          series={sparkImp}
          delta={2.1}
        />
      </div>

      {/* Métricas derivadas: taxas e custos, agrupadas por natureza */}
      <div className="grid gap-4 lg:grid-cols-12">
        <StatGroup
          title="Taxas de Conversão"
          subtitle="Eficiência entre etapas · “Vendas” = só campanhas de conversão"
          className="lg:col-span-4"
        >
          <div className="grid grid-cols-3 gap-3">
            {taxas.map((m) => (
              <StatTile
                key={m.label}
                label={m.label}
                desc={metricDesc(m.label)}
                value={m.value}
                color={m.color}
                badge={m.vendas ? "Vendas" : undefined}
              />
            ))}
          </div>
        </StatGroup>

        <StatGroup
          title="Custos por Etapa do Funil"
          subtitle="Do impacto à compra · “Vendas” = só campanhas de conversão"
          className="lg:col-span-8"
        >
          <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
            {custos.map((m) => (
              <StatTile
                key={m.label}
                label={m.label}
                desc={metricDesc(m.label)}
                value={m.value}
                color={m.color}
                badge={m.vendas ? "Vendas" : undefined}
              />
            ))}
          </div>
        </StatGroup>
      </div>

      {/* Linha principal: funil + séries temporais */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Esquerda — Funil */}
        <div className="lg:col-span-4 space-y-4">
          <ChartCard title="Funil de Tráfego" subtitle="Volume e conversão entre etapas">
            <FunnelChart stages={funilStages} />
          </ChartCard>
        </div>

        {/* Direita — Séries temporais */}
        <div className="lg:col-span-8 space-y-4">
          <ChartCard title="Investimento × Leads por dia" subtitle="Série temporal com eixo duplo">
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={serie} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="inv" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--chart-mint)" stopOpacity={0.45} />
                      <stop offset="100%" stopColor="var(--chart-mint)" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={false}
                    fontSize={11}
                    stroke="var(--muted-foreground)"
                  />
                  <YAxis
                    yAxisId="left"
                    tickLine={false}
                    axisLine={false}
                    fontSize={11}
                    stroke="var(--muted-foreground)"
                    tickFormatter={(v: number) => `R$${(v / 1000).toFixed(0)}k`}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    tickLine={false}
                    axisLine={false}
                    fontSize={11}
                    stroke="var(--muted-foreground)"
                  />
                  <Tooltip
                    {...t}
                    formatter={(value: number, name: string) =>
                      name === "Investimento" ? [fmtBRL(value), name] : [fmtInt(value), name]
                    }
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Area
                    yAxisId="left"
                    type="monotone"
                    dataKey="investimento"
                    name="Investimento"
                    stroke="var(--chart-mint)"
                    strokeWidth={2.5}
                    fill="url(#inv)"
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="leads"
                    name="Leads"
                    stroke="var(--chart-blue)"
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>

          <ChartCard title="Vendas por dia" subtitle="Compras das campanhas de vendas">
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={serieVendas} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={false}
                    fontSize={11}
                    stroke="var(--muted-foreground)"
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    fontSize={11}
                    stroke="var(--muted-foreground)"
                    allowDecimals={false}
                  />
                  <Tooltip {...t} formatter={(v: number) => [fmtInt(v), "Vendas"]} />
                  <Bar dataKey="purchase" radius={[8, 8, 0, 0]} fill="var(--chart-lilac)" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>
        </div>
      </div>
    </div>
  );
}
