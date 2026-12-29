import { supabase } from '@/integrations/supabase/client';
import { ROLES_LIDER_PROVEEDOR } from '@/lib/accesoRol';

// Las tablas y funciones de la Zona Proveedores se consultan sin tipos generados para no depender del orden de regeneración.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface Proveedor {
  id: string;
  codigo_erp: string;
  nombre: string;
  tipo: 'externo' | 'interno';
  activo: boolean;
  alias: string[];
}

export interface ProvAuditoriaRow {
  id: string;
  proveedor_id: string;
  proveedor: string;
  codigo_erp: string;
  tipo_proveedor: string;
  referencia: string;
  descripcion: string | null;
  material_type: string;
  um: string | null;
  factor_um: number;
  erp_disponible: number;
  erp_reservada: number;
  erp_total: number;
  fecha_corte_erp: string | null;
  costo_u: number;
  status: string;
  audit_round: number;
  origen: string;
  origen_ref: string | null;
  c1: number | null;
  c2: number | null;
  c3: number | null;
  observacion: string | null;
  validado: number | null;
  validado_ronda: number | null;
  motivo: string | null;
  soporte: string | null;
  soporte_archivo: string | null;
  dif_und: number | null;
  dif_valor: number | null;
}

export interface ProvCapturaRow {
  id: string;
  referencia: string;
  descripcion: string | null;
  material_type: string;
  um: string | null;
  factor_um: number;
  status: string;
  audit_round: number;
  c1: number | null;
  c2: number | null;
  c3: number | null;
  observacion: string | null;
  validado: number | null;
  motivo: string | null;
  erp_total: number | null;
  origen_ref: string | null;
}

export interface ProvSesion {
  id: string;
  proveedor_id: string;
  fecha_corte: string;
  fecha_inventario: string | null;
  hora_inicio: string | null;
  hora_fin: string | null;
  tipo_inventario: string | null;
  delegado_tercol: string | null;
  delegado_proveedor: string | null;
  archivo_soporte: string | null;
}

export interface ProvControl {
  referencias_maestra: number;
  referencias_zona: number;
  total_maestra: number;
  total_zona: number;
  diferencias_total: number;
  diferencias: { referencia: string; familia: string | null; maestra: number; zona: number; diferencia: number }[];
}

export interface SaldosPreview {
  total_filas: number;
  excluidas: number;
  excluidos_detalle: { proveedor: string; filas: number }[];
  invalidas: number[];
  en_cero: number;
  sin_maestra_total: number;
  sin_maestra: { fila: number; referencia: string; proveedor: string; total: number }[];
  aplicables: number;
  repetidas: number;
  proveedores: { codigo: string; nombre: string; nuevo: boolean; referencias: number; sin_maestra: number; disponible: number; reservado: number; total: number }[];
}

const fallar = (error: { message?: string } | null) => {
  if (error) throw error;
};

const NUMS: (keyof ProvAuditoriaRow)[] = ['factor_um', 'erp_disponible', 'erp_reservada', 'erp_total', 'costo_u', 'c1', 'c2', 'c3', 'validado', 'dif_und', 'dif_valor'];
const aNumero = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export async function fetchProveedores(): Promise<Proveedor[]> {
  const { data, error } = await db.from('proveedores').select('id, codigo_erp, nombre, tipo, activo, alias').order('nombre');
  fallar(error);
  return (data ?? []) as Proveedor[];
}

export async function fetchExcluidos(): Promise<string[]> {
  const { data, error } = await db.from('prov_excluidos').select('nombre').order('nombre');
  fallar(error);
  return ((data ?? []) as { nombre: string }[]).map((r) => r.nombre);
}

export async function fetchAsignaciones(): Promise<{ proveedor_id: string; supervisor_id: string }[]> {
  const { data, error } = await db.from('prov_asignaciones').select('proveedor_id, supervisor_id');
  fallar(error);
  return data ?? [];
}

export interface Lider { id: string; nombre: string; rol: string }

