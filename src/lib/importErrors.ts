export type ImportErrorStage = 'archivo' | 'referencias' | 'responsables' | 'duplicados' | 'guardado';

export interface ImportErrorRow {
  rowNumber: number;
  reference: string;
  bodega: string;
  location: string | null;
}

export interface ImportErrorContext {
  stage: ImportErrorStage;
  fileName?: string;
  rows?: ImportErrorRow[];
  batchNumber?: number;
  totalBatches?: number;
  createdBeforeError?: number;
  title?: string;
  summary?: string;
  action?: string;
  items?: string[];
}

export interface ImportErrorReport {
  title: string;
  stageLabel: string;
  summary: string;
  action: string | null;
  context: string[];
  items: string[];
  serverDetails: string[];
  technical: string[];
}

const STAGE_LABELS: Record<ImportErrorStage, string> = {
  archivo: 'Lectura del archivo Excel',
  referencias: 'Validación de referencias',
  responsables: 'Comprobación de responsables de bodega',
  duplicados: 'Revisión de ubicaciones duplicadas',
  guardado: 'Guardado de ubicaciones',
};

const asRecord = (error: unknown): Record<string, unknown> => {
  return typeof error === 'object' && error !== null ? error as Record<string, unknown> : {};
};

const asText = (value: unknown): string | null => {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number') return String(value);
  return null;
};

const serializeUnknown = (error: unknown): string => {
  if (typeof error === 'string') return error;
  try {
    const serialized = JSON.stringify(error);
    return serialized && serialized !== '{}' ? serialized : '';
  } catch {
    return String(error);
  }
};

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const formatRow = (row: ImportErrorRow) => {
  return `Fila ${row.rowNumber} · ${row.reference} · ${row.bodega} · ${row.location || 'sin ubicación'}`;
};

