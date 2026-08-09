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
}

/** Compradores de teste da própria equipe — nunca entram na contagem. */
const EXCLUIR_NOME = ["%arthur%", "%sirino%", "%nicoly%"];
const EXCLUIR_EMAIL = ["%@teste.com%"];

/** Cache curto: o dashboard recarrega a cada navegação e o banco é externo. */
const TTL_MS = 5 * 60 * 1_000;
let cache: { data: VendasReais; at: number } | null = null;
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

export async function buildVendasReais(): Promise<VendasReais | null> {
  if (!getSalesDatabaseUrl()) return null; // card desativado
  if (cache && Date.now() - cache.at < TTL_MS) return cache.data;

  try {
    const db = conexao();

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
        AND buyer_name  NOT ILIKE ALL(${EXCLUIR_NOME}::text[])
        AND buyer_email NOT ILIKE ALL(${EXCLUIR_EMAIL}::text[])
    `;

    const dias = await db<{ dia: string; vendas: string }[]>`
      SELECT to_char(DATE(paid_at AT TIME ZONE 'America/Sao_Paulo'), 'YYYY-MM-DD') AS dia,
             COUNT(*) AS vendas
      FROM orders
      WHERE status = 'PAID' AND paid_at IS NOT NULL
        AND buyer_name  NOT ILIKE ALL(${EXCLUIR_NOME}::text[])
        AND buyer_email NOT ILIKE ALL(${EXCLUIR_EMAIL}::text[])
      GROUP BY 1 ORDER BY 1
    `;

    const data: VendasReais = {
      total: Number(totais.total),
      faturamento: Number(totais.faturamento),
      viaAnuncio: Number(totais.via_anuncio),
      organico: Number(totais.organico),
      semRastreio: Number(totais.sem_rastreio),
      porDia: dias.map((d) => ({ data: d.dia, vendas: Number(d.vendas) })),
    };

    cache = { data, at: Date.now() };
    return data;
  } catch (e) {
    // Banco fora do ar não pode derrubar o dashboard de anúncios: serve o
    // cache velho se houver, senão omite o card.
    console.error("[vendas] falha ao ler o banco de vendas:", (e as Error).message);
    return cache?.data ?? null;
  }
}
