import { Store } from "lucide-react";

import type { VendasIngresso } from "@/services/sales-source.server";
import { UTICKET_EXPORTADO_EM, totaisUticket } from "@/data/uticket";
import { ChartCard } from "@/components/ChartCard";
import { fmtBRL, fmtInt } from "@/utils/metrics";

/** Ordem fixa dos ingressos — não segue o ranking, para a leitura não mudar
 * quando o filtro de data muda a posição relativa das linhas. */
const CATALOGO: { slug: string; nome: string }[] = [
  { slug: "passaporte-2-dias", nome: "Passaporte 2 Dias" },
  { slug: "dia-1", nome: "Ingresso Dia 1" },
  { slug: "dia-2", nome: "Ingresso Dia 2" },
];

interface Linha {
  slug: string;
  nome: string;
  uticketQtd: number;
  uticketValor: number;
  lpQtd: number;
  lpValor: number;
  qtd: number;
  valor: number;
}

function dataBR(iso: string): string {
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

export function VendasPorIngresso({
  porIngresso,
  dataInicio,
  dataFim,
}: {
  porIngresso: VendasIngresso[];
  dataInicio?: string;
  dataFim?: string;
}) {
  const uticket = totaisUticket(dataInicio, dataFim);
  const lp = new Map(porIngresso.map((i) => [i.slug, i]));

  // Um ingresso que exista só no banco (slug novo) não pode sumir do card.
  const extras = porIngresso
    .filter((i) => !CATALOGO.some((c) => c.slug === i.slug))
    .map((i) => ({ slug: i.slug, nome: i.nome }));

  const linhas: Linha[] = [...CATALOGO, ...extras].map(({ slug, nome }) => {
    const u = uticket[slug] ?? { qtd: 0, valor: 0 };
    const l = lp.get(slug);
    return {
      slug,
      nome,
      uticketQtd: u.qtd,
      uticketValor: u.valor,
      lpQtd: l?.qtd ?? 0,
      lpValor: l?.valor ?? 0,
      qtd: u.qtd + (l?.qtd ?? 0),
      valor: u.valor + (l?.valor ?? 0),
    };
  });

  const soma = linhas.reduce(
    (a, l) => ({
      uticketQtd: a.uticketQtd + l.uticketQtd,
      uticketValor: a.uticketValor + l.uticketValor,
      lpQtd: a.lpQtd + l.lpQtd,
      lpValor: a.lpValor + l.lpValor,
      qtd: a.qtd + l.qtd,
      valor: a.valor + l.valor,
    }),
    { uticketQtd: 0, uticketValor: 0, lpQtd: 0, lpValor: 0, qtd: 0, valor: 0 },
  );

  const num = "px-3 py-2.5 text-right tabular-nums whitespace-nowrap";
  const head = "px-3 py-2 text-[11px] font-semibold uppercase tracking-wide whitespace-nowrap";

  return (
    <ChartCard
      title="Ingressos vendidos por plataforma"
      subtitle="uTicket (a outra plataforma) × nossa landing page, por tipo de ingresso."
      action={
        <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground whitespace-nowrap">
          <Store className="w-3.5 h-3.5" />
          uTicket até {dataBR(UTICKET_EXPORTADO_EM)}
        </span>
      }
    >
      <div className="overflow-x-auto -mx-1">
        <table className="w-full text-sm border-collapse">
          <thead className="text-muted-foreground">
            <tr>
              <th className={`${head} text-left`} rowSpan={2}>
                Ingresso
              </th>
              <th className={`${head} text-center border-l border-border`} colSpan={2}>
                uTicket
              </th>
              <th className={`${head} text-center border-l border-border`} colSpan={2}>
                Nossa LP
              </th>
              <th className={`${head} text-center border-l border-border`} colSpan={2}>
                Total
              </th>
            </tr>
            <tr className="text-[10px]">
              <th className={`${head} text-right border-l border-border`}>Qtd</th>
              <th className={`${head} text-right`}>Receita</th>
              <th className={`${head} text-right border-l border-border`}>Qtd</th>
              <th className={`${head} text-right`}>Receita</th>
              <th className={`${head} text-right border-l border-border`}>Qtd</th>
              <th className={`${head} text-right`}>Receita</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => (
              <tr key={l.slug} className="border-t border-border">
                <td className="px-3 py-2.5 font-medium text-foreground whitespace-nowrap">
                  {l.nome}
                </td>
                <td className={`${num} border-l border-border`}>{fmtInt(l.uticketQtd)}</td>
                <td className={`${num} text-muted-foreground`}>{fmtBRL(l.uticketValor / 100)}</td>
                <td className={`${num} border-l border-border`}>{fmtInt(l.lpQtd)}</td>
                <td className={`${num} text-muted-foreground`}>{fmtBRL(l.lpValor / 100)}</td>
                <td className={`${num} border-l border-border font-semibold`}>{fmtInt(l.qtd)}</td>
                <td className={`${num} font-semibold`}>{fmtBRL(l.valor / 100)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-border font-semibold text-foreground">
              <td className="px-3 py-2.5 whitespace-nowrap">Total</td>
              <td className={`${num} border-l border-border`}>{fmtInt(soma.uticketQtd)}</td>
              <td className={num}>{fmtBRL(soma.uticketValor / 100)}</td>
              <td className={`${num} border-l border-border`}>{fmtInt(soma.lpQtd)}</td>
              <td className={num}>{fmtBRL(soma.lpValor / 100)}</td>
              <td className={`${num} border-l border-border`}>{fmtInt(soma.qtd)}</td>
              <td className={num}>{fmtBRL(soma.valor / 100)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </ChartCard>
  );
}
