/** Métodos de conteo permitidos (lista cerrada de la plantilla de ubicaciones). */
export const METODOS_CONTEO = ['UNA A UNA', 'POR LIOS', 'TARADO', 'MEDIDO'] as const;
export type MetodoConteo = (typeof METODOS_CONTEO)[number];

const plano = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();

/** Devuelve el método de la lista cerrada, o null si el texto no corresponde a ninguno. */
export const normalizarMetodo = (raw: unknown): MetodoConteo | null => {
  const t = plano(String(raw ?? ''));
  return (METODOS_CONTEO as readonly string[]).includes(t) ? (t as MetodoConteo) : null;
};

/** Lee "50", "x50", "X 50", "50 und". Devuelve null si no es un número mayor que 0. */
export const parseLio = (raw: unknown): number | null => {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? raw : null;
  const t = String(raw ?? '').trim();
  const m = t.match(/^x?\s*(\d+(?:[.,]\d+)?)\s*(?:und\.?|unds\.?|unidades|u)?$/i);
  if (!m) return null;
  const n = Number(m[1].replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
};

const numero = (n: number) => (Number.isInteger(n) ? String(n) : String(n).replace('.', ','));

/** Texto para mostrar: "POR LIOS ×50". Los métodos en texto libre de inventarios anteriores se muestran tal cual. */
export const textoMetodo = (metodo?: string | null, lio?: number | string | null): string => {
  const m = (metodo ?? '').trim();
  if (!m) return '';
  const l = lio === null || lio === undefined || lio === '' ? null : Number(lio);
  return l && l > 0 && normalizarMetodo(m) === 'POR LIOS' ? `${m} ×${numero(l)}` : m;
};

/** Unidades = líos × lío + sueltas. null si algún dato no es válido. */
export const unidadesDesdeLios = (lios: number, lio: number, sueltas = 0): number | null => {
  if (![lios, lio, sueltas].every(Number.isFinite)) return null;
  if (lios < 0 || sueltas < 0 || lio <= 0) return null;
  return lios * lio + sueltas;
};
