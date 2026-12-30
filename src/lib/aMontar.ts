import * as XLSX from 'xlsx';

export type AMontarAmbito = 'mp_pp' | 'pt';

export interface AMontarMpPpRow {
  referencia: string;
  familia: string;
  cant_almacen: number;
  cant_planta: number;
  forzado: boolean;
}

export interface AMontarPtRow {
  referencia: string;
  cantidad: number;
  forzado: boolean;
}

export interface AMontarPendiente {
  referencia: string;
  familia: string;
  bodega: string;
  estado: string;
  ronda: number | null;
  ubicaciones_sin_conteo: number;
  /** Solo en filas de la Zona Proveedores. */
  proveedor?: string | null;
}

export interface AMontarControl {
  filas_maestra: number;
  filas_mp: number;
  filas_pp: number;
  total_unidades: number;
  total_almacen: number;
  total_planta: number;
  cerrados_forzados: number;
  bloqueantes: number;
  filas_proveedores: number;
  /** Unidades de la hoja PROVEEDORES según el servidor. */
  total_proveedores?: number;
  /** 'zona' = Zona Proveedores del inventario; 'listado' = respaldo importado. */
  fuente_proveedores?: FuenteProveedores | null;
}

export type FuenteProveedores = 'zona' | 'listado';

export interface ProveedorRow {
  referencia: string;
  cantidad: number;
  proveedor: string;
  soporte?: string | null;
}

export type Celda = string | number;

export interface HojaAMontar {
  nombre: string;
  filas: Celda[][];
  anchos: number[];
}

const ESTADOS_BLOQUEANTES = new Set(['pendiente', 'conflicto', 'critico']);

/** Pendiente, Conflicto y Crítico bloquean; Auditado, Cerrado forzado y N/A no. */
export function estadoBloquea(estado: string | null | undefined): boolean {
  return ESTADOS_BLOQUEANTES.has(String(estado ?? '').trim().toLowerCase());
}

export const ESTADO_LABEL: Record<string, string> = {
  pendiente: 'Pendiente',
  conflicto: 'Conflicto',
  critico: 'Crítico',
};

export const BODEGA_LABEL: Record<string, string> = {
  almacen: 'Almacén',
  planta: 'Planta',
  pt: 'PT',
  proveedores: 'Proveedores',
};

const TOLERANCIA = 0.0001;
const ANCHOS = [22, 21, 20];

const ordenAZ = (a: string, b: string) => a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' }) || (a < b ? -1 : a > b ? 1 : 0);

const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

export function buildHojasMpPp(rows: AMontarMpPpRow[], proveedores: ProveedorRow[]): HojaAMontar[] {
  const hoja = (familia: 'MP' | 'PP'): HojaAMontar => ({
    nombre: familia,
    anchos: ANCHOS,
    filas: [
      ['REFERENCIA', 'CANTIDAD ALMACEN', 'CANTIDAD PLANTA'],
      ...rows
        .filter((r) => r.familia === familia)
        .sort((a, b) => ordenAZ(a.referencia, b.referencia))
        .map((r): Celda[] => [r.referencia, num(r.cant_almacen), num(r.cant_planta)]),
    ],
  });
  return [
    hoja('MP'),
    hoja('PP'),
    {
      nombre: 'PROVEEDORES',
      anchos: ANCHOS,
      filas: [
        ['REFERENCIA', 'CANTIDAD', 'PROVEEDOR'],
        ...proveedores.map((p): Celda[] => [p.referencia, num(p.cantidad), p.proveedor]),
      ],
    },
  ];
}

export function buildHojaPt(rows: AMontarPtRow[]): HojaAMontar[] {
  return [
    {
      nombre: 'PT',
      anchos: ANCHOS.slice(0, 2),
      filas: [
        ['REFERENCIA', 'CANTIDAD'],
        ...[...rows].sort((a, b) => ordenAZ(a.referencia, b.referencia)).map((r): Celda[] => [r.referencia, num(r.cantidad)]),
      ],
    },
  ];
}

function repetidas(refs: string[]): number {
  return refs.length - new Set(refs).size;
}

const fmt = (n: number) => n.toLocaleString('es-CO', { maximumFractionDigits: 4 });

