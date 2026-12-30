/**
 * Bodega de auditoría de una referencia y de una ubicación.
 * MP y PP con Control se ubican y auditan en Almacén (Cant.Alm / C.Alm) y en Planta (PLd + PLr);
 * la PP sin Control vive solo en Planta con todo su saldo.
 * La regla del servidor vive en `erp_bodega_ctl` y `locations_pp_bodega`; esto filtra pantallas y la refleja para pruebas.
 */
export type BodegaAuditoria = 'almacen' | 'planta';

export interface AdminsBodega {
  mpIds: string[];
  ppIds: string[];
}

const conControl = (control: string | null | undefined) => control != null && String(control).trim() !== '';

export interface SaldosErp {
  material_type: string;
  control?: string | null;
  cant_alm_mp?: number | null;
  cant_alm_pp?: number | null;
  cant_pld?: number | null;
  cant_plr?: number | null;
}

const num = (v: number | null | undefined) => Number(v) || 0;

/**
 * ERP de una referencia en una bodega de auditoría (misma regla que `erp_bodega_ctl`).
 * `regla` es la del inventario (`inventories.regla_erp`): 1 = la anterior, en la que la PP con Control
 * llevaba todo su saldo a Almacén; 2 = la vigente, en la que reparte C.Alm / C.PLd + C.PLr como la MP.
 */
export const erpPorBodega = (m: SaldosErp, bodega: BodegaAuditoria, regla: number = 2): number => {
  const planta = num(m.cant_pld) + num(m.cant_plr);
  if (m.material_type === 'PP' && (!conControl(m.control) || regla === 1)) {
    const propia: BodegaAuditoria = conControl(m.control) ? 'almacen' : 'planta';
    return bodega === propia ? num(m.cant_alm_pp) + planta : 0;
  }
  if (bodega === 'planta') return planta;
  return m.material_type === 'MP' ? num(m.cant_alm_mp) : num(m.cant_alm_pp);
};

/**
 * Bodegas donde la referencia tiene saldo ERP y ninguna ubicación activa (misma regla que `referencias_sin_ubicacion`).
 * Una ubicación sin bodega asignada (null) cubre ambas.
 */
export const bodegasSinUbicacion = (m: SaldosErp, bodegasConUbicacion: Array<BodegaAuditoria | null>, regla: number = 2): BodegaAuditoria[] =>
  (['almacen', 'planta'] as BodegaAuditoria[]).filter(
    (b) => erpPorBodega(m, b, regla) > 0 && !bodegasConUbicacion.some((u) => u === b || u === null),
  );

/** ¿La referencia puede tener ubicaciones en esa bodega? (MP y PP con Control en cualquiera; PP sin Control solo en Planta). */
export const referenciaEnBodega = (materialType: string, control: string | null | undefined, bodega: BodegaAuditoria): boolean => {
  if (materialType === 'MP' || conControl(control)) return true;
  return bodega === 'planta';
};

/** ¿La referencia pertenece a esa bodega aunque todavía no tenga ubicación? (MP y PP con Control sin ubicar son de Almacén). */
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
  bodega === 'almacen' ? 'material_type.eq.MP,control.not.is.null' : 'material_type.eq.MP,material_type.eq.PP';

/** Igual, pero solo las referencias propias de la bodega: en Planta, PP sin Control y PP con Control con saldo en Planta. */
export const filtroMaestraPropia = (bodega: BodegaAuditoria): string =>
  bodega === 'almacen'
    ? 'material_type.eq.MP,control.not.is.null'
    : 'and(material_type.eq.PP,control.is.null),and(material_type.eq.PP,cant_pld.gt.0),and(material_type.eq.PP,cant_plr.gt.0)';

/** Filtro `or(...)` sobre `locations_bodega_view`: ubicaciones de la bodega, y las que aún no tienen bodega según su referencia. */
export const filtroUbicacionesBodega = (bodega: BodegaAuditoria): string =>
  bodega === 'almacen'
    ? 'bodega.eq.almacen,and(bodega.is.null,or(material_type.eq.MP,control.not.is.null))'
    : 'bodega.eq.planta,and(bodega.is.null,material_type.eq.PP,control.is.null)';
