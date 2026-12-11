// Reglas de "una referencia, una sola vez por bodega física".
// La ganadora de cada grupo la decide el servidor (reporte_ubicaciones_duplicadas);
// aquí viven la clave, la acción sugerida, el impacto y la detección dentro de un archivo.

export type BodegaAuditoria = 'almacen' | 'planta';
export type Decision = 'desactivar' | 'fusionar';
export type AccionSugerida = 'desactivar' | 'requiere_decision' | 'revision_manual';

export interface DupUbicacion {
  id: string;
  created_at: string | null;
  punto_referencia: string | null;
  lider: string | null;
  c1: number | null; c2: number | null; c3: number | null; c4: number | null; c5: number | null;
  validado: number | null;
  validado_ronda: number | null;
  activo: boolean;
  n_conteos: number;
  total_conteos: number;
  cantidad_vigente: number;
  es_ganadora: boolean;
}

export interface DupGrupo {
  clave: string;
  referencia: string;
  bodega: BodegaAuditoria;
  familia: 'MP' | 'PP' | 'PT';
  location_name: string | null;
  estado: string | null;
  ronda: number | null;
  ajuste_vigente: boolean;
  costo_u: number;
  ganadora_id: string;
  ubicaciones: DupUbicacion[];
}

export interface DupPtGrupo {
  referencia: string;
  piso: string;
  ubic: string;
  ubicaciones: Array<{
    id: string; created_at: string | null; prodc: string | null; linea: string | null; lider: string | null;
    c1: number | null; c2: number | null; c3: number | null; c4: number | null; validado: number | null;
  }>;
}

export interface EvaluacionGrupo {
  accion: AccionSugerida;
  /** Decisiones que el superadmin puede ejecutar desde la pantalla. */
  permitidas: Decision[];
  /** Decisión que se aplicaría (la elegida si está permitida, o la única posible). */
  decision: Decision | null;
  impactoUnidades: number;
  impactoValor: number;
  motivo: string;
}

const AUDITADOS = new Set(['auditado', 'cerrado_forzado']);

/** Igual que normalize_location_name en la base de datos. */
export function normalizeLocationName(name: string | null | undefined): string | null {
  if (name == null) return null;
  const t = name.trim();
  if (/^\d+$/.test(t)) return `Bodega ${t}`;
  let m = /^bodega\s*(\d+)$/i.exec(t);
  if (m) return `Bodega ${m[1]}`;
  m = /^almac[eé]n\s*(?:-|y)\s*bodega\s*(\d+)$/i.exec(t);
  if (m) return `Almacén - bodega ${m[1]}`;
  return t.replace(/\s+/g, ' ');
}

/** PP se audita en una sola bodega según Control; MP usa la bodega indicada. */
export function bodegaEfectiva(
  bodega: BodegaAuditoria,
  master?: { material_type: string; control: string | null } | null,
): BodegaAuditoria {
  if (master?.material_type === 'PP') return master.control === null ? 'planta' : 'almacen';
  return bodega;
}

/** Clave de duplicado; null cuando la ubicación no está sujeta a la regla. */
export function claveUbicacion(referencia: string, bodega: BodegaAuditoria, locationName: string | null | undefined): string | null {
  const nombre = normalizeLocationName(locationName)?.toLowerCase() ?? '';
  if (!nombre || nombre === 'ajuste de cierre') return null;
  return `${referencia}|${bodega}|${nombre}`;
}

const rondas = (u: DupUbicacion) => [u.c1, u.c2, u.c3, u.c4, u.c5];

export function mismosConteos(a: DupUbicacion, b: DupUbicacion): boolean {
  const ra = rondas(a); const rb = rondas(b);
  return ra.every((v, i) => (v == null ? rb[i] == null : rb[i] != null && Number(v) === Number(rb[i])));
}

