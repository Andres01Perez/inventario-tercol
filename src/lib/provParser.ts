// Lectura de los archivos de la Zona Proveedores: saldos NAGO, plantilla de la empresa y archivo plano.
import * as XLSX from 'xlsx';
import { cierreHistorico, decidirValidacion, diasEntreCortes, DIAS_TOLERANCIA_CORTE, type ProvDecision } from './provValidacion';

export const normTexto = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
const sinTildes = (v: unknown) => normTexto(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '');

type Celda = string | number | boolean | Date | null | undefined;
type Matriz = Celda[][];

const hojaAMatriz = (ws: XLSX.WorkSheet): Matriz =>
  XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true }) as Matriz;

const leerLibro = (buffer: ArrayBuffer) => XLSX.read(buffer, { type: 'array', cellDates: true });

/** Número o null si está vacío; `error` cuando el texto no es un número. */
export function leerNumero(v: Celda): { valor: number | null; error: boolean } {
  if (v === null || v === undefined) return { valor: null, error: false };
  if (typeof v === 'number') return Number.isFinite(v) ? { valor: v, error: false } : { valor: null, error: true };
  if (typeof v === 'boolean' || v instanceof Date) return { valor: null, error: true };
  const t = String(v).trim();
  if (t === '' || t === '-') return { valor: null, error: false };
  let limpio = t.replace(/\s/g, '');
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(limpio)) limpio = limpio.replace(/\./g, '').replace(',', '.');
  else limpio = limpio.replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(limpio)) return { valor: null, error: true };
  return { valor: Number(limpio), error: false };
}

/** Fecha a AAAA-MM-DD desde Date, serial de Excel o texto dd/mm/aaaa. */
export function leerFecha(v: Celda): string | null {
  if (v === null || v === undefined || v === '') return null;
  const iso = (y: number, m: number, d: number) =>
    y > 1900 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    // Las fechas de Excel llegan a medianoche local; se corre 12 h para no cambiar de día.
    const d = new Date(v.getTime() + 12 * 3600 * 1000);
    return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  if (typeof v === 'number') {
    const p = XLSX.SSF.parse_date_code(v);
    return p ? iso(p.y, p.m, p.d) : null;
  }
  const t = String(v).trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) return iso(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  return null;
}

// ------------------------------------------------------------------ Saldos NAGO

export interface SaldoNagoFila {
  fila: number;
  codigo: string;
  proveedor: string;
  referencia: string;
  tipo: string;
  disponible: number;
  reservado: number;
}

export interface SaldosNagoParse {
  filas: SaldoNagoFila[];
  errores: string[];
}

const COLS_NAGO = ['IDPROVEEDOR', 'PROVEEDOR', 'REF', 'DISPONIBLE', 'RESERVADO'];

export function parseSaldosNago(buffer: ArrayBuffer): SaldosNagoParse {
  const wb = leerLibro(buffer);
  const errores: string[] = [];
  for (const nombre of wb.SheetNames) {
    const m = hojaAMatriz(wb.Sheets[nombre]);
    const h = m.findIndex((r) => {
      const c = (r ?? []).map(sinTildes);
      return COLS_NAGO.every((k) => c.includes(k));
    });
    if (h < 0) continue;
    const cab = m[h].map(sinTildes);
    const col = (k: string) => cab.indexOf(k);
    const iCod = col('IDPROVEEDOR'), iProv = col('PROVEEDOR'), iRef = col('REF'), iTipo = col('TIPO'), iDisp = col('DISPONIBLE'), iRes = col('RESERVADO');
    const filas: SaldoNagoFila[] = [];
    for (let i = h + 1; i < m.length; i++) {
      const r = m[i] ?? [];
      const referencia = normTexto(r[iRef]);
      const codigo = String(r[iCod] ?? '').trim();
      if (!referencia && !codigo) continue;
      const d = leerNumero(r[iDisp]);
      const s = leerNumero(r[iRes]);
      if (!referencia || !codigo) { errores.push(`Fila ${i + 1}: falta ${!referencia ? 'la referencia' : 'el código del proveedor'}`); continue; }
      if (d.error || s.error) { errores.push(`Fila ${i + 1} (${referencia}): disponible o reservado no es un número`); continue; }
      filas.push({
        fila: i + 1, codigo, proveedor: String(r[iProv] ?? '').trim(), referencia,
        tipo: iTipo >= 0 ? normTexto(r[iTipo]) : '', disponible: d.valor ?? 0, reservado: s.valor ?? 0,
      });
    }
    return { filas, errores };
  }
  throw new Error('No se encontraron las columnas del export de NAGO: idproveedor, proveedor, ref, disponible y reservado.');
}

