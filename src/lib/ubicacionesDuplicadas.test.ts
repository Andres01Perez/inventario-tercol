// @ts-ignore bun:test is provided by the Bun test runner
import { describe, expect, it } from 'bun:test';
import {
  bodegaEfectiva, claveUbicacion, DupGrupo, DupUbicacion, evaluarGrupo, normalizeLocationName, separarDuplicadas,
  agruparRepetidas, resolverRepetidas, UbicacionExistente,
} from './ubicacionesDuplicadas';

const ubic = (o: Partial<DupUbicacion>): DupUbicacion => ({
  id: 'a', created_at: '2026-01-01', punto_referencia: 'V', lider: 'L', c1: null, c2: null, c3: null, c4: null, c5: null,
  validado: null, validado_ronda: null, activo: true, n_conteos: 0, total_conteos: 0, cantidad_vigente: 0, es_ganadora: false, ...o,
});
const grupo = (o: Partial<DupGrupo>, ubicaciones: DupUbicacion[]): DupGrupo => ({
  clave: 'R|planta|bodega 1', referencia: 'R', bodega: 'planta', familia: 'PP', location_name: 'Bodega 1',
  estado: 'pendiente', ronda: 1, ajuste_vigente: false, costo_u: 100, ganadora_id: 'a', ubicaciones, ...o,
});

describe('clave de duplicado', () => {
  it('unifica las variantes del nombre de bodega física y no usa el punto', () => {
    expect(normalizeLocationName(' bodega1 ')).toBe('Bodega 1');
    expect(normalizeLocationName('2')).toBe('Bodega 2');
    expect(normalizeLocationName('ALMACEN Y BODEGA 2')).toBe('Almacén - bodega 2');
    expect(claveUbicacion('R', 'planta', 'BODEGA 1')).toBe(claveUbicacion('R', 'planta', 'Bodega 1'));
    expect(claveUbicacion('R', 'planta', 'Bodega 1')).not.toBe(claveUbicacion('R', 'almacen', 'Bodega 1'));
  });
  it('excluye AJUSTE DE CIERRE y ubicaciones sin bodega física', () => {
    expect(claveUbicacion('R', 'planta', 'AJUSTE DE CIERRE')).toBeNull();
    expect(claveUbicacion('R', 'planta', '  ')).toBeNull();
  });
  it('PP va a la bodega que decide Control', () => {
    expect(bodegaEfectiva('almacen', { material_type: 'PP', control: null })).toBe('planta');
    expect(bodegaEfectiva('planta', { material_type: 'PP', control: 'X' })).toBe('almacen');
    expect(bodegaEfectiva('planta', { material_type: 'MP', control: 'X' })).toBe('planta');
  });
});

