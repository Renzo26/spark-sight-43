/**
 * Vendas da uTicket — a outra plataforma de ingressos do evento, que vendeu antes
 * da nossa landing page e SEGUE VENDENDO em paralelo.
 *
 * A uTicket não expõe API, só export manual em .xlsx. Por isso estes números são
 * estáticos, enquanto os da LP vêm do banco ao vivo — e por isso o card mostra
 * `UTICKET_EXPORTADO_EM` na tela: enquanto a uTicket vender, este arquivo envelhece,
 * e um número velho não pode passar por atual.
 *
 * Para atualizar: reexporte a lista de participantes na uTicket e regenere este
 * arquivo a partir dela (agregando por dia + tipo, só status "Confirmado").
 * Não edite à mão — são 71 linhas.
 *
 * Recorte deste export: só "Confirmado" (6 cancelados ficaram de fora).
 * Os lotes são somados por tipo, porque o ingresso da LP não tem lote no nome:
 *   INGRESSO 10-10 - Nº LOTE     -> dia-1
 *   INGRESSO 11-10 - Nº LOTE     -> dia-2
 *   PASSAPORTE 2 DIAS - Nº LOTE  -> passaporte-2-dias
 *
 * Conferido no export: 234 ingressos, R$ 32,018.00.
 */
export interface VendaUticket {
  /** Data da compra, YYYY-MM-DD. */
  dia: string;
  slug: "dia-1" | "dia-2" | "passaporte-2-dias";
  qtd: number;
  /** Centavos — mesma unidade de `total_amount` no banco. */
  valor: number;
}

/** Data do export da uTicket que originou estes dados. */
export const UTICKET_EXPORTADO_EM = "2026-08-27";
/** Compra mais recente presente no export. */
export const UTICKET_ULTIMA_COMPRA = "2026-08-24";

