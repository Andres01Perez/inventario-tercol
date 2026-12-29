// @ts-ignore bun:test is provided by the Bun test runner
import { describe, it, expect } from 'bun:test';
import * as XLSX from 'xlsx';
import { evaluarCarga, HECHOS_VACIOS, parseErpArchivo, payloadDatos, payloadResoluciones, sugerirReferencias, type ErpHechos, type MaestraActual } from './erpCarga';

const libro = (hojas: Record<string, unknown[][]>): ArrayBuffer => {
  const wb = XLSX.utils.book_new();
  Object.entries(hojas).forEach(([n, f]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(f), n));
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
};

const MP = [
  ['Referencia', 'Control', 'Cant.Alm', 'Cant.PLd', 'Cant.PLr', 'Cant.ZA', 'Cant.ProvD', 'Cant.ProvR', 'Cant.T'],
  ['AL182', '🔒', 100, 10, 5, 2, 30, 3, 150],
  ['ZINC', '🔒', 50, 0, 0, 0, 0, 0, 50.01],
  ['CTUBO', null, 0, 0, 0, 0, 6916, 0, 6916],
];
const PP = [
  ['Referencia', null, 'C.Alm', 'C.PLd', 'C.PLr', 'Cant.ZA', 'Proveedor', 'C.Total'],
  ['BN06', '🔒', 10, 0, 0, 0, 5, 15],
  ['BN07', null, 0, 4, 6, 0, 0, 10],
];
const PT = [['SALDOS'], ['CODIGO', 'DESCRIPCION', 'Cantidad'], ['PT1', 'Producto uno', 7], ['AL182', 'Mismo código que MP', 1]];
const PROV = [
  ['Proveedor', 'Referencia', 'Tipo', 'C.Disponible', 'C.Reservada', 'C.Total'],
  ['Galvanizados', 'AL182', 'MP', 30, 3, 33],
  ['Galvanizados', 'CTUBO', 'PP', 686, 0, 686],
  ['Innovación', 'CTUBO', 'MP', 6916, 0, 6916],
  ['VENTASS', 'CTUBO', 'PP', 32, 0, 32],
  ['VENTASS', 'PT1', 'PT', 4, 0, 4],
  ['Galvanizados', 'PT1', 'PT', 9, 0, 9],
  ['Galvanizados', 'BN06', 'PP', 5, 0, 5],
  ['Galvanizados', 'TIERRA03T', 'PP', 891, 0, 891],
  [null, null, null, null, null, null],
  ['Fin de la consulta', null, null, null, null, null],
];
const hechos = (o: Partial<ErpHechos> = {}): ErpHechos => ({
  ...HECHOS_VACIOS,
  proveedores: [
    { nombre: 'Galvanizados', proveedor_id: 'p1', proveedor_nombre: 'GALVANIZADOS S.A.', excluido: false },
    { nombre: 'Innovación', proveedor_id: 'p2', proveedor_nombre: 'Innovación', excluido: false },
    { nombre: 'VENTASS', proveedor_id: null, proveedor_nombre: null, excluido: true },
  ],
  ...o,
});
const actual = (o: Partial<MaestraActual>): MaestraActual => ({
  referencia: 'BN06', familia: 'PP', control: true, cant_alm: 10, cant_pld: 0, cant_plr: 0, cant_za: 0, cant_prov_d: 0, cant_prov_r: 0, cant_prov_pp: 5,
  cant_total: 15, erp_ausente: false, origen: null, ubicaciones: 0, status_alm: 'pendiente', status_pl: 'n/a', ...o,
});
const completo = () => parseErpArchivo(libro({ mp: MP, PP, Pt: PT, PROVEDORES: PROV, Notas: [['x']] }));

