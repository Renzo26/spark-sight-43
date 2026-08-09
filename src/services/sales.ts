import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { buildVendasReais, type VendasReais } from "@/services/sales-source.server";

/**
 * Vendas reais do checkout, para contrastar com o que a Meta atribui.
 * Retorna `null` quando `SALES_DATABASE_URL` não está configurada — nesse caso
 * o card não é renderizado e o dashboard segue normal.
 *
 * `dataInicio`/`dataFim` (YYYY-MM-DD) filtram por data de pagamento; omitidos,
 * traz o total do evento inteiro.
 */
export const loadVendasReais = createServerFn({ method: "GET" })
  .inputValidator(
    z.object({
      dataInicio: z.string().optional(),
      dataFim: z.string().optional(),
    }),
  )
  .handler(async ({ data }): Promise<VendasReais | null> => buildVendasReais(data));