describe('acción sugerida', () => {
  it('desactiva cuando las perdedoras no tienen conteos', () => {
    const e = evaluarGrupo(grupo({}, [ubic({ id: 'a', c1: 5, n_conteos: 1, cantidad_vigente: 5 }), ubic({ id: 'b' })]));
    expect(e.accion).toBe('desactivar');
    expect(e.impactoUnidades).toBe(0);
  });
  it('desactiva cuando repiten exactamente los conteos de la ganadora', () => {
    const e = evaluarGrupo(grupo({}, [
      ubic({ id: 'a', c1: 5, c2: 5, n_conteos: 2, cantidad_vigente: 5 }),
      ubic({ id: 'b', c1: 5, c2: 5, n_conteos: 2, cantidad_vigente: 5 }),
    ]));
    expect(e.accion).toBe('desactivar');
    expect(e.impactoUnidades).toBe(-5);
    expect(e.impactoValor).toBe(-500);
  });
  it('requiere decisión con conteos distintos; sin auditar solo permite desactivar', () => {
    const g = grupo({}, [ubic({ id: 'a', c1: 5, n_conteos: 1, cantidad_vigente: 5 }), ubic({ id: 'b', c1: 3, n_conteos: 1, cantidad_vigente: 3 })]);
    const e = evaluarGrupo(g);
    expect(e.accion).toBe('requiere_decision');
    expect(e.permitidas).toEqual(['desactivar']);
    expect(e.decision).toBeNull();
    expect(evaluarGrupo(g, 'fusionar').decision).toBeNull();
  });
  it('auditada con conteos distintos: solo fusionar, sin cambiar la cantidad a montar', () => {
    const g = grupo({ estado: 'auditado' }, [
      ubic({ id: 'a', c1: 5, n_conteos: 1, validado: 5, cantidad_vigente: 5 }),
      ubic({ id: 'b', c1: 3, n_conteos: 1, validado: 3, cantidad_vigente: 3 }),
    ]);
    const e = evaluarGrupo(g, 'fusionar');
    expect(e.permitidas).toEqual(['fusionar']);
    expect(e.decision).toBe('fusionar');
    expect(e.impactoUnidades).toBe(0);
  });
  it('revisión manual con ajuste de cierre vigente o si una auditada cambiaría su total', () => {
    const us = [
      ubic({ id: 'a', c1: 5, n_conteos: 1, validado: 5, cantidad_vigente: 5 }),
      ubic({ id: 'b', c1: 5, n_conteos: 1, validado: 5, cantidad_vigente: 5 }),
    ];
    expect(evaluarGrupo(grupo({ ajuste_vigente: true }, us)).accion).toBe('revision_manual');
    expect(evaluarGrupo(grupo({ estado: 'auditado' }, us)).accion).toBe('revision_manual');
    expect(evaluarGrupo(grupo({ estado: 'auditado' }, us)).permitidas).toEqual([]);
  });
});

describe('importación', () => {
  it('omite lo que ya existe en la base y lo repetido dentro del archivo', () => {
    const f = (referencia: string, location_name: string | null, activo = true) => ({ referencia, bodega: 'planta' as const, location_name, activo });
    const filas = [f('A', 'Bodega 1'), f('A', 'BODEGA1'), f('B', 'Bodega 3'), f('C', null), f('C', null), f('A', 'Bodega 1', false)];
    const { nuevas, omitidas } = separarDuplicadas(filas, new Set([claveUbicacion('B', 'planta', 'bodega 3')!]));
    expect(nuevas.length).toBe(4);
    expect(omitidas.map(o => o.motivo)).toEqual(['archivo', 'base']);
    // Reimportar el mismo archivo no crea nada sujeto a la regla.
    const again = separarDuplicadas([f('A', 'Bodega 1'), f('B', 'Bodega 3')], new Set([claveUbicacion('A', 'planta', 'Bodega 1')!, claveUbicacion('B', 'planta', 'Bodega 3')!]));
    expect(again.nuevas.length).toBe(0);
  });
  it('omite la fila 3 de la plantilla AL182 y conserva las otras tres', () => {
    const filas = [
      { rowNumber: 2, referencia: 'AL182', bodega: 'planta' as const, location_name: 'BODEGA 3', activo: true },
      { rowNumber: 3, referencia: 'AL182', bodega: 'planta' as const, location_name: 'BODEGA 3', activo: true },
      { rowNumber: 4, referencia: 'AL914', bodega: 'planta' as const, location_name: 'BODEGA 4', activo: false },
      { rowNumber: 5, referencia: 'AL182', bodega: 'almacen' as const, location_name: 'BODEGA 1', activo: true },
    ];
    const { nuevas, omitidas } = separarDuplicadas(filas, new Set());
    expect(nuevas.map(f => f.rowNumber)).toEqual([2, 4, 5]);
    expect(omitidas).toHaveLength(1);
    expect(omitidas[0].fila.rowNumber).toBe(3);
    expect(omitidas[0].motivo).toBe('archivo');
  });
});

