// @ts-ignore bun:test is provided by the Bun test runner
import { describe, it, expect } from 'bun:test';
import * as XLSX from 'xlsx';
import { cierreHistorico, cortesDifieren, decidirValidacion, diasEntreCortes, MOTIVO_HISTORICO } from './provValidacion';
import {
  avisosPorProveedor, evaluarConteos, hayBloqueos, leerFecha, leerNumero, parseConteosProveedor, parseSaldosNago, payloadConteos,
  resumenDecisiones, sesionesDeCarga, type ConteoHechos,
} from './provParser';
import { buildPlanilla, HOJA_CONTEO, HOJA_CONTROL, type CeldaPlanilla } from './provPlanilla';

const libro = (hojas: Record<string, unknown[][]>): ArrayBuffer => {
  const wb = XLSX.utils.book_new();
  Object.entries(hojas).forEach(([n, f]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(f), n));
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
};

const hecho = (o: Partial<ConteoHechos> = {}): ConteoHechos => ({
  proveedor_id: 'p1', proveedor_nombre: 'GALVANIZADOS', referencia_maestra: 'AL182', familia: 'MP', descripcion: null,
  um_registrada: null, erp_total: null, status_actual: null, factor_registrado: null, tiene_conteos: false, ...o,
});

describe('regla de validación de proveedores', () => {
  it('C1 = C2 audita con C2', () => {
    expect(decidirValidacion(40, 40, null, 100)).toMatchObject({ status: 'auditado', cantidad: 40, ronda: 2, motivo: 'C1=C2' });
  });
  it('C2 = ERP audita aunque C1 sea distinto', () => {
    expect(decidirValidacion(90, 100, null, 100)).toMatchObject({ status: 'auditado', cantidad: 100, motivo: 'C2=ERP' });
  });
  it('C1 y C2 distintos y C2 distinto al ERP pasa a ronda 3 en conflicto', () => {
    expect(decidirValidacion(40, 45, null, 100)).toMatchObject({ status: 'conflicto', auditRound: 3, cantidad: null });
  });
  it('con C3 queda auditado con C3', () => {
    expect(decidirValidacion(40, 45, 44, 100)).toMatchObject({ status: 'auditado', cantidad: 44, ronda: 3, motivo: 'C3 definitivo' });
  });
  it('ERP 0 y sin conteos es N/A; con ERP queda pendiente', () => {
    expect(decidirValidacion(null, null, null, 0).status).toBe('n/a');
    expect(decidirValidacion(null, null, null, 5).status).toBe('pendiente');
  });
  it('el cero es una cantidad válida', () => {
    expect(decidirValidacion(0, 0, null, 12)).toMatchObject({ status: 'auditado', cantidad: 0, motivo: 'C1=C2' });
    expect(decidirValidacion(3, 5, 0, 12)).toMatchObject({ status: 'auditado', cantidad: 0, ronda: 3 });
  });
  it('solo C1 queda pendiente en ronda 2', () => {
    expect(decidirValidacion(7, null, null, 7)).toMatchObject({ status: 'pendiente', auditRound: 2 });
  });
  it('la cantidad validada es el conteo por el factor de U.M., y C2 = ERP compara ya convertido', () => {
    expect(decidirValidacion(40, 40, null, 100, 2).cantidad).toBe(80);
    expect(decidirValidacion(40, 50, null, 100, 2)).toMatchObject({ status: 'auditado', cantidad: 100, motivo: 'C2=ERP' });
  });
  it('carga histórica: final = C3; si no hay, C2; si no hay, C1', () => {
    expect(cierreHistorico(1, 2, 3, 99)).toMatchObject({ status: 'auditado', cantidad: 3, ronda: 3, motivo: MOTIVO_HISTORICO });
    expect(cierreHistorico(1, 2, null, 99)).toMatchObject({ status: 'auditado', cantidad: 2, ronda: 2 });
    expect(cierreHistorico(1, null, null, 99)).toMatchObject({ status: 'auditado', cantidad: 1, ronda: 1 });
    expect(cierreHistorico(null, null, null, 0).status).toBe('n/a');
  });
});

describe('lectura de números y fechas', () => {
  it('lee números, vacíos y textos inválidos', () => {
    expect(leerNumero(12.5)).toEqual({ valor: 12.5, error: false });
    expect(leerNumero('1.234,5')).toEqual({ valor: 1234.5, error: false });
    expect(leerNumero('')).toEqual({ valor: null, error: false });
    expect(leerNumero('doce').error).toBe(true);
  });
  it('lee fechas en texto y en serial de Excel', () => {
    expect(leerFecha('30/06/2026')).toBe('2026-06-30');
    expect(leerFecha('2026-06-30')).toBe('2026-06-30');
    expect(leerFecha(46203)).toBe('2026-06-30');
  });
});

