/**
 * Aviso de referencia compartida: la misma referencia con ubicaciones activas en varias bodegas físicas
 * de una misma bodega de auditoría. Los datos salen de la RPC `ubicaciones_compartidas`, que nunca trae
 * cantidades ni ERP (el líder cuenta a ciegas); aquí solo se arma el texto.
 */
export interface OtraUbicacion {
  bodega_fisica: string | null;
  punto: string | null;
  lider: string | null;
  c1: boolean;
  c2: boolean;
  c3: boolean;
  c4: boolean;
  validada: boolean;
  /** Le falta el conteo de la ronda en curso. */
  falta: boolean;
}

export interface Compartida {
  location_id: string;
  referencia: string;
  bodega: string;
  ronda: number;
  n_ubicaciones: number;
  /** A esta ubicación le falta el conteo de la ronda en curso. */
  falta: boolean;
  /** La referencia no avanza: unas ubicaciones ya tienen el conteo de la ronda y otras no. */
  esperando: boolean;
  otras: OtraUbicacion[] | null;
}

const marca = (hecho: boolean) => (hecho ? '✓' : 'pendiente');

/** Estado de los conteos de la otra ubicación en la ronda en curso, sin cantidades. */
export const estadoRondas = (o: OtraUbicacion, ronda: number): string => {
  if (o.validada) return 'validada';
  if (ronda <= 2) return `C1 ${marca(o.c1)} C2 ${marca(o.c2)}`;
  return `C${ronda} ${marca(ronda === 3 ? o.c3 : o.c4)}`;
};

/** "Compartida con Bodega 4 · punto AJ · líder X · C1 ✓ C2 pendiente" */
export const textoCompartida = (o: OtraUbicacion, ronda: number): string =>
  [
    `Compartida con ${o.bodega_fisica || 'otra ubicación'}`,
    o.punto ? `punto ${o.punto}` : null,
    o.lider ? `líder ${o.lider}` : 'sin líder',
    estadoRondas(o, ronda),
  ].filter(Boolean).join(' · ');

export const textosCompartida = (c: Compartida | undefined): string[] =>
  c ? (c.otras ?? []).map((o) => textoCompartida(o, c.ronda)) : [];

/** Marca de la planilla impresa. */
export const marcaPlanilla = (nUbicaciones: number | null | undefined): string =>
  nUbicaciones && nUbicaciones > 1 ? `Compartida (${nUbicaciones} ubicaciones)` : '';

/** Esta ubicación ya tiene su conteo y la referencia espera el de otra. */
export const esperaOtraUbicacion = (c: Compartida | undefined): boolean => !!c && c.esperando && !c.falta;

export const claveBodega = (referencia: string, bodega: string) => `${referencia}|${bodega}`;

export const mapaCompartidas = (rows: Compartida[]): Map<string, Compartida> => new Map(rows.map((r) => [r.location_id, r]));

/** Referencia + bodega de auditoría que no avanzan porque falta el conteo de otra ubicación. */
export const referenciasEsperando = (rows: Compartida[]): Set<string> =>
  new Set(rows.filter((r) => r.esperando).map((r) => claveBodega(r.referencia, r.bodega)));
