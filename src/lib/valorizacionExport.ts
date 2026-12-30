import { supabase } from '@/integrations/supabase/client';
import { fetchBodegaRows, type BodegaRow } from '@/lib/conteosBodega';
import { erpPorBodega } from '@/lib/bodegaAuditoria';
import type {
  ValorizacionBodega,
  ValorizacionFamilia,
  ValorizacionResumenRow,
  ValorizacionRow,
} from '@/lib/valorizacion';

// Libro de valorización con la estructura de «Inventario Organizado»:
// 4 hojas de valorización (una fila por referencia de la maestra) + 4 hojas CONTEOS que alimentan sus fórmulas.

export interface MasterCostRow {
  referencia: string;
  material_type: string;
  control: string | null;
  cant_alm_mp: number | null;
  cant_alm_pp: number | null;
  cant_pld: number | null;
  cant_plr: number | null;
  cant_za: number | null;
  cant_prov_d: number | null;
  cant_prov_r: number | null;
  cant_prov_pp: number | null;
  cant_t_mp: number | null;
  cant_total_pp: number | null;
  costo_u_mp: number | null;
  costo_u_pp: number | null;
  mp_costo: number | null;
  mo_costo: number | null;
  servicio: number | null;
  costo_t: number | null;
}

export type CellFormula = { f: string; r: number | string };
export type Cell = number | string | null | CellFormula;
export type ColKind = 'erp' | 'conteo' | 'dif' | 'calc' | 'plain';
export type ColFormat = 'text' | 'qty' | 'cost' | 'money';

export interface SheetColumn {
  header: string;
  kind: ColKind;
  format: ColFormat;
  width: number;
}

export interface SheetModel {
  name: string;
  columns: SheetColumn[];
  rows: Cell[][];
  /** Cuadro de totales a la derecha (solo hojas de valorización). */
  box?: { labelCol: number; rows: { label: string; value: CellFormula }[] };
  totals?: { inicial: number; aMontar: number; negativa: number; positiva: number; referencias: number };
  familia?: ValorizacionFamilia;
  bodega?: ValorizacionBodega;
}

const n = (v: number | null | undefined) => Number(v) || 0;
const round1 = (v: number) => Math.round((Number(v) || 0) * 10) / 10;
const LOCK = '🔒';

/** Misma regla que erp_bodega_ctl en la base, con la regla del inventario (1 = anterior, 2 = vigente). */
export function erpBodegaCtl(m: MasterCostRow, bodega: ValorizacionBodega, regla: number = 2): number {
  return erpPorBodega(m, bodega, regla);
}

