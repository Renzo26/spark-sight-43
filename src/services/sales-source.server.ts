// Vendas REAIS do site — lidas direto do banco do checkout (Supabase/Postgres).
//
// Por que existe: a Meta só reporta as compras que consegue ATRIBUIR a um
// anúncio. O total de ingressos vendidos é outro número, e maior. Sem os dois
// lado a lado é impossível saber se uma queda no relatório é queda de venda ou
// perda de atribuição — foi exatamente o que aconteceu em 08/2026, quando as
// vendas no Pix pararam de ser atribuídas e o painel travou em 29.
//
// Origem da venda: o checkout grava `fbc` (id do clique no anúncio) no pedido.
//   fbc preenchido -> veio de clique em anúncio do Meta
//   fbc nulo       -> orgânico
// Pedidos anteriores à correção não têm o campo: entram como "não rastreado",
// nunca como orgânico — contá-los como orgânico seria inventar dado.
//
// Módulo server-only (.server.ts): a credencial nunca chega ao bundle do cliente.
import postgres from "postgres";

import { getSalesDatabaseUrl } from "@/lib/config.server";

export interface VendasDia {
  data: string;
  vendas: number;
}

export interface VendasIngresso {
  /** `dia-1` | `dia-2` | `passaporte-2-dias` — mesma chave usada no catálogo. */
  slug: string;
  /** Nome exibido, como gravado no pedido. */
  nome: string;
  qtd: number;
  /** Faturamento bruto em CENTAVOS. */
  valor: number;
}

export interface VendasReais {
  /** Total de ingressos pagos (exclui os pedidos de teste da equipe). */
  total: number;
  /** Faturamento bruto em CENTAVOS. */
  faturamento: number;
  /** Pedidos com `fbc` — vieram de clique em anúncio do Meta. */
  viaAnuncio: number;
  /** Pedidos rastreados sem `fbc` — orgânicos. */
  organico: number;
  /** Pedidos anteriores à captura de atribuição: origem desconhecida. */
  semRastreio: number;
  /** Série diária para o sparkline. */
  porDia: VendasDia[];
  /** Quebra por tipo de ingresso — o lado "LP" do comparativo com a uTicket. */
  porIngresso: VendasIngresso[];
}

/** Compradores de teste da própria equipe — nunca entram na contagem.
 *
 * Por e-mail EXATO, não por nome: `%arthur%` derrubaria silenciosamente um
 * comprador real chamado Arthur, e o erro só apareceria como faturamento
 * faltando. Esta lista é a mesma do dashboard do dev (`backend/scripts/
 * dashboard.py`, no repo WNBF) — os dois precisam bater. */
const EXCLUIR_EMAIL = [
  "arthur.renzospider@gmail.com",
  "arthur.renzo@icloud.com",
  "nicolydepaula@hotmail.com",
  "contatosguilhermes@gmail.com",
  "guibr59@gmail.com",
  "wnbfbrasil@gmail.com",
  "joao@teste.com",
  "maria@teste.com",
];

export interface VendasReaisFiltro {
  /** Início do período, formato YYYY-MM-DD. Omitido = sem limite inferior. */
  dataInicio?: string;
  /** Fim do período, formato YYYY-MM-DD. Omitido = sem limite superior. */
  dataFim?: string;
}

/** Cache curto: o dashboard recarrega a cada navegação e o banco é externo. */
const TTL_MS = 5 * 60 * 1_000;
const cache = new Map<string, { data: VendasReais; at: number }>();
let sql: ReturnType<typeof postgres> | null = null;

function conexao() {
  if (!sql) {
    const url = getSalesDatabaseUrl();
    if (!url) throw new Error("SALES_DATABASE_URL não configurada");
    // Poucas conexões: é leitura leve e o pooler do Supabase é compartilhado.
    sql = postgres(url, { max: 2, idle_timeout: 20, ssl: "require" });
  }
  return sql;
}

