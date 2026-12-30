// @ts-ignore bun:test is provided by the Bun test runner
import { describe, it, expect } from 'bun:test';
import * as XLSX from 'xlsx';
import {
  estadoBloquea,
  buildHojasMpPp,
  buildHojaPt,
  buildWorkbook,
  verificarCuadreMpPp,
  verificarCuadrePt,
  nombreArchivoAMontar,
  rutaAuditoria,
  buildProveedoresPreview,
  previewTieneErrores,
  type AMontarControl,
  type AMontarMpPpRow,
} from './aMontar';

const rows: AMontarMpPpRow[] = [
  { referencia: 'ZINC', familia: 'MP', cant_almacen: 10, cant_planta: 2.5, forzado: false },
  { referencia: 'ACERO', familia: 'MP', cant_almacen: 0, cant_planta: 0, forzado: false },
  { referencia: 'BN06-CMB', familia: 'PP', cant_almacen: 0, cant_planta: 40, forzado: true },
];
const control: AMontarControl = {
  filas_maestra: 3, filas_mp: 2, filas_pp: 1, total_unidades: 52.5, total_almacen: 10, total_planta: 42.5,
  cerrados_forzados: 1, bloqueantes: 0, filas_proveedores: 1,
};

describe('aMontar', () => {
  it('auditado y cerrado forzado permiten exportar; N/A no bloquea; pendiente, conflicto y crítico bloquean', () => {
    expect(estadoBloquea('auditado')).toBe(false);
    expect(estadoBloquea('cerrado_forzado')).toBe(false);
    expect(estadoBloquea('n/a')).toBe(false);
    expect(estadoBloquea(null)).toBe(false);
    expect(estadoBloquea('pendiente')).toBe(true);
    expect(estadoBloquea('conflicto')).toBe(true);
    expect(estadoBloquea('critico')).toBe(true);
  });

  it('arma MP, PP y PROVEEDORES con una fila por referencia, A→Z, incluidas las de 0', () => {
    const hojas = buildHojasMpPp(rows, [{ referencia: 'ZINC', cantidad: 7, proveedor: 'Acme' }]);
    expect(hojas.map((h) => h.nombre)).toEqual(['MP', 'PP', 'PROVEEDORES']);
    expect(hojas[0].filas).toEqual([
      ['REFERENCIA', 'CANTIDAD ALMACEN', 'CANTIDAD PLANTA'],
      ['ACERO', 0, 0],
      ['ZINC', 10, 2.5],
    ]);
    expect(hojas[1].filas).toEqual([
      ['REFERENCIA', 'CANTIDAD ALMACEN', 'CANTIDAD PLANTA'],
      ['BN06-CMB', 0, 40],
    ]);
    expect(hojas[2].filas).toEqual([['REFERENCIA', 'CANTIDAD', 'PROVEEDOR'], ['ZINC', 7, 'Acme']]);
    expect(hojas[0].anchos).toEqual([22, 21, 20]);
  });

  it('escribe números reales, sin fórmulas', () => {
    const wb = buildWorkbook(buildHojasMpPp(rows, []));
    const ws = wb.Sheets['MP'];
    expect(ws['B3'].t).toBe('n');
    expect(ws['B3'].v).toBe(10);
    expect(ws['B3'].f).toBeUndefined();
    expect(ws['A1'].v).toBe('REFERENCIA');
    expect(XLSX.utils.sheet_to_json(wb.Sheets['PROVEEDORES'], { header: 1 })).toEqual([['REFERENCIA', 'CANTIDAD', 'PROVEEDOR']]);
  });

  it('los proveedores no se suman a Almacén ni a Planta', () => {
    expect(verificarCuadreMpPp(rows, control)).toEqual([]);
    const hojas = buildHojasMpPp(rows, [{ referencia: 'ZINC', cantidad: 999, proveedor: 'Acme' }]);
    expect(hojas[0].filas[2]).toEqual(['ZINC', 10, 2.5]);
  });

  it('no deja descargar si las filas no son las de la maestra o la suma no es el total a montar', () => {
    expect(verificarCuadreMpPp(rows.slice(0, 2), control).length).toBeGreaterThan(0);
    expect(verificarCuadreMpPp(rows, { ...control, total_unidades: 60 }).length).toBe(1);
    expect(verificarCuadreMpPp(rows, { ...control, bloqueantes: 2 }).length).toBe(1);
    expect(verificarCuadreMpPp([...rows.slice(0, 2), rows[0]], { ...control, filas_mp: 3, filas_pp: 0, total_unidades: 25 }).length).toBe(1);
  });

  it('PT: una fila por referencia y cuadre contra el total validado', () => {
    const pt = [
      { referencia: 'PT-B', cantidad: 5, forzado: false },
      { referencia: 'PT-A', cantidad: 0, forzado: false },
    ];
    expect(buildHojaPt(pt)[0].filas).toEqual([['REFERENCIA', 'CANTIDAD'], ['PT-A', 0], ['PT-B', 5]]);
    const c = { ...control, filas_maestra: 2, total_unidades: 5 };
    expect(verificarCuadrePt(pt, c)).toEqual([]);
    expect(verificarCuadrePt(pt, { ...c, total_unidades: 6 }).length).toBe(1);
    expect(verificarCuadrePt(pt.slice(0, 1), c).length).toBe(1);
  });

  it('hoja PROVEEDORES: debe cuadrar con lo validado en la Zona Proveedores', () => {
    const c = { ...control, filas_proveedores: 2, total_proveedores: 12.5, fuente_proveedores: 'zona' as const };
    const prov = [
      { referencia: 'ZINC', cantidad: 10, proveedor: 'P1' },
      { referencia: 'ZINC', cantidad: 2.5, proveedor: 'P2' },
    ];
    expect(verificarCuadreMpPp(rows, c, prov)).toEqual([]);
    expect(verificarCuadreMpPp(rows, c, prov.slice(0, 1)).length).toBe(2);
    expect(verificarCuadreMpPp(rows, { ...c, total_proveedores: 13 }, prov).length).toBe(1);
    expect(verificarCuadreMpPp(rows, c, [prov[0], { ...prov[0], cantidad: 2.5 }]).length).toBe(1);
    expect(buildHojasMpPp(rows, prov)[2].filas).toEqual([['REFERENCIA', 'CANTIDAD', 'PROVEEDOR'], ['ZINC', 10, 'P1'], ['ZINC', 2.5, 'P2']]);
  });

  it('una fila de proveedores sin cerrar lleva a Auditoría Proveedores filtrada', () => {
    expect(rutaAuditoria({ referencia: 'AL 372', familia: 'MP', bodega: 'proveedores', estado: 'conflicto' }))
      .toBe('/superadmin/auditoria/proveedores?q=AL+372&estado=conflicto');
  });

  it('nombres de archivo y ruta del botón Ir', () => {
    const f = new Date(2026, 11, 11);
    expect(nombreArchivoAMontar('Semestral 2026-1', f, 'mp_pp')).toBe('A_Montar_Semestral_2026-1_2026-12-11.xlsx');
    expect(nombreArchivoAMontar('Semestral 2026-1', f, 'pt')).toBe('A_Montar_PT_Semestral_2026-1_2026-12-11.xlsx');
    expect(rutaAuditoria({ referencia: 'BN06.v2', familia: 'PP', bodega: 'planta' })).toBe('/superadmin/auditoria/planta?search=BN06.v2&familia=PP');
    expect(rutaAuditoria({ referencia: 'X1', familia: 'PT', bodega: 'pt' })).toBe('/superadmin/auditoria/pt?search=X1');
  });

  it('importación de proveedores: exige que la referencia exista en la maestra', () => {
    const master = new Map([['ZINC', 'Zinc']]);
    const base = { soporte: '' };
    const p = buildProveedoresPreview(
      [
        { excelRow: 2, rawRef: ' zinc ', refNorm: 'ZINC', cantidad: 4, proveedor: 'Acme', ...base },
        { excelRow: 3, rawRef: 'NOEXISTE', refNorm: 'NOEXISTE', cantidad: 1, proveedor: 'Acme', ...base },
        { excelRow: 4, rawRef: 'ZINC', refNorm: 'ZINC', cantidad: null, proveedor: 'Acme', ...base },
        { excelRow: 5, rawRef: 'ZINC', refNorm: 'ZINC', cantidad: 2, proveedor: 'ACME', ...base },
        { excelRow: 6, rawRef: 'ZINC', refNorm: 'ZINC', cantidad: 3, proveedor: 'Otro', ...base },
      ],
      master,
    );
    expect(p.validas).toEqual([
      { referencia: 'Zinc', cantidad: 4, proveedor: 'Acme', soporte: null },
      { referencia: 'Zinc', cantidad: 3, proveedor: 'Otro', soporte: null },
    ]);
    expect(p.noEncontradas.map((x) => x.excelRow)).toEqual([3]);
    expect(p.invalidas.map((x) => x.excelRow)).toEqual([4]);
    expect(p.repetidas.map((x) => x.excelRow)).toEqual([5]);
    expect(previewTieneErrores(p)).toBe(true);
  });
});
