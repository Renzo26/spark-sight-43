import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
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
import { Calendar, MousePointerClick, Receipt, Ticket, Users } from "lucide-react";

import { useDashboard } from "@/context/DashboardContext";
import { loadVendasReais } from "@/services/sales";
// Só o tipo: `import type` é apagado na compilação, então o módulo server-only
// (e a credencial do banco) não entra no bundle do cliente.
import type { VendasReais } from "@/services/sales-source.server";
import { ChartCard } from "@/components/ChartCard";
import { FunnelChart } from "@/components/FunnelChart";
import { KpiCard } from "@/components/KpiCard";
import { VendasPorIngresso } from "@/components/VendasPorIngresso";
import { fmtBRL, fmtInt, fmtPct, kpisPorObjetivo, seriePorObjetivo } from "@/utils/metrics";

export const Route = createFileRoute("/operacao")({
  head: () => ({
    meta: [
      { title: "Operação — Dashboard WNBF Brazil" },
      {
        name: "description",
        content: "Funil de ações de conversão: carrinho, checkout, compra e obrigado.",
      },
    ],
  }),
  component: Operacao,
});

const DATA_INICIO_RASTREIO = "Contabilizado a partir de 08/08/2026";

interface SalesRange {
  inicio: string;
  fim: string;
}

/** Filtro de período específico dos cards de vendas reais — independente do
 * filtro global do dashboard (ver comentário em cima do useQuery abaixo). */