describe('importación: elegir la ubicación final de las repetidas', () => {
  const fila = (rowNumber: number, referencia: string, location_name: string, punto: string, bodega: 'planta' | 'almacen' = 'planta', activo = true) =>
    ({ rowNumber, referencia, bodega, location_name, activo, punto });
  const plantilla = [
    fila(2, 'AL182', 'BODEGA 3', 'A'),
    fila(3, 'AL182', 'BODEGA 3', 'B'),
    fila(4, 'AL914', 'BODEGA 4', 'C', 'planta', false),
    fila(5, 'AL182', 'BODEGA 1', 'D', 'almacen'),
  ];
  const existente = (tieneConteos: boolean): UbicacionExistente => ({
    id: 'loc-1', punto_referencia: 'V', location_detail: null, subcategoria: null, metodo_conteo: null, observaciones: null, tieneConteos,
  });
  const clave = claveUbicacion('AL182', 'planta', 'Bodega 3')!;

  it('sin tocar nada gana la primera fila, igual que antes', () => {
    const { libres, grupos } = agruparRepetidas(plantilla, new Map());
    expect(libres.map(f => f.rowNumber)).toEqual([4, 5]);
    expect(grupos).toHaveLength(1);
    const r = resolverRepetidas(grupos);
    expect(r.insertar.map(f => f.rowNumber)).toEqual([2]);
    expect(r.actualizar).toHaveLength(0);
    expect(r.cambios.map(c => [c.fila?.rowNumber, c.resultado, c.elegidaPor])).toEqual([
      [2, 'final', 'auto_primera'], [3, 'descartada', 'auto_primera'],
    ]);
  });

  it('el usuario puede elegir otra fila del archivo como ubicación final', () => {
    const { grupos } = agruparRepetidas(plantilla, new Map());
    const r = resolverRepetidas(grupos, { [clave]: 1 }, new Set([clave]));
    expect(r.insertar.map(f => f.rowNumber)).toEqual([3]);
    expect(r.cambios.filter(c => c.resultado === 'final')).toHaveLength(1);
    expect(r.cambios.every(c => c.elegidaPor === 'usuario')).toBe(true);
  });

  it('una ubicación del inventario con conteos queda fija aunque se elija otra', () => {
    const { grupos } = agruparRepetidas(plantilla, new Map([[clave, existente(true)]]));
    expect(grupos[0].bloqueado).toBe(true);
    const r = resolverRepetidas(grupos, { [clave]: 1 }, new Set([clave]));
    expect(r.insertar).toHaveLength(0);
    expect(r.actualizar).toHaveLength(0);
    expect(r.cambios.map(c => [c.fila?.rowNumber ?? 'inv', c.resultado, c.elegidaPor])).toEqual([
      ['inv', 'final', 'auto_conteos'], [2, 'descartada', 'auto_conteos'], [3, 'descartada', 'auto_conteos'],
    ]);
  });

  it('una ubicación del inventario sin conteos se conserva por defecto y se actualiza si se elige la fila del archivo', () => {
    const { grupos } = agruparRepetidas(plantilla, new Map([[clave, existente(false)]]));
    const porDefecto = resolverRepetidas(grupos);
    expect(porDefecto.insertar).toHaveLength(0);
    expect(porDefecto.actualizar).toHaveLength(0);
    expect(porDefecto.cambios[0].resultado).toBe('final');

    const r = resolverRepetidas(grupos, { [clave]: 0 }, new Set([clave]));
    expect(r.insertar).toHaveLength(0);
    expect(r.actualizar.map(a => [a.existente.id, a.fila.rowNumber])).toEqual([['loc-1', 2]]);
    expect(r.cambios.map(c => [c.fila?.rowNumber ?? 'inv', c.resultado])).toEqual([
      ['inv', 'actualizada'], [2, 'final'], [3, 'descartada'],
    ]);
  });

  it('una sola fila que ya existe en el inventario también pide decisión', () => {
    const { libres, grupos } = agruparRepetidas([fila(2, 'AL182', 'bodega 3', 'A')], new Map([[clave, existente(false)]]));
    expect(libres).toHaveLength(0);
    expect(grupos).toHaveLength(1);
  });
});
