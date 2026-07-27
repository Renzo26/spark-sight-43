// Modelo normalizado compartilhado entre as fontes de dados (Google Sheets e
// Meta Marketing API). Cada fonte só precisa produzir um NormRow[]; a
// agregação em SheetsData (somatório, criativos, públicos, funil, metas...)
// é idêntica não importa de onde os dados vieram.
import type {
  ConnectRateRow,
  ConversaoRow,
  CriativoRow,
  FacebookAdsRow,
  FaseFunil,
  FaseRow,
  ISODate,
  MetaRow,
  ObjetivoCampanha,
  PublicoQFRow,
  PublicoRow,
  SheetsData,
  SomatorioRow,
} from "@/types/sheets";

// Metas de referência (Ideal/Máximo) não existem na fonte de dados — são
// projeções sobre o realizado até que metas reais sejam informadas. Ajuste
// aqui ou substitua por uma fonte de metas real quando disponível.
const META_MULT = {
  leads: { ideal: 1.15, maximo: 1.4 },
  vendas: { ideal: 1.2, maximo: 1.5 },
  faturamento: { ideal: 1.2, maximo: 1.5 },
  investimento: { ideal: 1.1, maximo: 1.25 },
} as const;

/** Uma linha = um anúncio em um dia. Formato comum entre as fontes de dados. */
export interface NormRow {
  data: ISODate;
  campanha: string;
  objetivo: string;
  conjunto: string;
  anuncio: string;
  /** ID do anúncio no Meta (ausente na planilha, que não exporta o id). */
  adId?: string;
  investimento: number;
  impressoes: number;
  alcance: number;
  cliques: number;
  /** "Cliques no Link" (Action Link Clicks). Base correta do Connect Rate
   * (o Meta calcula LPV ÷ cliques no link, não cliques totais). */
  linkClicks: number;
  leads: number;
  /** "Landing Page View" do Meta — proxy de sessão. */
  pageView: number;
  addToCart: number;
  initiateCheckout: number;
  purchase: number;
  faturamento: number;
  /** Reproduções até o ThruPlay — relevante em campanhas de engajamento. */
  thruPlays: number;
  /** Engajamentos com a página (`page_engagement`). */
  pageEngagement: number;
  /** URL do thumbnail do criativo, quando a fonte expõe. */
  previewUrl?: string;
  /** true quando a linha tem dados de funil de conversão disponíveis. */
  temFunil: boolean;
  /** true quando a linha tem dado de sessão (Landing Page View) disponível.
   * Define quais linhas entram no cálculo de sessões/Connect Rate. */
  temSessao: boolean;
}

// ---------- Classificações ----------

/** Objetivo da campanha → fase do funil de mídia. */
const FASE_POR_OBJETIVO: Record<string, FaseFunil> = {
  OUTCOME_AWARENESS: "Distribuição",
  OUTCOME_TRAFFIC: "Captação",
  OUTCOME_LEADS: "Captação",
  OUTCOME_ENGAGEMENT: "Aquecimento",
  OUTCOME_SALES: "Carrinho",
};

/**
 * Objetivo bruto do Meta → categoria usada no ranking de criativos.
 * Objetivos fora dos três grupos (tráfego, leads, app...) caem em "outro" e
 * não aparecem nos rankings por objetivo.
 */
export function objetivoNormalizado(objetivo: string): ObjetivoCampanha {
  switch (objetivo) {
    case "OUTCOME_SALES":
      return "vendas";
    case "OUTCOME_AWARENESS":
      return "alcance";
    case "OUTCOME_ENGAGEMENT":
      return "engajamento";
    default:
      return "outro";
  }
}

/** Temperatura do público inferida pelo nome da campanha/conjunto. */
function temperatura(campanha: string): "Quente" | "Frio" {
  const c = campanha.toUpperCase();
  if (/\b(QUENTE|MORNO|REMARK|RMK|LOOKALIKE|ENGAJAD|VISITANTE|CARRINHO)\b/.test(c)) return "Quente";
  return "Frio";
}

// ---------- Agregadores genéricos ----------

interface Acc {
  investimento: number;
  impressoes: number;
  alcance: number;
  cliques: number;
  leads: number;
  sessoes: number;
}
function emptyAcc(): Acc {
  return { investimento: 0, impressoes: 0, alcance: 0, cliques: 0, leads: 0, sessoes: 0 };
}
function addInto(acc: Acc, r: NormRow): void {
  acc.investimento += r.investimento;
  acc.impressoes += r.impressoes;
  acc.alcance += r.alcance;
  acc.cliques += r.cliques;
  acc.leads += r.leads;
  acc.sessoes += r.pageView;
}

