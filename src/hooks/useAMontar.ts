import { supabase } from '@/integrations/supabase/client';
import type {
  AMontarAmbito,
  AMontarControl,
  AMontarMpPpRow,
  AMontarPendiente,
  AMontarPtRow,
  FuenteProveedores,
  ProveedorRow,
} from '@/lib/aMontar';

const PAGE = 1000;

type PageResult<T> = { data: T[] | null; error: { message: string } | null };

async function fetchAllPages<T>(page: (from: number, to: number) => PromiseLike<PageResult<T>>): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const batch = data ?? [];
    all.push(...batch);
    if (batch.length < PAGE) return all;
  }
}

export async function fetchAMontarControl(inventoryId: string, ambito: AMontarAmbito): Promise<AMontarControl> {
  const { data, error } = await supabase.rpc('a_montar_control', { _inventory_id: inventoryId, _ambito: ambito });
  if (error) throw new Error(error.message);
  const r = data?.[0];
  if (!r) throw new Error('No se pudo obtener el control de totales');
  return {
    filas_maestra: Number(r.filas_maestra ?? 0),
    filas_mp: Number(r.filas_mp ?? 0),
    filas_pp: Number(r.filas_pp ?? 0),
    total_unidades: Number(r.total_unidades ?? 0),
    total_almacen: Number(r.total_almacen ?? 0),
    total_planta: Number(r.total_planta ?? 0),
    cerrados_forzados: Number(r.cerrados_forzados ?? 0),
    bloqueantes: Number(r.bloqueantes ?? 0),
    filas_proveedores: Number(r.filas_proveedores ?? 0),
    total_proveedores: Number(r.total_proveedores ?? 0),
    fuente_proveedores: (r.fuente_proveedores as FuenteProveedores | null) ?? null,
  };
}

export async function fetchAMontarPendientes(inventoryId: string, ambito: AMontarAmbito): Promise<AMontarPendiente[]> {
  const rows = await fetchAllPages((from, to) =>
    supabase.rpc('a_montar_pendientes', { _inventory_id: inventoryId, _ambito: ambito }).range(from, to),
  );
  return rows.map((r) => ({
    referencia: r.referencia,
    familia: r.familia,
    bodega: r.bodega,
    estado: r.estado,
    ronda: r.ronda,
    ubicaciones_sin_conteo: Number(r.ubicaciones_sin_conteo ?? 0),
    proveedor: r.proveedor ?? null,
  }));
}

export async function fetchAMontarMpPp(inventoryId: string): Promise<AMontarMpPpRow[]> {
  const rows = await fetchAllPages((from, to) =>
    supabase.rpc('a_montar_mp_pp', { _inventory_id: inventoryId }).range(from, to),
  );
  return rows.map((r) => ({
    referencia: r.referencia,
    familia: r.familia,
    cant_almacen: Number(r.cant_almacen ?? 0),
    cant_planta: Number(r.cant_planta ?? 0),
    forzado: Boolean(r.forzado),
  }));
}

export async function fetchAMontarPt(inventoryId: string): Promise<AMontarPtRow[]> {
  const rows = await fetchAllPages((from, to) =>
    supabase.rpc('a_montar_pt', { _inventory_id: inventoryId }).range(from, to),
  );
  return rows.map((r) => ({ referencia: r.referencia, cantidad: Number(r.cantidad ?? 0), forzado: Boolean(r.forzado) }));
}

/** Hoja PROVEEDORES: Zona Proveedores del inventario; si no tiene, el listado importado. */
export async function fetchAMontarProveedores(inventoryId: string): Promise<ProveedorRow[]> {
  const rows = await fetchAllPages((from, to) =>
    supabase.rpc('a_montar_proveedores', { _inventory_id: inventoryId }).range(from, to),
  );
  return rows.map((r) => ({ referencia: r.referencia, cantidad: Number(r.cantidad ?? 0), proveedor: r.proveedor }));
}

export async function fetchFuenteProveedores(inventoryId: string): Promise<FuenteProveedores> {
  const { data, error } = await supabase.rpc('a_montar_fuente_proveedores', { _inventory_id: inventoryId });
  if (error) throw new Error(error.message);
  return data === 'zona' ? 'zona' : 'listado';
}

export async function fetchConteosProveedor(inventoryId: string): Promise<ProveedorRow[]> {
  const rows = await fetchAllPages((from, to) =>
    supabase
      .from('conteos_proveedor')
      .select('referencia, cantidad, proveedor, soporte')
      .eq('inventory_id', inventoryId)
      .order('referencia')
      .order('proveedor')
      .order('id')
      .range(from, to),
  );
  return rows.map((r) => ({ referencia: r.referencia, cantidad: Number(r.cantidad ?? 0), proveedor: r.proveedor, soporte: r.soporte }));
}

/** referencia normalizada -> referencia de la maestra MP/PP. */
export async function fetchMasterRefs(inventoryId: string): Promise<Map<string, string>> {
  const rows = await fetchAllPages((from, to) =>
    supabase.from('inventory_master').select('referencia').eq('inventory_id', inventoryId).order('referencia').range(from, to),
  );
  const map = new Map<string, string>();
  for (const r of rows) map.set(String(r.referencia).trim().toUpperCase(), r.referencia);
  return map;
}

export async function registrarExportacionAMontar(inventoryId: string, ambito: AMontarAmbito, archivo: string) {
  const { error } = await supabase.rpc('registrar_exportacion_a_montar', {
    _inventory_id: inventoryId,
    _ambito: ambito,
    _archivo: archivo,
  });
  if (error) throw new Error(error.message);
}