// ------------------------------------------------------------------ Conteos

export type FormatoConteos = 'plantilla' | 'plano';

export interface ConteoFila {
  /** Identificador estable dentro de la carga. */
  key: string;
  archivo: string;
  hoja: string;
  fila: number;
  proveedor: string;
  codigo: string;
  referencia: string;
  tipo: string;
  descripcion: string;
  um: string;
  c1: number | null;
  c2: number | null;
  c3: number | null;
  observacion: string;
  erpDisponible: number | null;
  erpReservada: number | null;
  fechaCorte: string | null;
  /** Problemas de lectura que bloquean (cantidad negativa o no numérica). */
  errores: string[];
  /** Avisos de lectura (por ejemplo, Control TERCOL que no coincide). */
  avisos: string[];
}

export interface ConteosParse {
  formato: FormatoConteos;
  filas: ConteoFila[];
  avisos: string[];
}

const esNumeroDeFila = (v: Celda) => (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && /^\d+$/.test(v.trim()));

const leerConteo = (v: Celda, etiqueta: string, errores: string[]): number | null => {
  const n = leerNumero(v);
  if (n.error) { errores.push(`${etiqueta} no es un número`); return null; }
  if (n.valor !== null && n.valor < 0) { errores.push(`${etiqueta} es negativo`); return null; }
  return n.valor;
};

const buscarHoja = (wb: XLSX.WorkBook, clave: string) => wb.SheetNames.find((n) => sinTildes(n).includes(clave));

interface Bloque { encabezado: number; proveedor: string; fechaCorte: string | null; datos: { fila: number; celdas: Celda[] }[] }

/** Bloques de una hoja de la plantilla: el encabezado es la fila con REFERENCIA en la columna B. */
function leerBloques(m: Matriz): Bloque[] {
  const bloques: Bloque[] = [];
  let actual: Bloque | null = null;
  for (let i = 0; i < m.length; i++) {
    const r = m[i] ?? [];
    if (sinTildes(r[1]) === 'REFERENCIA') {
      const cab = m[i - 4] ?? [];
      actual = { encabezado: i, proveedor: String(cab[2] ?? '').trim().replace(/\s+/g, ' '), fechaCorte: leerFecha(cab[8]), datos: [] };
      bloques.push(actual);
      continue;
    }
    if (actual && esNumeroDeFila(r[0]) && normTexto(r[1]) !== '') actual.datos.push({ fila: i + 1, celdas: r });
  }
  return bloques;
}