// ---------- Montagem do SheetsData ----------

/** Agrega um NormRow[] (já normalizado por qualquer fonte) em SheetsData. */
export function build(norm: NormRow[]): SheetsData {
  // Somatório diário
  const byDate = new Map<ISODate, Acc>();
  for (const r of norm) {
    const a = byDate.get(r.data) ?? emptyAcc();
    addInto(a, r);
    byDate.set(r.data, a);
  }
  const somatorio: SomatorioRow[] = Array.from(byDate.entries())
    .map(([data, a]) => ({ data, ...a }))
    .sort((x, y) => x.data.localeCompare(y.data));

  // Facebook Ads por (dia, campanha)
  const fbMap = new Map<string, FacebookAdsRow>();
  for (const r of norm) {
    const k = `${r.data}::${r.campanha}`;
    const cur =
      fbMap.get(k) ?? ({ data: r.data, campanha: r.campanha, ...emptyAcc() } as FacebookAdsRow);
    cur.investimento += r.investimento;
    cur.impressoes += r.impressoes;
    cur.alcance += r.alcance;
    cur.cliques += r.cliques;
    cur.leads += r.leads;
    cur.sessoes += r.pageView;
    fbMap.set(k, cur);
  }
  const facebookAds = Array.from(fbMap.values());

  // Criativos por (dia, anúncio). Carrega o objetivo e o funil completo — o
  // ranking de criativos é quebrado por objetivo, e cada um mostra um conjunto
  // diferente de métricas.
  const crMap = new Map<string, CriativoRow>();
  for (const r of norm) {
    const k = `${r.data}::${r.anuncio}`;
    const cur =
      crMap.get(k) ??
      ({
        data: r.data,
        criativo: r.anuncio,
        adId: r.adId,
        objetivo: objetivoNormalizado(r.objetivo),
        investimento: 0,
        impressoes: 0,
        alcance: 0,
        cliques: 0,
        linkClicks: 0,
        leads: 0,
        pageView: 0,
        addToCart: 0,
        initiateCheckout: 0,
        purchase: 0,
        thruPlays: 0,
        pageEngagement: 0,
        previewUrl: r.previewUrl,
      } as CriativoRow);
    cur.investimento += r.investimento;
    cur.impressoes += r.impressoes;
    cur.alcance += r.alcance;
    cur.cliques += r.cliques;
    cur.linkClicks += r.linkClicks;
    cur.leads += r.leads;
    cur.pageView += r.pageView;
    cur.addToCart += r.addToCart;
    cur.initiateCheckout += r.initiateCheckout;
    cur.purchase += r.purchase;
    cur.thruPlays += r.thruPlays;
    cur.pageEngagement += r.pageEngagement;
    if (!cur.previewUrl && r.previewUrl) cur.previewUrl = r.previewUrl;
    if (!cur.adId && r.adId) cur.adId = r.adId;
    crMap.set(k, cur);
  }
  const fbCriativos = Array.from(crMap.values());

  // Públicos (conjuntos/adsets) por (dia, conjunto)
  const pubMap = new Map<string, PublicoRow>();
  for (const r of norm) {
    const k = `${r.data}::${r.conjunto}`;
    const cur =
      pubMap.get(k) ?? ({ data: r.data, publico: r.conjunto, ...emptyAcc() } as PublicoRow);
    cur.investimento += r.investimento;
    cur.impressoes += r.impressoes;
    cur.alcance += r.alcance;
    cur.cliques += r.cliques;
    cur.leads += r.leads;
    pubMap.set(k, cur);
  }
  const fbPublicos = Array.from(pubMap.values());

  // Público Quente × Frio por dia
  const qMap = new Map<ISODate, PublicoQFRow>();
  const fMap = new Map<ISODate, PublicoQFRow>();
  for (const r of norm) {
    const target = temperatura(r.campanha) === "Quente" ? qMap : fMap;
    const cur = target.get(r.data) ?? {
      data: r.data,
      investimento: 0,
      impressoes: 0,
      alcance: 0,
      cliques: 0,
      leads: 0,
    };
    cur.investimento += r.investimento;
    cur.impressoes += r.impressoes;
    cur.alcance += r.alcance;
    cur.cliques += r.cliques;
    cur.leads += r.leads;
    target.set(r.data, cur);
  }
  const publicoQ = Array.from(qMap.values()).sort((a, b) => a.data.localeCompare(b.data));
  const publicoF = Array.from(fMap.values()).sort((a, b) => a.data.localeCompare(b.data));

  // Fases do funil de mídia por (dia, fase)
  const faseMap = new Map<string, FaseRow>();
  for (const r of norm) {
    const fase = FASE_POR_OBJETIVO[r.objetivo];
    if (!fase) continue;
    const k = `${r.data}::${fase}`;
    const cur =
      faseMap.get(k) ??
      ({
        data: r.data,
        fase,
        investimento: 0,
        impressoes: 0,
        alcance: 0,
        cliques: 0,
        leads: 0,
      } as FaseRow);
    cur.investimento += r.investimento;
    cur.impressoes += r.impressoes;
    cur.alcance += r.alcance;
    cur.cliques += r.cliques;
    cur.leads = (cur.leads ?? 0) + r.leads;
    faseMap.set(k, cur);
  }
  const fases = Array.from(faseMap.values());

  // Funil de conversão por dia.
  // thankYouPage não existe na fonte de dados — usamos as compras como proxy
  // (cada compra concluída chega à página de obrigado).
  const convMap = new Map<ISODate, ConversaoRow>();
  for (const r of norm) {
    if (r.addToCart + r.initiateCheckout + r.purchase + r.faturamento === 0) continue;
    const cur =
      convMap.get(r.data) ??
      ({
        data: r.data,
        addToCart: 0,
        initiateCheckout: 0,
        purchase: 0,
        thankYouPage: 0,
        faturamento: 0,
      } as ConversaoRow);
    cur.addToCart += r.addToCart;
    cur.initiateCheckout += r.initiateCheckout;
    cur.purchase += r.purchase;
    cur.thankYouPage += r.purchase;
    cur.faturamento += r.faturamento;
    convMap.set(r.data, cur);
  }
  const conversoes = Array.from(convMap.values()).sort((a, b) => a.data.localeCompare(b.data));

  // Metas — realizado real; Ideal/Máximo são projeções (ver META_MULT).
  const totLeads = somatorio.reduce((s, x) => s + x.leads, 0);
  const totInv = somatorio.reduce((s, x) => s + x.investimento, 0);
  const totVendas = conversoes.reduce((s, x) => s + x.purchase, 0);
  const totFat = conversoes.reduce((s, x) => s + x.faturamento, 0);
  const metas: MetaRow[] = [
    {
      metrica: "Leads",
      realizado: totLeads,
      ideal: Math.round(totLeads * META_MULT.leads.ideal),
      maximo: Math.round(totLeads * META_MULT.leads.maximo),
      formato: "int",
    },
    {
      metrica: "Vendas",
      realizado: totVendas,
      ideal: Math.round(totVendas * META_MULT.vendas.ideal),
      maximo: Math.round(totVendas * META_MULT.vendas.maximo),
      formato: "int",
    },
    {
      metrica: "Faturamento",
      realizado: totFat,
      ideal: Math.round(totFat * META_MULT.faturamento.ideal),
      maximo: Math.round(totFat * META_MULT.faturamento.maximo),
      formato: "brl",
    },
    {
      metrica: "Investimento",
      realizado: totInv,
      ideal: Math.round(totInv * META_MULT.investimento.ideal),
      maximo: Math.round(totInv * META_MULT.investimento.maximo),
      formato: "brl",
    },
  ];

  // Connect Rate = Landing Page View ÷ Cliques no Link (mesma fórmula do Meta).
  // Considera só as linhas com dado de sessão disponível (`temSessao`).
  // `landingSessoes` fica 0 (não há uma 2ª etapa "Home → páginas posteriores"
  // nas fontes atuais; aggConnectRate trata isso como "sem dado").
  const crMapDia = new Map<ISODate, { linkClicks: number; pageView: number }>();
  for (const r of norm) {
    if (!r.temSessao) continue;
    const cur = crMapDia.get(r.data) ?? { linkClicks: 0, pageView: 0 };
    cur.linkClicks += r.linkClicks;
    cur.pageView += r.pageView;
    crMapDia.set(r.data, cur);
  }
  const connectRate: ConnectRateRow[] = Array.from(crMapDia.entries())
    .map(([data, v]) => ({
      data,
      cliques: v.linkClicks,
      homeSessoes: v.pageView,
      landingSessoes: 0,
    }))
    .sort((a, b) => a.data.localeCompare(b.data));

  return {
    somatorio,
    facebookAds,
    googleAds: [], // não há Google Ads nas fontes atuais
    fbCriativos,
    fbPublicos,
    publicoQ,
    publicoF,
    fases,
    ga4: [], // não há GA4 nas fontes atuais
    gruposWhats: [], // não há grupos de WhatsApp nas fontes atuais
    conversoes,
    connectRate,
    metas,
    ultimaAtualizacao: new Date().toISOString(),
  };
}
