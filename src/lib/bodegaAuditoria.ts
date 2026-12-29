/**
 * Bodega de auditoría de una referencia y de una ubicación.
 * Almacén = MP + PP con Control. Planta = PP sin Control + MP ubicada en planta.
 * La regla del servidor vive en `erp_bodega_ctl` y `locations_pp_bodega`; esto solo filtra pantallas.
 */
export type BodegaAuditoria = 'almacen' | 'planta';

export interface AdminsBodega {
  mpIds: string[];
  ppIds: string[];
}

const conControl = (control: string | null | undefined) => control != null && String(control).trim() !== '';

/** ¿La referencia puede tener ubicaciones en esa bodega? (MP va en cualquiera; PP según el Control). */
export const referenciaEnBodega = (materialType: string, control: string | null | undefined, bodega: BodegaAuditoria): boolean => {
  if (materialType === 'MP') return true;
  return bodega === 'almacen' ? conControl(control) : !conControl(control);
};

/** ¿La referencia pertenece a esa bodega aunque todavía no tenga ubicación? (MP sin ubicar es de Almacén). */
export const referenciaPropiaDeBodega = (materialType: string, control: string | null | undefined, bodega: BodegaAuditoria): boolean => {
  if (materialType === 'MP') return bodega === 'almacen';
  return bodega === 'almacen' ? conControl(control) : !conControl(control);
};

/** Bodega de una ubicación según su admin asignado (null = sin bodega todavía). */
export const bodegaDeUbicacion = (assignedAdminId: string | null | undefined, admins: AdminsBodega | undefined): BodegaAuditoria | null => {
  if (!assignedAdminId || !admins) return null;
  if (admins.mpIds.includes(assignedAdminId)) return 'almacen';
  if (admins.ppIds.includes(assignedAdminId)) return 'planta';
  return null;
};

/** Una ubicación sin bodega asignada se muestra en la bodega a la que pertenece su referencia. */
export const ubicacionEnBodega = (
  loc: { assigned_admin_id?: string | null },
  ref: { material_type: string; control?: string | null },
  bodega: BodegaAuditoria,
  admins: AdminsBodega | undefined,
): boolean => {
  const b = bodegaDeUbicacion(loc.assigned_admin_id, admins);
  if (b) return b === bodega;
  return referenciaPropiaDeBodega(ref.material_type, ref.control, bodega);
};

/** Filtro `or(...)` de PostgREST sobre inventory_master para las referencias que pueden estar en la bodega. */
export const filtroMaestraBodega = (bodega: BodegaAuditoria): string =>
  bodega === 'almacen' ? 'material_type.eq.MP,control.not.is.null' : 'material_type.eq.MP,control.is.null';

/** Igual, pero solo las referencias propias de la bodega (para "sin ubicación" y conteo de referencias). */
export const filtroMaestraPropia = (bodega: BodegaAuditoria): string =>
  bodega === 'almacen' ? 'material_type.eq.MP,control.not.is.null' : 'and(material_type.eq.PP,control.is.null)';

/** Filtro `or(...)` sobre `locations_bodega_view`: ubicaciones de la bodega, y las que aún no tienen bodega según su referencia. */
export const filtroUbicacionesBodega = (bodega: BodegaAuditoria): string =>
  bodega === 'almacen'
    ? 'bodega.eq.almacen,and(bodega.is.null,or(material_type.eq.MP,control.not.is.null))'
    : 'bodega.eq.planta,and(bodega.is.null,material_type.eq.PP,control.is.null)';