describe('saldos NAGO', () => {
  it('lee las columnas del export y reporta filas que no son numéricas', () => {
    const r = parseSaldosNago(libro({ Hoja1: [
      ['id', 'idproveedor', 'proveedor', 'ref', 'tipo', 'disponible', 'reservado'],
      [1, 'P001', 'Galvanizados', ' al182 ', 'MP', 80, 20],
      [2, 'VENTASS', 'VENTASS', 'AL914', 'MP', 5, 0],
      [3, 'P001', 'Galvanizados', 'AL914', 'MP', 'x', 0],
    ] }));
    expect(r.filas).toHaveLength(2);
    expect(r.filas[0]).toMatchObject({ fila: 2, codigo: 'P001', referencia: 'AL182', disponible: 80, reservado: 20 });
    expect(r.errores).toHaveLength(1);
  });
  it('rechaza un archivo sin las columnas de NAGO', () => {
    expect(() => parseSaldosNago(libro({ Hoja1: [['Referencia', 'Cantidad']] }))).toThrow();
  });
});

const plantilla = (control?: unknown[][]) => {
  const conteo = [
    ['REGISTRO DE INVENTARIO A PROVEEDORES'],
    [],
    [null, 'PROVEEDOR:', 'Galvanizados S.A.', null, null, null, null, 'FECHA DE CORTE:', '30/06/2026'],
    [], [], [],
    ['No.', 'REFERENCIA', 'TIPO', 'DESCRIPCIÓN', 'U.M.', 'C1', 'C2', 'C3', 'OBSERVACIONES'],
    [1, 'AL182', 'MP', 'Alambre', 'KG', 40, 45, 44, 'ok'],
    [2, 'AL914', 'MP', 'Alambre 2', 'KG', 10, 44, null, ''],
    ['TOTAL', null, null, null, null, 50, 89],
    [3, 'BN06', 'PP', 'Base', 'UND', 'doce', -1, null, ''],
  ];
  return libro(control ? { 'Conteo Proveedor': conteo, 'Control TERCOL': control } : { 'Conteo Proveedor': conteo });
};

describe('plantilla REGISTRO DE INVENTARIO A PROVEEDORES', () => {
  const control = [
    [], [], [null, 'PROVEEDOR:', 'Galvanizados S.A.'], [], [], [],
    ['No.', 'REFERENCIA', null, null, null, null, null, null, null, null, 'DISP', 'RES', 'TOTAL'],
    [1, 'AL182', null, null, null, null, null, null, null, null, 30, 14, 44],
    [2, 'OTRA', null, null, null, null, null, null, null, null, 9, 0, 9],
    [3, 'BN06', null, null, null, null, null, null, null, null, 1, 0, 1],
  ];
  const r = parseConteosProveedor(plantilla(control), 'galv.xlsx');

  it('toma proveedor 4 filas arriba del encabezado y la fecha de corte de la columna I', () => {
    expect(r.formato).toBe('plantilla');
    expect(r.filas.map((f) => f.proveedor)).toEqual(['Galvanizados S.A.', 'Galvanizados S.A.', 'Galvanizados S.A.']);
    expect(r.filas[0].fechaCorte).toBe('2026-06-30');
  });
  it('solo son datos las filas con número en la columna A', () => {
    expect(r.filas.map((f) => f.referencia)).toEqual(['AL182', 'AL914', 'BN06']);
    expect(r.filas[0]).toMatchObject({ fila: 8, tipo: 'MP', um: 'KG', c1: 40, c2: 45, c3: 44, observacion: 'ok' });
  });
  it('toma el SISTEMA de Control TERCOL solo si la referencia coincide fila por fila', () => {
    expect(r.filas[0]).toMatchObject({ erpDisponible: 30, erpReservada: 14 });
    expect(r.filas[1].erpDisponible).toBeNull();
    expect(r.filas[1].avisos[0]).toContain('Control TERCOL no coincide');
  });
  it('cantidad no numérica o negativa bloquea', () => {
    expect(r.filas[2].errores).toHaveLength(2);
  });
  it('sin hoja Control TERCOL no toma saldo y lo avisa', () => {
    const s = parseConteosProveedor(plantilla(), 'galv.xlsx');
    expect(s.filas[0].erpDisponible).toBeNull();
    expect(s.avisos[0]).toContain('Control TERCOL');
  });
});

