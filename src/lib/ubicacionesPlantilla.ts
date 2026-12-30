// Plantilla de ubicaciones en el formato de TERCOL (5 hojas). El lector es `ubicacionesTercol.ts`.
import { METODOS_CONTEO } from '@/lib/metodoConteo';

export const ENCABEZADOS_PLANTILLA = {
  Almacen: ['Referencia', 'Tipo', 'costo MP', 'total MO', 'costoservicio', 'Costo Unitario', 'Sub categoria', 'Metodo de conteo', 'Lio de conteo', 'Bodega', 'Ubicación', 'Nota'],
  Produccion: ['Referencia', 'Tipo', 'costo_mp', 'total_mo', 'costoservicio', 'Costo Unitario', 'Metodo de conteo', 'Lio de conteo', 'Bodega', 'Ubicación', 'Nota'],
  'Producto terminado': ['Referencia', null, 'Descripcion', 'Unidad de empaque', 'Piso', 'Ubicación'],
} as const;

export const INSTRUCCIONES_PLANTILLA = [
  'Plantilla de ubicaciones — Inventario TERCOL',
  'Se importa en Ubicaciones > Importar. Se puede cargar por partes y varias veces: lo ya cargado no se repite.',
  '',
  'Qué llenar (hojas Almacen y Produccion)',
  'Metodo de conteo: UNA A UNA, POR LIOS, TARADO o MEDIDO (lista desplegable).',
  'Lio de conteo: unidades por lío (50, 25, 20). Obligatorio si el método es POR LIOS; vacío en los demás.',
  'Bodega: bodega física (Bodega 1, Bodega 3, Almacén…). Lista en la hoja Catalogo_Bodegas.',
  'Ubicación: punto dentro de la bodega (S, T, AB…). Debe pertenecer a esa bodega según Catalogo_Bodegas.',
  'Una referencia en dos bodegas físicas = dos filas. En la misma bodega física, una sola fila.',
  '',
  'Qué hoja usar',
  'Almacen: MP (incluye INSUMO) y PP con Control que están en almacén. Se audita en Almacén.',
  'Produccion: PP sin Control, y MP o PP con Control que están físicamente en planta. Se audita en Planta.',
  'Producto terminado: Piso y Ubicación por referencia; Unidad de empaque se usa como U.E.',
  '',
  'Reglas de la carga',
  'Filas sin Bodega o sin Ubicación no se cargan: quedan en el reporte como "pendientes de ubicar".',
  'Las columnas de costos y Nota se ignoran (los costos se cargan en Actualizar costos).',
  'Una PP sin Control en la hoja Almacen se rechaza: se audita en Planta. La PP con Control puede ir en las dos hojas.',
];

export interface CatalogoFila { bodega_fisica: string; punto: string }

/** Filas de la hoja Catalogo_Bodegas: una por punto; la bodega sin puntos sale con el punto vacío. */
export const filasCatalogo = (catalogo: CatalogoFila[]): Array<[string, string]> => {
  const orden = (a: string, b: string) => a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });
  const porBodega = new Map<string, string[]>();
  for (const c of catalogo) {
    const lista = porBodega.get(c.bodega_fisica) ?? [];
    if (c.punto && !lista.includes(c.punto)) lista.push(c.punto);
    porBodega.set(c.bodega_fisica, lista);
  }
  const out: Array<[string, string]> = [];
  for (const b of [...porBodega.keys()].sort(orden)) {
    const puntos = porBodega.get(b)!.sort(orden);
    if (puntos.length === 0) out.push([b, '']);
    else puntos.forEach(p => out.push([b, p]));
  }
  return out;
};

const MAX_FILAS = 3000;

export async function descargarPlantillaTercol(catalogo: CatalogoFila[]): Promise<void> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();

  const ins = wb.addWorksheet('Instrucciones');
  ins.getColumn(1).width = 120;
  INSTRUCCIONES_PLANTILLA.forEach(t => ins.addRow([t]));
  ins.getRow(1).font = { bold: true, size: 14 };
  [4, 11, 16].forEach(n => { ins.getRow(n).font = { bold: true }; });

  const cat = filasCatalogo(catalogo);
  const bodegas = [...new Set(cat.map(c => c[0]))];
  const puntos = [...new Set(cat.map(c => c[1]).filter(Boolean))];

  const encabezado = (ws: import('exceljs').Worksheet, cols: readonly (string | null)[], editables: string[]) => {
    ws.addRow([...cols]);
    const row = ws.getRow(1);
    row.font = { bold: true };
    cols.forEach((c, i) => {
      ws.getColumn(i + 1).width = c === 'Referencia' ? 24 : c === 'Descripcion' ? 40 : 18;
      if (c && editables.includes(c)) {
        row.getCell(i + 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } };
      }
    });
    ws.views = [{ state: 'frozen', ySplit: 1, xSplit: 1 }];
  };
  const lista = (ws: import('exceljs').Worksheet, col: number, formula: string) => {
    for (let r = 2; r <= MAX_FILAS; r++) {
      ws.getCell(r, col).dataValidation = { type: 'list', allowBlank: true, formulae: [formula], showErrorMessage: true, errorTitle: 'Valor no válido', error: 'Elige un valor de la lista.' };
    }
  };

  (['Almacen', 'Produccion'] as const).forEach(nombre => {
    const cols = ENCABEZADOS_PLANTILLA[nombre];
    const ws = wb.addWorksheet(nombre);
    encabezado(ws, cols, ['Metodo de conteo', 'Lio de conteo', 'Bodega', 'Ubicación', 'Sub categoria']);
    lista(ws, cols.indexOf('Metodo de conteo' as never) + 1, `"${METODOS_CONTEO.join(',')}"`);
    if (bodegas.length) lista(ws, cols.indexOf('Bodega' as never) + 1, `Catalogo_Bodegas!$D$2:$D$${bodegas.length + 1}`);
    if (puntos.length) lista(ws, cols.indexOf('Ubicación' as never) + 1, `Catalogo_Bodegas!$E$2:$E$${puntos.length + 1}`);
  });

  const pt = wb.addWorksheet('Producto terminado');
  encabezado(pt, ENCABEZADOS_PLANTILLA['Producto terminado'], ['Piso', 'Ubicación']);

  const c = wb.addWorksheet('Catalogo_Bodegas');
  c.addRow(['Bodega', 'Ubicación', null, 'Lista de bodegas', 'Lista de ubicaciones']);
  c.getRow(1).font = { bold: true };
  [1, 2, 4, 5].forEach(i => { c.getColumn(i).width = 22; });
  const n = Math.max(cat.length, bodegas.length, puntos.length);
  for (let i = 0; i < n; i++) c.addRow([cat[i]?.[0] ?? null, cat[i]?.[1] ?? null, null, bodegas[i] ?? null, puntos[i] ?? null]);

  const buffer = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Plantilla_Ubicaciones_TERCOL.xlsx';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