function parsePlantilla(wb: XLSX.WorkBook, archivo: string): ConteosParse {
  const nombreConteo = buscarHoja(wb, 'CONTEO PROVEEDOR')!;
  const nombreControl = buscarHoja(wb, 'CONTROL TERCOL');
  const bloques = leerBloques(hojaAMatriz(wb.Sheets[nombreConteo]));
  if (bloques.length === 0) throw new Error(`${archivo}: la hoja "${nombreConteo}" no tiene la fila de encabezado con REFERENCIA en la columna B.`);
  const control = nombreControl ? leerBloques(hojaAMatriz(wb.Sheets[nombreControl])) : [];
  const avisos: string[] = [];
  if (!nombreControl) avisos.push(`${archivo}: no trae la hoja "Control TERCOL"; no se toma el saldo del sistema del archivo (se usan los saldos NAGO ya cargados).`);
  const filas: ConteoFila[] = [];

  bloques.forEach((b, bi) => {
    if (!b.proveedor) avisos.push(`${archivo}: no se encontró el proveedor en la columna C, 4 filas arriba del encabezado (fila ${b.encabezado + 1}).`);
    const ctl = control[bi];
    b.datos.forEach((d, di) => {
      const r = d.celdas;
      const errores: string[] = [];
      const avisosFila: string[] = [];
      const referencia = normTexto(r[1]);
      let erpDisponible: number | null = null;
      let erpReservada: number | null = null;
      const c = ctl?.datos[di];
      if (ctl) {
        if (c && normTexto(c.celdas[1]) === referencia) {
          const k = leerNumero(c.celdas[10]);
          const l = leerNumero(c.celdas[11]);
          const mm = leerNumero(c.celdas[12]);
          if (k.error || l.error || mm.error) avisosFila.push('El SISTEMA de Control TERCOL no es numérico; se ignoró');
          else if (k.valor !== null || l.valor !== null) { erpDisponible = k.valor ?? 0; erpReservada = l.valor ?? 0; }
          else if (mm.valor !== null) { erpDisponible = mm.valor; erpReservada = 0; }
        } else {
          avisosFila.push(`Control TERCOL no coincide en esta fila (${c ? normTexto(c.celdas[1]) || 'vacía' : 'sin fila'}); se ignoró su saldo del sistema`);
        }
      }
      filas.push({
        key: `${archivo}|${nombreConteo}|${d.fila}`, archivo, hoja: nombreConteo, fila: d.fila,
        proveedor: b.proveedor, codigo: '', referencia,
        tipo: normTexto(r[2]), descripcion: String(r[3] ?? '').trim(), um: normTexto(r[4]),
        c1: leerConteo(r[5], 'Conteo 1', errores), c2: leerConteo(r[6], 'Conteo 2', errores), c3: leerConteo(r[7], 'Conteo 3', errores),
        observacion: String(r[8] ?? '').trim(), erpDisponible, erpReservada, fechaCorte: b.fechaCorte, errores, avisos: avisosFila,
      });
    });
  });
  return { formato: 'plantilla', filas, avisos };
}

const COLS_PLANO: Record<string, string[]> = {
  proveedor: ['PROVEEDOR'],
  codigo: ['CODIGO PROVEEDOR', 'COD PROVEEDOR', 'CODIGO'],
  referencia: ['REFERENCIA'],
  um: ['U.M.', 'UM', 'U.M', 'UNIDAD'],
  erp: ['ERP PROVEEDOR', 'ERP'],
  fecha: ['FECHA DE CORTE', 'FECHA CORTE'],
  c1: ['CONTEO 1 (PROVEEDOR)', 'CONTEO 1'],
  c2: ['CONTEO 2 (TERCOL)', 'CONTEO 2'],
  c3: ['CONTEO 3 (TERCOL)', 'CONTEO 3'],
  obs: ['OBSERVACIONES', 'OBSERVACION'],
};