export function impactoDecision(grupo: DupGrupo, decision: Decision): number {
  if (decision === 'fusionar') return 0;
  return 0 - grupo.ubicaciones
    .filter(u => u.id !== grupo.ganadora_id)
    .reduce((s, u) => s + Number(u.cantidad_vigente ?? 0), 0);
}

export function evaluarGrupo(grupo: DupGrupo, elegida?: Decision | null): EvaluacionGrupo {
  const ganadora = grupo.ubicaciones.find(u => u.id === grupo.ganadora_id);
  const perdedoras = grupo.ubicaciones.filter(u => u.id !== grupo.ganadora_id);
  const auditada = AUDITADOS.has(grupo.estado ?? '');
  const impDesactivar = impactoDecision(grupo, 'desactivar');
  const manual = (motivo: string): EvaluacionGrupo => ({
    accion: 'revision_manual', permitidas: [], decision: null,
    impactoUnidades: impDesactivar, impactoValor: impDesactivar * Number(grupo.costo_u ?? 0), motivo,
  });

  if (!ganadora) return manual('El grupo no tiene ubicación ganadora');
  if (grupo.ajuste_vigente) return manual('La referencia tiene un ajuste de cierre vigente');

  const repetidas = perdedoras.every(u => u.n_conteos === 0 || mismosConteos(u, ganadora));

  if (repetidas) {
    if (auditada && impDesactivar !== 0) return manual('Está auditada y desactivar cambiaría su cantidad a montar');
    return {
      accion: 'desactivar', permitidas: ['desactivar'], decision: 'desactivar',
      impactoUnidades: impDesactivar, impactoValor: impDesactivar * Number(grupo.costo_u ?? 0),
      motivo: 'Las duplicadas no tienen conteos o repiten los de la ganadora',
    };
  }

  // Conteos distintos: decide el superadmin.
  const permitidas: Decision[] = [];
  if (!auditada || impDesactivar === 0) permitidas.push('desactivar');
  // La validación automática sigue sumando ubicaciones inactivas, así que fusionar
  // solo es seguro cuando la referencia ya está auditada (no se vuelve a evaluar).
  if (auditada) permitidas.push('fusionar');
  const decision = elegida && permitidas.includes(elegida) ? elegida : null;
  const imp = decision ? impactoDecision(grupo, decision) : impDesactivar;
  return {
    accion: 'requiere_decision', permitidas, decision,
    impactoUnidades: imp, impactoValor: imp * Number(grupo.costo_u ?? 0),
    motivo: auditada
      ? 'Conteos distintos en una referencia auditada: solo se puede fusionar sin cambiar la cantidad a montar'
      : 'Conteos distintos en una referencia sin auditar: solo se puede desactivar',
  };
}

export interface FilaArchivo { referencia: string; bodega: BodegaAuditoria; location_name: string | null; activo: boolean }

/**
 * Separa las filas de un archivo en las que se pueden insertar y las repetidas,
 * contra las claves que ya existen en la base y contra filas anteriores del mismo archivo.
 */
export function separarDuplicadas<T extends FilaArchivo>(filas: T[], existentes: Set<string>) {
  const vistas = new Set<string>();
  const nuevas: T[] = [];
  const omitidas: Array<{ fila: T; motivo: 'base' | 'archivo' }> = [];
  for (const fila of filas) {
    const clave = fila.activo ? claveUbicacion(fila.referencia, fila.bodega, fila.location_name) : null;
    if (clave === null) { nuevas.push(fila); continue; }
    if (existentes.has(clave)) { omitidas.push({ fila, motivo: 'base' }); continue; }
    if (vistas.has(clave)) { omitidas.push({ fila, motivo: 'archivo' }); continue; }
    vistas.add(clave);
    nuevas.push(fila);
  }
  return { nuevas, omitidas };
}

export const ACCION_LABEL: Record<AccionSugerida, string> = {
  desactivar: 'Desactivar duplicadas',
  requiere_decision: 'Requiere decisión',
  revision_manual: 'Revisión manual',
};
