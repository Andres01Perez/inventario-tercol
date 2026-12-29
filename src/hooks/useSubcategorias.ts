import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

/** Subcategorías que ya existen en las ubicaciones del inventario (para listas desplegables). */
export const useSubcategorias = (inventoryId: string | null) =>
  useQuery({
    queryKey: ['subcategorias', inventoryId],
    enabled: !!inventoryId,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await supabase.rpc('get_filter_options', { _material_type: null, _inventory_id: inventoryId! });
      if (error) throw error;
      const lista = ((data as { subcategorias?: string[] | null } | null)?.subcategorias ?? []).filter(Boolean);
      return [...new Set(lista.map((s) => s.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    },
  });