function parsePlano(wb: XLSX.WorkBook, archivo: string): ConteosParse {
  for (const nombre of wb.SheetNames) {
    const m = hojaAMatriz(wb.Sheets[nombre]);
    const h = m.findIndex((r) => {
      const c = (r ?? []).map(sinTildes);
      return c.includes('REFERENCIA') && c.includes('PROVEEDOR') && c.some((x) => x.startsWith('CONTEO 1'));
    });
    if (h < 0) continue;
    const cab = m[h].map(sinTildes);
    const col = (k: string) => cab.findIndex((c) => COLS_PLANO[k].includes(c));
    const idx = Object.fromEntries(Object.keys(COLS_PLANO).map((k) => [k, col(k)])) as Record<string, number>;
    const v = (r: Celda[], k: string): Celda => (idx[k] >= 0 ? r[idx[k]] : null);
    const filas: ConteoFila[] = [];
    for (let i = h + 1; i < m.length; i++) {
      const r = m[i] ?? [];
      const referencia = normTexto(v(r, 'referencia'));
      const proveedor = String(v(r, 'proveedor') ?? '').trim().replace(/\s+/g, ' ');
      const codigo = String(v(r, 'codigo') ?? '').trim();
      if (!referencia && !proveedor && !codigo) continue;
      const errores: string[] = [];
      if (!referencia) errores.push('Falta la referencia');
      const erp = leerNumero(v(r, 'erp'));
      if (erp.error) errores.push('ERP proveedor no es un número');
      filas.push({
        key: `${archivo}|${nombre}|${i + 1}`, archivo, hoja: nombre, fila: i + 1, proveedor, codigo, referencia,
        tipo: '', descripcion: '', um: normTexto(v(r, 'um')),
        c1: leerConteo(v(r, 'c1'), 'Conteo 1', errores), c2: leerConteo(v(r, 'c2'), 'Conteo 2', errores), c3: leerConteo(v(r, 'c3'), 'Conteo 3', errores),
        observacion: String(v(r, 'obs') ?? '').trim(),
        erpDisponible: erp.error ? null : erp.valor, erpReservada: erp.error || erp.valor === null ? null : 0,
        fechaCorte: leerFecha(v(r, 'fecha')), errores, avisos: [],
      });
    }
    return { formato: 'plano', filas, avisos: [] };
  }
  throw new Error(
    `${archivo}: no se reconoce el formato. Debe ser la plantilla "REGISTRO DE INVENTARIO A PROVEEDORES" (hoja Conteo Proveedor) o el archivo plano con las columnas Proveedor, Referencia y Conteo 1 (Proveedor).`,
  );
}

export function parseConteosProveedor(buffer: ArrayBuffer, archivo: string): ConteosParse {
  const wb = leerLibro(buffer);
  return buscarHoja(wb, 'CONTEO PROVEEDOR') ? parsePlantilla(wb, archivo) : parsePlano(wb, archivo);
}

// ------------------------------------------------------------------ Evaluación de la carga

/** Lo que responde el servidor por cada fila (`prov_previsualizar_conteos`). */
export interface ConteoHechos {
  proveedor_id: string | null;
  proveedor_nombre: string | null;
  referencia_maestra: string | null;
  familia: string | null;
  descripcion: string | null;
  um_registrada: string | null;
  erp_total: number | null;
  status_actual: string | null;
  factor_registrado: number | null;
  tiene_conteos: boolean;
  /** Conteos ya guardados de este proveedor + referencia en el inventario. */
  c1_actual?: number | null;
  c2_actual?: number | null;
  c3_actual?: number | null;
  validado_actual?: number | null;
  /** Fecha de corte de los saldos NAGO del proveedor en este inventario; null si no se han cargado. */
  fecha_saldos?: string | null;
}

export type Bloqueo = 'cantidad' | 'proveedor' | 'referencia' | 'duplicado' | 'factor';

export interface ConteoEvaluado {
  fila: ConteoFila;
  hechos: ConteoHechos;
  bloqueos: { tipo: Bloqueo; texto: string }[];
  advertencias: string[];
  /** Factor que se aplicará (el que digitó el usuario o 1). */
  factor: number;
  umDistinta: boolean;
  /** ERP total con el que se valida: el del archivo si lo trae; si no, el ya cargado. */
  erpTotal: number;
  decision: ProvDecision;
  /** Ya estaba validada y el archivo trae otros conteos: exige confirmación. */
  cambiaConteo: boolean;
  /** Ya estaba validada con los mismos conteos: no se toca. */
  sinCambios: boolean;
}

export interface OpcionesEvaluacion {
  /** Factor de U.M. digitado por fila (`ConteoFila.key`). */
  factores?: Record<string, number | undefined>;
  historica?: boolean;
}