function FiltroVendasReais({
  range,
  onChange,
}: {
  range: SalesRange;
  onChange: (range: SalesRange) => void;
}) {
  const ativo = range.inicio || range.fim;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-sm font-semibold text-foreground">Vendas reais do site</h2>
      <div className="flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-1.5">
        <Calendar className="w-4 h-4 text-muted-foreground shrink-0" />
        <input
          type="date"
          value={range.inicio}
          onChange={(e) => onChange({ ...range, inicio: e.target.value })}
          className="h-7 bg-transparent text-sm text-foreground focus:outline-none"
          aria-label="Data inicial"
        />
        <span className="text-muted-foreground">—</span>
        <input
          type="date"
          value={range.fim}
          onChange={(e) => onChange({ ...range, fim: e.target.value })}
          className="h-7 bg-transparent text-sm text-foreground focus:outline-none"
          aria-label="Data final"
        />
        {ativo && (
          <button
            onClick={() => onChange({ inicio: "", fim: "" })}
            className="text-xs text-muted-foreground hover:text-foreground underline ml-1"
          >
            Limpar
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Vendas reais do checkout — o número do negócio, não o do anunciante.
 *
 * Renderiza independente da Meta (inclusive enquanto ela carrega ou se
 * falhar): o valor destes cards é justamente não depender da atribuição.
 */
function CardsVendasReais({ v }: { v: VendasReais }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <KpiCard
        title="Vendas totais (site)"
        value={fmtInt(v.total)}
        hint="todos os ingressos pagos"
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
        title="Vendas que vieram do anúncio"
        value={fmtInt(v.viaAnuncio)}
        hint={DATA_INICIO_RASTREIO}
        icon={MousePointerClick}
        accent="lilac"
      />
      <KpiCard
        title="Vendas orgânicas"
        value={fmtInt(v.organico)}
        hint={DATA_INICIO_RASTREIO}
        icon={Users}
        accent="yellow"
      />
    </div>
  );
}

// Toda a página olha só para as campanhas de vendas: o funil de compra não
// existe em alcance/engajamento, e somá-las diluiria custos e taxas.
function Operacao() {
  const { data, isLoading, filters } = useDashboard();

  // Período dos cards de vendas reais — próprio, não o filtro global do
  // dashboard: por padrão mostra o total do evento inteiro, o denominador
  // honesto contra o qual ler o que a Meta conseguiu atribuir. Vazio = tudo.
  const [salesRange, setSalesRange] = useState<SalesRange>({ inicio: "", fim: "" });

  const { data: vendasReais } = useQuery({
    queryKey: ["vendas-reais", salesRange.inicio, salesRange.fim],
    queryFn: () =>
      loadVendasReais({
        data: {
          dataInicio: salesRange.inicio || undefined,
          dataFim: salesRange.fim || undefined,
        },
      }),
    staleTime: 5 * 60_000,
  });

  const kpis = useMemo(
    () => (data ? kpisPorObjetivo(data.diarioObjetivo, filters, "vendas") : null),
    [data, filters],
  );
  const serie = useMemo(
    () => (data ? seriePorObjetivo(data.diarioObjetivo, filters, "vendas") : []),
    [data, filters],
  );

  if (isLoading || !data || !kpis) {
    return (
      <div className="space-y-6">
        <FiltroVendasReais range={salesRange} onChange={setSalesRange} />
        {vendasReais && <CardsVendasReais v={vendasReais} />}
        {vendasReais && (
          <VendasPorIngresso
            porIngresso={vendasReais.porIngresso}
            dataInicio={salesRange.inicio || undefined}
            dataFim={salesRange.fim || undefined}
          />
        )}
        <div className="h-96 rounded-2xl border border-border bg-card animate-pulse" />
      </div>
    );
  }

  const stages = [
    // Page View (Landing Page View do Meta) é o topo real do funil de ações:
    // é a primeira etapa própria, depois do clique no anúncio.
    { label: "Page Views", value: kpis.sessoes },
    { label: "Leads", value: kpis.leads },
    { label: "Adicionar ao Carrinho", value: kpis.addToCart },
    { label: "Iniciar Checkout", value: kpis.checkout },
    { label: "Compras", value: kpis.compras },
    { label: "Página de Obrigado", value: kpis.thankYouPage },
  ];

  const t = {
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
      {/* ---- Vendas reais do checkout (todas, não só as atribuídas) ---- */}
      <FiltroVendasReais range={salesRange} onChange={setSalesRange} />
      {vendasReais && <CardsVendasReais v={vendasReais} />}

      {/* Quebra por ingresso, separando as duas plataformas de venda */}
      {vendasReais && (
        <VendasPorIngresso
          porIngresso={vendasReais.porIngresso}
          dataInicio={salesRange.inicio || undefined}
          dataFim={salesRange.fim || undefined}
        />
      )}

      {/* Escopo dos dados desta página */}
      <p className="text-xs text-muted-foreground">
        Todos os números abaixo consideram <strong>apenas as campanhas de vendas</strong>{" "}
        (OUTCOME_SALES) no período selecionado.
      </p>

      {/* Resumo de conversão */}
      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        <MiniKpi
          label="Add to Cart (Adicionar ao Carrinho)"
          value={fmtInt(kpis.addToCart)}
          color="lilac"
        />
        <MiniKpi
          label="Initiate Checkout (Iniciar Checkout)"
          value={fmtInt(kpis.checkout)}
          color="blue"
        />
        <MiniKpi label="Purchase (Compras)" value={fmtInt(kpis.compras)} color="mint" />
        <MiniKpi
          label="ThankYou Page (Página de Obrigado)"
          value={fmtInt(kpis.thankYouPage)}
          color="coral"
        />
        <MiniKpi
          label="Faturamento (Receita gerada)"
          value={fmtBRL(kpis.faturamento)}
          color="mint"
        />
        <MiniKpi label="CPA (Custo por Aquisição)" value={fmtBRL(kpis.cpa)} color="coral" />
        <MiniKpi label="Ticket Médio" value={fmtBRL(kpis.ticketMedio)} color="blue" />
        <MiniKpi
          label="ROAS (Retorno sobre Investimento)"
          value={`${kpis.roas != null ? kpis.roas.toFixed(2).replace(".", ",") : "—"}x`}
          color="lilac"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <ChartCard
            title="Funil de Ações de Conversão"
            subtitle="Page View → Lead → Carrinho → Checkout → Compra → Obrigado"
          >
            <FunnelChart stages={stages} />
          </ChartCard>
        </div>

        <div className="lg:col-span-7">
          <ChartCard
            title="Ações de conversão por dia"
            subtitle="Volume diário de cada etapa do funil — campanhas de vendas"
          >
            <div className="h-80">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={serie} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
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
                  />
                  <Tooltip {...t} formatter={(v: number, n: string) => [fmtInt(v), n]} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar
                    dataKey="addToCart"
                    name="Carrinho"
                    fill="var(--chart-lilac)"
                    radius={[6, 6, 0, 0]}
                  />
                  <Bar
                    dataKey="initiateCheckout"
                    name="Checkout"
                    fill="var(--chart-blue)"
                    radius={[6, 6, 0, 0]}
                  />
                  <Bar
                    dataKey="purchase"
                    name="Compras"
                    fill="var(--chart-mint)"
                    radius={[6, 6, 0, 0]}
                  />
                  <Bar
                    dataKey="thankYouPage"
                    name="Obrigado"
                    fill="var(--chart-coral)"
                    radius={[6, 6, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>
        </div>
      </div>

      <ChartCard
        title="Taxas de conversão entre etapas"
        subtitle="Eficiência de cada passagem do funil"
      >
        <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
          <MiniKpi
            label="Page View → Lead"
            value={fmtPct(taxa(kpis.leads, kpis.sessoes))}
            color="coral"
          />
          <MiniKpi
            label="Lead → Carrinho"
            value={fmtPct(taxa(kpis.addToCart, kpis.leads))}
            color="lilac"
          />
          <MiniKpi
            label="Carrinho → Checkout"
            value={fmtPct(taxa(kpis.checkout, kpis.addToCart))}
            color="blue"
          />
          <MiniKpi
            label="Checkout → Compra"
            value={fmtPct(taxa(kpis.compras, kpis.checkout))}
            color="mint"
          />
        </div>
      </ChartCard>
    </div>
  );
}

function taxa(num: number, den: number): number | null {
  return den > 0 ? (num / den) * 100 : null;
}

function MiniKpi({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color: "blue" | "mint" | "lilac" | "coral";
}) {
  const map = {
    blue: "var(--chart-blue)",
    mint: "var(--chart-mint)",
    lilac: "var(--chart-lilac)",
    coral: "var(--chart-coral)",
  };
  return (
    <div className="rounded-xl bg-card border border-border p-3">
      <div className="flex items-center gap-2">
        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: map[color] }} />
        <span className="text-[10px] text-muted-foreground font-medium leading-tight">{label}</span>
      </div>
      <div className="mt-1 text-lg font-bold text-foreground tabular-nums">{value}</div>
    </div>
  );
}
