export interface ColumnaDef {
  id: string;
  label: string;
  /** Siempre visible: no aparece en el selector. */
  fija?: boolean;
  /** Oculta mientras el usuario no la active. */
  oculta?: boolean;
}

/**
 * Decide si una columna se ve. Manda lo que el usuario eligió; si no eligió nada,
 * se ocultan las columnas marcadas como ocultas y las que no tienen ningún dato.
 */
export function columnaVisible(
  def: ColumnaDef | undefined,
  elegidas: Record<string, boolean>,
  vacias: string[],
): boolean {
  if (!def || def.fija) return true;
  if (typeof elegidas[def.id] === 'boolean') return elegidas[def.id];
  return !def.oculta && !vacias.includes(def.id);
}

/** Clave de almacenamiento por pantalla y, si se conoce, por usuario. */
export const claveColumnas = (pantalla: string, userId?: string | null) =>
  userId ? `${pantalla}.${userId}` : pantalla;