describe('lectura del archivo de Carga ERP', () => {
  it('reconoce las hojas por nombre, en cualquier combinación, e ignora las demás', () => {
    const a = completo();
    expect(a.hojas).toEqual({ mp: true, pp: true, pt: true, prov: true });
    expect(a.ignoradas).toEqual(['Notas']);
    expect([a.mp.length, a.pp.length, a.pt.length, a.prov.length]).toEqual([3, 2, 2, 8]);
    const solo = parseErpArchivo(libro({ PROVEEDORES: PROV }));
    expect(solo.hojas).toEqual({ mp: false, pp: false, pt: false, prov: true });
  });
  it('lee el Control de PP por posición cuando la columna B no tiene encabezado', () => {
    const a = completo();
    expect(a.pp.map((f) => f.control)).toEqual([true, false]);
    expect(a.errores).toHaveLength(0);
  });
  it('bloquea la hoja PP cuando no se puede ubicar el Control', () => {
    const a = parseErpArchivo(libro({ PP: [['Referencia', 'C.Alm', 'C.PLd', 'C.PLr', 'Cant.ZA', 'Proveedor', 'C.Total'], ['BN06', 10, 0, 0, 0, 5, 15]] }));
    expect(a.pp).toHaveLength(0);
    expect(a.errores[0].texto).toContain('No se encontró la columna Control');
    expect(evaluarCarga(a, HECHOS_VACIOS).puedeAplicar).toBe(false);
  });
  it('total distinto a la suma de columnas solo advierte y no corrige', () => {
    const a = completo();
    const adv = a.advertencias.filter((x) => x.texto.includes('no es la suma'));
    expect(adv.map((x) => x.referencia)).toEqual(['ZINC']);
    expect(a.mp.find((f) => f.referencia === 'ZINC')!.total).toBe(50.01);
  });
  it('ignora filas sin referencia y el pie de la hoja PROVEEDORES', () => {
    expect(completo().prov.some((f) => f.proveedor.includes('Fin'))).toBe(false);
  });
  it('bloquea referencia repetida, número inválido, negativo y la misma referencia en MP y PP', () => {
    const a = parseErpArchivo(libro({
      MP: [MP[0], ['A', '🔒', 1, 0, 0, 0, 0, 0, 1], ['a', '🔒', 1, 0, 0, 0, 0, 0, 1], ['B', '🔒', 'x', 0, 0, 0, 0, 0, 1], ['C', '🔒', -1, 0, 0, 0, 0, 0, -1], [null, null, 5, 0, 0, 0, 0, 0, 5]],
      PP: [PP[0], ['A', '🔒', 1, 0, 0, 0, 0, 1]],
    }));
    const t = a.errores.map((e) => e.texto).join(' | ');
    expect(t).toContain('repetida');
    expect(t).toContain('Número inválido');
    expect(t).toContain('negativa');
    expect(t).toContain('sin referencia');
    expect(t).toContain('MP y en PP');
  });
  it('códigos que están en MP/PP y en PT solo advierten', () => {
    const a = completo();
    expect(a.advertencias.filter((x) => x.hoja === 'PT').map((x) => x.referencia)).toEqual(['AL182']);
    expect(a.errores).toHaveLength(0);
  });
});

