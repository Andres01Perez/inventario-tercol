import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

export interface PuntoConteo {
  id: string;
  bodega_fisica: string;
  punto: string;
  activo: boolean;
}

const ordenAZ = (a: string, b: string) => a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });

/** Catálogo global de bodegas físicas y puntos. La fila con punto vacío registra la bodega. */
export function usePuntosConteo() {
  const query = useQuery({
    queryKey: ['puntos-conteo'],
    staleTime: 60 * 1000,
    queryFn: async (): Promise<PuntoConteo[]> => {
      const { data, error } = await supabase
        .from('puntos_conteo')
        .select('id, bodega_fisica, punto, activo')
        .order('bodega_fisica')
        .order('punto');
      if (error) throw error;
      return data ?? [];
    },
  });

  const catalogo = useMemo(() => {
    const filas = (query.data ?? []).filter(p => p.activo);
    const bodegas = [...new Set(filas.map(p => p.bodega_fisica))].sort(ordenAZ);
    const puntosDe = (bodega?: string | null) =>
      filas
        .filter(p => p.punto !== '' && (!bodega || p.bodega_fisica.toLowerCase() === bodega.toLowerCase()))
        .map(p => p.punto)
        .filter((p, i, a) => a.indexOf(p) === i)
        .sort(ordenAZ);
    return { bodegas, puntosDe };
  }, [query.data]);

  return { ...query, ...catalogo };
}