/** Devuelve los motivos por los que NO se puede descargar; vacío = cuadra. */
export function verificarCuadreMpPp(rows: AMontarMpPpRow[], control: AMontarControl, proveedores?: ProveedorRow[]): string[] {
  const errores: string[] = [];
  if (control.bloqueantes > 0) errores.push(`Hay ${control.bloqueantes} referencias sin cerrar.`);
  if (rows.length !== control.filas_maestra) {
    errores.push(`Filas del archivo: ${rows.length}. Referencias en la maestra: ${control.filas_maestra}.`);
  }
  const mp = rows.filter((r) => r.familia === 'MP').length;
  const pp = rows.filter((r) => r.familia === 'PP').length;
  if (mp !== control.filas_mp) errores.push(`Hoja MP: ${mp} filas. Maestra MP: ${control.filas_mp}.`);
  if (pp !== control.filas_pp) errores.push(`Hoja PP: ${pp} filas. Maestra PP: ${control.filas_pp}.`);
  const rep = repetidas(rows.map((r) => r.referencia));
  if (rep > 0) errores.push(`Hay ${rep} referencias repetidas en el archivo.`);
  const suma = rows.reduce((s, r) => s + num(r.cant_almacen) + num(r.cant_planta), 0);
  if (Math.abs(suma - control.total_unidades) > TOLERANCIA) {
    errores.push(`Suma del archivo: ${fmt(suma)} unidades. Total a montar de Valorización: ${fmt(control.total_unidades)}.`);
  }
  if (proveedores) {
    if (proveedores.length !== control.filas_proveedores) {
      errores.push(`Hoja PROVEEDORES: ${proveedores.length} filas. Validadas en proveedores: ${control.filas_proveedores}.`);
    }
    const sumaProv = proveedores.reduce((s, p) => s + num(p.cantidad), 0);
    if (control.total_proveedores !== undefined && Math.abs(sumaProv - control.total_proveedores) > TOLERANCIA) {
      errores.push(`Hoja PROVEEDORES: ${fmt(sumaProv)} unidades. Validado en proveedores: ${fmt(control.total_proveedores)}.`);
    }
    if (control.fuente_proveedores === 'zona') {
      const rep = repetidas(proveedores.map((p) => `${p.referencia}|${p.proveedor}`));
      if (rep > 0) errores.push(`Hay ${rep} filas repetidas de proveedor y referencia.`);
    }
  }
  return errores;
}

export function verificarCuadrePt(rows: AMontarPtRow[], control: AMontarControl): string[] {
  const errores: string[] = [];
  if (control.bloqueantes > 0) errores.push(`Hay ${control.bloqueantes} referencias sin cerrar.`);
  if (rows.length !== control.filas_maestra) {
    errores.push(`Filas del archivo: ${rows.length}. Referencias en la maestra PT: ${control.filas_maestra}.`);
  }
  const rep = repetidas(rows.map((r) => r.referencia));
  if (rep > 0) errores.push(`Hay ${rep} referencias repetidas en el archivo.`);
  const suma = rows.reduce((s, r) => s + num(r.cantidad), 0);
  if (Math.abs(suma - control.total_unidades) > TOLERANCIA) {
    errores.push(`Suma del archivo: ${fmt(suma)} unidades. Total validado en PT: ${fmt(control.total_unidades)}.`);
  }
  return errores;
}

export function nombreArchivoAMontar(inventario: string, fecha: Date, ambito: AMontarAmbito): string {
  const limpio = String(inventario || 'inventario')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const pad = (n: number) => String(n).padStart(2, '0');
  const f = `${fecha.getFullYear()}-${pad(fecha.getMonth() + 1)}-${pad(fecha.getDate())}`;
  return `A_Montar_${ambito === 'pt' ? 'PT_' : ''}${limpio}_${f}.xlsx`;
}

export function rutaAuditoria(p: Pick<AMontarPendiente, 'referencia' | 'familia' | 'bodega'> & { estado?: string }): string {
  if (p.bodega === 'proveedores') {
    const q = new URLSearchParams({ q: p.referencia });
    if (p.estado) q.set('estado', p.estado);
    return `/superadmin/auditoria/proveedores?${q.toString()}`;
  }
  const destino = p.bodega === 'almacen' ? 'almacen' : p.bodega === 'planta' ? 'planta' : 'pt';
  const params = new URLSearchParams({ search: p.referencia });
  if (destino !== 'pt') params.set('familia', p.familia);
  return `/superadmin/auditoria/${destino}?${params.toString()}`;
}

export function buildWorkbook(hojas: HojaAMontar[]): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  for (const h of hojas) {
    const ws = XLSX.utils.aoa_to_sheet(h.filas);
    ws['!cols'] = h.anchos.map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(wb, ws, h.nombre);
  }
  return wb;
}

export function descargarHojas(hojas: HojaAMontar[], archivo: string) {
  XLSX.writeFile(buildWorkbook(hojas), archivo);
}

