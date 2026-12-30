import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { BodegaAuditoria } from '@/lib/bodegaAuditoria';

export interface SinUbicacionRow {
  referencia: string;
  familia: string;
  control: boolean;
  bodega: BodegaAuditoria;
  erp_bodega: number;
  erp_total: number;
}

/** Referencias con saldo ERP en una bodega de auditoría y ninguna ubicación activa allí (una fila por referencia y bodega). */
export async function fetchSinUbicacion(inventoryId: string, bodega?: BodegaAuditoria | null): Promise<SinUbicacionRow[]> {
  const all: SinUbicacionRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .rpc('referencias_sin_ubicacion', { _inventory_id: inventoryId, _bodega: bodega ?? undefined })
      .range(from, from + 999);
    if (error) throw error;
    all.push(...((data ?? []) as SinUbicacionRow[]).map((r) => ({ ...r, erp_bodega: Number(r.erp_bodega ?? 0), erp_total: Number(r.erp_total ?? 0) })));
    if ((data?.length ?? 0) < 1000) return all;
  }
}

export function useSinUbicacion(inventoryId: string | null | undefined, bodega?: BodegaAuditoria | null, enabled = true) {
  return useQuery({
    queryKey: ['admin-inventory', 'sin-ubicacion-bodega', inventoryId, bodega ?? 'todas'],
    enabled: !!inventoryId && enabled,
    staleTime: 60_000,
    queryFn: () => fetchSinUbicacion(inventoryId!, bodega),
  });
}