export const claveProveedor = (f: Pick<ConteoFila, 'codigo' | 'proveedor'>) => `${normTexto(f.codigo)}|${normTexto(f.proveedor)}`;

export function evaluarConteos(filas: ConteoFila[], hechos: ConteoHechos[], opciones: OpcionesEvaluacion = {}): ConteoEvaluado[] {
  const vistos = new Map<string, number>();
  filas.forEach((f, i) => {
    const h = hechos[i];
    if (h?.proveedor_id && h.referencia_maestra) {
      const k = `${h.proveedor_id}|${h.referencia_maestra}`;
      vistos.set(k, (vistos.get(k) ?? 0) + 1);
    }
  });

  return filas.map((f, i) => {
    const h = hechos[i];
    const bloqueos: ConteoEvaluado['bloqueos'] = [];
    const advertencias: string[] = [...f.avisos];

    f.errores.forEach((e) => bloqueos.push({ tipo: 'cantidad', texto: e }));
    if (!h.proveedor_id) bloqueos.push({ tipo: 'proveedor', texto: `Proveedor desconocido: ${f.proveedor || f.codigo || '(vacío)'}` });
    if (!h.referencia_maestra) bloqueos.push({ tipo: 'referencia', texto: `La referencia ${f.referencia || '(vacía)'} no está en la maestra` });
    if (h.proveedor_id && h.referencia_maestra && (vistos.get(`${h.proveedor_id}|${h.referencia_maestra}`) ?? 0) > 1) {
      bloqueos.push({ tipo: 'duplicado', texto: `${h.referencia_maestra} está repetida para ${h.proveedor_nombre ?? 'este proveedor'}` });
    }

    const umRegistrada = normTexto(h.um_registrada);
    const umDistinta = !!f.um && !!umRegistrada && f.um !== umRegistrada;
    const digitado = opciones.factores?.[f.key];
    if (umDistinta) {
      if (digitado === undefined || !(digitado > 0)) {
        bloqueos.push({ tipo: 'factor', texto: `U.M. ${f.um} distinta a la registrada (${umRegistrada}): falta el factor de conversión` });
      } else {
        advertencias.push(`U.M. ${f.um} distinta a la registrada (${umRegistrada}); se convierte con factor ${digitado}`);
      }
    }
    const factor = digitado !== undefined && digitado > 0 ? digitado : 1;

    if (f.tipo && h.familia && f.tipo !== normTexto(h.familia)) {
      advertencias.push(`El archivo dice ${f.tipo} y la maestra dice ${h.familia}`);
    }
    const sig = filas[i + 1];
    if (f.c3 !== null && sig && sig.archivo === f.archivo && sig.hoja === f.hoja && sig.proveedor === f.proveedor && sig.c2 !== null && sig.c2 === f.c3) {
      advertencias.push(`Posible desplazamiento de fila: el conteo 3 (${f.c3}) es igual al conteo 2 de la fila siguiente`);
    }

    const traeErp = f.erpDisponible !== null || f.erpReservada !== null;
    const erpTotal = traeErp ? (f.erpDisponible ?? 0) + (f.erpReservada ?? 0) : Number(h.erp_total ?? 0);
    const ultimo = f.c3 ?? f.c2 ?? f.c1;
    if (ultimo === 0 && erpTotal > 0) advertencias.push(`Conteo en 0 con ERP de ${erpTotal}`);
    if (ultimo === null) advertencias.push('La fila no trae conteos');
    const validada = h.status_actual === 'auditado' || h.status_actual === 'cerrado_forzado';
    const pares: [string, number | null, number | null | undefined][] = [['C1', f.c1, h.c1_actual], ['C2', f.c2, h.c2_actual], ['C3', f.c3, h.c3_actual]];
    const distintos = pares.filter(([, nuevo, actual]) => nuevo !== null && (actual === null || actual === undefined || Number(actual) !== nuevo));
    const cambiaConteo = validada && distintos.length > 0;
    const sinCambios = validada && !cambiaConteo;
    if (cambiaConteo) {
      advertencias.push(`Cambia conteo: ya estaba validada y el archivo trae ${distintos.map(([n, nuevo, actual]) => `${n} ${nuevo} (antes ${actual ?? 'sin conteo'})`).join(', ')}`);
    } else if (sinCambios) {
      advertencias.push('Ya estaba validada con estos mismos conteos: no cambia');
    }

    const decision: ProvDecision = sinCambios
      ? { status: h.status_actual as ProvDecision['status'], auditRound: 0, cantidad: h.validado_actual === null || h.validado_actual === undefined ? null : Number(h.validado_actual), ronda: null, motivo: null }
      : (opciones.historica ? cierreHistorico : decidirValidacion)(f.c1, f.c2, f.c3, erpTotal, factor);
    return { fila: f, hechos: h, bloqueos, advertencias, factor, umDistinta, erpTotal, decision, cambiaConteo, sinCambios };
  });
}

