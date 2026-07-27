// Fonte de dados OFICIAL do dashboard — Google Sheets alimentado pelo Stract.io.
//
// Este módulo é server-only (sufixo .server.ts): o Vite não o inclui no bundle
// do cliente. O fetch acontece no servidor (Nitro), o que evita problemas de
// CORS do endpoint gviz e mantém a lógica de parsing fora do navegador.
//
// Estrutura real da planilha (todas as abas são Meta/Facebook Ads, uma conta,
// separadas por objetivo de campanha):
//   - vendas         → OUTCOME_SALES      → tem funil de conversão completo
//   - engajamento    → OUTCOME_ENGAGEMENT → só métricas de topo/meio
//   - reconhecimento → OUTCOME_AWARENESS  → só métricas de topo
//
// As colunas são resolvidas pelo NOME do cabeçalho (ver `resolveColumns`),
// não por posição fixa: o Stract já reordenou/inseriu colunas (ex.: "Campaign
// Status") pelo menos uma vez, o que quebrava silenciosamente o parser
// baseado em índice. Os cabeçalhos também variam entre abas — a de vendas é
// bilíngue ("Investimento Spend..."), as outras só em inglês ("Spend...") —
// por isso o matcher usa substrings normalizadas (sem acento, minúsculas).
import { getSheetsConfig } from "@/lib/config.server";
import { build, type NormRow } from "@/services/normalize.server";
import type { ISODate, SheetsData } from "@/types/sheets";

// ---------- Parsers de baixo nível ----------

/** Parser de CSV que respeita aspas e vírgulas/aspas escapadas dentro de campos. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (c !== "\r") {
      field += c;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Número no formato pt-BR: "1.234,56" → 1234.56 · "1,92" → 1.92 · "190" → 190. */
function num(raw: string | undefined): number {
  if (!raw) return 0;
  let t = raw.trim();
  if (!t || t === "-") return 0;
  t = t.replace(/[R$\s%]/g, "");
  if (t.includes(",")) {
    // vírgula é o separador decimal; ponto (se houver) é separador de milhar.
    t = t.replace(/\./g, "").replace(",", ".");
  } else if (t.includes(".")) {
    // sem vírgula: em pt-BR o ponto é separador de milhar (ex.: "27.778" = 27778).
    // Os dados do Stract nunca usam ponto como decimal (decimais sempre com vírgula).
    t = t.replace(/\./g, "");
  }
  const n = parseFloat(t);
  return isFinite(n) ? n : 0;
}

/** Aceita ISO (AAAA-MM-DD) ou pt-BR (DD/MM/AAAA); devolve ISO ou null. */
function isoDate(raw: string | undefined): ISODate | null {
  if (!raw) return null;
  const t = raw.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(t);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return null;
}

// ---------- Resolução de colunas pelo nome do cabeçalho ----------

