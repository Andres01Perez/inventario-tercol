export type ValorizacionBodega = 'almacen' | 'planta';
export type ValorizacionFamilia = 'MP' | 'PP';

export interface ValorizacionRow {
  referencia: string;
  familia: ValorizacionFamilia;
  bodega: ValorizacionBodega;
  control: string | null;
  erp_bodega: number;
  costo_u: number;
  sin_costo: boolean;
  cant_a_montar: number;
  estado: string;
  num_ubicaciones: number;
  valor_inicial: number;
  valor_a_montar: number;
  dif_valor: number;
  cant_validada_inactivas: number;
  origen?: 'validado' | 'ajuste_cierre';
  motivo_ajuste?: string | null;
  soporte_ajuste?: string | null;
}

export interface ValorizacionResumenRow {
  familia: ValorizacionFamilia;
  bodega: ValorizacionBodega;
  referencias: number;
  total_inv_inicial: number;
  total_inv_a_montar: number;
  costo_dif_negativa: number;
  costo_dif_positiva: number;
  valor_ajustes_cierre?: number;
}

export interface ValorizacionResumen {
  refs: number;
  totalInicial: number;
  totalAMontar: number;
  difNegativa: number;
  difPositiva: number;
  checkDiff: number;
  isConsistent: boolean;
  valorAjustes: number;
}

export interface ValorizacionRiesgos {
  abiertasRefs: number;
  abiertasValorInicial: number;
  erpSinUbicRefs: number;
  descuadreSinCostoRefs: number;
}

export interface ValorizacionIntegrity {
  loadedCount: number;
  expectedCount: number;
  detailDifSum: number;
  serverNetDiff: number;
  valueDiff: number;
  countOk: boolean;
  valueOk: boolean;
  isOk: boolean;
}

const OPEN_STATUSES = new Set(['pendiente', 'conflicto', 'critico']);

export function summarizeValorizacion(rows: ValorizacionRow[]): ValorizacionResumen {
  let totalInicial = 0;
  let totalAMontar = 0;
  let difNegativa = 0;
  let difPositiva = 0;

  for (const r of rows) {
    totalInicial += r.valor_inicial;
    totalAMontar += r.valor_a_montar;
    if (r.dif_valor < 0) difNegativa += r.dif_valor;
    else if (r.dif_valor > 0) difPositiva += r.dif_valor;
  }

  const checkDiff = (totalAMontar - totalInicial) - (difNegativa + difPositiva);
  return {
    refs: rows.length,
    valorAjustes: rows.reduce((s, r) => s + (r.origen === 'ajuste_cierre' ? r.valor_a_montar : 0), 0),
    totalInicial,
    totalAMontar,
    difNegativa,
    difPositiva,
    checkDiff,
    isConsistent: Math.abs(checkDiff) < 0.01,
  };
}

export function summarizeFromServer(
  rows: ValorizacionResumenRow[],
  bodega: ValorizacionBodega | 'all' = 'all',
  familia: ValorizacionFamilia | 'all' = 'all'
): ValorizacionResumen {
  let refs = 0;
  let totalInicial = 0;
  let totalAMontar = 0;
  let difNegativa = 0;
  let difPositiva = 0;

  for (const r of rows) {
    if (bodega !== 'all' && r.bodega !== bodega) continue;
    if (familia !== 'all' && r.familia !== familia) continue;
    refs += r.referencias;
    totalInicial += r.total_inv_inicial;
    totalAMontar += r.total_inv_a_montar;
    difNegativa += r.costo_dif_negativa;
    difPositiva += r.costo_dif_positiva;
  }

  const checkDiff = (totalAMontar - totalInicial) - (difNegativa + difPositiva);
  return {
    refs,
    valorAjustes: rows.filter(r => (bodega === 'all' || r.bodega === bodega) && (familia === 'all' || r.familia === familia)).reduce((s, r) => s + (r.valor_ajustes_cierre ?? 0), 0),
    totalInicial,
    totalAMontar,
    difNegativa,
    difPositiva,
    checkDiff,
    isConsistent: Math.abs(checkDiff) < 0.01,
  };
}

export function buildMatrixFromServer(rows: ValorizacionResumenRow[]) {
  const buckets: { label: string; bodega: ValorizacionBodega; familia: ValorizacionFamilia }[] = [
    { label: 'Almacén · MP', bodega: 'almacen', familia: 'MP' },
    { label: 'Almacén · PP', bodega: 'almacen', familia: 'PP' },
    { label: 'Planta · MP', bodega: 'planta', familia: 'MP' },
    { label: 'Planta · PP', bodega: 'planta', familia: 'PP' },
  ];
  return buckets.map((b) => ({
    ...b,
    resumen: summarizeFromServer(rows, b.bodega, b.familia),
  }));
}

export function checkValorizacionIntegrity(
  detailRows: ValorizacionRow[],
  resumenRows: ValorizacionResumenRow[]
): ValorizacionIntegrity {
  const loadedCount = detailRows.length;
  const expectedCount = resumenRows.reduce((s, r) => s + r.referencias, 0);
  const detailDifSum = detailRows.reduce((s, r) => s + r.dif_valor, 0);
  const serverNetDiff = resumenRows.reduce(
    (s, r) => s + (r.total_inv_a_montar - r.total_inv_inicial),
    0
  );
  const valueDiff = detailDifSum - serverNetDiff;
  const countOk = loadedCount === expectedCount;
  const valueOk = Math.abs(valueDiff) <= 1;
  return {
    loadedCount,
    expectedCount,
    detailDifSum,
    serverNetDiff,
    valueDiff,
    countOk,
    valueOk,
    isOk: countOk && valueOk,
  };
}