/** Avisos por proveedor que no bloquean: sin saldos NAGO en el inventario, o cortes separados por más de 7 días. */
export function avisosPorProveedor(ev: ConteoEvaluado[]) {
  const sinSaldos = new Map<string, string>();
  const cortes = new Map<string, { proveedor: string; fechaSaldos: string; fechaSesion: string; dias: number }>();
  ev.forEach((e) => {
    const id = e.hechos.proveedor_id;
    if (!id) return;
    const nombre = e.hechos.proveedor_nombre ?? e.fila.proveedor;
    if (!e.hechos.fecha_saldos) { sinSaldos.set(id, nombre); return; }
    const dias = diasEntreCortes(e.hechos.fecha_saldos, e.fila.fechaCorte);
    if (dias !== null && dias > DIAS_TOLERANCIA_CORTE) {
      cortes.set(`${id}|${e.fila.fechaCorte}`, { proveedor: nombre, fechaSaldos: e.hechos.fecha_saldos, fechaSesion: e.fila.fechaCorte as string, dias });
    }
  });
  return { sinSaldos: [...sinSaldos.values()].sort(), cortes: [...cortes.values()] };
}

export const hayBloqueos = (ev: ConteoEvaluado[]) => ev.some((e) => e.bloqueos.length > 0);

export function resumenDecisiones(ev: ConteoEvaluado[]) {
  const r = { auditado: 0, conflicto: 0, pendiente: 0, na: 0 };
  ev.forEach((e) => {
    if (e.decision.status === 'auditado' || e.decision.status === 'cerrado_forzado') r.auditado++;
    else if (e.decision.status === 'conflicto') r.conflicto++;
    else if (e.decision.status === 'n/a') r.na++;
    else r.pendiente++;
  });
  return r;
}

/** Filas listas para `prov_importar_conteos`. */
export function payloadConteos(ev: ConteoEvaluado[]) {
  return ev.map((e) => ({
    fila: e.fila.fila,
    proveedor_id: e.hechos.proveedor_id,
    referencia: e.hechos.referencia_maestra,
    um: e.fila.um || null,
    factor_um: e.factor,
    c1: e.fila.c1, c2: e.fila.c2, c3: e.fila.c3,
    observacion: e.fila.observacion || null,
    erp_disponible: e.fila.erpDisponible, erp_reservada: e.fila.erpReservada,
    fecha_corte: e.fila.fechaCorte,
  }));
}

/** Una sesión por proveedor + fecha de corte presente en la carga. */
export function sesionesDeCarga(ev: ConteoEvaluado[]) {
  const m = new Map<string, { proveedor_id: string; fecha_corte: string; tipo_inventario: string }>();
  ev.forEach((e) => {
    if (!e.hechos.proveedor_id || !e.fila.fechaCorte) return;
    m.set(`${e.hechos.proveedor_id}|${e.fila.fechaCorte}`, {
      proveedor_id: e.hechos.proveedor_id, fecha_corte: e.fila.fechaCorte, tipo_inventario: 'Importado',
    });
  });
  return [...m.values()];
}
