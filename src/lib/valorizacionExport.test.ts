// @ts-ignore bun:test is provided by the Bun test runner
import { describe, expect, it, mock } from 'bun:test';

mock.module('@/integrations/supabase/client', () => ({ supabase: {} }));

const { buildValorizacionSheets, erpBodegaCtl, maxTotalsGap } = await import('./valorizacionExport');
import type { MasterCostRow, CellFormula } from './valorizacionExport';
import type { ValorizacionRow } from './valorizacion';
import type { BodegaRow } from './conteosBodega';

const master = (o: Partial<MasterCostRow>): MasterCostRow => ({
  referencia: 'R', material_type: 'MP', control: null,
  cant_alm_mp: 0, cant_alm_pp: 0, cant_pld: 0, cant_plr: 0, cant_za: 0, cant_prov_d: 0, cant_prov_r: 0,
  cant_prov_pp: 0, cant_t_mp: 0, cant_total_pp: 0, costo_u_mp: 0, costo_u_pp: 0, mp_costo: 0, mo_costo: 0,
  servicio: 0, costo_t: 0, ...o,
});
const val = (o: Partial<ValorizacionRow>): ValorizacionRow => ({
  referencia: 'R', familia: 'MP', bodega: 'almacen', control: null, erp_bodega: 0, costo_u: 0, sin_costo: false,
  cant_a_montar: 0, estado: 'auditado', num_ubicaciones: 1, valor_inicial: 0, valor_a_montar: 0, dif_valor: 0,
  cant_validada_inactivas: 0, origen: 'validado', ...o,
});
const conteo = (o: Partial<BodegaRow>): BodegaRow => ({
  referencia: 'R', tipo: 'MP', bodega: 'Almacén', erp: 0, c1: 0, c2: 0, c3: 0, c4: 0, dif1: 0, dif2: 0, dif3: 0,
  dif4: 0, resultado: '', a_montar: '', cant_a_montar: null, ubicaciones: 1, ...o,
});

const masters = [
  master({ referencia: 'MP1', cant_alm_mp: 10, cant_pld: 2, cant_plr: 1, costo_u_mp: 100 }),
  master({ referencia: 'PPC', material_type: 'PP', control: 'X', cant_alm_pp: 5, cant_pld: 3, cant_plr: 2, costo_u_pp: 10 }),
  master({ referencia: 'PPN', material_type: 'PP', control: null, cant_alm_pp: 5, cant_pld: 3, cant_plr: 2, costo_u_pp: 10 }),
];
const vals = [
  val({ referencia: 'MP1', erp_bodega: 10, costo_u: 100, cant_a_montar: 8 }),
  val({ referencia: 'MP1', bodega: 'planta', erp_bodega: 3, costo_u: 100, cant_a_montar: 4 }),
  val({ referencia: 'PPC', familia: 'PP', erp_bodega: 10, costo_u: 10, cant_a_montar: 12, origen: 'ajuste_cierre' }),
  val({ referencia: 'PPN', familia: 'PP', bodega: 'planta', erp_bodega: 10, costo_u: 10, cant_a_montar: 7 }),
];
const sheets = buildValorizacionSheets(masters, vals, {
  almacen: [
    conteo({ referencia: 'MP1', erp: 10, c1: 8, c2: 8, resultado: 'C1=C2', a_montar: 'C1', cant_a_montar: 8 }),
    conteo({ referencia: 'PPC', tipo: 'PP', erp: 10, c1: 9, c2: 9, resultado: 'C1=C2', a_montar: 'C1', cant_a_montar: 9 }),
  ],
  planta: [conteo({ referencia: 'PPN', tipo: 'PP', bodega: 'Planta', erp: 10, c1: 7, c2: 7, resultado: 'PL:C1=C2', a_montar: 'C1', cant_a_montar: 7 })],
}, 1);
const byName = (name: string) => sheets.find((s) => s.name === name)!;
const headers = (name: string) => byName(name).columns.map((c) => c.header);
const cell = (name: string, ref: string, header: string) => {
  const s = byName(name);
  const v = s.rows.find((r) => r[0] === ref)![headers(name).indexOf(header)];
  return v !== null && typeof v === 'object' ? (v as CellFormula).r : v;
};