/** Líderes que pueden capturar en proveedores: líderes de conteo, líderes de proveedores y administradores de bodega. */
export async function fetchLideres(): Promise<Lider[]> {
  const { data: roles, error } = await supabase.from('user_roles').select('user_id, role').in('role', ROLES_LIDER_PROVEEDOR);
  fallar(error);
  const ids = (roles ?? []).map((r) => r.user_id);
  if (ids.length === 0) return [];
  const { data: perfiles, error: e2 } = await supabase.from('profiles').select('id, full_name, email').in('id', ids);
  fallar(e2);
  const rol = new Map((roles ?? []).map((r) => [r.user_id, r.role as string]));
  return (perfiles ?? [])
    .map((p) => ({ id: p.id, nombre: p.full_name || p.email || 'Sin nombre', rol: rol.get(p.id) ?? '' }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

/** Todas las filas de la zona, de 1.000 en 1.000 (la función ordena por proveedor y referencia). */
export async function fetchProvAuditoria(inventoryId: string): Promise<ProvAuditoriaRow[]> {
  const out: ProvAuditoriaRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.rpc('prov_auditoria', { _inventory_id: inventoryId }).range(from, from + 999);
    fallar(error);
    const lote = (data ?? []) as Record<string, unknown>[];
    lote.forEach((r) => {
      const fila = { ...r } as Record<string, unknown>;
      NUMS.forEach((k) => { fila[k] = aNumero(r[k]); });
      out.push(fila as unknown as ProvAuditoriaRow);
    });
    if (lote.length < 1000) break;
  }
  return out;
}

export async function fetchProvCaptura(inventoryId: string, proveedorId: string): Promise<ProvCapturaRow[]> {
  const out: ProvCapturaRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.rpc('prov_captura', { _inventory_id: inventoryId, _proveedor_id: proveedorId }).range(from, from + 999);
    fallar(error);
    const lote = (data ?? []) as Record<string, unknown>[];
    lote.forEach((r) => out.push({
      ...(r as unknown as ProvCapturaRow),
      factor_um: Number(r.factor_um ?? 1), c1: aNumero(r.c1), c2: aNumero(r.c2), c3: aNumero(r.c3),
      validado: aNumero(r.validado), erp_total: aNumero(r.erp_total),
    }));
    if (lote.length < 1000) break;
  }
  return out;
}

export async function fetchSesiones(inventoryId: string, proveedorId: string): Promise<ProvSesion[]> {
  const { data, error } = await db.from('prov_sesiones').select('*').eq('inventory_id', inventoryId).eq('proveedor_id', proveedorId)
    .order('fecha_corte', { ascending: false });
  fallar(error);
  return (data ?? []) as ProvSesion[];
}

/** Última fecha de corte de sesión por proveedor en el inventario. */
export async function fetchCortesDeSesion(inventoryId: string): Promise<Record<string, string>> {
  const { data, error } = await db.from('prov_sesiones').select('proveedor_id, fecha_corte').eq('inventory_id', inventoryId)
    .order('fecha_corte', { ascending: true });
  fallar(error);
  const m: Record<string, string> = {};
  ((data ?? []) as { proveedor_id: string; fecha_corte: string }[]).forEach((s) => { m[s.proveedor_id] = s.fecha_corte; });
  return m;
}

export async function fetchProvControl(inventoryId: string): Promise<ProvControl> {
  const { data, error } = await db.rpc('prov_control_maestra', { _inventory_id: inventoryId });
  fallar(error);
  return data as ProvControl;
}

export async function provRpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  fallar(error);
  return data as T;
}

export async function subirSoporte(proveedorId: string, file: File): Promise<string> {
  const limpio = file.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_');
  const ruta = `${proveedorId}/${Date.now()}_${limpio}`;
  const { error } = await supabase.storage.from('prov-soportes').upload(ruta, file, { upsert: false });
  fallar(error);
  return ruta;
}

export async function abrirSoporte(ruta: string) {
  const { data, error } = await supabase.storage.from('prov-soportes').createSignedUrl(ruta, 300);
  fallar(error);
  if (data?.signedUrl) window.open(data.signedUrl, '_blank', 'noopener');
}

export const mensajeError = (e: unknown) => {
  const m = (e as { message?: string })?.message;
  return m && m.trim() ? m : 'No se pudo completar la acción';
};