export function colLetter(index: number): string {
  let s = '';
  let i = index + 1;
  while (i > 0) {
    const r = (i - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    i = Math.floor((i - 1) / 26);
  }
  return s;
}

const SEGMENTS: { bodega: ValorizacionBodega; familia: ValorizacionFamilia; sheet: string; conteos: string }[] = [
  { bodega: 'almacen', familia: 'MP', sheet: 'MP (ALMACEN)', conteos: 'CONTEOS ALMACEN MP' },
  { bodega: 'almacen', familia: 'PP', sheet: 'PP (ALMACEN)', conteos: 'CONTEOS ALMACEN PP' },
  { bodega: 'planta', familia: 'MP', sheet: 'MP (PLANTA)', conteos: 'CONTEOS PLANTA MP' },
  { bodega: 'planta', familia: 'PP', sheet: 'PP (PLANTA)', conteos: 'CONTEOS PLANTA PP' },
];

interface ConteoRow {
  referencia: string;
  erp: number;
  c: [number, number, number, number];
  resultado: string;
  aMontar: string;
  cant: number;
}

const CONTEOS_COLUMNS: SheetColumn[] = [
  { header: 'REFERENCIA', kind: 'plain', format: 'text', width: 24 },
  { header: 'TIPO', kind: 'plain', format: 'text', width: 8 },
  { header: 'BODEGA', kind: 'plain', format: 'text', width: 11 },
  { header: 'ERP', kind: 'plain', format: 'qty', width: 12 },
  ...[1, 2, 3, 4].map((i): SheetColumn => ({ header: `CONTEO${i}`, kind: 'plain', format: 'qty', width: 12 })),
  ...[1, 2, 3, 4].map((i): SheetColumn => ({ header: `DIF${i}`, kind: 'plain', format: 'qty', width: 12 })),
  { header: 'RESULTADO', kind: 'plain', format: 'text', width: 26 },
  { header: 'A MONTAR', kind: 'plain', format: 'text', width: 12 },
  { header: 'CANT A MONTAR', kind: 'plain', format: 'qty', width: 16 },
];

function buildConteoRows(
  bodega: ValorizacionBodega,
  familia: ValorizacionFamilia,
  bodegaRows: BodegaRow[],
  valRows: ValorizacionRow[]
): ConteoRow[] {
  const val = new Map(
    valRows.filter((r) => r.bodega === bodega && r.familia === familia).map((r) => [r.referencia, r])
  );
  const out = new Map<string, ConteoRow>();
  for (const b of bodegaRows) {
    if (b.tipo !== familia) continue;
    const v = val.get(b.referencia);
    out.set(b.referencia, {
      referencia: b.referencia,
      erp: v ? v.erp_bodega : b.erp,
      c: [b.c1, b.c2, b.c3, b.c4],
      resultado: v?.origen === 'ajuste_cierre' ? 'ajuste_cierre' : b.resultado,
      aMontar: v?.origen === 'ajuste_cierre' ? 'AJUSTE' : b.a_montar,
      // Cantidad oficial del aplicativo (validado + ajustes de cierre) para cuadrar con el Dashboard.
      cant: v ? v.cant_a_montar : n(b.cant_a_montar),
    });
  }
  for (const v of val.values()) {
    if (out.has(v.referencia)) continue;
    out.set(v.referencia, {
      referencia: v.referencia,
      erp: v.erp_bodega,
      c: [0, 0, 0, 0],
      resultado: v.origen === 'ajuste_cierre' ? 'ajuste_cierre' : v.estado,
      aMontar: v.origen === 'ajuste_cierre' ? 'AJUSTE' : '',
      cant: v.cant_a_montar,
    });
  }
  return [...out.values()].sort((a, b) => a.referencia.localeCompare(b.referencia));
}

const aMontarLabel = (a: string) => {
  if (a === 'AJUSTE') return 'AJUSTE CIERRE';
  const m = /^C(\d)$/.exec(a);
  return m ? `CONTEO${m[1]}` : '';
};

type PreCol = SheetColumn & { value: (m: MasterCostRow, row: number, letters: Record<string, string>) => Cell; id?: string };
const erpCol = (header: string, width: number, value: PreCol['value'], id?: string, format: ColFormat = 'qty'): PreCol => ({
  header, kind: 'erp', format, width, value, id,
});

function preColumns(bodega: ValorizacionBodega, familia: ValorizacionFamilia, regla: number): PreCol[] {
  const control = erpCol('Control', 9, (m) => (m.control === null || m.control === undefined ? null : LOCK), undefined, 'text');
  const ref = erpCol('Referencia', 24, (m) => m.referencia, undefined, 'text');
  const cantPlanta = erpCol(
    'CANT',
    13,
    (m, row, L) =>
      familia === 'MP'
        ? { f: `${L.pld}${row}+${L.plr}${row}`, r: n(m.cant_pld) + n(m.cant_plr) }
        : erpBodegaCtl(m, 'planta', regla),
    'base'
  );
  if (familia === 'MP') {
    return [
      ref,
      control,
      erpCol('CostoU', 14, (m) => n(m.costo_u_mp), 'cost', 'cost'),
      erpCol('Cant.Alm', 15, (m) => n(m.cant_alm_mp), bodega === 'almacen' ? 'base' : undefined),
      erpCol('Cant.PLd', 15, (m) => n(m.cant_pld), 'pld'),
      erpCol('Cant.PLr', 12, (m) => n(m.cant_plr), 'plr'),
      ...(bodega === 'planta' ? [cantPlanta] : []),
      erpCol('Cant.ZA', 12, (m) => n(m.cant_za)),
      erpCol('Cant.ProvD', 12, (m) => n(m.cant_prov_d)),
      erpCol('Cant.ProvR', 12, (m) => n(m.cant_prov_r)),
      erpCol('Cant.T', 13, (m) => n(m.cant_t_mp)),
      erpCol('Costo.T', 16, (m) => n(m.costo_t), undefined, 'money'),
    ];
  }
  return [
    ref,
    control,
    erpCol('MP', 12, (m) => n(m.mp_costo), undefined, 'cost'),
    erpCol('MO', 12, (m) => n(m.mo_costo), undefined, 'cost'),
    erpCol('Servicio', 12, (m) => n(m.servicio), undefined, 'cost'),
    erpCol('Costo.U', 14, (m) => n(m.costo_u_pp), 'cost', 'cost'),
    erpCol('Can.Alm', 13, (m) => n(m.cant_alm_pp)),
    ...(bodega === 'almacen' ? [erpCol('Aux. Alm', 13, (m) => erpBodegaCtl(m, 'almacen', regla), 'base')] : []),
    erpCol('Cant.PLd', 13, (m) => n(m.cant_pld), 'pld'),
    erpCol('Cant.PLr', 13, (m) => n(m.cant_plr), 'plr'),
    ...(bodega === 'planta' ? [cantPlanta] : []),
    erpCol('Cant.ZA', 12, (m) => n(m.cant_za)),
    erpCol('Cant.Prov', 12, (m) => n(m.cant_prov_pp)),
    erpCol('Cant.Total', 14, (m) => n(m.cant_total_pp)),
    erpCol('Costo.T', 16, (m) => n(m.costo_t), undefined, 'money'),
  ];
}

export function buildValorizacionSheets(
  masters: MasterCostRow[],
  valRows: ValorizacionRow[],
  bodegaRows: Record<ValorizacionBodega, BodegaRow[]>,
  regla: number = 2
): SheetModel[] {
  const valuation: SheetModel[] = [];
  const conteos: SheetModel[] = [];

  for (const seg of SEGMENTS) {
    const cRows = buildConteoRows(seg.bodega, seg.familia, bodegaRows[seg.bodega], valRows);
    const cMap = new Map(cRows.map((r) => [r.referencia, r]));
    const bodegaLabel = seg.bodega === 'almacen' ? 'Almacén' : 'Planta';
    conteos.push({
      name: seg.conteos,
      columns: CONTEOS_COLUMNS,
      rows: cRows.map((r) => [
        r.referencia, seg.familia, bodegaLabel, r.erp,
        ...r.c,
        ...r.c.map((c) => round1(c - r.erp)),
        r.resultado, r.aMontar, r.cant,
      ]),
    });

    const pre = preColumns(seg.bodega, seg.familia, regla);
    const L: Record<string, string> = {};
    pre.forEach((c, i) => { if (c.id) L[c.id] = colLetter(i); });
    const p = pre.length;
    const cL = [0, 1, 2, 3].map((i) => colLetter(p + i)); // CONTEO1-4
    const cantL = colLetter(p + 10);
    const valorL = colLetter(p + 11);
    const difValL = colLetter(p + 13);
    const sh = `'${seg.conteos}'`;
    const lookup = (row: number, col: string) => `_xlfn.XLOOKUP($A${row},${sh}!$A:$A,${sh}!${col}:${col},0,0)`;

    const columns: SheetColumn[] = [
      ...pre.map(({ header, kind, format, width }) => ({ header, kind, format, width })),
      ...[1, 2, 3, 4].map((i): SheetColumn => ({ header: `CONTEO${i}`, kind: 'conteo', format: 'qty', width: 14 })),
      ...[1, 2, 3, 4].map((i): SheetColumn => ({ header: `DIF${i}`, kind: 'dif', format: 'qty', width: 14 })),
      { header: 'RESULTADO C1', kind: 'calc', format: 'text', width: 18 },
      { header: 'A MONTAR', kind: 'calc', format: 'text', width: 16 },
      { header: 'CANT A MONTAR', kind: 'calc', format: 'qty', width: 18 },
      { header: 'VALOR INV A MONTAR', kind: 'calc', format: 'money', width: 21 },
      { header: 'DIF CANT', kind: 'calc', format: 'qty', width: 14 },
      { header: 'DIF VALOR', kind: 'calc', format: 'money', width: 18 },
    ];

    const familyMasters = masters
      .filter((m) => m.material_type === seg.familia)
      .sort((a, b) => a.referencia.localeCompare(b.referencia));

    const totals = { inicial: 0, aMontar: 0, negativa: 0, positiva: 0, referencias: familyMasters.length };
    const rows = familyMasters.map((m, idx) => {
      const row = idx + 2;
      const c = cMap.get(m.referencia);
      const base = erpBodegaCtl(m, seg.bodega, regla);
      const cost = seg.familia === 'MP' ? n(m.costo_u_mp) : n(m.costo_u_pp);
      const counts = c?.c ?? [0, 0, 0, 0];
      const cant = c?.cant ?? 0;
      const valor = cant * cost;
      const difValor = valor - base * cost;
      totals.inicial += base * cost;
      totals.aMontar += valor;
      if (difValor < 0) totals.negativa += difValor; else totals.positiva += difValor;
      const b = `$${L.base}${row}`;
      const k = `$${L.cost}${row}`;
      return [
        ...pre.map((col) => col.value(m, row, L)),
        ...counts.map((v, i): Cell => ({ f: lookup(row, 'EFGH'[i]), r: v })),
        ...counts.map((v, i): Cell => ({ f: `${cL[i]}${row}-${b}`, r: v - base })),
        { f: lookup(row, 'M'), r: c?.resultado || 0 },
        aMontarLabel(c?.aMontar ?? '') || null,
        { f: lookup(row, 'O'), r: cant },
        { f: `$${cantL}${row}*${k}`, r: valor },
        { f: `${cantL}${row}-${b}`, r: cant - base },
        { f: `${valorL}${row}-(${b}*${k})`, r: difValor },
      ] as Cell[];
    });

    const last = Math.max(rows.length + 1, 2);
    const rng = (l: string) => `${l}2:${l}${last}`;
    valuation.push({
      name: seg.sheet,
      familia: seg.familia,
      bodega: seg.bodega,
      columns,
      rows,
      totals,
      box: {
        labelCol: columns.length + 1,
        rows: [
          { label: seg.bodega === 'almacen' ? 'TOTAL INV INIC ALM' : 'TOTAL INV INIC PLANTA', value: { f: `SUMPRODUCT(${rng(L.cost)},${rng(L.base)})`, r: totals.inicial } },
          { label: 'TOTAL INV A MONT', value: { f: `SUMPRODUCT(${rng(L.cost)},${rng(cantL)})`, r: totals.aMontar } },
          { label: 'COSTO DIF NEGATIVA', value: { f: `SUMIF(${rng(difValL)},"<0")`, r: totals.negativa } },
          { label: 'COSTO DIF POSITIVA', value: { f: `SUMIF(${rng(difValL)},">0")`, r: totals.positiva } },
        ],
      },
    });
  }
  return [...valuation, ...conteos];
}

/** Diferencia máxima ($) entre los totales de las hojas y el resumen oficial del Dashboard. */
export function maxTotalsGap(sheets: SheetModel[], resumen: ValorizacionResumenRow[]): number {
  let gap = 0;
  for (const s of sheets) {
    if (!s.totals) continue;
    const r = resumen.find((x) => x.bodega === s.bodega && x.familia === s.familia);
    gap = Math.max(
      gap,
      Math.abs(s.totals.inicial - (r?.total_inv_inicial ?? 0)),
      Math.abs(s.totals.aMontar - (r?.total_inv_a_montar ?? 0)),
      Math.abs(s.totals.negativa - (r?.costo_dif_negativa ?? 0)),
      Math.abs(s.totals.positiva - (r?.costo_dif_positiva ?? 0))
    );
  }
  return gap;
}

const MASTER_SELECT =
  'referencia, material_type, control, cant_alm_mp, cant_alm_pp, cant_pld, cant_plr, cant_za, cant_prov_d, cant_prov_r, cant_prov_pp, cant_t_mp, cant_total_pp, costo_u_mp, costo_u_pp, mp_costo, mo_costo, servicio, costo_t';

async function fetchMasters(inventoryId: string): Promise<MasterCostRow[]> {
  const all: MasterCostRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('inventory_master')
      .select(MASTER_SELECT)
      .eq('inventory_id', inventoryId)
      .in('material_type', ['MP', 'PP'])
      .order('referencia')
      .order('material_type')
      .range(from, from + 999);
    if (error) throw error;
    all.push(...((data ?? []) as MasterCostRow[]));
    if ((data?.length ?? 0) < 1000) return all;
  }
}

