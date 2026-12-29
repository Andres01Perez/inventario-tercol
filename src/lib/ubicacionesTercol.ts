import * as XLSX from 'xlsx';
import { normalizarMetodo, parseLio } from '@/lib/metodoConteo';

export type HojaTercol = 'almacen' | 'planta' | 'pt';
export const HOJA_LABEL: Record<HojaTercol, string> = { almacen: 'Almacen', planta: 'Produccion', pt: 'Producto terminado' };

export interface FilaTercol {
  hoja: HojaTercol;
  fila: number;
  referencia: string;
  tipo?: string | null;
  bodega?: string | null;
  punto?: string | null;
  metodo?: string | null;
  lio?: number | null;
  subcategoria?: string | null;
  piso?: string | null;
  ubic?: string | null;
  ue?: number | null;
  error?: string;
  avisos: string[];
}

export interface LecturaTercol {
  formato: 'tercol' | 'antiguo';
  filas: FilaTercol[];
  hojas: Array<{ nombre: string; hoja: HojaTercol; filas: number }>;
  ignoradas: string[];
  errores: string[];
}

export type EstadoFila = 'crear' | 'actualizar' | 'sin_cambios' | 'pendiente' | 'repetida' | 'error' | 'no_procesada';
export const ESTADO_LABEL: Record<EstadoFila, string> = {
  crear: 'A crear',
  actualizar: 'A actualizar',
  sin_cambios: 'Sin cambios',
  pendiente: 'Pendiente de ubicar',
  repetida: 'Repetida en el archivo',
  error: 'Error',
  no_procesada: 'No procesada por tu rol',
};

export interface ResultadoFila {
  hoja: HojaTercol;
  fila: number;
  referencia: string | null;
  estado: EstadoFila;
  motivo: string | null;
  advertencias: string[];
  bodega: string | null;
  punto: string | null;
  metodo: string | null;
  lio: number | null;
  fuera_catalogo: 'bodega' | 'punto' | null;
}

const plano = (s: unknown) =>
  String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s_.-]+/g, ' ').trim().toLowerCase();

/** La hoja define la bodega de auditoría. */
export const reconocerHoja = (nombre: string): HojaTercol | null => {
  const n = plano(nombre);
  if (n === 'almacen') return 'almacen';
  if (n === 'produccion' || n === 'planta') return 'planta';
  if (n === 'producto terminado' || n === 'pt') return 'pt';
  return null;
};

const texto = (v: unknown): string | null => {
  const t = String(v ?? '').replace(/\s+/g, ' ').trim();
  return t === '' ? null : t;
};

const buscar = (encabezado: string[], nombres: string[]) => encabezado.findIndex(h => nombres.includes(h));

