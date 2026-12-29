// @ts-ignore bun:test is provided by the Bun test runner
import { describe, expect, it } from 'bun:test';
import * as XLSX from 'xlsx';
import { leerLibroTercol, reconocerHoja, resumirPorHoja, ResultadoFila } from './ubicacionesTercol';
import { normalizarMetodo, parseLio, textoMetodo, unidadesDesdeLios } from './metodoConteo';

const libro = (hojas: Record<string, unknown[][]>) => {
  const wb = XLSX.utils.book_new();
  for (const [n, aoa] of Object.entries(hojas)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), n);
  return wb;
};
const ENC_ALM = ['Referencia', 'Tipo', 'costo MP', 'total MO', 'costoservicio', 'Costo Unitario', 'Sub categoria', 'Metodo de conteo', 'Lio de conteo', 'Bodega', 'Ubicación', 'Nota'];
const ENC_PROD = ['Referencia', 'Tipo', 'costo_mp', 'total_mo', 'costoservicio', 'Costo Unitario', 'Metodo de conteo', 'Lio de conteo', 'Bodega', 'Ubicación', 'Nota'];

describe('plantilla de ubicaciones TERCOL', () => {
  it('la hoja define la bodega de auditoría, sin tildes ni mayúsculas', () => {
    expect(reconocerHoja('Almacén')).toBe('almacen');
    expect(reconocerHoja('PRODUCCIÓN')).toBe('planta');
    expect(reconocerHoja('Producto terminado')).toBe('pt');
    expect(reconocerHoja('pt')).toBe('pt');
    expect(reconocerHoja('Catalogo_Bodegas')).toBeNull();
  });

  it('lee el lío en sus variantes y exige que sea mayor que 0', () => {
    expect(parseLio('50')).toBe(50);
    expect(parseLio('x50')).toBe(50);
    expect(parseLio('X 50')).toBe(50);
    expect(parseLio('50 und')).toBe(50);
    expect(parseLio(25)).toBe(25);
    expect(parseLio('0')).toBeNull();
    expect(parseLio('muchos')).toBeNull();
  });

  it('normaliza el método a la lista cerrada', () => {
    expect(normalizarMetodo('por líos')).toBe('POR LIOS');
    expect(normalizarMetodo('  una   a una ')).toBe('UNA A UNA');
    expect(normalizarMetodo('MANUAL x 1')).toBeNull();
  });

  it('muestra "POR LIOS ×50" y calcula unidades desde líos y sueltas', () => {
    expect(textoMetodo('POR LIOS', 50)).toBe('POR LIOS ×50');
    expect(textoMetodo('TARADO', 50)).toBe('TARADO');
    expect(textoMetodo('MANUAL x 1', null)).toBe('MANUAL x 1');
    expect(unidadesDesdeLios(3, 50, 7)).toBe(157);
    expect(unidadesDesdeLios(3, 0, 7)).toBeNull();
  });

  it('Bodega es la bodega física y Ubicación el punto; costos y Nota se ignoran', () => {
    const r = leerLibroTercol(libro({
      Instrucciones: [['texto']],
      Almacen: [ENC_ALM, ['AL102', 'MP', 23760, 0, 0, 23760, 'ALUMINIO', 'por líos', 'x50', 'Bodega 3', 'AB', 'nota']],
      Produccion: [ENC_PROD, ['BN04EP', 'PP', 1, 2, 3, 4, 'POR LIOS', 20, null, null, null], ['SINMET', 'PP', 1, 2, 3, 4, 'POR LIOS', null, 'Bodega 1', 'T', null]],
      Catalogo_Bodegas: [['Bodega', 'Punto']],
    }));
    expect(r.formato).toBe('tercol');
    expect(r.ignoradas).toEqual(['Instrucciones', 'Catalogo_Bodegas']);
    expect(r.errores).toEqual([]);
    const [a, b, c] = r.filas;
    expect(a).toMatchObject({ hoja: 'almacen', fila: 2, referencia: 'AL102', bodega: 'Bodega 3', punto: 'AB', metodo: 'POR LIOS', lio: 50, subcategoria: 'ALUMINIO' });
    expect(a).not.toHaveProperty('costo');
    expect(b).toMatchObject({ hoja: 'planta', bodega: null, punto: null, metodo: 'POR LIOS', lio: 20 });
    expect(b.error).toBeUndefined(); // sin bodega ni ubicación no es error: queda pendiente de ubicar
    expect(c.error).toBeUndefined(); // POR LIOS sin lío es advertencia del servidor, no error
  });

  it('método fuera de la lista o lío inválido es error solo de esa fila', () => {
    const r = leerLibroTercol(libro({
      Almacen: [ENC_ALM, ['A', 'MP', 0, 0, 0, 0, null, 'A OJO', null, 'Bodega 1', 'S', null], ['B', 'MP', 0, 0, 0, 0, null, 'POR LIOS', 'cero', 'Bodega 1', 'S', null], ['C', 'MP', 0, 0, 0, 0, null, null, null, 'Bodega 1', 'S', null]],
    }));
    expect(r.filas.map(f => !!f.error)).toEqual([true, true, false]);
  });

  it('lee Piso, Ubicación y Unidad de empaque de Producto terminado con la columna vacía', () => {
    const r = leerLibroTercol(libro({
      'Producto terminado': [['Referencia', null, 'Descripcion', 'Unidad de empaque', 'Piso', 'Ubicación'], ['ACAMPANA12', null, 'ADAPTADOR', 1600, null, null], ['ADAPTER12', null, 'ADAPTADOR', 1200, 2, '1BA']],
    }));
    expect(r.filas).toHaveLength(2);
    expect(r.filas[0]).toMatchObject({ hoja: 'pt', referencia: 'ACAMPANA12', ue: 1600, piso: null });
    expect(r.filas[1]).toMatchObject({ piso: '2', ubic: '1BA', ue: 1200 });
  });

  it('un libro sin hojas del formato nuevo se trata como formato antiguo', () => {
    const r = leerLibroTercol(libro({ Ubicaciones: [['Referencia', 'Bodega'], ['A', 'Almacén']] }));
    expect(r.formato).toBe('antiguo');
    expect(r.filas).toEqual([]);
  });

  it('avisa si a una hoja le faltan columnas', () => {
    const r = leerLibroTercol(libro({ Almacen: [['Referencia', 'Tipo'], ['A', 'MP']] }));
    expect(r.errores[0]).toContain('Bodega');
  });

  it('resume por hoja cada estado y las filas con advertencias', () => {
    const f = (hoja: ResultadoFila['hoja'], estado: ResultadoFila['estado'], adv: string[] = []): ResultadoFila =>
      ({ hoja, fila: 2, referencia: 'X', estado, motivo: null, advertencias: adv, bodega: null, punto: null, metodo: null, lio: null, fuera_catalogo: null });
    const r = resumirPorHoja([f('planta', 'crear', ['a']), f('planta', 'pendiente'), f('planta', 'pendiente'), f('almacen', 'error')]);
    expect(r.map(x => x.hoja)).toEqual(['almacen', 'planta']);
    expect(r[1]).toMatchObject({ total: 3, crear: 1, pendiente: 2, advertencias: 1 });
    expect(r[0]).toMatchObject({ error: 1 });
  });
});
