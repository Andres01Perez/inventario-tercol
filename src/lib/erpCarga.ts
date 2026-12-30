// Carga ERP: lectura del Excel de 4 hojas (MP, PP, PT, PROVEEDORES) y evaluación de la carga.
// Modelo puro: la pantalla lo muestra y `erp_carga_aplicar` repite en el servidor las reglas que bloquean.
import * as XLSX from 'xlsx';
import { leerNumero, normTexto } from './provParser';

type Celda = string | number | boolean | Date | null | undefined;
type Matriz = Celda[][];

export type HojaErp = 'MP' | 'PP' | 'PT' | 'PROVEEDORES';
export type Familia = 'MP' | 'PP';

/** Diferencia mínima entre el total de la hoja y la suma de sus columnas para advertir (detecta 0,01). */
export const TOLERANCIA_TOTAL = 0.005;
/** Diferencia mínima entre la maestra y el detalle por proveedor para mostrarla en la conciliación. */
export const TOLERANCIA_CONCILIACION = 0.05;

export interface FilaMaestra {
  fila: number; referencia: string; control: boolean;
  alm: number; pld: number; plr: number; za: number;
  provd: number; provr: number; prov: number; total: number;
}
export interface FilaPt { fila: number; referencia: string; descripcion: string; cantidad: number }
export interface FilaProv { fila: number; proveedor: string; referencia: string; tipo: string; disponible: number; reservada: number; total: number }
export interface Problema { hoja: HojaErp; fila: number | null; referencia: string; texto: string }

export interface ErpArchivo {
  hojas: { mp: boolean; pp: boolean; pt: boolean; prov: boolean };
  ignoradas: string[];
  mp: FilaMaestra[]; pp: FilaMaestra[]; pt: FilaPt[]; prov: FilaProv[];
  errores: Problema[]; advertencias: Problema[];
}

const clave = (v: unknown) => normTexto(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[.\s_-]/g, '');
const matriz = (ws: XLSX.WorkSheet): Matriz => XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true }) as Matriz;
const vacia = (v: Celda) => v === null || v === undefined || String(v).trim() === '';
const redondear = (n: number) => Math.round(n * 1e6) / 1e6;

const COLS: Record<string, string[]> = {
  referencia: ['REFERENCIA', 'REF'],
  control: ['CONTROL'],
  alm: ['CANTALM', 'CALM', 'CANALM'],
  pld: ['CANTPLD', 'CPLD'],
  plr: ['CANTPLR', 'CPLR'],
  za: ['CANTZA', 'CZA'],
  provd: ['CANTPROVD', 'CPROVD'],
  provr: ['CANTPROVR', 'CPROVR'],
  prov: ['PROVEEDOR', 'CANTPROV', 'CPROV'],
  total: ['CANTT', 'CTOTAL', 'CANTTOTAL', 'CT'],
};

function buscarEncabezado(m: Matriz, claves: string[]): number {
  for (let i = 0; i < Math.min(m.length, 20); i++) {
    const c = (m[i] ?? []).map(clave);
    if (claves.some((k) => c.includes(k))) return i;
  }
  return -1;
}