export function sortDetailForExport(rows: ValorizacionRow[]): ValorizacionRow[] {
  return [...rows].sort(
    (a, b) =>
      a.familia.localeCompare(b.familia) ||
      a.bodega.localeCompare(b.bodega) ||
      a.referencia.localeCompare(b.referencia)
  );
}

export function computeRisks(rows: ValorizacionRow[]): ValorizacionRiesgos {
  let abiertasRefs = 0;
  let abiertasValorInicial = 0;
  let erpSinUbicRefs = 0;
  let descuadreSinCostoRefs = 0;

  for (const r of rows) {
    if (OPEN_STATUSES.has(r.estado)) {
      abiertasRefs += 1;
      abiertasValorInicial += r.valor_inicial;
    }
    if (r.erp_bodega > 0 && r.num_ubicaciones === 0) {
      erpSinUbicRefs += 1;
    }
    if (r.sin_costo && r.cant_a_montar !== r.erp_bodega) {
      descuadreSinCostoRefs += 1;
    }
  }

  return { abiertasRefs, abiertasValorInicial, erpSinUbicRefs, descuadreSinCostoRefs };
}

export function buildMatrix(rows: ValorizacionRow[]) {
  const buckets: { label: string; bodega: ValorizacionBodega | 'all'; familia: ValorizacionFamilia | 'all' }[] = [
    { label: 'Almacén · MP', bodega: 'almacen', familia: 'MP' },
    { label: 'Almacén · PP', bodega: 'almacen', familia: 'PP' },
    { label: 'Planta · MP', bodega: 'planta', familia: 'MP' },
    { label: 'Planta · PP', bodega: 'planta', familia: 'PP' },
  ];
  return buckets.map((b) => ({
    ...b,
    resumen: summarizeValorizacion(
      rows.filter((r) => r.bodega === b.bodega && r.familia === b.familia)
    ),
  }));
}


/* ---------- Matriz con todas las bodegas (Almacén, Planta y Proveedores) ---------- */

export type BodegaMatriz = ValorizacionBodega | 'proveedores';

/** Una fila por bodega + familia, calculada en el servidor (`valorizacion_matriz`). */
export interface ValorizacionMatrizRow {
  bodega: BodegaMatriz;
  familia: ValorizacionFamilia;
  referencias: number;
  total_inv_inicial: number;
  total_inv_a_montar: number;
  costo_dif_negativa: number;
  costo_dif_positiva: number;
  valor_ajustes_cierre: number;
  auditadas: number;
  forzadas: number;
  abiertas: number;
}

export interface ResumenMatriz extends ValorizacionResumen {
  auditadas: number;
  forzadas: number;
  abiertas: number;
}

export const BODEGA_MATRIZ_LABEL: Record<BodegaMatriz, string> = {
  almacen: 'Almacén',
  planta: 'Planta',
  proveedores: 'Proveedores',
};

export function resumenDeMatriz(
  rows: ValorizacionMatrizRow[],
  bodega: BodegaMatriz | 'all' = 'all',
  familia: ValorizacionFamilia | 'all' = 'all',
): ResumenMatriz {
  const r: ResumenMatriz = {
    refs: 0, totalInicial: 0, totalAMontar: 0, difNegativa: 0, difPositiva: 0, valorAjustes: 0,
    checkDiff: 0, isConsistent: true, auditadas: 0, forzadas: 0, abiertas: 0,
  };
  for (const m of rows) {
    if (bodega !== 'all' && m.bodega !== bodega) continue;
    if (familia !== 'all' && m.familia !== familia) continue;
    r.refs += m.referencias;
    r.totalInicial += m.total_inv_inicial;
    r.totalAMontar += m.total_inv_a_montar;
    r.difNegativa += m.costo_dif_negativa;
    r.difPositiva += m.costo_dif_positiva;
    r.valorAjustes += m.valor_ajustes_cierre;
    r.auditadas += m.auditadas;
    r.forzadas += m.forzadas;
    r.abiertas += m.abiertas;
  }
  r.checkDiff = (r.totalAMontar - r.totalInicial) - (r.difNegativa + r.difPositiva);
  r.isConsistent = Math.abs(r.checkDiff) < 0.01;
  return r;
}

/** Segmentos de la matriz en orden fijo, más el total general. Proveedores sale solo si el inventario tiene esa zona. */
export function segmentosMatriz(rows: ValorizacionMatrizRow[]): { label: string; total: boolean; resumen: ResumenMatriz }[] {
  const bodegas: BodegaMatriz[] = ['almacen', 'planta'];
  if (rows.some((m) => m.bodega === 'proveedores')) bodegas.push('proveedores');
  const out = bodegas.flatMap((b) =>
    (['MP', 'PP'] as ValorizacionFamilia[]).map((f) => ({
      label: `${BODEGA_MATRIZ_LABEL[b]} · ${f}`, total: false, resumen: resumenDeMatriz(rows, b, f),
    })),
  );
  out.push({ label: 'Total general', total: true, resumen: resumenDeMatriz(rows) });
  return out;
}

/** Fila de detalle de la bodega Proveedores (`valorizacion_proveedores`). */
export interface ValorizacionProveedorRow {
  id: string;
  proveedor: string;
  referencia: string;
  familia: ValorizacionFamilia;
  erp: number;
  costo_u: number;
  sin_costo: boolean;
  cant_a_montar: number;
  estado: string;
  valor_inicial: number;
  valor_a_montar: number;
  dif_valor: number;
}