describe('exportación de valorización', () => {
  it('genera las ocho hojas en el orden del archivo de referencia', () => {
    expect(sheets.map((s) => s.name)).toEqual([
      'MP (ALMACEN)', 'PP (ALMACEN)', 'MP (PLANTA)', 'PP (PLANTA)',
      'CONTEOS ALMACEN MP', 'CONTEOS ALMACEN PP', 'CONTEOS PLANTA MP', 'CONTEOS PLANTA PP',
    ]);
  });

  it('respeta las columnas de cada hoja', () => {
    const tail = ['CONTEO1', 'CONTEO2', 'CONTEO3', 'CONTEO4', 'DIF1', 'DIF2', 'DIF3', 'DIF4', 'RESULTADO C1', 'A MONTAR', 'CANT A MONTAR', 'VALOR INV A MONTAR', 'DIF CANT', 'DIF VALOR'];
    expect(headers('MP (ALMACEN)')).toEqual(['Referencia', 'Control', 'CostoU', 'Cant.Alm', 'Cant.PLd', 'Cant.PLr', 'Cant.ZA', 'Cant.ProvD', 'Cant.ProvR', 'Cant.T', 'Costo.T', ...tail]);
    expect(headers('MP (PLANTA)')).toEqual(['Referencia', 'Control', 'CostoU', 'Cant.Alm', 'Cant.PLd', 'Cant.PLr', 'CANT', 'Cant.ZA', 'Cant.ProvD', 'Cant.ProvR', 'Cant.T', 'Costo.T', ...tail]);
    expect(headers('PP (ALMACEN)')).toEqual(['Referencia', 'Control', 'MP', 'MO', 'Servicio', 'Costo.U', 'Can.Alm', 'Aux. Alm', 'Cant.PLd', 'Cant.PLr', 'Cant.ZA', 'Cant.Prov', 'Cant.Total', 'Costo.T', ...tail]);
    expect(headers('PP (PLANTA)')).toEqual(['Referencia', 'Control', 'MP', 'MO', 'Servicio', 'Costo.U', 'Can.Alm', 'Cant.PLd', 'Cant.PLr', 'CANT', 'Cant.ZA', 'Cant.Prov', 'Cant.Total', 'Costo.T', ...tail]);
    expect(headers('CONTEOS PLANTA PP')).toEqual(['REFERENCIA', 'TIPO', 'BODEGA', 'ERP', 'CONTEO1', 'CONTEO2', 'CONTEO3', 'CONTEO4', 'DIF1', 'DIF2', 'DIF3', 'DIF4', 'RESULTADO', 'A MONTAR', 'CANT A MONTAR']);
  });

  it('regla vigente: la PP con Control reparte C.Alm a Almacén y PLd + PLr a Planta en el libro', () => {
    const nuevas = buildValorizacionSheets(masters, [], { almacen: [], planta: [] });
    const celda = (name: string, ref: string, header: string) => {
      const s = nuevas.find((x) => x.name === name)!;
      const v = s.rows.find((r) => r[0] === ref)![s.columns.map((c) => c.header).indexOf(header)];
      return v !== null && typeof v === 'object' ? (v as CellFormula).r : v;
    };
    expect(celda('PP (ALMACEN)', 'PPC', 'Aux. Alm')).toBe(5);
    expect(celda('PP (PLANTA)', 'PPC', 'CANT')).toBe(5);
    expect(celda('PP (ALMACEN)', 'PPN', 'Aux. Alm')).toBe(0);
    expect(celda('PP (PLANTA)', 'PPN', 'CANT')).toBe(10);
  });

  it('regla anterior (inventario cerrado): PP controlada lleva todo el ERP a Almacén y la no controlada a Planta', () => {
    expect(erpBodegaCtl(masters[1], 'almacen', 1)).toBe(10);
    expect(erpBodegaCtl(masters[1], 'planta', 1)).toBe(0);
    expect(erpBodegaCtl(masters[2], 'almacen', 1)).toBe(0);
    expect(erpBodegaCtl(masters[2], 'planta', 1)).toBe(10);
    expect(cell('PP (ALMACEN)', 'PPC', 'Aux. Alm')).toBe(10);
    expect(cell('PP (ALMACEN)', 'PPN', 'Aux. Alm')).toBe(0);
    expect(cell('PP (PLANTA)', 'PPN', 'CANT')).toBe(10);
    expect(cell('PP (PLANTA)', 'PPC', 'CANT')).toBe(0);
  });

  it('lista toda la maestra de la familia en ambas bodegas', () => {
    expect(byName('PP (ALMACEN)').rows.length).toBe(2);
    expect(byName('PP (PLANTA)').rows.length).toBe(2);
    expect(byName('MP (PLANTA)').rows.length).toBe(1);
  });

  it('usa la cantidad a montar oficial, incluidos ajustes de cierre', () => {
    expect(cell('PP (ALMACEN)', 'PPC', 'CANT A MONTAR')).toBe(12);
    expect(cell('PP (ALMACEN)', 'PPC', 'A MONTAR')).toBe('AJUSTE CIERRE');
    expect(cell('PP (ALMACEN)', 'PPC', 'DIF VALOR')).toBe(20);
    expect(cell('MP (ALMACEN)', 'MP1', 'A MONTAR')).toBe('CONTEO1');
    expect(cell('MP (ALMACEN)', 'MP1', 'DIF1')).toBe(-2);
    expect(cell('MP (PLANTA)', 'MP1', 'CANT A MONTAR')).toBe(4);
  });

  it('los totales de cada hoja coinciden con el resumen del Dashboard', () => {
    const resumen = [
      { familia: 'MP' as const, bodega: 'almacen' as const, referencias: 1, total_inv_inicial: 1000, total_inv_a_montar: 800, costo_dif_negativa: -200, costo_dif_positiva: 0 },
      { familia: 'PP' as const, bodega: 'almacen' as const, referencias: 1, total_inv_inicial: 100, total_inv_a_montar: 120, costo_dif_negativa: 0, costo_dif_positiva: 20 },
      { familia: 'MP' as const, bodega: 'planta' as const, referencias: 1, total_inv_inicial: 300, total_inv_a_montar: 400, costo_dif_negativa: 0, costo_dif_positiva: 100 },
      { familia: 'PP' as const, bodega: 'planta' as const, referencias: 1, total_inv_inicial: 100, total_inv_a_montar: 70, costo_dif_negativa: -30, costo_dif_positiva: 0 },
    ];
    expect(maxTotalsGap(sheets, resumen)).toBe(0);
    expect(maxTotalsGap(sheets, resumen.slice(1))).toBe(1000);
  });
});
