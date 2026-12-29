import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

/**
 * Columnas de auditoría que no tienen ningún dato en todo el inventario
 * (rondas sin conteos, sin validaciones, sin costos). Solo decide qué se oculta
 * por defecto en pantalla; no afecta cálculos ni exportaciones.
 */
export function useColumnasVaciasAuditoria(
  ambito: 'mppp' | 'pt',
  inventoryId: string | null | undefined,
  materialType?: string,
): string[] {
  const { data } = useQuery({
    // Mismo prefijo que la tabla: se refresca cuando la auditoría invalida sus datos.
    queryKey: [ambito === 'pt' ? 'audit-pt' : 'audit-bodega', 'columnas-vacias', inventoryId, materialType ?? null],
    enabled: !!inventoryId,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const conteos = ambito === 'pt' ? 'pt_counts' : 'inventory_counts';
      const validaciones = ambito === 'pt' ? 'pt_validated_counts' : 'validated_counts';
      const rondas = ambito === 'pt' ? [1, 2, 3, 4] : [1, 2, 3, 4, 5];

      const hay = async (q: PromiseLike<{ data: unknown[] | null; error: unknown }>) => {
        const { data: filas, error } = await q;
        if (error) throw error;
        return (filas?.length ?? 0) > 0;
      };

      const [porRonda, hayValidaciones, hayCostos] = await Promise.all([
        Promise.all(rondas.map((r) => hay(
          supabase.from(conteos).select('location_id').eq('inventory_id', inventoryId!).eq('audit_round', r).limit(1),
        ))),
        hay(supabase.from(validaciones).select('location_id').eq('inventory_id', inventoryId!).limit(1)),
        ambito === 'pt'
          ? Promise.resolve(false) // PT no tiene costo unitario
          : hay(
              supabase.from('inventory_master').select('referencia')
                .eq('inventory_id', inventoryId!)
                .eq('material_type', materialType === 'PP' ? 'PP' : 'MP')
                .gt(materialType === 'PP' ? 'costo_u_pp' : 'costo_u_mp', 0)
                .limit(1),
            ),
      ]);

      const vacias: string[] = [];
      rondas.forEach((r, i) => { if (!porRonda[i]) vacias.push(`c${r}`); });
      if (!hayValidaciones) {
        vacias.push('validado');
        // En PT el descuadre solo se muestra cuando hay validación.
        if (ambito === 'pt') vacias.push('desc_und');
      }
      if (!hayCostos) vacias.push('desc_valor');
      return vacias;
    },
  });
  return data ?? [];
}