describe('evaluación de la carga', () => {
  it('excluidos y filas PT quedan fuera de auditoría y no entran a la zona', () => {
    const e = evaluarCarga(completo(), hechos());
    expect(e.fuera.map((f) => `${f.proveedor}|${f.referencia}|${f.motivo}`)).toEqual([
      'VENTASS|CTUBO|Proveedor excluido', 'VENTASS|PT1|PT en proveedor', 'Galvanizados|PT1|PT en proveedor',
    ]);
  });
  it('referencia fuera de la maestra exige resolución: emparejar, crear o excluir con motivo', () => {
    const a = completo();
    const e = evaluarCarga(a, hechos());
    expect(e.referenciasPendientes.map((r) => r.referencia)).toEqual(['TIERRA03T']);
    expect(e.puedeAplicar).toBe(false);
    const base = { proveedores: {}, mantenerControl: [] };
    expect(evaluarCarga(a, hechos(), { ...base, referencias: { TIERRA03T: { accion: 'emparejar', destino: 'bn06' } } }).puedeAplicar).toBe(true);
    expect(evaluarCarga(a, hechos(), { ...base, referencias: { TIERRA03T: { accion: 'crear', familia: 'PP', descripcion: 'Tierra' } } }).puedeAplicar).toBe(true);
    expect(evaluarCarga(a, hechos(), { ...base, referencias: { TIERRA03T: { accion: 'excluir', motivo: ' ' } } }).puedeAplicar).toBe(false);
    const ex = evaluarCarga(a, hechos(), { ...base, referencias: { TIERRA03T: { accion: 'excluir', motivo: 'No es nuestra' } } });
    expect(ex.puedeAplicar).toBe(true);
    expect(ex.fuera[ex.fuera.length - 1]).toMatchObject({ referencia: 'TIERRA03T', motivo: 'Excluida: No es nuestra' });
  });
  it('una equivalencia guardada resuelve la referencia sin preguntar', () => {
    const e = evaluarCarga(completo(), hechos({ alias: [{ alias: 'TIERRA03T', referencia: 'BN07', familia: 'PP' }] }));
    expect(e.referenciasPendientes).toHaveLength(0);
  });
  it('proveedor que no está en el catálogo se crea solo si se confirma', () => {
    const a = completo();
    const h = hechos({ proveedores: hechos().proveedores.map((p) => (p.nombre === 'Innovación' ? { ...p, proveedor_id: null, proveedor_nombre: null } : p)) });
    const r = { referencias: { TIERRA03T: { accion: 'excluir' as const, motivo: 'x' } }, mantenerControl: [] };
    expect(evaluarCarga(a, h, { ...r, proveedores: {} }).pendientes).toBe(1);
    expect(evaluarCarga(a, h, { ...r, proveedores: { 'INNOVACIÓN': { accion: 'crear' } } }).puedeAplicar).toBe(true);
  });
  it('tipo distinto a la maestra: manda la maestra y advierte', () => {
    const e = evaluarCarga(completo(), hechos());
    expect(e.advertencias.filter((x) => x.hoja === 'PROVEEDORES').map((x) => x.texto)).toEqual(['La hoja dice PP y la maestra dice MP: se usa MP']);
  });
  it('concilia la maestra contra la hoja PROVEEDORES con el detalle por proveedor', () => {
    const e = evaluarCarga(completo(), hechos());
    expect(e.conciliacion.map((c) => c.referencia)).toEqual(['CTUBO']);
    expect(e.conciliacion[0]).toMatchObject({ maestra: 6916, detalle: 7634, diferencia: 718 });
    expect(e.conciliacion[0].porProveedor).toEqual([
      { proveedor: 'Galvanizados', total: 686, fuera: false }, { proveedor: 'Innovación', total: 6916, fuera: false }, { proveedor: 'VENTASS', total: 32, fuera: true },
    ]);
  });
  it('resume PP controladas y ZA no auditado', () => {
    const e = evaluarCarga(completo(), hechos({ maestra: [actual({}), actual({ referencia: 'VIEJA', control: false })] }));
    expect(e.controlPP).toEqual({ controladas: 1, noControladas: 1, actualControladas: 1, actualNoControladas: 1 });
    expect(e.za).toEqual([{ hoja: 'MP', referencias: 1, unidades: 2 }, { hoja: 'PP', referencias: 0, unidades: 0 }]);
  });
  it('actualizar: nuevas, que desaparecen y ERP que cambia; las creadas en conteo no desaparecen', () => {
    const e = evaluarCarga(completo(), hechos({ maestra: [
      actual({ cant_alm: 4, status_alm: 'auditado' }), actual({ referencia: 'VIEJA', cant_alm: 3, cant_total: 3 }),
      actual({ referencia: 'CREADA', origen: 'creada_en_conteo', cant_alm: 0, cant_total: 0 }),
    ] }));
    expect(e.nuevas.filter((n) => n.hoja === 'PP').map((n) => n.referencia)).toEqual(['BN07']);
    expect(e.desaparecen.filter((d) => d.hoja === 'PP').map((d) => d.referencia)).toEqual(['VIEJA']);
    expect(e.cambiosErp.find((c) => c.referencia === 'BN06')).toMatchObject({ campo: 'Almacén', antes: 4, despues: 10 });
    expect(e.auditadas.map((x) => x.referencia)).toEqual(['BN06']);
  });
  it('Control de PP que cambia con ubicaciones bloquea, salvo "mantener el Control actual"', () => {
    const a = completo();
    const h = hechos({ maestra: [actual({ control: false, ubicaciones: 2 })], alias: [{ alias: 'TIERRA03T', referencia: 'BN06', familia: 'PP' }] });
    const e = evaluarCarga(a, h);
    expect(e.cambiosControl[0]).toMatchObject({ referencia: 'BN06', bloquea: true, mantener: false });
    expect(e.puedeAplicar).toBe(false);
    expect(evaluarCarga(a, h, { proveedores: {}, referencias: {}, mantenerControl: ['BN06'] }).puedeAplicar).toBe(true);
    const sinUbic = evaluarCarga(a, hechos({ maestra: [actual({ control: false })], alias: h.alias }));
    expect(sinUbic.puedeAplicar).toBe(true);
  });
  it('una segunda carga del mismo archivo no muestra cambios', () => {
    const a = parseErpArchivo(libro({ PP }));
    const e = evaluarCarga(a, hechos({ maestra: [actual({}), actual({ referencia: 'BN07', control: false, cant_alm: 0, cant_pld: 4, cant_plr: 6, cant_prov_pp: 0, cant_total: 10 })] }));
    expect([e.nuevas.length, e.desaparecen.length, e.cambiosErp.length, e.cambiosControl.length]).toEqual([0, 0, 0, 0]);
  });
  it('arma el envío al servidor', () => {
    const a = completo();
    expect(payloadDatos(a).pp[0]).toEqual({ fila: 2, referencia: 'BN06', control: true, alm: 10, pld: 0, plr: 0, za: 0, prov: 5, total: 15 });
    expect(payloadResoluciones({ proveedores: { 'INNOVACIÓN': { accion: 'crear' } }, referencias: { X: { accion: 'excluir', motivo: 'm' } }, mantenerControl: ['BN06'] }, a))
      .toEqual({ proveedores: [{ nombre: 'Innovación', accion: 'crear' }], referencias: [{ referencia: 'X', accion: 'excluir', motivo: 'm' }], mantener_control: ['BN06'] });
    expect(sugerirReferencias('TIERRA03T', ['TIERRA3T', 'TIERRA12T', 'ZINC'])).toEqual(['TIERRA12T', 'TIERRA3T']);
  });
});
