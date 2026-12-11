// Reglas de "crear una referencia nueva durante el conteo".
// El servidor (crear_referencia_y_ubicacion / crear_referencia_pt_y_ubicacion) es la autoridad;
// estas funciones dejan el formulario alineado con lo que el servidor acepta.

export type Bodega = 'almacen' | 'planta';
export type Familia = 'MP' | 'PP';
export const ORIGEN_CREADA = 'creada_en_conteo';

/** Mayúsculas, sin espacios en los extremos y con los espacios repetidos reducidos a uno. */
export const normalizarReferencia = (texto: string | null | undefined): string =>
  String(texto ?? '').trim().replace(/\s+/g, ' ').toUpperCase();

/** Roles que pueden crear referencias o ubicaciones durante el conteo. */
export const puedeCrearReferencia = (role: string | null | undefined): boolean =>
  ['superadmin', 'admin', 'admin_mp', 'admin_pp', 'supervisor'].includes(role ?? '');

/** Bodegas donde el rol puede crear una referencia nueva de MP/PP. */
export function bodegasPermitidas(role: string | null | undefined): Bodega[] {
  if (role === 'admin_mp') return ['almacen'];
  if (role === 'admin_pp') return ['planta'];
  return puedeCrearReferencia(role) ? ['planta', 'almacen'] : [];
}

/**
 * Control con el que nace la referencia: toda MP lleva candado (así la ve el Admin MP);
 * la PP lleva candado solo si se encontró en Almacén, para que quede en esa bodega.
 */
export const controlReferenciaNueva = (familia: Familia, bodega: Bodega): string | null =>
  familia === 'MP' || bodega === 'almacen' ? '🔒' : null;

/** Pisos PT donde el rol puede crear: el supervisor solo en los que tiene asignados. */
export function pisosPermitidos(
  role: string | null | undefined,
  userId: string | null | undefined,
  asignaciones: Array<{ piso: string; supervisor_id: string | null }>,
): string[] {
  if (!puedeCrearReferencia(role)) return [];
  const pisos = role === 'supervisor' ? asignaciones.filter(a => a.supervisor_id === userId) : asignaciones;
  return [...new Set(pisos.map(a => a.piso))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
}

/** Etiqueta del badge en Auditoría y Valorización. */
export const etiquetaNueva = (costoU: number | null | undefined): string =>
  costoU == null || Number(costoU) === 0 ? 'Nueva · sin costo' : 'Nueva';