function leerMaestra(m: Matriz, hoja: Familia, out: ErpArchivo): FilaMaestra[] {
  const h = buscarEncabezado(m, COLS.referencia);
  if (h < 0) { out.errores.push({ hoja, fila: null, referencia: '', texto: 'No se encontró la columna Referencia' }); return []; }
  const enc = (m[h] ?? []).map(clave);
  const col = (k: string) => enc.findIndex((c) => COLS[k].includes(c));
  const campos = hoja === 'MP' ? ['alm', 'pld', 'plr', 'za', 'provd', 'provr', 'total'] : ['alm', 'pld', 'plr', 'za', 'prov', 'total'];
  const idx: Record<string, number> = { referencia: col('referencia'), control: col('control') };
  campos.forEach((k) => { idx[k] = col(k); });
  // En la hoja PP la columna B llega sin encabezado: es el Control, por posición.
  if (idx.control < 0 && enc[idx.referencia + 1] === '' && !Object.values(idx).includes(idx.referencia + 1)) idx.control = idx.referencia + 1;
  if (idx.control < 0) {
    out.errores.push({ hoja, fila: null, referencia: '', texto: hoja === 'PP'
      ? 'No se encontró la columna Control. No se importa PP sin Control porque todas quedarían en Planta.'
      : 'No se encontró la columna Control' });
    return [];
  }
  const faltan = campos.filter((k) => idx[k] < 0);
  if (faltan.length) { out.errores.push({ hoja, fila: null, referencia: '', texto: `Faltan columnas: ${faltan.join(', ')}` }); return []; }

  const filas: FilaMaestra[] = [];
  const vistas = new Set<string>();
  for (let i = h + 1; i < m.length; i++) {
    const r = m[i] ?? [];
    if (r.every(vacia)) continue;
    const fila = i + 1;
    const referencia = normTexto(r[idx.referencia]);
    if (!referencia) { out.errores.push({ hoja, fila, referencia: '', texto: 'Fila con datos y sin referencia' }); continue; }
    if (vistas.has(referencia)) { out.errores.push({ hoja, fila, referencia, texto: 'Referencia repetida en la hoja' }); continue; }
    vistas.add(referencia);
    const f: FilaMaestra = { fila, referencia, control: !vacia(r[idx.control]), alm: 0, pld: 0, plr: 0, za: 0, provd: 0, provr: 0, prov: 0, total: 0 };
    let ok = true;
    campos.forEach((k) => {
      const n = leerNumero(r[idx[k]]);
      if (n.error) { out.errores.push({ hoja, fila, referencia, texto: `Número inválido en ${k}: ${String(r[idx[k]])}` }); ok = false; return; }
      if ((n.valor ?? 0) < 0) { out.errores.push({ hoja, fila, referencia, texto: `Cantidad negativa en ${k}: ${n.valor}` }); ok = false; return; }
      (f as unknown as Record<string, number>)[k] = n.valor ?? 0;
    });
    if (!ok) continue;
    const suma = f.alm + f.pld + f.plr + f.za + f.provd + f.provr + f.prov;
    if (Math.abs(suma - f.total) > TOLERANCIA_TOTAL) {
      out.advertencias.push({ hoja, fila, referencia, texto: `El total (${f.total}) no es la suma de sus columnas (${redondear(suma)}): diferencia ${redondear(f.total - suma)}` });
    }
    filas.push(f);
  }
  return filas;
}

function leerPt(m: Matriz, out: ErpArchivo): FilaPt[] {
  const hoja: HojaErp = 'PT';
  const COD = ['CODIGO', 'REFERENCIA', 'REF', 'ITEM'];
  const CANT = ['CANT', 'CANTIDAD', 'SALDO', 'EXISTENCIA', 'CANTTOTAL', 'TOTAL'];
  const DESC = ['DESCRIPCION', 'DESC', 'NOMBRE', 'DETALLE'];
  let h = -1;
  for (let i = 0; i < Math.min(m.length, 20); i++) {
    const c = (m[i] ?? []).map(clave);
    if (c.some((x) => COD.includes(x)) && c.some((x) => CANT.includes(x))) { h = i; break; }
  }
  if (h < 0) { out.errores.push({ hoja, fila: null, referencia: '', texto: 'No se encontraron las columnas CODIGO y Cantidad' }); return []; }
  const enc = (m[h] ?? []).map(clave);
  const iCod = enc.findIndex((c) => COD.includes(c)), iCant = enc.findIndex((c) => CANT.includes(c)), iDesc = enc.findIndex((c) => DESC.includes(c));
  const filas: FilaPt[] = [];
  const vistas = new Set<string>();
  for (let i = h + 1; i < m.length; i++) {
    const r = m[i] ?? [];
    if (r.every(vacia)) continue;
    const fila = i + 1;
    const referencia = normTexto(r[iCod]);
    if (!referencia) { if (!vacia(r[iCant])) out.errores.push({ hoja, fila, referencia: '', texto: 'Fila con cantidad y sin código' }); continue; }
    if (vistas.has(referencia)) { out.errores.push({ hoja, fila, referencia, texto: 'Código repetido en la hoja' }); continue; }
    vistas.add(referencia);
    const n = leerNumero(r[iCant]);
    if (n.error) { out.errores.push({ hoja, fila, referencia, texto: `Número inválido: ${String(r[iCant])}` }); continue; }
    if ((n.valor ?? 0) < 0) { out.errores.push({ hoja, fila, referencia, texto: `Cantidad negativa: ${n.valor}` }); continue; }
    filas.push({ fila, referencia, descripcion: iDesc >= 0 ? String(r[iDesc] ?? '').trim() : '', cantidad: n.valor ?? 0 });
  }
  return filas;
}

