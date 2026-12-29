import { supabase } from '@/integrations/supabase/client';
import type { ErpHechos } from '@/lib/erpCarga';

// Tablas y funciones de Carga ERP sin tipos generados, igual que la Zona Proveedores.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const BUCKET = 'erp-cargas';

export interface ErpCarga {
  id: string; inventory_id: string; modo: 'nuevo' | 'actualizar'; archivo: string | null; archivo_nombre: string | null;
  fecha_corte: string; totales: Record<string, Record<string, number>>; conciliacion: unknown[]; cambios: number;
  estado: 'aplicada' | 'revertida'; motivo_reversion: string | null; revertido_at: string | null; created_at: string;
}
export interface ErpDetalle { tabla: string; referencia: string; proveedor_id: string | null; familia: string | null; campo: string; valor_anterior: unknown; valor_nuevo: unknown; insertada: boolean }
export interface ErpExcluido { proveedor: string; referencia: string; tipo: string | null; disponible: number; reservada: number; total: number; motivo: string }
export interface ErpResultado { carga_id: string; inventory_id: string; cambios: number; insertadas: number; no_vienen: number; proveedores_nuevos: number; sin_costo: { referencia: string; familia: string }[] }

const fallar = (error: { message?: string } | null) => { if (error) throw error; };

export async function erpRpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  fallar(error);
  return data as T;
}

export const fetchErpHechos = (inventoryId: string | null, proveedores: string[], referencias: string[]) =>
  erpRpc<ErpHechos>('erp_carga_previsualizar', { _inventory_id: inventoryId, _proveedores: proveedores, _referencias: referencias });

export async function fetchErpCargas(inventoryId: string): Promise<ErpCarga[]> {
  const { data, error } = await db.from('erp_cargas').select('*').eq('inventory_id', inventoryId).order('created_at', { ascending: false });
  fallar(error);
  return (data ?? []) as ErpCarga[];
}

async function todas<T>(tabla: string, columnas: string, cargaId: string): Promise<T[]> {
  const out: T[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await db.from(tabla).select(columnas).eq('carga_id', cargaId).order('id').range(desde, desde + 999);
    fallar(error);
    out.push(...((data ?? []) as T[]));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}
export const fetchErpDetalle = (cargaId: string) =>
  todas<ErpDetalle>('erp_carga_detalle', 'tabla, referencia, proveedor_id, familia, campo, valor_anterior, valor_nuevo, insertada', cargaId);
export const fetchErpExcluidos = (cargaId: string) =>
  todas<ErpExcluido>('erp_saldos_excluidos', 'proveedor, referencia, tipo, disponible, reservada, total, motivo', cargaId);

export async function subirArchivoErp(carpeta: string, file: File): Promise<string> {
  const limpio = file.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_');
  const ruta = `${carpeta}/${Date.now()}_${limpio}`;
  const { error } = await supabase.storage.from(BUCKET).upload(ruta, file, { upsert: false });
  fallar(error);
  return ruta;
}

export async function descargarArchivoErp(ruta: string): Promise<Blob> {
  const { data, error } = await supabase.storage.from(BUCKET).download(ruta);
  fallar(error);
  return data as Blob;
}

export const mensajeErp = (e: unknown) => (e as { message?: string })?.message || 'Ocurrió un error inesperado';