/** Lee el libro completo. No consulta el servidor: solo interpreta hojas, columnas, método y lío. */
export const leerLibroTercol = (wb: XLSX.WorkBook): LecturaTercol => {
  const out: LecturaTercol = { formato: 'tercol', filas: [], hojas: [], ignoradas: [], errores: [] };
  const reconocidas = wb.SheetNames.map(n => ({ nombre: n, hoja: reconocerHoja(n) }));
  if (!reconocidas.some(h => h.hoja)) {
    out.formato = 'antiguo';
    return out;
  }
  const usadas = new Set<HojaTercol>();

  for (const { nombre, hoja } of reconocidas) {
    if (!hoja) { out.ignoradas.push(nombre); continue; }
    if (usadas.has(hoja)) { out.errores.push(`La hoja "${nombre}" está repetida (${HOJA_LABEL[hoja]}).`); continue; }
    usadas.add(hoja);
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[nombre], { header: 1, defval: null, blankrows: true });
    const enc = (rows[0] ?? []).map(plano);
    const cRef = buscar(enc, ['referencia', 'codigo']);
    if (cRef < 0) { out.errores.push(`La hoja "${nombre}" no tiene la columna Referencia.`); continue; }

    const c = hoja === 'pt'
      ? { piso: buscar(enc, ['piso']), ubic: buscar(enc, ['ubicacion', 'ubic']), ue: buscar(enc, ['unidad de empaque', 'ue', 'u e']) }
      : {
          tipo: buscar(enc, ['tipo']),
          sub: buscar(enc, ['sub categoria', 'subcategoria']),
          metodo: buscar(enc, ['metodo de conteo', 'metodo conteo']),
          lio: buscar(enc, ['lio de conteo', 'lio conteo', 'lio']),
          bodega: buscar(enc, ['bodega']),
          punto: buscar(enc, ['ubicacion']),
        };
    const faltan = hoja === 'pt'
      ? [c.piso! < 0 && 'Piso', c.ubic! < 0 && 'Ubicación']
      : [c.bodega! < 0 && 'Bodega', c.punto! < 0 && 'Ubicación', c.metodo! < 0 && 'Metodo de conteo', c.lio! < 0 && 'Lio de conteo'];
    const sin = faltan.filter(Boolean) as string[];
    if (sin.length) { out.errores.push(`La hoja "${nombre}" no tiene ${sin.length === 1 ? 'la columna' : 'las columnas'} ${sin.join(', ')}.`); continue; }

    let n = 0;
    const val = (row: unknown[], i: number | undefined) => (i === undefined || i < 0 ? null : row[i]);
    rows.slice(1).forEach((row, i) => {
      if (!row) return;
      const fila = i + 2;
      const referencia = texto(row[cRef]);
      const f: FilaTercol = { hoja, fila, referencia: referencia ?? '', avisos: [] };
      if (hoja === 'pt') {
        f.piso = texto(val(row, c.piso));
        f.ubic = texto(val(row, c.ubic));
        const ueRaw = val(row, c.ue);
        if (texto(ueRaw) !== null) {
          const ue = typeof ueRaw === 'number' ? ueRaw : Number(String(ueRaw).replace(/\./g, '').replace(',', '.'));
          if (Number.isFinite(ue) && ue >= 0) f.ue = ue; else f.error = `Unidad de empaque no válida: "${texto(ueRaw)}"`;
        }
        if (!referencia && !f.piso && !f.ubic) return;
      } else {
        f.tipo = texto(val(row, c.tipo));
        f.subcategoria = texto(val(row, c.sub));
        f.bodega = texto(val(row, c.bodega));
        f.punto = texto(val(row, c.punto));
        const mRaw = texto(val(row, c.metodo));
        const lRaw = val(row, c.lio);
        if (!referencia && !f.bodega && !f.punto && !mRaw && texto(lRaw) === null) return;
        if (mRaw) {
          f.metodo = normalizarMetodo(mRaw);
          if (!f.metodo) f.error = `Método de conteo no válido: "${mRaw}". Use UNA A UNA, POR LIOS, TARADO o MEDIDO.`;
        }
        if (texto(lRaw) !== null) {
          f.lio = parseLio(lRaw);
          if (f.lio === null && !f.error) f.error = `Lío de conteo no válido: "${texto(lRaw)}". Debe ser un número mayor que 0.`;
        }
      }
      out.filas.push(f);
      n++;
    });
    out.hojas.push({ nombre, hoja, filas: n });
  }
  return out;
};

export interface ResumenHoja {
  hoja: HojaTercol;
  total: number;
  crear: number;
  actualizar: number;
  sin_cambios: number;
  pendiente: number;
  repetida: number;
  error: number;
  no_procesada: number;
  advertencias: number;
}

export const resumirPorHoja = (filas: ResultadoFila[]): ResumenHoja[] => {
  const m = new Map<HojaTercol, ResumenHoja>();
  for (const f of filas) {
    let r = m.get(f.hoja);
    if (!r) {
      r = { hoja: f.hoja, total: 0, crear: 0, actualizar: 0, sin_cambios: 0, pendiente: 0, repetida: 0, error: 0, no_procesada: 0, advertencias: 0 };
      m.set(f.hoja, r);
    }
    r.total++;
    r[f.estado]++;
    if (f.advertencias.length) r.advertencias++;
  }
  return (['almacen', 'planta', 'pt'] as HojaTercol[]).filter(h => m.has(h)).map(h => m.get(h)!);
};

/** Filas del Excel "Descargar reporte". */
export const filasReporte = (filas: ResultadoFila[]) =>
  filas.map(f => ({
    Hoja: HOJA_LABEL[f.hoja],
    Fila: f.fila,
    Referencia: f.referencia ?? '',
    Estado: ESTADO_LABEL[f.estado],
    Motivo: [f.motivo, ...f.advertencias].filter(Boolean).join(' · '),
    Bodega: f.bodega ?? '',
    'Ubicación': f.punto ?? '',
  }));
