import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import {
  ValorizacionBodega,
  ValorizacionFamilia,
  ValorizacionMatrizRow,
  ValorizacionProveedorRow,
  BodegaMatriz,
  ValorizacionResumenRow,
  ValorizacionRow,
} from '@/lib/valorizacion';

const PAGE_SIZE = 1000;

export function useValorizacion(inventoryId: string | null) {
  return useQuery<ValorizacionRow[]>({
    queryKey: ['valorizacion-bodega', inventoryId],
    enabled: !!inventoryId,
    refetchInterval: 30_000,
    queryFn: async () => {
      if (!inventoryId) return [];
      const all: ValorizacionRow[] = [];
      let from = 0;
      while (true) {
        const { data, error } = await supabase
          .rpc('valorizacion_bodega', { _inventory_id: inventoryId })
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw error;
        const batch = data ?? [];
        for (const r of batch) {
          all.push({
            referencia: r.referencia,
            familia: r.familia as ValorizacionFamilia,
            bodega: r.bodega as ValorizacionBodega,
            control: r.control,
            erp_bodega: Number(r.erp_bodega ?? 0),
            costo_u: Number(r.costo_u ?? 0),
            sin_costo: Boolean(r.sin_costo),
            cant_a_montar: Number(r.cant_a_montar ?? 0),
            estado: r.estado,
            num_ubicaciones: Number(r.num_ubicaciones ?? 0),
            valor_inicial: Number(r.valor_inicial ?? 0),
            valor_a_montar: Number(r.valor_a_montar ?? 0),
            dif_valor: Number(r.dif_valor ?? 0),
            cant_validada_inactivas: Number(r.cant_validada_inactivas ?? 0),
            origen: r.origen === 'ajuste_cierre' ? 'ajuste_cierre' : 'validado',
            motivo_ajuste: r.motivo_ajuste,
            soporte_ajuste: r.soporte_ajuste,
          });
        }
        if (batch.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
      }
      return all;
    },
  });
}

export function useValorizacionResumen(inventoryId: string | null) {
  return useQuery<ValorizacionResumenRow[]>({
    queryKey: ['valorizacion-resumen', inventoryId],
    enabled: !!inventoryId,
    refetchInterval: 30_000,
    queryFn: async () => {
      if (!inventoryId) return [];
      const { data, error } = await supabase.rpc('valorizacion_resumen', {
        _inventory_id: inventoryId,
      });
      if (error) throw error;
      return (data ?? []).map((r) => ({
        familia: r.familia as ValorizacionFamilia,
        bodega: r.bodega as ValorizacionBodega,
        referencias: Number(r.referencias ?? 0),
        total_inv_inicial: Number(r.total_inv_inicial ?? 0),
        total_inv_a_montar: Number(r.total_inv_a_montar ?? 0),
        costo_dif_negativa: Number(r.costo_dif_negativa ?? 0),
        costo_dif_positiva: Number(r.costo_dif_positiva ?? 0),
        valor_ajustes_cierre: Number(r.valor_ajustes_cierre ?? 0),
      }));
    },
  });
}

/** Totales por bodega y familia, con Proveedores, calculados en el servidor. */
export function useValorizacionMatriz(inventoryId: string | null) {
  return useQuery<ValorizacionMatrizRow[]>({
    queryKey: ['valorizacion-matriz', inventoryId],
    enabled: !!inventoryId,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('valorizacion_matriz', { _inventory_id: inventoryId! });
      if (error) throw error;
      return (data ?? []).map((r) => ({
        bodega: r.bodega as BodegaMatriz,
        familia: r.familia as ValorizacionFamilia,
        referencias: Number(r.referencias ?? 0),
        total_inv_inicial: Number(r.total_inv_inicial ?? 0),
        total_inv_a_montar: Number(r.total_inv_a_montar ?? 0),
        costo_dif_negativa: Number(r.costo_dif_negativa ?? 0),
        costo_dif_positiva: Number(r.costo_dif_positiva ?? 0),
        valor_ajustes_cierre: Number(r.valor_ajustes_cierre ?? 0),
        auditadas: Number(r.auditadas ?? 0),
        forzadas: Number(r.forzadas ?? 0),
        abiertas: Number(r.abiertas ?? 0),
      }));
    },
  });
}

export function useValorizacionProveedores(inventoryId: string | null) {
  return useQuery<ValorizacionProveedorRow[]>({
    queryKey: ['valorizacion-proveedores', inventoryId],
    enabled: !!inventoryId,
    refetchInterval: 30_000,
    queryFn: async () => {
      const all: ValorizacionProveedorRow[] = [];
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await supabase
          .rpc('valorizacion_proveedores', { _inventory_id: inventoryId! })
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw error;
        const batch = data ?? [];
        for (const r of batch) {
          all.push({
            id: r.id,
            proveedor: r.proveedor,
            referencia: r.referencia,
            familia: r.familia as ValorizacionFamilia,
            erp: Number(r.erp ?? 0),
            costo_u: Number(r.costo_u ?? 0),
            sin_costo: Boolean(r.sin_costo),
            cant_a_montar: Number(r.cant_a_montar ?? 0),
            estado: r.estado,
            valor_inicial: Number(r.valor_inicial ?? 0),
            valor_a_montar: Number(r.valor_a_montar ?? 0),
            dif_valor: Number(r.dif_valor ?? 0),
          });
        }
        if (batch.length < PAGE_SIZE) break;
      }
      return all;
    },
  });
}
