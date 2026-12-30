import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { mapaCompartidas, referenciasEsperando, type Compartida } from '@/lib/compartidas';

/** Ubicaciones de referencias compartidas entre bodegas físicas (sin cantidades). El líder recibe solo las suyas. */
export function useCompartidas(inventoryId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ['ubicaciones-compartidas', inventoryId],
    enabled: !!inventoryId && enabled,
    staleTime: 30_000,
    queryFn: async () => {
      const rows: Compartida[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.rpc('ubicaciones_compartidas', { _inventory_id: inventoryId! }).range(from, from + 999);
        if (error) throw error;
        rows.push(...((data ?? []) as unknown as Compartida[]));
        if ((data?.length ?? 0) < 1000) break;
      }
      return { rows, porUbicacion: mapaCompartidas(rows), esperando: referenciasEsperando(rows) };
    },
  });
}