export function hojaPendientes(pendientes: AMontarPendiente[]): HojaAMontar {
  return {
    nombre: 'Sin cerrar',
    anchos: [24, 10, 12, 14, 8, 30, 30],
    filas: [
      ['REFERENCIA', 'FAMILIA', 'BODEGA', 'ESTADO', 'RONDA', 'UBICACIONES SIN CONTEO EN LA RONDA', 'PROVEEDOR'],
      ...pendientes.map((p): Celda[] => [
        p.referencia,
        p.familia,
        BODEGA_LABEL[p.bodega] ?? p.bodega,
        ESTADO_LABEL[p.estado] ?? p.estado,
        num(p.ronda),
        num(p.ubicaciones_sin_conteo),
        p.proveedor ?? '',
      ]),
    ],
  };
}

/* ---------- Importación de proveedores ---------- */

export interface ProveedorParsedRow {
  excelRow: number;
  rawRef: string;
  refNorm: string;
  cantidad: number | null;
  proveedor: string;
  soporte: string;
}

export interface ProveedorProblema {
  excelRow: number;
  referencia: string;
  motivo: string;
}

export interface ProveedoresPreview {
  totalRows: number;
  validas: ProveedorRow[];
  noEncontradas: ProveedorProblema[];
  invalidas: ProveedorProblema[];
  repetidas: ProveedorProblema[];
}

export const normalizarRef = (v: unknown) => String(v ?? '').trim().toUpperCase();

const normHeader = (v: unknown) =>
  String(v ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');

function parseCantidad(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const s = String(raw).trim().replace(/\s+/g, '');
  if (!/^-?\d+([.,]\d+)?$/.test(s)) return null;
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export function parseProveedoresExcel(buffer: ArrayBuffer): ProveedorParsedRow[] {
  const wb = XLSX.read(buffer, { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws) throw new Error('El archivo no tiene hojas');
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', raw: true });
  if (aoa.length === 0) throw new Error('El archivo está vacío');
  const headers = (aoa[0] as unknown[]).map(normHeader);
  const iRef = headers.indexOf('referencia');
  const iCant = headers.indexOf('cantidad');
  const iProv = headers.indexOf('proveedor');
  const iSop = headers.indexOf('soporte');
  if (iRef < 0 || iCant < 0 || iProv < 0) {
    throw new Error('El archivo debe tener las columnas REFERENCIA, CANTIDAD y PROVEEDOR');
  }
  const out: ProveedorParsedRow[] = [];
  for (let i = 1; i < aoa.length; i++) {
    const r = aoa[i] as unknown[];
    const rawRef = String(r[iRef] ?? '').trim();
    const proveedor = String(r[iProv] ?? '').trim();
    const rawCant = r[iCant];
    if (!rawRef && !proveedor && (rawCant === '' || rawCant === null || rawCant === undefined)) continue;
    out.push({
      excelRow: i + 1,
      rawRef,
      refNorm: normalizarRef(rawRef),
      cantidad: parseCantidad(rawCant),
      proveedor,
      soporte: iSop >= 0 ? String(r[iSop] ?? '').trim() : '',
    });
  }
  return out;
}

/** masterRefs: referencia normalizada -> referencia tal como está en la maestra. */
export function buildProveedoresPreview(rows: ProveedorParsedRow[], masterRefs: Map<string, string>): ProveedoresPreview {
  const preview: ProveedoresPreview = { totalRows: rows.length, validas: [], noEncontradas: [], invalidas: [], repetidas: [] };
  const vistos = new Map<string, number>();
  for (const r of rows) {
    if (!r.refNorm) { preview.invalidas.push({ excelRow: r.excelRow, referencia: r.rawRef, motivo: 'Sin referencia' }); continue; }
    if (!r.proveedor) { preview.invalidas.push({ excelRow: r.excelRow, referencia: r.rawRef, motivo: 'Sin proveedor' }); continue; }
    if (r.cantidad === null) { preview.invalidas.push({ excelRow: r.excelRow, referencia: r.rawRef, motivo: 'Cantidad inválida' }); continue; }
    if (r.cantidad < 0) { preview.invalidas.push({ excelRow: r.excelRow, referencia: r.rawRef, motivo: 'Cantidad negativa' }); continue; }
    const real = masterRefs.get(r.refNorm);
    if (!real) { preview.noEncontradas.push({ excelRow: r.excelRow, referencia: r.rawRef, motivo: 'No existe en la maestra' }); continue; }
    const clave = `${r.refNorm}|${r.proveedor.toLowerCase()}`;
    const previa = vistos.get(clave);
    if (previa !== undefined) {
      preview.repetidas.push({ excelRow: r.excelRow, referencia: r.rawRef, motivo: `Repite la fila ${previa} (misma referencia y proveedor)` });
      continue;
    }
    vistos.set(clave, r.excelRow);
    preview.validas.push({ referencia: real, cantidad: r.cantidad, proveedor: r.proveedor, soporte: r.soporte || null });
  }
  return preview;
}

export function previewTieneErrores(p: ProveedoresPreview): boolean {
  return p.noEncontradas.length + p.invalidas.length + p.repetidas.length > 0;
}