describe('archivo plano consolidado', () => {
  const r = parseConteosProveedor(libro({ Datos: [
    ['Proveedor', 'Código proveedor', 'Referencia', 'U.M.', 'ERP proveedor', 'Fecha de corte', 'Conteo 1 (Proveedor)', 'Conteo 2 (TERCOL)', 'Conteo 3 (TERCOL)', 'Observaciones'],
    ['Calidad ZA', 'ZA', 'al182', 'KG', 100, '30/06/2026', 100, 100, null, 'bien'],
    ['Calidad ZA', 'ZA', 'AL914', 'KG', 20, '30/06/2026', 0, 0, null, ''],
  ] }), 'plano.xlsx');

  it('lee las columnas por nombre', () => {
    expect(r.formato).toBe('plano');
    expect(r.filas[0]).toMatchObject({ proveedor: 'Calidad ZA', codigo: 'ZA', referencia: 'AL182', um: 'KG', erpDisponible: 100, c1: 100, c2: 100, c3: null, fechaCorte: '2026-06-30' });
  });
  it('rechaza un archivo que no es ninguno de los dos formatos', () => {
    expect(() => parseConteosProveedor(libro({ X: [['a', 'b']] }), 'x.xlsx')).toThrow();
  });
  it('conteo 0 con ERP > 0 solo advierte', () => {
    const ev = evaluarConteos(r.filas, [hecho(), hecho({ referencia_maestra: 'AL914' })]);
    expect(hayBloqueos(ev)).toBe(false);
    expect(ev[1].advertencias.join(' ')).toContain('Conteo en 0 con ERP de 20');
    expect(ev[1].decision).toMatchObject({ status: 'auditado', cantidad: 0 });
  });
});

describe('bloqueos y advertencias de la carga de conteos', () => {
  const filas = parseConteosProveedor(plantilla(), 'galv.xlsx').filas;

  it('bloquea referencia fuera de la maestra, proveedor desconocido y cantidad inválida', () => {
    const ev = evaluarConteos(filas, [hecho({ referencia_maestra: null }), hecho({ proveedor_id: null, referencia_maestra: 'AL914' }), hecho({ referencia_maestra: 'BN06', familia: 'PP' })]);
    expect(ev[0].bloqueos.map((b) => b.tipo)).toEqual(['referencia']);
    expect(ev[1].bloqueos.map((b) => b.tipo)).toEqual(['proveedor']);
    expect(ev[2].bloqueos.map((b) => b.tipo)).toEqual(['cantidad', 'cantidad']);
    expect(hayBloqueos(ev)).toBe(true);
  });
  it('bloquea proveedor + referencia repetidos', () => {
    const ev = evaluarConteos(filas.slice(0, 2), [hecho(), hecho()]);
    expect(ev.every((e) => e.bloqueos.some((b) => b.tipo === 'duplicado'))).toBe(true);
  });
  it('U.M. distinta exige factor y, con factor, convierte la cantidad', () => {
    const h = [hecho({ um_registrada: 'UND' })];
    expect(evaluarConteos(filas.slice(0, 1), h)[0].bloqueos.map((b) => b.tipo)).toEqual(['factor']);
    const ok = evaluarConteos(filas.slice(0, 1), h, { factores: { [filas[0].key]: 0.5 } })[0];
    expect(ok.bloqueos).toHaveLength(0);
    expect(ok.decision.cantidad).toBe(22);
  });
  it('advierte tipo distinto a la familia y posible desplazamiento de fila', () => {
    const ev = evaluarConteos(filas.slice(0, 2), [hecho({ familia: 'PP' }), hecho({ referencia_maestra: 'AL914' })]);
    expect(ev[0].advertencias.join(' ')).toContain('la maestra dice PP');
    expect(ev[0].advertencias.join(' ')).toContain('Posible desplazamiento de fila');
    expect(ev[0].bloqueos).toHaveLength(0);
  });
  it('arma el envío, las sesiones y el resumen; la carga histórica cierra todo lo que trae conteos', () => {
    const hechos = [hecho(), hecho({ referencia_maestra: 'AL914', erp_total: 5 })];
    const normal = evaluarConteos(filas.slice(0, 2), hechos);
    expect(resumenDecisiones(normal)).toEqual({ auditado: 1, conflicto: 1, pendiente: 0, na: 0 });
    const hist = evaluarConteos(filas.slice(0, 2), hechos, { historica: true });
    expect(resumenDecisiones(hist)).toEqual({ auditado: 2, conflicto: 0, pendiente: 0, na: 0 });
    expect(hist[1].decision).toMatchObject({ cantidad: 44, ronda: 2 });
    expect(payloadConteos(normal)[0]).toMatchObject({ proveedor_id: 'p1', referencia: 'AL182', c3: 44, factor_um: 1, fecha_corte: '2026-06-30' });
    expect(sesionesDeCarga(normal)).toEqual([{ proveedor_id: 'p1', fecha_corte: '2026-06-30', tipo_inventario: 'Importado' }]);
  });
});

