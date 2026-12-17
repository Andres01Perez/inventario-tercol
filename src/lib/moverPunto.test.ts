// @ts-ignore bun:test is provided by the Bun test runner
import { describe, expect, it } from 'bun:test';
import { motivoPuntoInvalido, normalizarPunto, puedeMoverPunto, puntosSugeridos } from './moverPunto';

describe('mover de punto', () => {
  it('los líderes de bodega pueden mover; el visualizador no', () => {
    expect(puedeMoverPunto('supervisor')).toBe(true);
    expect(puedeMoverPunto('superadmin')).toBe(true);
    expect(puedeMoverPunto('admin_mp')).toBe(true);
    expect(puedeMoverPunto('admin_pp')).toBe(true);
    expect(puedeMoverPunto('visualizador')).toBe(false);
    expect(puedeMoverPunto(null)).toBe(false);
  });

  it('guarda el punto en mayúsculas y sin espacios sobrantes', () => {
    expect(normalizarPunto('  a  b ')).toBe('A B');
    expect(normalizarPunto(null)).toBe('');
  });

  it('exige un punto nuevo distinto del actual', () => {
    expect(motivoPuntoInvalido('V', '')).toBe('Escriba o elija el punto nuevo');
    expect(motivoPuntoInvalido('V', ' v ')).toBe('La referencia ya está en ese punto');
    expect(motivoPuntoInvalido('V', 'T')).toBeNull();
    expect(motivoPuntoInvalido(null, 'T')).toBeNull();
    expect(motivoPuntoInvalido('V', 'X'.repeat(61))).toBe('El punto de referencia es demasiado largo');
  });

  it('sugiere los puntos de la bodega sin el actual ni repetidos', () => {
    expect(puntosSugeridos(['V', 'ab', 'AB', null, ' t ', 'A10', 'A2'], 'v')).toEqual(['A2', 'A10', 'AB', 'T']);
  });
});