function leerProveedores(m: Matriz, out: ErpArchivo): FilaProv[] {
  const hoja: HojaErp = 'PROVEEDORES';
  let h = -1;
  for (let i = 0; i < Math.min(m.length, 20); i++) {
    const c = (m[i] ?? []).map(clave);
    if (c.includes('PROVEEDOR') && c.includes('REFERENCIA')) { h = i; break; }
  }
  if (h < 0) { out.errores.push({ hoja, fila: null, referencia: '', texto: 'No se encontraron las columnas Proveedor y Referencia' }); return []; }
  const enc = (m[h] ?? []).map(clave);
  const col = (...ks: string[]) => enc.findIndex((c) => ks.includes(c));
  const i = { prov: col('PROVEEDOR'), ref: col('REFERENCIA'), tipo: col('TIPO'), disp: col('CDISPONIBLE', 'DISPONIBLE'), res: col('CRESERVADA', 'RESERVADA', 'RESERVADO'), total: col('CTOTAL', 'TOTAL') };
  if (i.disp < 0 || i.res < 0) { out.errores.push({ hoja, fila: null, referencia: '', texto: 'Faltan las columnas C.Disponible y C.Reservada' }); return []; }
  const filas: FilaProv[] = [];
  for (let k = h + 1; k < m.length; k++) {
    const r = m[k] ?? [];
    const referencia = normTexto(r[i.ref]);
    if (!referencia) continue; // filas sin referencia y pie "Fin de la consulta"
    const fila = k + 1;
    const proveedor = String(r[i.prov] ?? '').trim().replace(/\s+/g, ' ');
    if (!proveedor) { out.errores.push({ hoja, fila, referencia, texto: 'Fila sin proveedor' }); continue; }
    const d = leerNumero(r[i.disp]), s = leerNumero(r[i.res]), t = i.total >= 0 ? leerNumero(r[i.total]) : { valor: null, error: false };
    if (d.error || s.error) { out.errores.push({ hoja, fila, referencia, texto: 'Número inválido en disponible o reservada' }); continue; }
    if ((d.valor ?? 0) < 0 || (s.valor ?? 0) < 0) { out.errores.push({ hoja, fila, referencia, texto: 'Cantidad negativa' }); continue; }
    const disponible = d.valor ?? 0, reservada = s.valor ?? 0;
    const tipo = i.tipo >= 0 ? normTexto(r[i.tipo]) : '';
    if (!['MP', 'PP', 'PT'].includes(tipo)) out.advertencias.push({ hoja, fila, referencia, texto: `Tipo no reconocido (${tipo || 'vacío'}): se usa la familia de la maestra` });
    if (t.valor !== null && Math.abs(disponible + reservada - t.valor) > TOLERANCIA_TOTAL) {
      out.advertencias.push({ hoja, fila, referencia, texto: `C.Total (${t.valor}) no es disponible + reservada (${redondear(disponible + reservada)})` });
    }
    filas.push({ fila, proveedor, referencia, tipo, disponible, reservada, total: disponible + reservada });
  }
  return filas;
}

/** Lee todas las hojas reconocidas por nombre (sin mayúsculas ni tildes). */
export function parseErpArchivo(buffer: ArrayBuffer): ErpArchivo {
  const wb = XLSX.read(buffer, { type: 'array' });
  const out: ErpArchivo = { hojas: { mp: false, pp: false, pt: false, prov: false }, ignoradas: [], mp: [], pp: [], pt: [], prov: [], errores: [], advertencias: [] };
  for (const nombre of wb.SheetNames) {
    const k = clave(nombre);
    const m = matriz(wb.Sheets[nombre]);
    if (k === 'MP' && !out.hojas.mp) { out.hojas.mp = true; out.mp = leerMaestra(m, 'MP', out); }
    else if (k === 'PP' && !out.hojas.pp) { out.hojas.pp = true; out.pp = leerMaestra(m, 'PP', out); }
    else if (k === 'PT' && !out.hojas.pt) { out.hojas.pt = true; out.pt = leerPt(m, out); }
    else if ((k === 'PROVEEDORES' || k === 'PROVEDORES') && !out.hojas.prov) { out.hojas.prov = true; out.prov = leerProveedores(m, out); }
    else out.ignoradas.push(nombre);
  }
  const enMp = new Map(out.mp.map((f) => [f.referencia, f]));
  out.pp.forEach((f) => { if (enMp.has(f.referencia)) out.errores.push({ hoja: 'PP', fila: f.fila, referencia: f.referencia, texto: 'La misma referencia está en MP y en PP' }); });
  const enMaestra = new Set([...out.mp, ...out.pp].map((f) => f.referencia));
  out.pt.forEach((f) => { if (enMaestra.has(f.referencia)) out.advertencias.push({ hoja: 'PT', fila: f.fila, referencia: f.referencia, texto: 'El código existe también en MP/PP (circuitos distintos)' }); });
  return out;
}

// ------------------------------------------------------------------ Evaluación contra el inventario

