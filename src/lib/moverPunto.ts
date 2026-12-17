// Reglas del formulario "Mover de punto". El servidor (mover_punto_referencia)
// vuelve a comprobar bodega, conteos y estado del inventario.

export const ROLES_MOVER_PUNTO = ['superadmin', 'admin', 'admin_mp', 'admin_pp', 'supervisor'];

export const PUNTO_MAX = 60;

export const puedeMoverPunto = (role: string | null | undefined): boolean =>
  !!role && ROLES_MOVER_PUNTO.includes(role);

/** Mismo formato que guarda el servidor: sin espacios sobrantes y en mayúsculas. */
export const normalizarPunto = (texto: string | null | undefined): string =>
  (texto ?? '').trim().replace(/\s+/g, ' ').toUpperCase();

/** Devuelve el motivo por el que no se puede confirmar, o null si el movimiento es válido. */
export const motivoPuntoInvalido = (
  puntoActual: string | null | undefined,
  puntoNuevo: string | null | undefined,
): string | null => {
  const nuevo = normalizarPunto(puntoNuevo);
  if (!nuevo) return 'Escriba o elija el punto nuevo';
  if (nuevo.length > PUNTO_MAX) return 'El punto de referencia es demasiado largo';
  if (nuevo === normalizarPunto(puntoActual)) return 'La referencia ya está en ese punto';
  return null;
};

/** Puntos sugeridos: los de la bodega, sin el actual, sin repetidos y en orden. */
export const puntosSugeridos = (
  puntos: (string | null | undefined)[],
  puntoActual: string | null | undefined,
): string[] => {
  const actual = normalizarPunto(puntoActual);
  const unicos = new Set(puntos.map(normalizarPunto).filter(p => p && p !== actual));
  return [...unicos].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
};
