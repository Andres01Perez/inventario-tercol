// @ts-ignore bun:test is provided by the Bun test runner
import { describe, expect, it } from 'bun:test';
import { createImportErrorReport, formatImportErrorForCopy, ImportErrorRow } from './importErrors';

const rows: ImportErrorRow[] = [
  { rowNumber: 2, reference: 'AL182', bodega: 'Planta', location: 'BODEGA 3' },
  { rowNumber: 3, reference: 'AL182', bodega: 'Planta', location: 'BODEGA 3' },
  { rowNumber: 4, reference: 'AL914', bodega: 'Planta', location: 'BODEGA 4' },
  { rowNumber: 5, reference: 'AL182', bodega: 'Almacén', location: 'BODEGA 1' },
];

describe('diagnóstico de importación', () => {
  it('explica el duplicado real y relaciona únicamente las filas de AL182', () => {
    const report = createImportErrorReport({
      code: '23505',
      message: 'AL182 ya está registrada en Bodega 3 de Planta. Registre el conteo en esa ubicación.',
      details: 'Key (inventory_id, referencia) already exists.',
      hint: 'Revise la fila repetida.',
    }, { stage: 'guardado', fileName: 'plantilla.xlsx', rows, batchNumber: 1, totalBatches: 1 });

    expect(report.title).toBe('Ubicación duplicada');
    expect(report.items).toHaveLength(2);
    expect(report.items.join(' ')).toContain('Fila 2');
    expect(report.items.join(' ')).toContain('Fila 3');
    expect(report.items.join(' ')).not.toContain('Fila 4');
    expect(report.items.join(' ')).not.toContain('Fila 5');
    expect(report.serverDetails.join(' ')).toContain('Detalle del servidor');
    expect(report.technical).toContain('Código: 23505');
    expect(formatImportErrorForCopy(report)).toContain('Qué hacer:');
  });

  it('no cae en un mensaje genérico cuando solo llegan details, hint y code', () => {
    const report = createImportErrorReport({ details: 'Fallo específico del índice', hint: 'Corrija el dato', code: '23505' }, { stage: 'guardado' });
    expect(report.summary).toContain('Fallo específico del índice');
    expect(report.serverDetails.join(' ')).toContain('Corrija el dato');
    expect(report.technical.join(' ')).toContain('23505');
  });

  it('identifica un problema de conexión', () => {
    const report = createImportErrorReport(new TypeError('Failed to fetch'), { stage: 'guardado' });
    expect(report.title).toBe('Problema de conexión');
    expect(report.action).toContain('conexión');
  });

  it('identifica permisos y conserva el mensaje técnico', () => {
    const report = createImportErrorReport({ code: '42501', status: 403, message: 'permission denied for table locations' }, { stage: 'guardado' });
    expect(report.title).toBe('No tienes permiso para completar esta acción');
    expect(report.technical.join(' ')).toContain('permission denied');
    expect(report.technical).toContain('Estado HTTP: 403');
  });

  it('informa el lote sin atribuir el error a una fila no identificada', () => {
    const report = createImportErrorReport({ message: 'Error de base de datos' }, {
      stage: 'guardado', rows, batchNumber: 2, totalBatches: 3, createdBeforeError: 500,
    });
    expect(report.items).toHaveLength(0);
    expect(report.context.join(' ')).toContain('Lote: 2 de 3');
    expect(report.context.join(' ')).toContain('500 ubicaciones');
  });
});