export interface MaestraActual {
  referencia: string; familia: Familia; control: boolean;
  cant_alm: number; cant_pld: number; cant_plr: number; cant_za: number; cant_prov_d: number; cant_prov_r: number; cant_prov_pp: number; cant_total: number;
  erp_ausente: boolean; origen: string | null; ubicaciones: number; status_alm: string; status_pl: string;
}
export interface ErpHechos {
  inventario: { id: string; nombre: string; status: string } | null;
  maestra: MaestraActual[];
  pt: { referencia: string; cant_erp: number; status: string; origen: string | null; erp_ausente: boolean }[];
  prov: { proveedor_id: string; proveedor: string; referencia: string; erp_disponible: number; erp_reservada: number; erp_ausente: boolean; status: string }[];
  proveedores: { nombre: string; proveedor_id: string | null; proveedor_nombre: string | null; excluido: boolean }[];
  alias: { alias: string; referencia: string; familia: string | null }[];
}
export const HECHOS_VACIOS: ErpHechos = { inventario: null, maestra: [], pt: [], prov: [], proveedores: [], alias: [] };

export type ResolucionProveedor = { accion: 'emparejar'; proveedor_id: string } | { accion: 'crear' };
export type ResolucionReferencia =
  | { accion: 'emparejar'; destino: string }
  | { accion: 'crear'; familia: Familia; descripcion: string }
  | { accion: 'excluir'; motivo: string };
export interface Resoluciones {
  proveedores: Record<string, ResolucionProveedor>;
  referencias: Record<string, ResolucionReferencia>;
  mantenerControl: string[];
}
export const SIN_RESOLUCIONES: Resoluciones = { proveedores: {}, referencias: {}, mantenerControl: [] };

export interface ColumnaResumen { nombre: string; archivo: number; actual: number }
export interface ResumenHoja { hoja: HojaErp; referencias: number; actuales: number; columnas: ColumnaResumen[] }
export interface CambioErp { hoja: HojaErp; referencia: string; proveedor?: string; campo: string; antes: number; despues: number }
export interface CambioControl { referencia: string; antes: boolean; despues: boolean; ubicaciones: number; bloquea: boolean; mantener: boolean }
export interface ProveedorCarga { clave: string; nombre: string; filas: number; estado: 'emparejado' | 'excluido' | 'nuevo'; proveedor_id: string | null; proveedorNombre: string | null; resuelto: boolean }
export interface ReferenciaPendiente { referencia: string; filas: FilaProv[]; total: number; sugerencias: string[]; resuelta: boolean }
export interface FilaConciliacion {
  referencia: string; familia: Familia; maestra: number; detalle: number; diferencia: number;
  porProveedor: { proveedor: string; total: number; fuera: boolean }[];
}
export interface SaldoFuera { proveedor: string; referencia: string; tipo: string; disponible: number; reservada: number; total: number; motivo: string }

export interface ErpEvaluacion {
  resumen: ResumenHoja[];
  controlPP: { controladas: number; noControladas: number; actualControladas: number; actualNoControladas: number } | null;
  /** PP con Control del archivo: cuántas traen saldo en Planta y cómo se reparte su saldo entre las dos bodegas de auditoría. */
  repartoPP: { conSaldoPlanta: number; almacen: number; planta: number } | null;
  za: { hoja: Familia; referencias: number; unidades: number }[];
  errores: Problema[];
  advertencias: Problema[];
  nuevas: { hoja: HojaErp; referencia: string }[];
  desaparecen: { hoja: HojaErp; referencia: string; proveedor?: string }[];
  cambiosErp: CambioErp[];
  cambiosControl: CambioControl[];
  auditadas: { hoja: HojaErp; referencia: string; proveedor?: string; estado: string }[];
  proveedores: ProveedorCarga[];
  referenciasPendientes: ReferenciaPendiente[];
  conciliacion: FilaConciliacion[];
  fuera: SaldoFuera[];
  pendientes: number;
  puedeAplicar: boolean;
}

const VALIDADA = ['auditado', 'cerrado_forzado'];
const suma = <T,>(l: T[], f: (x: T) => number) => redondear(l.reduce((s, x) => s + f(x), 0));
const distinto = (a: number, b: number) => Math.abs(a - b) > 1e-9;

/** Referencias parecidas: mayor prefijo común y longitud más cercana. */
export function sugerirReferencias(ref: string, candidatas: string[], max = 5): string[] {
  const prefijo = (a: string, b: string) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; };
  return candidatas
    .map((c) => ({ c, p: prefijo(ref, c), d: Math.abs(c.length - ref.length) }))
    .filter((x) => x.p >= Math.min(4, ref.length - 1))
    .sort((a, b) => b.p - a.p || a.d - b.d || a.c.localeCompare(b.c))
    .slice(0, max)
    .map((x) => x.c);
}

