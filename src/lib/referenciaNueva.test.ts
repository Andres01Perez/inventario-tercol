// @ts-ignore bun:test is provided by the Bun test runner
import { describe, expect, it } from 'bun:test';
import {
  bodegasPermitidas, controlReferenciaNueva, etiquetaNueva, normalizarReferencia, pisosPermitidos, puedeCrearReferencia,
} from './referenciaNueva';

describe('referencia nueva', () => {
  it('normaliza: mayúsculas, sin extremos y un solo espacio', () => {
    expect(normalizarReferencia('  bn06   cmb ')).toBe('BN06 CMB');
    expect(normalizarReferencia(null)).toBe('');
  });
  it('el visualizador y quien no tiene rol no pueden crear', () => {
    expect(puedeCrearReferencia('visualizador')).toBe(false);
    expect(puedeCrearReferencia(null)).toBe(false);
    expect(bodegasPermitidas('visualizador')).toEqual([]);
    expect(pisosPermitidos('visualizador', 'u', [{ piso: '1', supervisor_id: 'u' }])).toEqual([]);
  });
  it('Admin MP solo Almacén, Admin PP solo Planta, supervisor y superadmin eligen', () => {
    expect(bodegasPermitidas('admin_mp')).toEqual(['almacen']);
    expect(bodegasPermitidas('admin_pp')).toEqual(['planta']);
    expect(bodegasPermitidas('supervisor')).toEqual(['planta', 'almacen']);
    expect(bodegasPermitidas('superadmin')).toEqual(['planta', 'almacen']);
  });
  it('Control: MP siempre con candado; PP con candado solo en Almacén', () => {
    expect(controlReferenciaNueva('MP', 'planta')).toBe('🔒');
    expect(controlReferenciaNueva('MP', 'almacen')).toBe('🔒');
    expect(controlReferenciaNueva('PP', 'almacen')).toBe('🔒');
    expect(controlReferenciaNueva('PP', 'planta')).toBeNull();
  });
  it('en PT el supervisor solo crea en sus pisos; el superadmin en cualquiera', () => {
    const asignaciones = [{ piso: '2', supervisor_id: 'a' }, { piso: '10', supervisor_id: 'b' }, { piso: '1', supervisor_id: 'a' }];
    expect(pisosPermitidos('supervisor', 'a', asignaciones)).toEqual(['1', '2']);
    expect(pisosPermitidos('superadmin', 'x', asignaciones)).toEqual(['1', '2', '10']);
  });
  it('el badge indica si aún no tiene costo', () => {
    expect(etiquetaNueva(null)).toBe('Nueva · sin costo');
    expect(etiquetaNueva(0)).toBe('Nueva · sin costo');
    expect(etiquetaNueva(1200)).toBe('Nueva');
  });
});
