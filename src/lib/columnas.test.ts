// @ts-ignore
import { describe, expect, test } from 'bun:test';
import { claveColumnas, columnaVisible } from './columnas';

describe('columnas visibles', () => {
  const c3 = { id: 'c3', label: 'C3' };

  test('una columna vacía en todo el inventario queda oculta por defecto', () => {
    expect(columnaVisible(c3, {}, ['c3'])).toBe(false);
    expect(columnaVisible(c3, {}, [])).toBe(true);
  });

  test('el usuario puede mostrar una columna vacía u ocultar una con datos', () => {
    expect(columnaVisible(c3, { c3: true }, ['c3'])).toBe(true);
    expect(columnaVisible(c3, { c3: false }, [])).toBe(false);
  });

  test('la columna fija (Referencia) siempre se ve', () => {
    const ref = { id: 'referencia', label: 'Referencia', fija: true };
    expect(columnaVisible(ref, { referencia: false }, ['referencia'])).toBe(true);
  });

  test('la selección se guarda por usuario y pantalla', () => {
    expect(claveColumnas('auditoria-almacen', 'u1')).not.toBe(claveColumnas('auditoria-almacen', 'u2'));
    expect(claveColumnas('auditoria-almacen', 'u1')).not.toBe(claveColumnas('auditoria-planta', 'u1'));
  });
});
