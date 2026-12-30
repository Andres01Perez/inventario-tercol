/** La confirmación solo habilita el borrado de un lote activo por su propietario operativo. */
export function puedeBorrarSimulacion(rol: string | null, activa: boolean, estado: string | undefined, soloLectura: boolean, confirmacion: string): boolean {
  return rol === 'superadmin' && activa && estado === 'abierto' && !soloLectura && confirmacion === 'BORRAR';
}
