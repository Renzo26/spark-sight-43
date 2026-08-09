import { createServerFn } from "@tanstack/react-start";

import { buildVendasReais, type VendasReais } from "@/services/sales-source.server";

/**
 * Vendas reais do checkout, para contrastar com o que a Meta atribui.
 * Retorna `null` quando `SALES_DATABASE_URL` não está configurada — nesse caso
 * o card não é renderizado e o dashboard segue normal.
 */
export const loadVendasReais = createServerFn({ method: "GET" }).handler(
  async (): Promise<VendasReais | null> => buildVendasReais(),
);