/** Convierte errores de Supabase, red o JavaScript en un diagnóstico completo y accionable. */
export function createImportErrorReport(error: unknown, context: ImportErrorContext): ImportErrorReport {
  const record = asRecord(error);
  const message = asText(record.message)
    ?? asText(record.error_description)
    ?? asText(record.error)
    ?? asText(record.details)
    ?? serializeUnknown(error)
    ?? '';
  const details = asText(record.details);
  const hint = asText(record.hint);
  const code = asText(record.code);
  const status = asText(record.status) ?? asText(record.statusCode);
  const errorName = asText(record.name);
  const searchable = `${message} ${details ?? ''} ${hint ?? ''}`.toLowerCase();

  let title = context.title ?? 'No se pudo continuar con la importación';
  let summary = context.summary ?? (message || 'El servidor no devolvió una explicación del error.');
  let action = context.action ?? null;

  if (!context.title) {
    if (code === '23505' || searchable.includes('ya está registrada en')) {
      title = 'Ubicación duplicada';
      summary = message || 'La referencia ya existe en esa bodega física.';
      action = 'Conserva una sola fila para esa referencia y bodega física. Si la ubicación ya existe, registra el conteo allí en lugar de crear otra.';
    } else if (searchable.includes('inventario cerrado') || searchable.includes('inventario no está abierto') || searchable.includes('inventario debe estar abierto')) {
      title = 'El inventario no está abierto';
      action = 'Abre el inventario o selecciona uno abierto antes de volver a importar.';
    } else if (code === '23503') {
      title = 'Un dato relacionado no existe';
      action = 'Verifica que la referencia esté en la maestra del inventario seleccionado y que los responsables sigan configurados.';
    } else if (code === '42501' || status === '401' || status === '403' || searchable.includes('permission denied') || searchable.includes('row-level security')) {
      title = 'No tienes permiso para completar esta acción';
      summary = 'El servidor rechazó la operación por permisos o por las reglas de acceso del inventario.';
      action = 'Revisa tu rol y el inventario seleccionado. Si el rol es correcto, comparte el diagnóstico técnico con el administrador.';
    } else if (searchable.includes('no hay admin') || searchable.includes('responsable') && searchable.includes('configurado')) {
      title = 'Falta un responsable de bodega';
      action = action ?? 'Configura los responsables de Almacén y Planta desde Gestión de Usuarios antes de importar.';
    } else if (errorName === 'TypeError' && searchable.includes('failed to fetch') || searchable.includes('networkerror') || searchable.includes('network request failed')) {
      title = 'Problema de conexión';
      summary = 'No se pudo comunicar con el servidor para completar la importación.';
      action = 'Comprueba tu conexión e inténtalo de nuevo. No cierres esta ventana hasta copiar el diagnóstico si el problema continúa.';
    } else if (code === '23514') {
      title = 'El archivo contiene un dato no permitido';
      action = 'Corrige el valor indicado por el servidor y vuelve a cargar la plantilla.';
    } else if (context.stage === 'guardado') {
      title = 'No se pudieron guardar las ubicaciones';
    }
  }

  const contextLines: string[] = [];
  if (context.fileName) contextLines.push(`Archivo: ${context.fileName}`);
  if (context.batchNumber) {
    contextLines.push(`Lote: ${context.batchNumber}${context.totalBatches ? ` de ${context.totalBatches}` : ''}`);
  }
  if (context.rows?.length) {
    const numbers = context.rows.map(row => row.rowNumber).sort((a, b) => a - b);
    contextLines.push(numbers.length === 1
      ? `Fila incluida en el lote: ${numbers[0]}`
      : `Filas incluidas en el lote: ${numbers[0]} a ${numbers[numbers.length - 1]} (${numbers.length} registros)`);
  }
  if (context.createdBeforeError) {
    contextLines.push(`Antes del error se guardaron ${context.createdBeforeError} ubicaciones en lotes anteriores; el lote rechazado no se guardó.`);
  }

  const valuePattern = (value: string) => new RegExp(`(^|[^A-Z0-9])${escapeRegExp(value)}($|[^A-Z0-9])`, 'i');
  let relatedRows = (context.rows ?? []).filter(row => valuePattern(row.reference).test(searchable));
  const sameBodega = relatedRows.filter(row => searchable.includes(row.bodega.toLowerCase()));
  if (sameBodega.length > 0) relatedRows = sameBodega;
  const sameLocation = relatedRows.filter(row => row.location && valuePattern(row.location).test(searchable));
  if (sameLocation.length > 0) relatedRows = sameLocation;
  const items = context.items ?? relatedRows.map(formatRow);

  const serverDetails: string[] = [];
  if (details && details !== message) serverDetails.push(`Detalle del servidor: ${details}`);
  if (hint) serverDetails.push(`Sugerencia del servidor: ${hint}`);

  const technical: string[] = [];
  if (code) technical.push(`Código: ${code}`);
  if (status) technical.push(`Estado HTTP: ${status}`);
  if (errorName) technical.push(`Tipo: ${errorName}`);
  if (message) technical.push(`Mensaje original: ${message}`);
  if (details && details !== message) technical.push(`Detalle: ${details}`);
  if (hint) technical.push(`Sugerencia: ${hint}`);
  if (!technical.length && error != null) technical.push(`Valor recibido: ${serializeUnknown(error) || String(error)}`);

  return {
    title,
    stageLabel: STAGE_LABELS[context.stage],
    summary,
    action,
    context: contextLines,
    items,
    serverDetails,
    technical,
  };
}

export function formatImportErrorForCopy(report: ImportErrorReport): string {
  return [
    report.title,
    `Etapa: ${report.stageLabel}`,
    ...report.context,
    report.summary,
    report.action ? `Qué hacer: ${report.action}` : '',
    report.items.length ? `Filas relacionadas:\n${report.items.map(item => `- ${item}`).join('\n')}` : '',
    ...report.serverDetails,
    report.technical.length ? `Diagnóstico técnico:\n${report.technical.join('\n')}` : '',
  ].filter(Boolean).join('\n');
}
