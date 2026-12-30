// @ts-ignore Bun provides the test runner
import { describe, expect, it } from 'bun:test';
import { esperaOtraUbicacion, estadoRondas, marcaPlanilla, referenciasEsperando, textoCompartida, textosCompartida, type Compartida, type OtraUbicacion } from './compartidas';

const otra = (o: Partial<OtraUbicacion> = {}): OtraUbicacion => ({
  bodega_fisica: 'Bodega 4', punto: 'AJ', lider: 'Ana Ruiz', c1: true, c2: false, c3: false, c4: false, validada: false, falta: true, ...o,
});
const comp = (o: Partial<Compartida> = {}): Compartida => ({
  location_id: 'a', referencia: 'R1', bodega: 'planta', ronda: 1, n_ubicaciones: 2, falta: false, esperando: true, otras: [otra()], ...o,
});

describe('aviso de referencia compartida', () => {
  it('arma el texto con bodega física, punto, líder y estado de las rondas', () => {
    expect(textoCompartida(otra(), 1)).toBe('Compartida con Bodega 4 · punto AJ · líder Ana Ruiz · C1 ✓ C2 pendiente');
  });
  it('no incluye cantidades ni ERP', () => {
    const texto = textosCompartida(comp()).join(' ');
    expect(texto).not.toMatch(/\d{2,}/);
    expect(texto.toLowerCase()).not.toContain('erp');
  });
  it('desde la ronda 3 muestra solo esa ronda', () => {
    expect(estadoRondas(otra({ c3: true }), 3)).toBe('C3 ✓');
    expect(estadoRondas(otra(), 4)).toBe('C4 pendiente');
    expect(estadoRondas(otra({ validada: true }), 1)).toBe('validada');
  });
  it('sin punto ni líder lo dice sin romper el texto', () => {
    expect(textoCompartida(otra({ punto: null, lider: null, c2: true }), 1)).toBe('Compartida con Bodega 4 · sin líder · C1 ✓ C2 ✓');
  });
  it('marca la planilla solo cuando hay más de una ubicación', () => {
    expect(marcaPlanilla(3)).toBe('Compartida (3 ubicaciones)');
    expect(marcaPlanilla(1)).toBe('');
    expect(marcaPlanilla(undefined)).toBe('');
  });
  it('"esperando otra ubicación" es la que ya contó mientras otra falta', () => {
    expect(esperaOtraUbicacion(comp())).toBe(true);
    expect(esperaOtraUbicacion(comp({ falta: true }))).toBe(false);
    expect(esperaOtraUbicacion(comp({ esperando: false }))).toBe(false);
    expect(esperaOtraUbicacion(undefined)).toBe(false);
  });
  it('agrupa las referencias que esperan por bodega de auditoría', () => {
    const set = referenciasEsperando([comp(), comp({ location_id: 'b', falta: true }), comp({ location_id: 'c', referencia: 'R2', esperando: false })]);
    expect([...set]).toEqual(['R1|planta']);
  });
});