const FILL: Record<ColKind, { bg?: string; fg?: string; bold: boolean }> = {
  erp: { bg: 'FFFFC7CE', fg: 'FF9C0006', bold: false },
  dif: { bg: 'FFFFC7CE', fg: 'FF9C0006', bold: false },
  conteo: { bg: 'FFC6EFCE', fg: 'FF006100', bold: true },
  calc: { bg: 'FFDDEBF7', fg: 'FF1F3864', bold: true },
  plain: { bg: 'FFD9D9D9', fg: 'FF000000', bold: true },
};
const NUMFMT: Record<ColFormat, string | undefined> = {
  text: undefined,
  qty: '#,##0.0',
  cost: '#,##0.00',
  money: '"$" #,##0;[Red]-"$" #,##0',
};

export async function buildValorizacionWorkbook(
  inventoryId: string,
  valRows: ValorizacionRow[],
  resumen: ValorizacionResumenRow[]
): Promise<{ blob: Blob; gap: number }> {
  const [masters, regla, almacen, planta, { default: ExcelJS }] = await Promise.all([
    fetchMasters(inventoryId),
    // La regla de ERP por bodega es la del inventario: un inventario cerrado conserva la suya.
    supabase.from('inventories').select('regla_erp').eq('id', inventoryId).maybeSingle()
      .then(({ data, error }) => { if (error) throw error; return Number(data?.regla_erp ?? 2); }),
    fetchBodegaRows(inventoryId, 'almacen'),
    fetchBodegaRows(inventoryId, 'planta'),
    import('exceljs'),
  ]);
  const sheets = buildValorizacionSheets(masters, valRows, { almacen, planta }, regla);
  const buffer = await writeSheets(ExcelJS, sheets);
  return {
    blob: new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    gap: maxTotalsGap(sheets, resumen),
  };
}