export const VENDAS_UTICKET: readonly VendaUticket[] = [
  { dia: "2026-05-10", slug: "passaporte-2-dias", qtd: 4, valor: 75600 },
  { dia: "2026-05-11", slug: "dia-1", qtd: 2, valor: 22800 },
  { dia: "2026-05-11", slug: "passaporte-2-dias", qtd: 2, valor: 37800 },
  { dia: "2026-05-12", slug: "passaporte-2-dias", qtd: 8, valor: 151200 },
  { dia: "2026-05-13", slug: "dia-2", qtd: 3, valor: 34200 },
  { dia: "2026-05-13", slug: "passaporte-2-dias", qtd: 1, valor: 18900 },
  { dia: "2026-05-14", slug: "dia-1", qtd: 2, valor: 22800 },
  { dia: "2026-05-14", slug: "dia-2", qtd: 2, valor: 22800 },
  { dia: "2026-05-15", slug: "dia-2", qtd: 1, valor: 11400 },
  { dia: "2026-05-19", slug: "dia-1", qtd: 2, valor: 22800 },
  { dia: "2026-05-21", slug: "passaporte-2-dias", qtd: 1, valor: 18900 },
  { dia: "2026-05-23", slug: "passaporte-2-dias", qtd: 2, valor: 37800 },
  { dia: "2026-05-24", slug: "passaporte-2-dias", qtd: 1, valor: 18900 },
  { dia: "2026-05-27", slug: "dia-2", qtd: 2, valor: 22800 },
  { dia: "2026-05-28", slug: "passaporte-2-dias", qtd: 1, valor: 18900 },
  { dia: "2026-05-29", slug: "dia-1", qtd: 1, valor: 11400 },
  { dia: "2026-05-29", slug: "passaporte-2-dias", qtd: 1, valor: 18900 },
  { dia: "2026-05-30", slug: "passaporte-2-dias", qtd: 1, valor: 18900 },
  { dia: "2026-06-01", slug: "dia-1", qtd: 1, valor: 11400 },
  { dia: "2026-06-02", slug: "dia-1", qtd: 1, valor: 11400 },
  { dia: "2026-06-08", slug: "dia-2", qtd: 4, valor: 45600 },
  { dia: "2026-06-11", slug: "dia-2", qtd: 2, valor: 22800 },
  { dia: "2026-06-12", slug: "dia-1", qtd: 2, valor: 22800 },
  { dia: "2026-06-13", slug: "dia-2", qtd: 1, valor: 11400 },
  { dia: "2026-06-14", slug: "passaporte-2-dias", qtd: 1, valor: 18900 },
  { dia: "2026-06-21", slug: "passaporte-2-dias", qtd: 2, valor: 37800 },
  { dia: "2026-06-25", slug: "dia-2", qtd: 1, valor: 11400 },
  { dia: "2026-06-29", slug: "passaporte-2-dias", qtd: 1, valor: 18900 },
  { dia: "2026-06-30", slug: "passaporte-2-dias", qtd: 1, valor: 18900 },
  { dia: "2026-07-01", slug: "dia-1", qtd: 8, valor: 91200 },
  { dia: "2026-07-01", slug: "passaporte-2-dias", qtd: 2, valor: 37800 },
  { dia: "2026-07-04", slug: "dia-1", qtd: 7, valor: 79800 },
  { dia: "2026-07-04", slug: "dia-2", qtd: 1, valor: 11400 },
  { dia: "2026-07-05", slug: "dia-2", qtd: 5, valor: 57000 },
  { dia: "2026-07-06", slug: "dia-2", qtd: 2, valor: 22800 },
  { dia: "2026-07-06", slug: "passaporte-2-dias", qtd: 1, valor: 18900 },
  { dia: "2026-07-07", slug: "dia-1", qtd: 1, valor: 11400 },
  { dia: "2026-07-07", slug: "dia-2", qtd: 4, valor: 45600 },
  { dia: "2026-07-07", slug: "passaporte-2-dias", qtd: 1, valor: 18900 },
  { dia: "2026-07-08", slug: "dia-2", qtd: 4, valor: 45600 },
  { dia: "2026-07-09", slug: "dia-1", qtd: 3, valor: 34200 },
  { dia: "2026-07-10", slug: "dia-1", qtd: 9, valor: 102600 },
  { dia: "2026-07-10", slug: "dia-2", qtd: 2, valor: 22800 },
  { dia: "2026-07-11", slug: "dia-1", qtd: 4, valor: 45600 },
  { dia: "2026-07-11", slug: "passaporte-2-dias", qtd: 1, valor: 18900 },
  { dia: "2026-07-12", slug: "dia-2", qtd: 2, valor: 22800 },
  { dia: "2026-07-13", slug: "dia-1", qtd: 3, valor: 34200 },
  { dia: "2026-07-13", slug: "passaporte-2-dias", qtd: 1, valor: 18900 },
  { dia: "2026-07-14", slug: "dia-1", qtd: 2, valor: 22800 },
  { dia: "2026-07-14", slug: "dia-2", qtd: 2, valor: 22800 },
  { dia: "2026-07-15", slug: "dia-1", qtd: 6, valor: 68400 },
  { dia: "2026-07-15", slug: "dia-2", qtd: 2, valor: 22800 },
  { dia: "2026-07-16", slug: "dia-1", qtd: 1, valor: 11400 },
  { dia: "2026-07-16", slug: "dia-2", qtd: 2, valor: 22800 },
  { dia: "2026-07-17", slug: "dia-1", qtd: 5, valor: 57000 },
  { dia: "2026-07-17", slug: "passaporte-2-dias", qtd: 1, valor: 18900 },
  { dia: "2026-07-18", slug: "dia-1", qtd: 4, valor: 45600 },
  { dia: "2026-07-18", slug: "dia-2", qtd: 1, valor: 11400 },
  { dia: "2026-07-19", slug: "dia-1", qtd: 8, valor: 91200 },
  { dia: "2026-07-19", slug: "passaporte-2-dias", qtd: 7, valor: 132300 },
  { dia: "2026-07-20", slug: "dia-1", qtd: 31, valor: 353400 },
  { dia: "2026-07-20", slug: "dia-2", qtd: 6, valor: 68400 },
  { dia: "2026-07-20", slug: "passaporte-2-dias", qtd: 20, valor: 378000 },
  { dia: "2026-07-21", slug: "dia-1", qtd: 5, valor: 71000 },
  { dia: "2026-07-21", slug: "dia-2", qtd: 2, valor: 28400 },
  { dia: "2026-07-21", slug: "passaporte-2-dias", qtd: 1, valor: 26500 },
  { dia: "2026-07-22", slug: "dia-1", qtd: 1, valor: 14200 },
  { dia: "2026-07-22", slug: "dia-2", qtd: 8, valor: 119200 },
  { dia: "2026-08-09", slug: "dia-1", qtd: 1, valor: 14200 },
  { dia: "2026-08-11", slug: "dia-1", qtd: 1, valor: 14200 },
  { dia: "2026-08-24", slug: "dia-1", qtd: 2, valor: 28400 },
];

/** Soma por slug, respeitando o mesmo filtro de data dos demais cards. */
export function totaisUticket(
  dataInicio?: string,
  dataFim?: string,
): Record<string, { qtd: number; valor: number }> {
  const acc: Record<string, { qtd: number; valor: number }> = {};
  for (const v of VENDAS_UTICKET) {
    if (dataInicio && v.dia < dataInicio) continue;
    if (dataFim && v.dia > dataFim) continue;
    const balde = (acc[v.slug] ??= { qtd: 0, valor: 0 });
    balde.qtd += v.qtd;
    balde.valor += v.valor;
  }
  return acc;
}
