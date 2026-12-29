// Regla de validación de la Zona Proveedores (misma que `prov__validar` en el servidor).
// Se usa en la vista previa de la importación y en las pruebas.

export type ProvStatus = 'pendiente' | 'conflicto' | 'auditado' | 'cerrado_forzado' | 'n/a';

export interface ProvDecision {
  status: ProvStatus;
  /** Ronda en la que queda la referencia (1–3). */
  auditRound: number;
  /** Cantidad validada, ya convertida con el factor de U.M. */
  cantidad: number | null;
  /** Conteo del que sale la cantidad validada. */
  ronda: number | null;
  motivo: string | null;
}

export const MOTIVO_HISTORICO = 'IMPORTADO: último conteo de la plantilla';

const iguales = (a: number, b: number) => Math.abs(a - b) < 0.00005;
const tiene = (v: number | null | undefined): v is number => v !== null && v !== undefined;

export function decidirValidacion(
  c1: number | null | undefined,
  c2: number | null | undefined,
  c3: number | null | undefined,
  erpTotal: number,
  factor = 1,
): ProvDecision {
  if (tiene(c3)) return { status: 'auditado', auditRound: 3, cantidad: c3 * factor, ronda: 3, motivo: 'C3 definitivo' };
  if (tiene(c1) && tiene(c2)) {
    if (iguales(c1, c2)) return { status: 'auditado', auditRound: 2, cantidad: c2 * factor, ronda: 2, motivo: 'C1=C2' };
    if (iguales(c2 * factor, erpTotal)) return { status: 'auditado', auditRound: 2, cantidad: c2 * factor, ronda: 2, motivo: 'C2=ERP' };
    return { status: 'conflicto', auditRound: 3, cantidad: null, ronda: null, motivo: null };
  }
  if (tiene(c1)) return { status: 'pendiente', auditRound: 2, cantidad: null, ronda: null, motivo: null };
  if (tiene(c2)) return { status: 'pendiente', auditRound: 1, cantidad: null, ronda: null, motivo: null };
  if (iguales(erpTotal, 0)) return { status: 'n/a', auditRound: 1, cantidad: null, ronda: null, motivo: null };
  return { status: 'pendiente', auditRound: 1, cantidad: null, ronda: null, motivo: null };
}

/** Carga histórica: cierra con el último conteo de la plantilla (C3; si no hay, C2; si no hay, C1). */
export function cierreHistorico(
  c1: number | null | undefined,
  c2: number | null | undefined,
  c3: number | null | undefined,
  erpTotal: number,
  factor = 1,
): ProvDecision {
  const ronda = tiene(c3) ? 3 : tiene(c2) ? 2 : tiene(c1) ? 1 : null;
  if (ronda === null) return decidirValidacion(c1, c2, c3, erpTotal, factor);
  const valor = (ronda === 3 ? c3 : ronda === 2 ? c2 : c1) as number;
  return { status: 'auditado', auditRound: ronda, cantidad: valor * factor, ronda, motivo: MOTIVO_HISTORICO };
}

/** Tolerancia entre la fecha de corte de los saldos NAGO y la de la sesión de conteo. */
export const DIAS_TOLERANCIA_CORTE = 7;

/** Días entre dos fechas ISO (aaaa-mm-dd); null si falta alguna. */
export function diasEntreCortes(a: string | null | undefined, b: string | null | undefined): number | null {
  if (!a || !b) return null;
  const ta = Date.parse(`${a.slice(0, 10)}T00:00:00Z`);
  const tb = Date.parse(`${b.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(ta) || Number.isNaN(tb)) return null;
  return Math.round(Math.abs(ta - tb) / 86_400_000);
}

/** Advierte solo cuando difieren en más de 7 días. */
export const cortesDifieren = (a: string | null | undefined, b: string | null | undefined) => {
  const d = diasEntreCortes(a, b);
  return d !== null && d > DIAS_TOLERANCIA_CORTE;
};

export const PROV_STATUS_LABEL: Record<string, string> = {
  pendiente: 'Pendiente',
  conflicto: 'Conflicto',
  auditado: 'Auditado',
  cerrado_forzado: 'Cerrado forzado',
  'n/a': 'N/A',
};

export const PROV_STATUS_CLASS: Record<string, string> = {
  pendiente: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30',
  conflicto: 'bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/30',
  auditado: 'bg-green-500/15 text-green-700 dark:text-green-400 border-green-500/30',
  cerrado_forzado: 'bg-purple-500/15 text-purple-700 dark:text-purple-400 border-purple-500/30',
  'n/a': 'bg-muted text-muted-foreground border-border',
};

export const RONDA_LABEL: Record<number, string> = { 1: 'C1 Proveedor', 2: 'C2 TERCOL', 3: 'C3 TERCOL' };
