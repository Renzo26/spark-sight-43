import { createServerFn } from "@tanstack/react-start";

import { getDataSource } from "@/lib/config.server";
import { buildMetaData } from "@/services/meta-source.server";
import { buildSheetsData } from "@/services/sheets-source.server";
import type { SheetsData } from "@/types/sheets";

/**
 * Fonte de dados do dashboard, selecionada pela env `DATA_SOURCE`:
 *   - "sheets" (padrão): Google Sheets alimentado pelo Stract.io
 *   - "meta": Meta Marketing API direto na fonte
 *
 * As duas produzem exatamente o mesmo `SheetsData`, o que permite alternar
 * (e comparar os números lado a lado) sem tocar em nada do dashboard.
 *
 * Env por fonte — ver src/lib/config.server.ts:
 *   sheets → SHEETS_SPREADSHEET_ID / SHEETS_GID_*
 *   meta   → META_ACCESS_TOKEN / META_AD_ACCOUNT_ID / META_API_VERSION / META_SINCE
 */

/** Server function chamada pelo React Query no DashboardContext. */
export const loadSheetsData = createServerFn({ method: "GET" }).handler(
  async (): Promise<SheetsData> =>
    getDataSource() === "meta" ? buildMetaData() : buildSheetsData(),
);
