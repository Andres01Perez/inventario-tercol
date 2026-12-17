import React, { useState, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useInventory } from '@/contexts/InventoryContext';

import { useToast } from '@/hooks/use-toast';
import { 
  parseLocationsExcel, 
  generateLocationsTemplate,
  ParsedLocation 
} from '@/lib/locationsParser';
import * as XLSX from 'xlsx';
import { bodegaEfectiva, claveUbicacion, separarDuplicadas } from '@/lib/ubicacionesDuplicadas';
import { createImportErrorReport, formatImportErrorForCopy, ImportErrorReport } from '@/lib/importErrors';
import {
  Upload,
  Download,
  Loader2,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  MapPin,
  Copy,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface LocationWithStatus extends ParsedLocation {
  status: 'valid';
}

interface OmittedLocation {
  loc: ParsedLocation;
  bodega: 'almacen' | 'planta';
  motivo: 'base' | 'archivo';
}

type MasterInfo = Map<string, { material_type: string; control: string | null }>;

interface LocationsImportProps {
  onSuccess: () => void;
  onClose: () => void;
}

type ImportState = 'idle' | 'parsing' | 'validating' | 'preview' | 'importing' | 'success' | 'error';

const LocationsImport: React.FC<LocationsImportProps> = ({ onSuccess, onClose }) => {
  const [state, setState] = useState<ImportState>('idle');
  const [parsedData, setParsedData] = useState<LocationWithStatus[]>([]);
  const [bodegaAdmins, setBodegaAdmins] = useState<{ almacen?: string; planta?: string }>({});
  const [errorReport, setErrorReport] = useState<ImportErrorReport | null>(null);
  const [fileName, setFileName] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [omitted, setOmitted] = useState<OmittedLocation[]>([]);
  const [progress, setProgress] = useState(0);
  const [importStats, setImportStats] = useState({ created: 0, updated: 0, skipped: 0 });
  const { toast } = useToast();
  
  const { inventoryId } = useInventory();

  const resolveBodegaAdmins = async (locations: ParsedLocation[]): Promise<{ almacen?: string; planta?: string }> => {
    const needsAlmacen = locations.some(l => l.bodega === 'almacen');
    const needsPlanta = locations.some(l => l.bodega === 'planta');

    const { data: roleRows, error } = await supabase
      .from('user_roles')
      .select('user_id, role')
      .in('role', ['admin_mp', 'admin_pp']);

    if (error) throw error;

    const adminMp = roleRows?.find(r => r.role === 'admin_mp')?.user_id;
    const adminPp = roleRows?.find(r => r.role === 'admin_pp')?.user_id;

    const missing: string[] = [];
    if (needsAlmacen && !adminMp) missing.push('Admin Almacén (admin_mp)');
    if (needsPlanta && !adminPp) missing.push('Admin Planta (admin_pp)');
    if (missing.length > 0) {
      throw new Error(`No hay ${missing.join(' ni ')} configurado. Asígnalo desde Gestión de Usuarios antes de importar.`);
    }

    return { almacen: adminMp, planta: adminPp };
  };

  const validateReferences = async (locations: ParsedLocation[]): Promise<{ notFound: string[]; master: MasterInfo }> => {
    const uniqueRefs = [...new Set(locations.map(l => l.master_reference))];
    
    // Dividir en lotes para evitar problemas con .in() en consultas grandes
    const batchSize = 100;
    const allExistingRefs: string[] = [];
    const master: MasterInfo = new Map();
    
    console.log(`[LOCATIONS-IMPORT] Validando ${uniqueRefs.length} referencias únicas en lotes de ${batchSize}`);
    
    try {
      for (let i = 0; i < uniqueRefs.length; i += batchSize) {
        const batch = uniqueRefs.slice(i, i + batchSize);
        console.log(`[LOCATIONS-IMPORT] Procesando lote ${Math.floor(i / batchSize) + 1}/${Math.ceil(uniqueRefs.length / batchSize)}`);
        
        const { data: existingRefs, error } = await supabase
          .from('inventory_master')
          .select('referencia, material_type, control')
          .eq('inventory_id', inventoryId!)
          .in('referencia', batch);
        
        if (error) {
          console.error('[LOCATIONS-IMPORT] Error validando referencias:', error);
          throw error;
        }
        
        if (existingRefs) {
          allExistingRefs.push(...existingRefs.map(r => r.referencia));
          existingRefs.forEach(r => master.set(r.referencia, { material_type: r.material_type, control: r.control }));
        }
      }
      
      const existingSet = new Set(allExistingRefs);
      const notFound = uniqueRefs.filter(ref => !existingSet.has(ref));
      console.log(`[LOCATIONS-IMPORT] Validación completada. ${notFound.length} referencias no encontradas.`);
      return { notFound, master };
    } catch (error) {
      console.error('[LOCATIONS-IMPORT] Error en validateReferences:', error);
      throw error;
    }
  };

  // Claves (referencia + bodega + bodega física) de las ubicaciones activas que ya existen
  const fetchExistingKeys = async (refs: string[], admins: { almacen?: string; planta?: string }): Promise<Set<string>> => {
    const keys = new Set<string>();
    const batchSize = 100;
    for (let i = 0; i < refs.length; i += batchSize) {
      const batch = refs.slice(i, i + batchSize);
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase
          .from('locations')
          .select('id, master_reference, location_name, assigned_admin_id')
          .eq('inventory_id', inventoryId!)
          .eq('activo', true)
          .in('master_reference', batch)
          .order('id')
          .range(from, from + 999);
        if (error) throw error;
        for (const row of data ?? []) {
          const bodega = row.assigned_admin_id === admins.almacen ? 'almacen' : row.assigned_admin_id === admins.planta ? 'planta' : null;
          const key = bodega ? claveUbicacion(row.master_reference, bodega, row.location_name) : null;
          if (key) keys.add(key);
        }
        if ((data?.length ?? 0) < 1000) break;
      }
    }
    return keys;
  };

  const downloadOmitted = () => {
    const rows = omitted.map(o => ({
      Fila: o.loc.rowNumber,
      Referencia: o.loc.master_reference,
      Bodega: o.bodega === 'almacen' ? 'Almacén' : 'Planta',
      Ubicación: o.loc.location_name ?? '',
      'Punto Referencia': o.loc.punto_referencia ?? '',
      Motivo: o.motivo === 'base' ? 'Ya existe en el inventario' : 'Repetida dentro del archivo',
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Omitidas');
    XLSX.writeFile(wb, 'Ubicaciones_omitidas_por_duplicadas.xlsx');
  };

  const handleFileSelect = useCallback(async (file: File) => {
    if (!file.name.match(/\.(xlsx|xls)$/i)) {
      toast({
        title: 'Archivo inválido',
        description: 'Solo se permiten archivos Excel (.xlsx, .xls)',
        variant: 'destructive',
      });
      return;
    }

    setState('parsing');
    setFileName(file.name);
    setErrorReport(null);
    setWarnings([]);
    setOmitted([]);

    try {
      const result = await parseLocationsExcel(file);
      
      if (result.errors.length > 0) {
        setErrorReport(createImportErrorReport(null, {
          stage: 'archivo',
          fileName: file.name,
          title: 'El archivo contiene errores',
          summary: `Se encontraron ${result.errors.length} problemas en la plantilla.`,
          action: 'Corrige las filas indicadas y vuelve a seleccionar el archivo.',
          items: result.errors,
        }));
        setState('error');
        return;
      }

      setWarnings(result.warnings);

      // Validar referencias contra inventory_master
      setState('validating');
      let masterInfo: MasterInfo = new Map();
      try {
        const validation = await validateReferences(result.data);
        const notFound = validation.notFound;
        masterInfo = validation.master;
        
        if (notFound.length > 0) {
          const missingRows = result.data.filter(loc => notFound.includes(loc.master_reference));
          setErrorReport(createImportErrorReport(null, {
            stage: 'referencias',
            fileName: file.name,
            title: `Referencias no encontradas en la maestra (${notFound.length})`,
            summary: 'Estas referencias no existen en la maestra del inventario seleccionado.',
            action: 'Verifica la digitación o crea primero las referencias en la maestra. Después vuelve a cargar la plantilla.',
            items: missingRows.map(loc => `Fila ${loc.rowNumber} · ${loc.master_reference} · ${loc.bodega === 'almacen' ? 'Almacén' : 'Planta'} · ${loc.location_name || 'sin ubicación'}`),
          }));
          setState('error');
          return;
        }
      } catch (validationError) {
        console.error('[LOCATIONS-IMPORT] Error en validación:', validationError);
        setErrorReport(createImportErrorReport(validationError, { stage: 'referencias', fileName: file.name }));
        setState('error');
        return;
      }

      // Resolver admin de cada bodega (Almacén -> admin_mp, Planta -> admin_pp)
      let admins: { almacen?: string; planta?: string } = {};
      try {
        admins = await resolveBodegaAdmins(result.data);
        setBodegaAdmins(admins);
      } catch (adminError) {
        console.error('[LOCATIONS-IMPORT] Error resolviendo admins:', adminError);
        setErrorReport(createImportErrorReport(adminError, { stage: 'responsables', fileName: file.name }));
        setState('error');
        return;
      }

      // Una referencia solo puede estar una vez por bodega física: se omiten las filas
      // que ya existen en el inventario y las repetidas dentro del archivo.
      let nuevas: ParsedLocation[] = result.data;
      try {
        const existing = await fetchExistingKeys([...new Set(result.data.map(l => l.master_reference))], admins);
        const filas = result.data.map(loc => ({
          loc,
          referencia: loc.master_reference,
          bodega: bodegaEfectiva(loc.bodega, masterInfo.get(loc.master_reference)),
          location_name: loc.location_name,
          activo: loc.activo,
        }));
        const separadas = separarDuplicadas(filas, existing);
        nuevas = separadas.nuevas.map(f => f.loc);
        setOmitted(separadas.omitidas.map(o => ({ loc: o.fila.loc, bodega: o.fila.bodega, motivo: o.motivo })));
      } catch (dupError) {
        setErrorReport(createImportErrorReport(dupError, { stage: 'duplicados', fileName: file.name }));
        setState('error');
        return;
      }

      const dataWithStatus: LocationWithStatus[] = nuevas.map(loc => ({
        ...loc,
        status: 'valid' as const,
      }));

      setParsedData(dataWithStatus);
      setState('preview');
    } catch (error) {
      console.error('Error processing file:', error);
      setErrorReport(createImportErrorReport(error, { stage: 'archivo', fileName: file.name }));
      setState('error');
    }
  }, [toast, inventoryId]);

  const handleDrop = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) handleFileSelect(file);
  }, [handleFileSelect]);

  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
  }, []);

  const handleFileInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFileSelect(file);
  }, [handleFileSelect]);

  const handleImport = async () => {
    setState('importing');
    setErrorReport(null);
    setProgress(0);

    const toCreate = parsedData;
    const total = toCreate.length;

    if (total === 0) {
      setErrorReport(createImportErrorReport(null, {
        stage: 'duplicados',
        fileName,
        title: 'No hay ubicaciones nuevas para importar',
        summary: omitted.length > 0
          ? `Las ${omitted.length} filas del archivo ya existen o están repetidas.`
          : 'La plantilla no contiene ubicaciones válidas para importar.',
        action: omitted.length > 0
          ? 'Descarga la lista de omitidas para revisarlas o vuelve al conteo en las ubicaciones existentes.'
          : 'Revisa la plantilla y vuelve a seleccionarla.',
        items: omitted.map(o => `Fila ${o.loc.rowNumber} · ${o.loc.master_reference} · ${o.bodega === 'almacen' ? 'Almacén' : 'Planta'} · ${o.loc.location_name || 'sin ubicación'} — ${o.motivo === 'base' ? 'ya existe' : 'repetida en el archivo'}`),
      }));
      setState('error');
      return;
    }

    let processed = 0;
    let created = 0;
    let failedBatch: LocationWithStatus[] = [];
    let failedBatchNumber = 0;
    const insertBatchSize = 500;
    const totalBatches = Math.ceil(total / insertBatchSize);

    try {
      for (let i = 0; i < toCreate.length; i += insertBatchSize) {
        const batch = toCreate.slice(i, i + insertBatchSize);
        failedBatch = batch;
        failedBatchNumber += 1;
        const { error } = await supabase
          .from('locations')
          .insert(batch.map(loc => ({
            inventory_id: inventoryId!,
            master_reference: loc.master_reference,
            subcategoria: loc.subcategoria,
            observaciones: loc.observaciones,
            location_name: loc.location_name,
            location_detail: loc.location_detail,
            punto_referencia: loc.punto_referencia,
            metodo_conteo: loc.metodo_conteo,
            activo: loc.activo,
            terminado: loc.terminado,
            assigned_admin_id: loc.bodega === 'almacen' ? bodegaAdmins.almacen! : bodegaAdmins.planta!,
          })));

        if (error) throw error;

        created += batch.length;
        processed += batch.length;
        setProgress(Math.round((processed / total) * 100));
      }
    } catch (error) {
      console.error('Error importing:', error);
      setErrorReport(createImportErrorReport(error, {
        stage: 'guardado',
        fileName,
        rows: failedBatch.map(loc => ({
          rowNumber: loc.rowNumber,
          reference: loc.master_reference,
          bodega: loc.bodega === 'almacen' ? 'Almacén' : 'Planta',
          location: loc.location_name,
        })),
        batchNumber: failedBatchNumber,
        totalBatches,
        createdBeforeError: created,
      }));
      setState('error');
      return;
    }

    setImportStats({ created, updated: 0, skipped: omitted.length });
    setState('success');

    toast({
      title: 'Importación exitosa',
      description: omitted.length > 0
        ? `${created} ubicaciones importadas · ${omitted.length} omitidas por duplicadas`
        : `${created} ubicaciones importadas`,
    });

    onSuccess();
  };

  const resetState = () => {
    setState('idle');
    setParsedData([]);
    setErrorReport(null);
    setFileName('');
    setWarnings([]);
    setOmitted([]);
    setProgress(0);
  };

  const copyErrorReport = async () => {
    if (!errorReport) return;
    try {
      await navigator.clipboard.writeText(formatImportErrorForCopy(errorReport));
      toast({ title: 'Diagnóstico copiado' });
    } catch {
      toast({ title: 'No se pudo copiar el diagnóstico', variant: 'destructive' });
    }
  };

  const validCount = parsedData.length;

  return (
    <div className="space-y-4">
      {/* Estado: Idle - Zona de drop */}
      {state === 'idle' && (
        <>
          <div
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            className="border-2 border-dashed border-border rounded-xl p-8 text-center hover:border-primary/50 hover:bg-primary/5 transition-colors cursor-pointer"
            onClick={() => document.getElementById('locations-file-input')?.click()}
          >
            <Upload className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
            <p className="text-foreground font-medium mb-1">
              Arrastra un archivo Excel aquí
            </p>
            <p className="text-sm text-muted-foreground">
              o haz clic para seleccionar
            </p>
            <input
              id="locations-file-input"
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={handleFileInput}
            />
          </div>

          <div className="flex justify-center">
            <Button variant="outline" onClick={generateLocationsTemplate}>
              <Download className="w-4 h-4 mr-2" />
              Descargar Plantilla
            </Button>
          </div>

          <div className="bg-muted/50 rounded-lg p-4 text-sm">
            <p className="font-medium text-foreground mb-2">Columnas esperadas:</p>
            <div className="flex gap-2 flex-wrap text-muted-foreground">
              <code className="bg-background px-2 py-1 rounded text-xs">Referencia*</code>
              <code className="bg-background px-2 py-1 rounded text-xs">Bodega*</code>
              <code className="bg-background px-2 py-1 rounded text-xs">Subcategoría</code>
              <code className="bg-background px-2 py-1 rounded text-xs">Observaciones</code>
              <code className="bg-background px-2 py-1 rounded text-xs">Ubicación</code>
              <code className="bg-background px-2 py-1 rounded text-xs">Ubicación Detallada</code>
              <code className="bg-background px-2 py-1 rounded text-xs">Punto Referencia</code>
              <code className="bg-background px-2 py-1 rounded text-xs">Método Conteo</code>
              <code className="bg-background px-2 py-1 rounded text-xs">Activo</code>
              <code className="bg-background px-2 py-1 rounded text-xs">Terminado</code>
            </div>
            <p className="text-xs text-muted-foreground mt-2">* Campo obligatorio. Una referencia puede tener múltiples ubicaciones.</p>
            <p className="text-xs text-muted-foreground mt-1">Bodega acepta solo <strong>Almacén</strong> o <strong>Planta</strong>. Almacén se asigna al Admin MP y Planta al Admin PP configurados en Gestión de Usuarios.</p>
            <p className="text-xs text-muted-foreground mt-1"><strong>Activo</strong> y <strong>Terminado</strong> son opcionales (SI / NO). Si faltan, se asume Activo = SI y Terminado = NO.</p>
          </div>
        </>
      )}

      {/* Estado: Parsing / Validating */}
      {(state === 'parsing' || state === 'validating') && (
        <div className="text-center py-8">
          <Loader2 className="w-12 h-12 animate-spin text-primary mx-auto mb-4" />
          <p className="text-foreground">
            {state === 'validating' ? 'Validando referencias...' : 'Procesando archivo...'}
          </p>
        </div>
      )}

      {/* Estado: Error */}
      {state === 'error' && errorReport && (
        <div className="space-y-4">
          <div className="bg-destructive/10 border border-destructive/30 rounded-lg p-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0 space-y-3">
                <div>
                  <p className="font-medium text-destructive">{errorReport.title}</p>
                  <p className="text-xs text-muted-foreground mt-1">Etapa: {errorReport.stageLabel}</p>
                </div>

                {errorReport.context.length > 0 && (
                  <div className="text-xs text-muted-foreground space-y-0.5">
                    {errorReport.context.map((line, i) => <p key={i}>{line}</p>)}
                  </div>
                )}

                <p className="text-sm text-foreground whitespace-pre-wrap break-words">{errorReport.summary}</p>
                {errorReport.action && <p className="text-sm text-muted-foreground"><strong>Qué hacer:</strong> {errorReport.action}</p>}

                {errorReport.items.length > 0 && (
                  <div className="max-h-44 overflow-y-auto bg-background/60 rounded p-2">
                    <p className="text-xs font-medium text-foreground mb-1">Filas relacionadas:</p>
                    <ul className="text-xs text-destructive/90 space-y-1">
                      {errorReport.items.slice(0, 100).map((item, i) => <li key={i}>{item}</li>)}
                      {errorReport.items.length > 100 && <li>... y {errorReport.items.length - 100} más</li>}
                    </ul>
                  </div>
                )}

                {errorReport.serverDetails.length > 0 && (
                  <div className="rounded bg-background/60 p-2 text-xs text-foreground space-y-1">
                    {errorReport.serverDetails.map((detail, i) => <p key={i} className="whitespace-pre-wrap break-words">{detail}</p>)}
                  </div>
                )}

                {errorReport.technical.length > 0 && (
                  <details className="rounded bg-background/60 p-2 text-xs">
                    <summary className="cursor-pointer font-medium text-foreground">Ver diagnóstico técnico</summary>
                    <pre className="mt-2 whitespace-pre-wrap break-words text-muted-foreground font-sans">{errorReport.technical.join('\n')}</pre>
                  </details>
                )}

                <Button type="button" variant="outline" size="sm" onClick={copyErrorReport}>
                  <Copy className="w-4 h-4 mr-2" />
                  Copiar diagnóstico
                </Button>
              </div>
            </div>
          </div>
          {omitted.length > 0 && (
            <Button variant="outline" onClick={downloadOmitted} className="w-full">
              <Download className="w-4 h-4 mr-2" />
              Descargar lista de omitidas
            </Button>
          )}
          <Button variant="outline" onClick={resetState} className="w-full">
            Intentar de nuevo
          </Button>
        </div>
      )}

      {/* Estado: Preview */}
      {state === 'preview' && (
        <>
          {/* Warnings */}
          {warnings.length > 0 && (
            <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-lg p-3">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-yellow-500 shrink-0 mt-0.5" />
                <div className="text-sm">
                  <p className="font-medium text-yellow-600 dark:text-yellow-400 mb-1">
                    Advertencias:
                  </p>
                  <ul className="text-yellow-600/80 dark:text-yellow-400/80 space-y-0.5">
                    {warnings.slice(0, 5).map((warning, i) => (
                      <li key={i}>{warning}</li>
                    ))}
                    {warnings.length > 5 && (
                      <li>... y {warnings.length - 5} más</li>
                    )}
                  </ul>
                </div>
              </div>
            </div>
          )}

          {/* Resumen */}
          <div className="flex gap-3 flex-wrap">
            <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/30">
              {validCount} ubicaciones a importar
            </Badge>
            {omitted.length > 0 && (
              <Badge variant="outline" className="bg-yellow-500/10 text-yellow-600 border-yellow-500/30">
                {omitted.length} omitidas por duplicadas
              </Badge>
            )}
          </div>

          {omitted.length > 0 && (
            <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-lg p-3 text-sm space-y-2">
              <p className="font-medium text-foreground">
                Estas filas no se importan: la referencia ya está en esa bodega física
                ({omitted.filter(o => o.motivo === 'base').length} ya existen en el inventario,
                {' '}{omitted.filter(o => o.motivo === 'archivo').length} repetidas dentro del archivo).
              </p>
              <ul className="max-h-28 overflow-y-auto text-muted-foreground space-y-0.5">
                {omitted.slice(0, 30).map((o, i) => (
                  <li key={i}>
                    Fila {o.loc.rowNumber}: {o.loc.master_reference} · {o.bodega === 'almacen' ? 'Almacén' : 'Planta'} · {o.loc.location_name}
                    {' — '}{o.motivo === 'base' ? 'ya existe' : 'repetida en el archivo'}
                  </li>
                ))}
                {omitted.length > 30 && <li>... y {omitted.length - 30} más</li>}
              </ul>
              <Button variant="outline" size="sm" onClick={downloadOmitted}>
                <Download className="w-4 h-4 mr-2" />
                Descargar lista de omitidas
              </Button>
            </div>
          )}

          {/* Tabla de preview */}
          <div className="border rounded-lg overflow-hidden max-h-64 overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Referencia</TableHead>
                  <TableHead>Bodega</TableHead>
                  <TableHead>Ubicación</TableHead>
                  <TableHead>Subcategoría</TableHead>
                  <TableHead>Activo</TableHead>
                  <TableHead>Terminado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {parsedData.slice(0, 50).map((loc, i) => (
                  <TableRow key={i}>
                    <TableCell className="font-medium">{loc.master_reference}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{loc.bodega === 'almacen' ? 'Almacén' : 'Planta'}</Badge>
                    </TableCell>
                    <TableCell>{loc.location_name || '-'}</TableCell>
                    <TableCell>{loc.subcategoria || '-'}</TableCell>
                    <TableCell>{loc.activo ? 'SI' : 'NO'}</TableCell>
                    <TableCell>{loc.terminado ? 'SI' : 'NO'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {parsedData.length > 50 && (
              <div className="text-center py-2 text-sm text-muted-foreground bg-muted/50">
                ... y {parsedData.length - 50} más
              </div>
            )}
          </div>

          {/* Botones */}
          <div className="flex gap-3 justify-end">
            <Button variant="outline" onClick={resetState}>
              Cancelar
            </Button>
            <Button onClick={handleImport} disabled={validCount === 0}>
              <MapPin className="w-4 h-4 mr-2" />
              Importar {validCount} ubicaciones
            </Button>
          </div>
        </>
      )}

      {/* Estado: Importing */}
      {state === 'importing' && (
        <div className="space-y-4 py-4">
          <div className="text-center">
            <Loader2 className="w-8 h-8 animate-spin text-primary mx-auto mb-2" />
            <p className="text-foreground font-medium">Importando ubicaciones...</p>
          </div>
          <Progress value={progress} className="h-2" />
          <p className="text-center text-sm text-muted-foreground">{progress}%</p>
        </div>
      )}

      {/* Estado: Success */}
      {state === 'success' && (
        <div className="text-center py-6 space-y-4">
          <CheckCircle2 className="w-16 h-16 text-green-500 mx-auto" />
          <div>
            <p className="text-lg font-medium text-foreground mb-2">
              ¡Importación completada!
            </p>
            <div className="flex gap-4 justify-center flex-wrap">
              {importStats.created > 0 && (
                <Badge className="bg-green-500">
                  {importStats.created} creadas
                </Badge>
              )}
              {importStats.updated > 0 && (
                <Badge className="bg-blue-500">
                  {importStats.updated} actualizadas
                </Badge>
              )}
              {importStats.skipped > 0 && (
                <Badge variant="outline">
                  {importStats.skipped} omitidas por duplicadas
                </Badge>
              )}
            </div>
          </div>
          <Button onClick={onClose}>
            Cerrar
          </Button>
        </div>
      )}
    </div>
  );
};

export default LocationsImport;
