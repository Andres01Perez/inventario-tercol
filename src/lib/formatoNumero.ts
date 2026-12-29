/** Formato colombiano: punto para miles, coma para decimales. Solo para mostrar; nunca para guardar. */
const nfCosto = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });
const nfCantidad = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 });

const aNumero = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Costos: sin decimales (4627587.89 → 4.627.588). */
export const formatoCosto = (v: unknown): string => {
  const n = aNumero(v);
  return n === null ? '—' : nfCosto.format(n);
};

/** Cantidades: hasta 2 decimales (1234.5 → 1.234,5). */
export const formatoCantidad = (v: unknown): string => {
  const n = aNumero(v);
  return n === null ? '—' : nfCantidad.format(n);
};