export function evaluarCarga(a: ErpArchivo, h: ErpHechos, res: Resoluciones = SIN_RESOLUCIONES): ErpEvaluacion {
  const errores = [...a.errores];
  const advertencias = [...a.advertencias];
  const actual = new Map(h.maestra.map((m) => [normTexto(m.referencia), m]));
  const archivo = new Map<string, { f: FilaMaestra; fam: Familia }>();
  a.mp.forEach((f) => archivo.set(f.referencia, { f, fam: 'MP' }));
  a.pp.forEach((f) => archivo.set(f.referencia, { f, fam: 'PP' }));
  const viene = (fam: Familia) => (fam === 'MP' ? a.hojas.mp : a.hojas.pp);

  // ---- Resumen
  const resumen: ResumenHoja[] = [];
  const deFamilia = (fam: Familia) => h.maestra.filter((m) => m.familia === fam);
  if (a.hojas.mp) {
    const act = deFamilia('MP');
    resumen.push({ hoja: 'MP', referencias: a.mp.length, actuales: act.length, columnas: [
      { nombre: 'Cant.Alm', archivo: suma(a.mp, (f) => f.alm), actual: suma(act, (m) => m.cant_alm) },
      { nombre: 'Cant.PLd', archivo: suma(a.mp, (f) => f.pld), actual: suma(act, (m) => m.cant_pld) },
      { nombre: 'Cant.PLr', archivo: suma(a.mp, (f) => f.plr), actual: suma(act, (m) => m.cant_plr) },
      { nombre: 'Cant.ZA', archivo: suma(a.mp, (f) => f.za), actual: suma(act, (m) => m.cant_za) },
      { nombre: 'Cant.ProvD', archivo: suma(a.mp, (f) => f.provd), actual: suma(act, (m) => m.cant_prov_d) },
      { nombre: 'Cant.ProvR', archivo: suma(a.mp, (f) => f.provr), actual: suma(act, (m) => m.cant_prov_r) },
      { nombre: 'Cant.T', archivo: suma(a.mp, (f) => f.total), actual: suma(act, (m) => m.cant_total) },
    ] });
  }
  if (a.hojas.pp) {
    const act = deFamilia('PP');
    resumen.push({ hoja: 'PP', referencias: a.pp.length, actuales: act.length, columnas: [
      { nombre: 'C.Alm', archivo: suma(a.pp, (f) => f.alm), actual: suma(act, (m) => m.cant_alm) },
      { nombre: 'C.PLd', archivo: suma(a.pp, (f) => f.pld), actual: suma(act, (m) => m.cant_pld) },
      { nombre: 'C.PLr', archivo: suma(a.pp, (f) => f.plr), actual: suma(act, (m) => m.cant_plr) },
      { nombre: 'Cant.ZA', archivo: suma(a.pp, (f) => f.za), actual: suma(act, (m) => m.cant_za) },
      { nombre: 'Proveedor', archivo: suma(a.pp, (f) => f.prov), actual: suma(act, (m) => m.cant_prov_pp) },
      { nombre: 'C.Total', archivo: suma(a.pp, (f) => f.total), actual: suma(act, (m) => m.cant_total) },
    ] });
  }
  if (a.hojas.pt) resumen.push({ hoja: 'PT', referencias: a.pt.length, actuales: h.pt.length, columnas: [{ nombre: 'Cantidad', archivo: suma(a.pt, (f) => f.cantidad), actual: suma(h.pt, (p) => Number(p.cant_erp)) }] });
  if (a.hojas.prov) resumen.push({ hoja: 'PROVEEDORES', referencias: a.prov.length, actuales: h.prov.length, columnas: [
    { nombre: 'C.Disponible', archivo: suma(a.prov, (f) => f.disponible), actual: suma(h.prov, (p) => Number(p.erp_disponible)) },
    { nombre: 'C.Reservada', archivo: suma(a.prov, (f) => f.reservada), actual: suma(h.prov, (p) => Number(p.erp_reservada)) },
  ] });
  const controlPP = a.hojas.pp ? {
    controladas: a.pp.filter((f) => f.control).length, noControladas: a.pp.filter((f) => !f.control).length,
    actualControladas: deFamilia('PP').filter((m) => m.control).length, actualNoControladas: deFamilia('PP').filter((m) => !m.control).length,
  } : null;
  const ppCtl = a.pp.filter((f) => f.control);
  const repartoPP = a.hojas.pp ? {
    conSaldoPlanta: ppCtl.filter((f) => f.pld + f.plr > 0).length,
    almacen: suma(ppCtl, (f) => f.alm), planta: suma(ppCtl, (f) => f.pld + f.plr),
  } : null;
  const za = ([['MP', a.mp], ['PP', a.pp]] as [Familia, FilaMaestra[]][])
    .filter(([fam]) => viene(fam))
    .map(([hoja, l]) => ({ hoja, referencias: l.filter((f) => f.za !== 0).length, unidades: suma(l, (f) => f.za) }));

  // ---- Cambios en la maestra
  const nuevas: ErpEvaluacion['nuevas'] = [];
  const desaparecen: ErpEvaluacion['desaparecen'] = [];
  const cambiosErp: CambioErp[] = [];
  const cambiosControl: CambioControl[] = [];
  const auditadas: ErpEvaluacion['auditadas'] = [];
  archivo.forEach(({ f, fam }, k) => {
    const m = actual.get(k);
    if (!m) { nuevas.push({ hoja: fam, referencia: k }); return; }
    if (m.familia !== fam) { errores.push({ hoja: fam, fila: f.fila, referencia: k, texto: `En el inventario es ${m.familia} y en el archivo viene en la hoja ${fam}` }); return; }
    const pares: [string, number, number][] = [
      ['Almacén', m.cant_alm, f.alm], ['Planta (PLd + PLr)', m.cant_pld + m.cant_plr, f.pld + f.plr], ['ZA', m.cant_za, f.za],
      ['Proveedores', fam === 'MP' ? m.cant_prov_d + m.cant_prov_r : m.cant_prov_pp, fam === 'MP' ? f.provd + f.provr : f.prov],
    ];
    let cambiaBodega = false;
    pares.forEach(([campo, antes, despues], i) => {
      if (!distinto(antes, despues)) return;
      cambiosErp.push({ hoja: fam, referencia: m.referencia, campo, antes, despues });
      if (i < 2) cambiaBodega = true;
    });
    if (m.control !== f.control) {
      const mantener = res.mantenerControl.includes(k);
      const bloquea = fam === 'PP' && m.ubicaciones > 0;
      if (fam === 'PP') cambiosControl.push({ referencia: m.referencia, antes: m.control, despues: f.control, ubicaciones: m.ubicaciones, bloquea, mantener });
      if (bloquea && !mantener) errores.push({ hoja: 'PP', fila: f.fila, referencia: k, texto: 'Cambia el Control y la referencia ya tiene ubicaciones o conteos: elige "mantener el Control actual" en Cambios' });
      if (fam === 'PP' && !(bloquea && mantener)) cambiaBodega = true;
    }
    if (cambiaBodega) {
      const estados = [m.status_alm, m.status_pl].filter((s) => VALIDADA.includes(s));
      if (estados.length) auditadas.push({ hoja: fam, referencia: m.referencia, estado: estados[0] });
    }
  });
  h.maestra.forEach((m) => {
    const k = normTexto(m.referencia);
    if (!viene(m.familia) || archivo.has(k) || m.origen === 'creada_en_conteo') return;
    if (m.erp_ausente && !distinto(m.cant_total, 0) && !distinto(m.cant_alm + m.cant_pld + m.cant_plr + m.cant_za, 0)) return;
    desaparecen.push({ hoja: m.familia, referencia: m.referencia });
    if ([m.status_alm, m.status_pl].some((s) => VALIDADA.includes(s)) && distinto(m.cant_alm + m.cant_pld + m.cant_plr, 0)) {
      auditadas.push({ hoja: m.familia, referencia: m.referencia, estado: [m.status_alm, m.status_pl].find((s) => VALIDADA.includes(s)) as string });
    }
  });

  // ---- PT
  if (a.hojas.pt) {
    const ptActual = new Map(h.pt.map((p) => [normTexto(p.referencia), p]));
    const ptArchivo = new Set(a.pt.map((f) => f.referencia));
    a.pt.forEach((f) => {
      const p = ptActual.get(f.referencia);
      if (!p) { nuevas.push({ hoja: 'PT', referencia: f.referencia }); return; }
      if (distinto(Number(p.cant_erp), f.cantidad)) {
        cambiosErp.push({ hoja: 'PT', referencia: p.referencia, campo: 'Cantidad', antes: Number(p.cant_erp), despues: f.cantidad });
        if (VALIDADA.includes(p.status)) auditadas.push({ hoja: 'PT', referencia: p.referencia, estado: p.status });
      }
    });
    h.pt.forEach((p) => {
      if (ptArchivo.has(normTexto(p.referencia)) || p.origen === 'creada_en_conteo' || (p.erp_ausente && !distinto(Number(p.cant_erp), 0))) return;
      desaparecen.push({ hoja: 'PT', referencia: p.referencia });
    });
  }

  // ---- Hoja PROVEEDORES
  const hechoProv = new Map(h.proveedores.map((p) => [normTexto(p.nombre), p]));
  const maestraFinal = new Map<string, { referencia: string; familia: Familia }>();
  h.maestra.forEach((m) => maestraFinal.set(normTexto(m.referencia), { referencia: m.referencia, familia: m.familia }));
  archivo.forEach(({ fam }, k) => { if (!maestraFinal.has(k)) maestraFinal.set(k, { referencia: k, familia: fam }); });
  const aliasGuardado = new Map(h.alias.map((x) => [x.alias, normTexto(x.referencia)]));
  const candidatas = [...maestraFinal.keys()];

  const provs = new Map<string, ProveedorCarga>();
  const pend = new Map<string, ReferenciaPendiente>();
  const fuera: SaldoFuera[] = [];
  const zona = new Map<string, { proveedor: string; proveedorId: string | null; referencia: string; disponible: number; reservada: number }>();
  const detalle = new Map<string, Map<string, { total: number; fuera: boolean }>>();
  const alDetalle = (ref: string, proveedor: string, total: number, esFuera: boolean) => {
    const m = detalle.get(ref) ?? new Map<string, { total: number; fuera: boolean }>();
    const x = m.get(proveedor) ?? { total: 0, fuera: esFuera };
    x.total += total;
    m.set(proveedor, x);
    detalle.set(ref, m);
  };

  a.prov.forEach((f) => {
    const pk = normTexto(f.proveedor);
    const hp = hechoProv.get(pk);
    const rp = res.proveedores[pk];
    let p = provs.get(pk);
    if (!p) {
      const estado: ProveedorCarga['estado'] = hp?.excluido ? 'excluido' : hp?.proveedor_id ? 'emparejado' : 'nuevo';
      p = { clave: pk, nombre: f.proveedor, filas: 0, estado, proveedor_id: hp?.proveedor_id ?? (rp?.accion === 'emparejar' ? rp.proveedor_id : null),
        proveedorNombre: hp?.proveedor_nombre ?? null, resuelto: estado !== 'nuevo' || !!rp };
      provs.set(pk, p);
    }
    p.filas++;

    // Resolver la referencia contra la maestra, las equivalencias guardadas y las resoluciones de la pantalla
    const rr = res.referencias[f.referencia];
    let destino = maestraFinal.has(f.referencia) ? f.referencia : aliasGuardado.get(f.referencia);
    if (destino && !maestraFinal.has(destino)) destino = undefined;
    if (!destino && rr?.accion === 'emparejar' && maestraFinal.has(normTexto(rr.destino))) destino = normTexto(rr.destino);
    const familiaMaestra = destino ? maestraFinal.get(destino)!.familia : rr?.accion === 'crear' ? rr.familia : null;

    if (f.tipo === 'PT') {
      fuera.push({ proveedor: f.proveedor, referencia: f.referencia, tipo: f.tipo, disponible: f.disponible, reservada: f.reservada, total: f.total, motivo: 'PT en proveedor' });
      return;
    }
    if (p.estado === 'excluido') {
      fuera.push({ proveedor: f.proveedor, referencia: f.referencia, tipo: f.tipo, disponible: f.disponible, reservada: f.reservada, total: f.total, motivo: 'Proveedor excluido' });
      if (destino) alDetalle(destino, f.proveedor, f.total, true);
      return;
    }
    if (!destino && rr?.accion === 'excluir' && rr.motivo.trim()) {
      fuera.push({ proveedor: f.proveedor, referencia: f.referencia, tipo: f.tipo, disponible: f.disponible, reservada: f.reservada, total: f.total, motivo: `Excluida: ${rr.motivo.trim()}` });
      return;
    }
    if (!destino && !(rr?.accion === 'crear' && rr.descripcion.trim())) {
      const x = pend.get(f.referencia) ?? { referencia: f.referencia, filas: [], total: 0, sugerencias: sugerirReferencias(f.referencia, candidatas), resuelta: false };
      x.filas.push(f); x.total += f.total;
      pend.set(f.referencia, x);
      return;
    }
    const ref = destino ?? f.referencia;
    if (familiaMaestra && f.tipo && ['MP', 'PP'].includes(f.tipo) && f.tipo !== familiaMaestra) {
      advertencias.push({ hoja: 'PROVEEDORES', fila: f.fila, referencia: f.referencia, texto: `La hoja dice ${f.tipo} y la maestra dice ${familiaMaestra}: se usa ${familiaMaestra}` });
    }
    const zk = `${pk}|${ref}`;
    const z = zona.get(zk) ?? { proveedor: f.proveedor, proveedorId: p.proveedor_id, referencia: ref, disponible: 0, reservada: 0 };
    z.disponible += f.disponible; z.reservada += f.reservada;
    zona.set(zk, z);
    alDetalle(ref, f.proveedor, f.total, false);
  });

  // Cambios en los saldos de la Zona Proveedores
  if (a.hojas.prov) {
    const vistos = new Set<string>();
    zona.forEach((z) => {
      const o = z.proveedorId ? h.prov.find((x) => x.proveedor_id === z.proveedorId && normTexto(x.referencia) === z.referencia) : undefined;
      if (o) vistos.add(`${o.proveedor_id}|${normTexto(o.referencia)}`);
      const antes = o ? Number(o.erp_disponible) + Number(o.erp_reservada) : 0;
      const despues = z.disponible + z.reservada;
      if (!o) { if (distinto(despues, 0)) nuevas.push({ hoja: 'PROVEEDORES', referencia: `${z.referencia} · ${z.proveedor}` }); return; }
      if (distinto(antes, despues)) {
        cambiosErp.push({ hoja: 'PROVEEDORES', referencia: z.referencia, proveedor: z.proveedor, campo: 'ERP proveedor', antes, despues });
        if (VALIDADA.includes(o.status)) auditadas.push({ hoja: 'PROVEEDORES', referencia: z.referencia, proveedor: z.proveedor, estado: o.status });
      }
    });
    h.prov.forEach((o) => {
      if (vistos.has(`${o.proveedor_id}|${normTexto(o.referencia)}`)) return;
      if (o.erp_ausente && !distinto(Number(o.erp_disponible) + Number(o.erp_reservada), 0)) return;
      desaparecen.push({ hoja: 'PROVEEDORES', referencia: o.referencia, proveedor: o.proveedor });
    });
  }

  // ---- Conciliación: maestra (ProvD + ProvR, o Proveedor) contra la suma de la hoja PROVEEDORES
  const conciliacion: FilaConciliacion[] = [];
  if (a.hojas.prov) {
    maestraFinal.forEach(({ referencia, familia }, k) => {
      const enArchivo = archivo.get(k);
      const m = actual.get(k);
      const maestra = viene(familia)
        ? (enArchivo ? (familia === 'MP' ? enArchivo.f.provd + enArchivo.f.provr : enArchivo.f.prov) : 0)
        : (m ? (familia === 'MP' ? m.cant_prov_d + m.cant_prov_r : m.cant_prov_pp) : 0);
      const d = detalle.get(k);
      const total = d ? [...d.values()].reduce((s, x) => s + x.total, 0) : 0;
      if (Math.abs(maestra - total) <= TOLERANCIA_CONCILIACION) return;
      conciliacion.push({ referencia, familia, maestra: redondear(maestra), detalle: redondear(total), diferencia: redondear(total - maestra),
        porProveedor: d ? [...d.entries()].map(([proveedor, x]) => ({ proveedor, total: redondear(x.total), fuera: x.fuera })) : [] });
    });
    conciliacion.sort((x, y) => x.referencia.localeCompare(y.referencia));
  }

  const proveedores = [...provs.values()].sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'));
  const referenciasPendientes = [...pend.values()];
  const provSinResolver = proveedores.filter((p) => !p.resuelto && a.prov.some((f) => normTexto(f.proveedor) === p.clave && f.tipo !== 'PT'));
  proveedores.forEach((p) => { if (p.estado === 'nuevo' && !provSinResolver.includes(p)) p.resuelto = true; });
  const pendientes = provSinResolver.length + referenciasPendientes.length;

  return {
    resumen, controlPP, repartoPP, za, errores, advertencias, nuevas, desaparecen, cambiosErp, cambiosControl, auditadas,
    proveedores, referenciasPendientes, conciliacion, fuera, pendientes,
    puedeAplicar: errores.length === 0 && pendientes === 0 && (a.hojas.mp || a.hojas.pp || a.hojas.pt || a.hojas.prov),
  };
}

