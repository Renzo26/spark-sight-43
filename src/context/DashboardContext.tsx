import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { loadSheetsData } from "@/services/sheets";
import type { DashboardFilters, SheetsData } from "@/types/sheets";
import { defaultDateRange } from "@/utils/metrics";

interface Ctx {
  data: SheetsData | undefined;
  isLoading: boolean;
  isError: boolean;
  /** true durante qualquer busca em andamento (inicial ou refetch manual). */
  isFetching: boolean;
  /** dispara uma busca nova e resolve `true`/`false` conforme o resultado. */
  refetch: () => Promise<boolean>;
  filters: DashboardFilters;
  setFilters: (next: Partial<DashboardFilters>) => void;
}

const DashboardCtx = createContext<Ctx | null>(null);

const TODAY = new Date().toISOString().slice(0, 10);
const INITIAL: DashboardFilters = {
  dataInicio: TODAY,
  dataFim: TODAY,
};

export function DashboardProvider({ children }: { children: ReactNode }) {
  const [filters, setFiltersState] = useState<DashboardFilters>(INITIAL);
  const [touchedDates, setTouchedDates] = useState(false);

  const {
    data,
    isLoading,
    isError,
    isFetching,
    refetch: refetchQuery,
  } = useQuery({
    queryKey: ["sheets-data"],
    queryFn: () => loadSheetsData(),
    staleTime: 60_000,
    // A busca no servidor já tem retry próprio com backoff. Sem este limite, o
    // padrão do React Query (3 tentativas) multiplica por 4 o tempo de uma
    // falha — foi o que deixou o dashboard "carregando" por minutos quando a
    // consulta de insights começou a falhar.
    retry: 1,
  });

  const refetch = async (): Promise<boolean> => {
    const result = await refetchQuery();
    return !result.isError;
  };

  // Inicializa o intervalo com o range completo dos dados na primeira carga.
  const filtersResolved = useMemo<DashboardFilters>(() => {
    if (data && !touchedDates) {
      const { ini, fim } = defaultDateRange(data);
      return { ...filters, dataInicio: ini, dataFim: fim };
    }
    return filters;
  }, [data, touchedDates, filters]);

  const setFilters = (next: Partial<DashboardFilters>) => {
    if (next.dataInicio || next.dataFim) setTouchedDates(true);
    setFiltersState((prev) => ({ ...filtersResolved, ...prev, ...next }));
  };

  return (
    <DashboardCtx.Provider
      value={{
        data,
        isLoading,
        isError,
        isFetching,
        refetch,
        filters: filtersResolved,
        setFilters,
      }}
    >
      {children}
    </DashboardCtx.Provider>
  );
}

export function useDashboard(): Ctx {
  const ctx = useContext(DashboardCtx);
  if (!ctx) throw new Error("useDashboard fora do DashboardProvider");
  return ctx;
}