export async function writeSheets(ExcelJS: typeof import('exceljs'), sheets: SheetModel[]): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.calcProperties.fullCalcOnLoad = true;
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = s.columns.map((c) => ({ width: c.width, style: NUMFMT[c.format] ? { numFmt: NUMFMT[c.format] } : {} }));
    const header = ws.addRow(s.columns.map((c) => c.header));
    s.columns.forEach((c, i) => {
      const cell = header.getCell(i + 1);
      const st = FILL[c.kind];
      cell.font = { bold: st.bold, color: { argb: st.fg } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st.bg } };
      cell.numFmt = 'General';
    });
    for (const r of s.rows) {
      ws.addRow(
        r.map((v) => (v !== null && typeof v === 'object' ? { formula: v.f, result: v.r } : v))
      );
    }
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(s.rows.length + 1, 1), column: s.columns.length } };
    if (s.box) {
      const labelCol = s.box.labelCol + 1;
      ws.getColumn(labelCol).width = 24;
      ws.getColumn(labelCol + 1).width = 22;
      s.box.rows.forEach((b, i) => {
        const label = ws.getCell(i + 1, labelCol);
        label.value = b.label;
        label.font = { bold: true, color: { argb: 'FF006100' } };
        label.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC6EFCE' } };
        const value = ws.getCell(i + 1, labelCol + 1);
        value.value = { formula: b.value.f, result: b.value.r };
        value.font = { bold: true };
        value.numFmt = NUMFMT.money;
      });
    }
  }
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function valorizacionFileName(inventoryName: string) {
  const safe = (inventoryName || 'Inventario').replace(/[^a-zA-Z0-9_-]+/g, '_');
  return `Inventario_Organizado_${safe}_${new Date().toISOString().slice(0, 10)}.xlsx`;
}