/** Datos listos para `erp_carga_aplicar`. */
export function payloadDatos(a: ErpArchivo) {
  return {
    hojas: a.hojas,
    mp: a.mp.map((f) => ({ fila: f.fila, referencia: f.referencia, control: f.control, alm: f.alm, pld: f.pld, plr: f.plr, za: f.za, provd: f.provd, provr: f.provr, total: f.total })),
    pp: a.pp.map((f) => ({ fila: f.fila, referencia: f.referencia, control: f.control, alm: f.alm, pld: f.pld, plr: f.plr, za: f.za, prov: f.prov, total: f.total })),
    pt: a.pt.map((f) => ({ fila: f.fila, referencia: f.referencia, descripcion: f.descripcion, cantidad: f.cantidad })),
    prov: a.prov.map((f) => ({ fila: f.fila, proveedor: f.proveedor, referencia: f.referencia, tipo: f.tipo, disponible: f.disponible, reservada: f.reservada })),
  };
}

export function payloadResoluciones(r: Resoluciones, a: ErpArchivo) {
  const nombres = new Map(a.prov.map((f) => [normTexto(f.proveedor), f.proveedor]));
  return {
    proveedores: Object.entries(r.proveedores).map(([k, v]) => ({ nombre: nombres.get(k) ?? k, ...v })),
    referencias: Object.entries(r.referencias).map(([referencia, v]) => ({ referencia, ...v })),
    mantener_control: r.mantenerControl,
  };
}