describe('reimportación y avisos por proveedor', () => {
  const filas = parseConteosProveedor(plantilla(), 'galv.xlsx').filas.slice(0, 1);
  const f = filas[0];

  it('ya validada con otros conteos: marca "cambia conteo" sin bloquear', () => {
    const ev = evaluarConteos(filas, [hecho({ status_actual: 'auditado', c1_actual: 1, c2_actual: 1, validado_actual: 1 })])[0];
    expect(ev.cambiaConteo).toBe(true);
    expect(ev.bloqueos).toHaveLength(0);
    expect(ev.advertencias.join(' ')).toContain('Cambia conteo');
  });
  it('ya validada con los mismos conteos: no cambia y conserva lo validado', () => {
    const ev = evaluarConteos(filas, [hecho({ status_actual: 'cerrado_forzado', c1_actual: f.c1, c2_actual: f.c2, c3_actual: f.c3, validado_actual: 7 })])[0];
    expect(ev.cambiaConteo).toBe(false);
    expect(ev.sinCambios).toBe(true);
    expect(ev.decision).toMatchObject({ status: 'cerrado_forzado', cantidad: 7 });
    expect(resumenDecisiones([ev]).auditado).toBe(1);
  });
  it('sin validar, reimportar otros conteos no pide confirmación', () => {
    const ev = evaluarConteos(filas, [hecho({ status_actual: 'conflicto', c1_actual: 1, c2_actual: 2 })])[0];
    expect(ev.cambiaConteo).toBe(false);
    expect(ev.sinCambios).toBe(false);
  });
  it('los cortes difieren solo con más de 7 días', () => {
    expect(diasEntreCortes('2026-06-30', '2026-07-07')).toBe(7);
    expect(cortesDifieren('2026-06-30', '2026-07-07')).toBe(false);
    expect(cortesDifieren('2026-06-30', '2026-07-08')).toBe(true);
    expect(cortesDifieren('2026-07-08', '2026-06-30')).toBe(true);
    expect(cortesDifieren(null, '2026-06-30')).toBe(false);
  });
  it('advierte proveedor sin saldos NAGO y corte lejano, sin bloquear', () => {
    const sin = evaluarConteos(filas, [hecho()]);
    expect(avisosPorProveedor(sin)).toEqual({ sinSaldos: ['GALVANIZADOS'], cortes: [] });
    expect(hayBloqueos(sin)).toBe(false);
    const lejos = avisosPorProveedor(evaluarConteos(filas, [hecho({ fecha_saldos: '2026-06-01' })]));
    expect(lejos.sinSaldos).toEqual([]);
    expect(lejos.cortes).toEqual([{ proveedor: 'GALVANIZADOS', fechaSaldos: '2026-06-01', fechaSesion: '2026-06-30', dias: 29 }]);
    expect(avisosPorProveedor(evaluarConteos(filas, [hecho({ fecha_saldos: '2026-06-25' })])).cortes).toEqual([]);
  });
});

describe('planilla para proveedor', () => {
  const modelo = buildPlanilla('Galvanizados S.A.', '2026-06-30', [
    { referencia: 'ZINC', tipo: 'MP', descripcion: 'Zinc', um: 'KG', erpDisponible: 10, erpReservada: 2 },
    { referencia: 'AL182', tipo: 'MP', descripcion: 'Alambre', um: 'KG', erpDisponible: 80, erpReservada: 20 },
    { referencia: 'SINSALDO', tipo: 'PP', descripcion: null, um: null, erpDisponible: 0, erpReservada: 0 },
  ]);
  const plano = (f: CeldaPlanilla[][]) => f.map((r) => r.map((c) => (c && typeof c === 'object' ? null : c)));

  it('solo incluye referencias con saldo ERP, A→Z', () => {
    expect(modelo.conteo.slice(modelo.filaEncabezado).map((r) => r[1])).toEqual(['AL182', 'ZINC']);
  });
  it('el importador vuelve a leer la planilla generada', () => {
    const conteo = plano(modelo.conteo);
    conteo[7][5] = 100; conteo[7][6] = 100;
    const r = parseConteosProveedor(libro({ [HOJA_CONTEO]: conteo, [HOJA_CONTROL]: plano(modelo.control) }), 'planilla.xlsx');
    expect(r.filas).toHaveLength(2);
    expect(r.filas[0]).toMatchObject({ proveedor: 'Galvanizados S.A.', fechaCorte: '2026-06-30', referencia: 'AL182', um: 'KG', c1: 100, c2: 100, erpDisponible: 80, erpReservada: 20 });
    expect(r.filas[1].avisos).toHaveLength(0);
  });
});
