// "Planilla para proveedor": modelo puro de las hojas Conteo Proveedor y Control TERCOL.
// El importador de conteos (`provParser.ts`) vuelve a leer este mismo diseño.

export interface PlanillaFila {
  referencia: string;
  tipo: string;
  descripcion: string | null;
  um: string | null;
  erpDisponible: number;
  erpReservada: number;
}

export type CeldaPlanilla = string | number | null | { f: string };

export interface PlanillaModelo {
  conteo: CeldaPlanilla[][];
  control: CeldaPlanilla[][];
  /** Fila (1-based) del encabezado de la tabla en ambas hojas. */
  filaEncabezado: number;
}

export const HOJA_CONTEO = 'Conteo Proveedor';
export const HOJA_CONTROL = 'Control TERCOL';
export const TITULO_PLANILLA = 'REGISTRO DE INVENTARIO A PROVEEDORES';
const FILA_ENCABEZADO = 7;

const ordenAZ = (a: string, b: string) => a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });

const fechaTexto = (iso: string | null) => {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};

const cabecera = (titulo: string, proveedor: string, fechaCorte: string | null): CeldaPlanilla[][] => [
  [titulo],
  [],
  [null, 'PROVEEDOR:', proveedor, null, null, null, null, 'FECHA DE CORTE:', fechaTexto(fechaCorte)],
  [null, 'FECHA INVENTARIO:', null, null, 'HORA INICIO:', null, null, 'HORA FIN:', null],
  [null, 'TIPO DE INVENTARIO:', null, null, 'DELEGADO TERCOL:', null, null, 'DELEGADO PROVEEDOR:', null],
  [],
];

/** Solo salen las referencias con saldo ERP, ordenadas A→Z. */
export function buildPlanilla(proveedor: string, fechaCorte: string | null, filas: PlanillaFila[]): PlanillaModelo {
  const datos = filas
    .filter((f) => f.erpDisponible + f.erpReservada !== 0)
    .sort((a, b) => ordenAZ(a.referencia, b.referencia));

  const conteo: CeldaPlanilla[][] = [
    ...cabecera(TITULO_PLANILLA, proveedor, fechaCorte),
    ['No.', 'REFERENCIA', 'TIPO', 'DESCRIPCIÓN', 'U.M.', 'CONTEO 1 PROVEEDOR', 'CONTEO 2 TERCOL', 'CONTEO 3 TERCOL', 'OBSERVACIONES'],
    ...datos.map((f, i): CeldaPlanilla[] => [i + 1, f.referencia, f.tipo, f.descripcion ?? '', f.um ?? '', null, null, null, null]),
  ];

  const control: CeldaPlanilla[][] = [
    ...cabecera(`${TITULO_PLANILLA} — CONTROL TERCOL`, proveedor, fechaCorte),
    ['No.', 'REFERENCIA', 'TIPO', 'DESCRIPCIÓN', 'U.M.', 'CONTEO 1 PROVEEDOR', 'CONTEO 2 TERCOL', 'CONTEO 3 TERCOL', 'DEFINITIVO', null,
      'SISTEMA DISPONIBLE', 'SISTEMA RESERVADA', 'SISTEMA TOTAL', 'DIFERENCIA'],
    ...datos.map((f, i): CeldaPlanilla[] => {
      const n = FILA_ENCABEZADO + 1 + i;
      const ref = (col: string) => ({ f: `IF('${HOJA_CONTEO}'!${col}${n}="","",'${HOJA_CONTEO}'!${col}${n})` });
      return [
        i + 1, f.referencia, f.tipo, f.descripcion ?? '', f.um ?? '',
        ref('F'), ref('G'), ref('H'),
        { f: `IF(H${n}<>"",H${n},IF(G${n}<>"",G${n},IF(F${n}<>"",F${n},"")))` },
        null,
        f.erpDisponible, f.erpReservada, { f: `K${n}+L${n}` },
        { f: `IF(I${n}="","",I${n}-M${n})` },
      ];
    }),
  ];

  return { conteo, control, filaEncabezado: FILA_ENCABEZADO };
}

export function nombrePlanilla(proveedor: string, fecha: Date) {
  const limpio = proveedor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
  return `Planilla_Proveedor_${limpio || 'proveedor'}_${fecha.toISOString().slice(0, 10)}.xlsx`;
}

/** Escribe el libro con estilos (exceljs se carga solo al descargar). */
export async function escribirPlanilla(modelo: PlanillaModelo): Promise<Blob> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.calcProperties.fullCalcOnLoad = true;
  const borde = { style: 'thin' as const, color: { argb: 'FF9CA3AF' } };

  const hoja = (nombre: string, filas: CeldaPlanilla[][], anchos: number[]) => {
    const ws = wb.addWorksheet(nombre, { pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    ws.columns = anchos.map((width) => ({ width }));
    filas.forEach((f) => {
      ws.addRow(f.map((c) => (c && typeof c === 'object' ? { formula: c.f } : c)));
    });
    ws.getCell('A1').font = { bold: true, size: 14 };
    [3, 4, 5].forEach((r) => ['B', 'E', 'H'].forEach((c) => { ws.getCell(`${c}${r}`).font = { bold: true }; }));
    const enc = ws.getRow(modelo.filaEncabezado);
    enc.height = 30;
    enc.eachCell((cell) => {
      if (cell.value === null || cell.value === '') return;
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A5F' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    });
    for (let r = modelo.filaEncabezado; r <= filas.length; r++) {
      const row = ws.getRow(r);
      for (let c = 1; c <= anchos.length; c++) {
        if (nombre === HOJA_CONTROL && c === 10) continue;
        row.getCell(c).border = { top: borde, bottom: borde, left: borde, right: borde };
      }
    }
    ws.views = [{ state: 'frozen', ySplit: modelo.filaEncabezado }];
  };

  hoja(HOJA_CONTEO, modelo.conteo, [6, 24, 8, 42, 8, 16, 16, 16, 34]);
  hoja(HOJA_CONTROL, modelo.control, [6, 24, 8, 42, 8, 14, 14, 14, 14, 3, 14, 14, 14, 14]);
  const buffer = await wb.xlsx.writeBuffer();
  return new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