/** minúsculas, sem acento, sem espaços nas pontas — para comparar headers com robustez. */
function normalizeHeader(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

interface ColSpec {
  key: keyof NormRow | "leads" | "addToCart" | "initiateCheckout" | "purchase" | "faturamento";
  /** todas as substrings precisam estar presentes no header normalizado. */
  include: string[];
  /** nenhuma destas substrings pode estar presente (desambigua colunas parecidas). */
  exclude?: string[];
  /** coluna opcional: se ausente não gera erro (idx fica -1 e o valor vira 0). */
  optional?: boolean;
}

// Colunas presentes nas 3 abas.
const BASE_COLS: ColSpec[] = [
  { key: "data", include: ["date"] },
  { key: "campanha", include: ["campaign name"] },
  { key: "objetivo", include: ["objective"] },
  { key: "conjunto", include: ["adset name"] },
  { key: "anuncio", include: ["ad name"] },
  { key: "impressoes", include: ["impressions"] },
  { key: "alcance", include: ["reach"] },
  { key: "cliques", include: ["clicks"], exclude: ["link"] },
  { key: "linkClicks", include: ["link clicks"] },
  { key: "investimento", include: ["spend"] },
  // "Landing Page View" existe hoje só na aba de vendas, mas o Meta rastreia a
  // métrica em todas as campanhas. Resolvida como OPCIONAL em toda aba: se você
  // adicionar a coluna às abas de engajamento/reconhecimento no Stract, as
  // sessões e o Connect Rate passam a incluí-las sem mexer no código.
  { key: "pageView", include: ["landing page view"], optional: true },
];

// Colunas de funil de conversão — só existem na aba de vendas (hasFunnel).
const FUNNEL_COLS: ColSpec[] = [
  { key: "leads", include: ["fb pixel lead"] },
  { key: "addToCart", include: ["add to cart"] },
  { key: "initiateCheckout", include: ["initiate checkout"] },
  { key: "purchase", include: ["purchase"], exclude: ["value"] },
  { key: "faturamento", include: ["value", "purchase"] },
];

type ColIndex = Record<string, number>;

/**
 * Resolve o índice de cada coluna pelo nome do cabeçalho da aba (não por
 * posição fixa). Lança erro se alguma coluna obrigatória não for encontrada
 * — preferível a seguir com índice errado e corromper os números em silêncio
 * (foi exatamente isso que quebrou o dashboard quando o Stract inseriu a
 * coluna "Campaign Status" no meio do bloco de métricas).
 */
function resolveColumns(header: string[], tabLabel: string, hasFunnel: boolean): ColIndex {
  const normalized = header.map(normalizeHeader);
  const specs = hasFunnel ? [...BASE_COLS, ...FUNNEL_COLS] : BASE_COLS;
  const result: ColIndex = {};
  const missing: string[] = [];
  for (const spec of specs) {
    const idx = normalized.findIndex(
      (h) =>
        spec.include.every((s) => h.includes(s)) &&
        (spec.exclude ?? []).every((s) => !h.includes(s)),
    );
    if (idx === -1 && !spec.optional) missing.push(spec.key);
    result[spec.key] = idx;
  }
  if (missing.length > 0) {
    throw new Error(
      `Aba "${tabLabel}": não encontrei a(s) coluna(s) [${missing.join(", ")}] no cabeçalho. ` +
        `A planilha pode ter sido reestruturada — confira os nomes das colunas no Stract.io.`,
    );
  }
  return result;
}

function csvUrl(spreadsheetId: string, gid: string): string {
  return `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&gid=${gid}`;
}

async function fetchTab(spreadsheetId: string, gid: string, tabLabel: string): Promise<string[][]> {
  const res = await fetch(csvUrl(spreadsheetId, gid), {
    redirect: "follow",
    headers: { accept: "text/csv" },
  });
  if (!res.ok) {
    throw new Error(`Falha ao ler a aba "${tabLabel}" da planilha (HTTP ${res.status}).`);
  }
  return parseCsv(await res.text());
}

/** Converte as linhas cruas de uma aba em NormRow[]. `hasFunnel` = aba de vendas. */
function normalizeTab(rows: string[][], tabLabel: string, hasFunnel: boolean): NormRow[] {
  if (rows.length === 0) return [];
  const col = resolveColumns(rows[0], tabLabel, hasFunnel);
  const out: NormRow[] = [];
  // rows[0] é o cabeçalho (gviz inclui a linha de títulos).
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const data = isoDate(r[col.data]);
    if (!data) continue; // ignora linhas sem data válida (vazias/rodapés)
    out.push({
      data,
      campanha: (r[col.campanha] ?? "").trim() || "(sem campanha)",
      objetivo: (r[col.objetivo] ?? "").trim(),
      conjunto: (r[col.conjunto] ?? "").trim() || "(sem conjunto)",
      anuncio: (r[col.anuncio] ?? "").trim() || "(sem anúncio)",
      investimento: num(r[col.investimento]),
      impressoes: num(r[col.impressoes]),
      alcance: num(r[col.alcance]),
      cliques: num(r[col.cliques]),
      linkClicks: num(r[col.linkClicks]),
      leads: hasFunnel ? num(r[col.leads]) : 0,
      // pageView é opcional e pode existir em qualquer aba (não só vendas).
      pageView: col.pageView >= 0 ? num(r[col.pageView]) : 0,
      // A planilha do Stract não exporta ThruPlays, engajamento com a página
      // nem o id/thumbnail do anúncio — ficam zerados nesta fonte. O ranking
      // de criativos por objetivo mostra "—" nessas colunas com DATA_SOURCE=sheets.
      thruPlays: 0,
      pageEngagement: 0,
      addToCart: hasFunnel ? num(r[col.addToCart]) : 0,
      initiateCheckout: hasFunnel ? num(r[col.initiateCheckout]) : 0,
      purchase: hasFunnel ? num(r[col.purchase]) : 0,
      faturamento: hasFunnel ? num(r[col.faturamento]) : 0,
      temFunil: hasFunnel,
      temSessao: col.pageView >= 0,
    });
  }
  return out;
}

/**
 * Busca as abas de dados, normaliza e monta o SheetsData oficial do dashboard.
 * Cada aba é resolvida independentemente (Promise.allSettled): se uma aba
 * falhar (rede, HTTP, coluna ausente após reestruturação), as demais ainda
 * alimentam o dashboard em vez de derrubar tudo por causa de uma só fonte.
 */
export async function buildSheetsData(): Promise<SheetsData> {
  const { spreadsheetId, gids } = getSheetsConfig();
  const tabs: { label: string; gid: string; hasFunnel: boolean }[] = [
    { label: "vendas", gid: gids.vendas, hasFunnel: true },
    { label: "engajamento", gid: gids.engajamento, hasFunnel: false },
    { label: "reconhecimento", gid: gids.reconhecimento, hasFunnel: false },
  ];

  const results = await Promise.allSettled(
    tabs.map(async (tab) => {
      const rows = await fetchTab(spreadsheetId, tab.gid, tab.label);
      return normalizeTab(rows, tab.label, tab.hasFunnel);
    }),
  );

  const norm: NormRow[] = [];
  results.forEach((res, i) => {
    if (res.status === "fulfilled") {
      norm.push(...res.value);
    } else {
      console.error(`[sheets] aba "${tabs[i].label}" falhou e foi ignorada:`, res.reason);
    }
  });

  if (norm.length === 0) {
    throw new Error(
      "Nenhuma aba da planilha pôde ser lida — verifique o ID da planilha, os gids e se ela está compartilhada publicamente.",
    );
  }

  return build(norm);
}
