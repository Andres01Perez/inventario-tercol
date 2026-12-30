// @ts-ignore bun:test is provided by the Bun test runner
import { describe, it, expect } from 'bun:test';
import { puedeBorrarSimulacion } from './simulacion';

describe('Borrar simulación', () => {
  it('solo superadmin puede confirmar', () => {
    expect(puedeBorrarSimulacion('superadmin', true, 'abierto', false, 'BORRAR')).toBe(true);
    for (const rol of ['supervisor', 'admin_mp', 'admin_pp', 'visualizador', 'lider_proveedores', null]) {
      expect(puedeBorrarSimulacion(rol, true, 'abierto', false, 'BORRAR')).toBe(false);
    }
  });
  it('exige la confirmación escrita exacta BORRAR', () => {
    for (const texto of ['', 'borrar', ' BORRAR', 'BORRA']) expect(puedeBorrarSimulacion('superadmin', true, 'abierto', false, texto)).toBe(false);
  });
  it('rechaza un inventario cerrado y un lote inexistente', () => {
    expect(puedeBorrarSimulacion('superadmin', true, 'cerrado', false, 'BORRAR')).toBe(false);
    expect(puedeBorrarSimulacion('superadmin', false, 'abierto', false, 'BORRAR')).toBe(false);
  });
  it('Ver como es solo lectura incluso con confirmación', () => {
    expect(puedeBorrarSimulacion('superadmin', true, 'abierto', true, 'BORRAR')).toBe(false);
  });
});