export async function buildVendasReais(
  filtro: VendasReaisFiltro = {},
): Promise<VendasReais | null> {
  if (!getSalesDatabaseUrl()) return null; // card desativado

  const { dataInicio, dataFim } = filtro;
  const cacheKey = `${dataInicio ?? "-"}_${dataFim ?? "-"}`;
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.at < TTL_MS) return cached.data;

  try {
    const db = conexao();

    // Filtro de período: comparado na data de pagamento em horário de Brasília,
    // igual ao agrupamento diário abaixo. Sem intervalo, considera tudo.
    const periodo =
      dataInicio && dataFim
        ? db`AND paid_at IS NOT NULL
             AND DATE(paid_at AT TIME ZONE 'America/Sao_Paulo') BETWEEN ${dataInicio}::date AND ${dataFim}::date`
        : db``;

    const [totais] = await db<
      {
        total: string;
        faturamento: string;
        via_anuncio: string;
        organico: string;
        sem_rastreio: string;
      }[]
    >`
      SELECT
        COUNT(*)                                                    AS total,
        COALESCE(SUM(total_amount), 0)                              AS faturamento,
        COUNT(*) FILTER (WHERE fbc IS NOT NULL)                     AS via_anuncio,
        COUNT(*) FILTER (WHERE fbc IS NULL AND client_user_agent IS NOT NULL) AS organico,
        COUNT(*) FILTER (WHERE client_user_agent IS NULL)           AS sem_rastreio
      FROM orders
      WHERE status = 'PAID'
        -- venda real tem cobrança no Asaas; pedido de simulação não tem
        AND asaas_payment_id IS NOT NULL
        AND lower(buyer_email) <> ALL(${EXCLUIR_EMAIL}::text[])
        AND buyer_email NOT ILIKE '%@teste.com'
        ${periodo}
    `;

    const dias = await db<{ dia: string; vendas: string }[]>`
      SELECT to_char(DATE(paid_at AT TIME ZONE 'America/Sao_Paulo'), 'YYYY-MM-DD') AS dia,
             COUNT(*) AS vendas
      FROM orders
      WHERE status = 'PAID' AND paid_at IS NOT NULL
        AND asaas_payment_id IS NOT NULL
        AND lower(buyer_email) <> ALL(${EXCLUIR_EMAIL}::text[])
        AND buyer_email NOT ILIKE '%@teste.com'
        ${periodo}
      GROUP BY 1 ORDER BY 1
    `;

    // Quebra por tipo de ingresso. Agrupa pelo slug (estável) e pega o nome
    // pelo MAX — o nome é snapshot do momento da compra e pode ter variado.
    const ingressos = await db<
      { slug: string; nome: string; qtd: string; valor: string }[]
    >`
      SELECT ticket_slug              AS slug,
             MAX(ticket_name)         AS nome,
             COUNT(*)                 AS qtd,
             COALESCE(SUM(total_amount), 0) AS valor
      FROM orders
      WHERE status = 'PAID'
        AND asaas_payment_id IS NOT NULL
        AND lower(buyer_email) <> ALL(${EXCLUIR_EMAIL}::text[])
        AND buyer_email NOT ILIKE '%@teste.com'
        ${periodo}
      GROUP BY ticket_slug
    `;

    const data: VendasReais = {
      total: Number(totais.total),
      faturamento: Number(totais.faturamento),
      viaAnuncio: Number(totais.via_anuncio),
      organico: Number(totais.organico),
      semRastreio: Number(totais.sem_rastreio),
      porDia: dias.map((d) => ({ data: d.dia, vendas: Number(d.vendas) })),
      porIngresso: ingressos.map((i) => ({
        slug: i.slug,
        nome: i.nome,
        qtd: Number(i.qtd),
        valor: Number(i.valor),
      })),
    };

    cache.set(cacheKey, { data, at: Date.now() });
    return data;
  } catch (e) {
    // Banco fora do ar não pode derrubar o dashboard de anúncios: serve o
    // cache velho se houver, senão omite o card.
    console.error("[vendas] falha ao ler o banco de vendas:", (e as Error).message);
    return cache.get(cacheKey)?.data ?? null;
  }
}
