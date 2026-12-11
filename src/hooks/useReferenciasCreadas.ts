import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { ORIGEN_CREADA } from '@/lib/referenciaNueva';

export interface ReferenciaCreada {
  referencia: string;
  familia: 'MP' | 'PP' | 'PT';
  descripcion: string | null;
  costo_u: number | null;
  creada_por: string | null;
  creada_por_nombre: string | null;
  creada_at: string | null;
}

/** Referencias creadas durante el conteo en el inventario (suelen ser pocas). */
export function useReferenciasCreadas(inventoryId: string | null, tipo: 'mppp' | 'pt', enabled = true) {
  return useQuery({
    queryKey: ['referencias-creadas', tipo, inventoryId],
    enabled: enabled && !!inventoryId,
    queryFn: async (): Promise<ReferenciaCreada[]> => {
      let rows: Omit<ReferenciaCreada, 'creada_por_nombre'>[] = [];
      if (tipo === 'pt') {
        const { data, error } = await supabase.from('pt_master')
          .select('referencia, descripcion, creada_por, creada_at')
          .eq('inventory_id', inventoryId!).eq('origen', ORIGEN_CREADA).order('referencia').limit(1000);
        if (error) throw error;
        rows = (data ?? []).map(r => ({ ...r, familia: 'PT' as const, costo_u: null }));
      } else {
        const { data, error } = await supabase.from('inventory_master')
          .select('referencia, material_type, descripcion, costo_u_mp, costo_u_pp, creada_por, creada_at')
          .eq('inventory_id', inventoryId!).eq('origen', ORIGEN_CREADA).order('referencia').limit(1000);
        if (error) throw error;
        rows = (data ?? []).map(r => ({
          referencia: r.referencia, familia: r.material_type as 'MP' | 'PP', descripcion: r.descripcion,
          costo_u: r.material_type === 'MP' ? r.costo_u_mp : r.costo_u_pp, creada_por: r.creada_por, creada_at: r.creada_at,
        }));
      }
      const ids = [...new Set(rows.map(r => r.creada_por).filter(Boolean))] as string[];
      const nombres = new Map<string, string>();
      if (ids.length) {
        const { data } = await supabase.from('profiles').select('id, full_name, email').in('id', ids);
        (data ?? []).forEach(p => nombres.set(p.id, p.full_name || p.email || ''));
      }
      return rows.map(r => ({ ...r, creada_por_nombre: r.creada_por ? nombres.get(r.creada_por) ?? null : null }));
    },
  });
}
