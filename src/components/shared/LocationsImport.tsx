import React, { useState, useCallback, useMemo } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useInventory } from '@/contexts/InventoryContext';

import { useToast } from '@/hooks/use-toast';
import { parseLocationsExcel, ParsedLocation } from '@/lib/locationsParser';
import { leerLibroTercol, LecturaTercol } from '@/lib/ubicacionesTercol';
import { descargarPlantillaTercol } from '@/lib/ubicacionesPlantilla';
import { usePuntosConteo } from '@/hooks/usePuntosConteo';
import UbicacionesTercolImport from '@/components/shared/UbicacionesTercolImport';
import * as XLSX from 'xlsx';
import {
  agruparRepetidas, bodegaEfectiva, claveUbicacion, eleccionEfectiva, Eleccion, ELEGIDA_POR_LABEL,
  GrupoRepetido, resolverRepetidas, RESULTADO_CAMBIO_LABEL, UbicacionExistente,
} from '@/lib/ubicacionesDuplicadas';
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
  Search,
  Lock,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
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

interface FilaImp {
  loc: ParsedLocation;
  referencia: string;
  bodega: 'almacen' | 'planta';
  location_name: string | null;
  activo: boolean;
}

const bodegaLabel = (b: 'almacen' | 'planta') => (b === 'almacen' ? 'Almacén' : 'Planta');
const GRUPOS_POR_PAGINA = 30;

type MasterInfo = Map<string, { material_type: string; control: string | null }>;

interface LocationsImportProps {
  onSuccess: () => void;
  onClose: () => void;
}

type ImportState = 'tercol' | 'idle' | 'parsing' | 'validating' | 'resolving' | 'preview' | 'importing' | 'success' | 'error';

const LocationsImport: React.FC<LocationsImportProps> = ({ onSuccess, onClose }) => {
  const [state, setState] = useState<ImportState>('idle');
  const [libres, setLibres] = useState<ParsedLocation[]>([]);
  const [grupos, setGrupos] = useState<GrupoRepetido<FilaImp>[]>([]);
  const [elecciones, setElecciones] = useState<Record<string, Eleccion>>({});
  const [tocadas, setTocadas] = useState<Set<string>>(new Set());
  const [busqueda, setBusqueda] = useState('');
  const [visibles, setVisibles] = useState(GRUPOS_POR_PAGINA);
  const [bodegaAdmins, setBodegaAdmins] = useState<{ almacen?: string; planta?: string }>({});
  const [errorReport, setErrorReport] = useState<ImportErrorReport | null>(null);
  const [fileName, setFileName] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [progress, setProgress] = useState(0);
  const [importStats, setImportStats] = useState({ created: 0, updated: 0, skipped: 0 });
  const { toast } = useToast();
  const [lectura, setLectura] = useState<LecturaTercol | null>(null);
  const [formatoAntiguo, setFormatoAntiguo] = useState(false);
  const { data: catalogo = [] } = usePuntosConteo();
  
  const { inventoryId } = useInventory();

  const resolucion = useMemo(() => resolverRepetidas(grupos, elecciones, tocadas), [grupos, elecciones, tocadas]);
  const parsedData = useMemo(
    () => [...libres, ...resolucion.insertar.map(f => f.loc)].sort((a, b) => a.rowNumber - b.rowNumber),
    [libres, resolucion],
  );
  const cambios = resolucion.cambios;
  const descartadas = cambios.filter(c => c.resultado === 'descartada').length;
  const gruposFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return q ? grupos.filter(g => g.referencia.toLowerCase().includes(q)) : grupos;
  }, [grupos, busqueda]);

  const elegir = (clave: string, eleccion: Eleccion) => {
    setElecciones(prev => ({ ...prev, [clave]: eleccion }));
    setTocadas(prev => new Set(prev).add(clave));
  };

  // Atajos: aplican a todos los grupos que se pueden cambiar (los que tienen conteos quedan fijos).
  const elegirEnTodas = (cual: 'primera' | 'ultima') => {
    const next: Record<string, Eleccion> = {};
    const marcadas = new Set<string>();
    for (const g of grupos) {
      if (g.bloqueado) continue;
      next[g.clave] = cual === 'primera' ? (g.existente ? 'existente' : 0) : g.filas.length - 1;
      marcadas.add(g.clave);
    }
    setElecciones(next);
    setTocadas(marcadas);
  };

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

  // Ubicación activa que ya existe por cada clave (referencia + bodega + bodega física) del archivo,
  // con sus datos y si ya tiene conteos o validación.
  const fetchExisting = async (
    refs: string[], claves: Set<string>, admins: { almacen?: string; planta?: string },
  ): Promise<Map<string, UbicacionExistente>> => {
    const found = new Map<string, UbicacionExistente & { ids: string[] }>();
    const batchSize = 100;
    for (let i = 0; i < refs.length; i += batchSize) {
      const batch = refs.slice(i, i + batchSize);
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase
          .from('locations')
          .select('id, master_reference, location_name, assigned_admin_id, punto_referencia, location_detail, subcategoria, metodo_conteo, observaciones, validated_at_round, created_at')
          .eq('inventory_id', inventoryId!)
          .eq('activo', true)
          .in('master_reference', batch)
          .order('created_at')
          .order('id')
          .range(from, from + 999);
        if (error) throw error;
        for (const row of data ?? []) {
          const bodega = row.assigned_admin_id === admins.almacen ? 'almacen' : row.assigned_admin_id === admins.planta ? 'planta' : null;
          const key = bodega ? claveUbicacion(row.master_reference, bodega, row.location_name) : null;
          if (!key || !claves.has(key)) continue;
          const prev = found.get(key);
          if (prev) {
            prev.ids.push(row.id);
            if (row.validated_at_round != null) prev.tieneConteos = true;
          } else {
            found.set(key, {
              id: row.id,
              ids: [row.id],
              punto_referencia: row.punto_referencia,
              location_detail: row.location_detail,
              subcategoria: row.subcategoria,
              metodo_conteo: row.metodo_conteo,
              observaciones: row.observaciones,
              tieneConteos: row.validated_at_round != null,
            });
          }
        }
        if ((data?.length ?? 0) < 1000) break;
      }
    }

    const porId = new Map<string, UbicacionExistente>();
    found.forEach(e => e.ids.forEach(id => porId.set(id, e)));
    const ids = [...porId.keys()];
    for (let i = 0; i < ids.length; i += batchSize) {
      const batch = ids.slice(i, i + batchSize);
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase
          .from('inventory_counts')
          .select('id, location_id')
          .in('location_id', batch)
          .order('id')
          .range(from, from + 999);
        if (error) throw error;
        for (const row of data ?? []) {
          const e = row.location_id ? porId.get(row.location_id) : undefined;
          if (e) e.tieneConteos = true;
        }
        if ((data?.length ?? 0) < 1000) break;
      }
    }
    return new Map([...found].map(([k, { ids: _ids, ...e }]) => [k, e]));
  };

  const downloadCambios = () => {
    const rows = cambios.map(c => {
      const d = c.fila ? c.fila.loc : c.grupo.existente!;
      return {
        Fila: c.fila ? c.fila.loc.rowNumber : 'Inventario',
        Referencia: c.grupo.referencia,
        Bodega: bodegaLabel(c.grupo.bodega),
        Ubicación: c.grupo.location_name,
        'Punto Referencia': d.punto_referencia ?? '',
        'Ubicación Detallada': d.location_detail ?? '',
        Subcategoría: d.subcategoria ?? '',
        'Método Conteo': d.metodo_conteo ?? '',
        Observaciones: d.observaciones ?? '',
        Resultado: RESULTADO_CAMBIO_LABEL[c.resultado],
        'Elegida por': ELEGIDA_POR_LABEL[c.elegidaPor],
      };
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Cambios');
    XLSX.writeFile(wb, 'Ubicaciones_lista_de_cambios.xlsx');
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
    setLectura(null);
    setFormatoAntiguo(false);
    setErrorReport(null);
    setWarnings([]);
    setLibres([]);
    setGrupos([]);
    setElecciones({});
    setTocadas(new Set());
    setBusqueda('');
    setVisibles(GRUPOS_POR_PAGINA);

    try {
      // Formato de TERCOL (hojas Almacen / Produccion / Producto terminado): la revisión la hace el servidor.
      const leido = leerLibroTercol(XLSX.read(await file.arrayBuffer(), { type: 'array' }));
      if (leido.formato === 'tercol') {
        setLectura(leido);
        setState('tercol');
        return;
      }
      setFormatoAntiguo(true);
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

      // Una referencia solo puede estar una vez por bodega física: cuando viene repetida
      // (en el archivo o contra el inventario) el usuario elige cuál queda como ubicación final.
      try {
        const filas: FilaImp[] = result.data.map(loc => ({
          loc,
          referencia: loc.master_reference,
          bodega: bodegaEfectiva(loc.bodega, masterInfo.get(loc.master_reference)),
          location_name: loc.location_name,
          activo: loc.activo,
        }));
        const claves = new Set<string>();
        for (const f of filas) {
          const clave = f.activo ? claveUbicacion(f.referencia, f.bodega, f.location_name) : null;
          if (clave) claves.add(clave);
        }
        const existing = await fetchExisting([...new Set(result.data.map(l => l.master_reference))], claves, admins);
        const agrupadas = agruparRepetidas(filas, existing);
        setLibres(agrupadas.libres.map(f => f.loc));
        setGrupos(agrupadas.grupos);
        setState(agrupadas.grupos.length > 0 ? 'resolving' : 'preview');
      } catch (dupError) {
        setErrorReport(createImportErrorReport(dupError, { stage: 'duplicados', fileName: file.name }));
        setState('error');
        return;
      }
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
    const toUpdate = resolucion.actualizar;
    const total = toCreate.length + toUpdate.length;

    if (total === 0) {
      setErrorReport(createImportErrorReport(null, {
        stage: 'duplicados',
        fileName,
        title: 'No hay ubicaciones nuevas para importar',
        summary: cambios.length > 0
          ? 'Todas las filas del archivo ya existen en el inventario o quedaron descartadas, y se eligió conservar las ubicaciones existentes.'
          : 'La plantilla no contiene ubicaciones válidas para importar.',
        action: cambios.length > 0
          ? 'Descarga la lista de cambios para revisarlas o vuelve a cargar el archivo y elige otra ubicación final.'
          : 'Revisa la plantilla y vuelve a seleccionarla.',
        items: cambios.filter(c => c.fila).map(c => `Fila ${c.fila!.loc.rowNumber} · ${c.grupo.referencia} · ${bodegaLabel(c.grupo.bodega)} · ${c.grupo.location_name} — ${RESULTADO_CAMBIO_LABEL[c.resultado].toLowerCase()}`),
      }));
      setState('error');
      return;
    }

    // Primero se actualizan las ubicaciones existentes elegidas para reemplazo.
    let updated = 0;
    for (const u of toUpdate) {
      const loc = u.fila.loc;
      const { error } = await supabase.rpc('actualizar_ubicacion_desde_importacion', {
        _location_id: u.existente.id,
        _datos: {
          punto_referencia: loc.punto_referencia,
          location_detail: loc.location_detail,
          subcategoria: loc.subcategoria,
          metodo_conteo: loc.metodo_conteo,
          observaciones: loc.observaciones,
          terminado: loc.terminado,
          archivo: fileName,
          fila: loc.rowNumber,
        },
      });
      if (error) {
        console.error('Error updating existing location:', error);
        const base = createImportErrorReport(error, {
          stage: 'guardado',
          fileName,
          rows: [{ rowNumber: loc.rowNumber, reference: loc.master_reference, bodega: bodegaLabel(u.grupo.bodega), location: loc.location_name }],
        });
        setErrorReport({
          ...base,
          title: 'No se pudo actualizar una ubicación que ya existe',
          summary: `${base.summary} Antes del error se actualizaron ${updated} ubicaciones existentes y no se creó ninguna nueva.`,
        });
        setState('error');
        if (updated > 0) onSuccess();
        return;
      }
      updated += 1;
      setProgress(Math.round((updated / total) * 100));
    }

    let processed = updated;
    let created = 0;
    let failedBatch: ParsedLocation[] = [];
    let failedBatchNumber = 0;
    const insertBatchSize = 500;
    const totalBatches = Math.ceil(toCreate.length / insertBatchSize);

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

    setImportStats({ created, updated, skipped: descartadas });
    setState('success');

    toast({
      title: 'Importación exitosa',
      description: [
        `${created} ubicaciones importadas`,
        updated > 0 ? `${updated} actualizadas` : '',
        grupos.length > 0 ? (grupos.length === 1 ? '1 repetida resuelta' : `${grupos.length} repetidas resueltas`) : '',
      ].filter(Boolean).join(' · '),
    });

    onSuccess();
  };

  const resetState = () => {
    setState('idle');
    setLibres([]);
    setGrupos([]);
    setElecciones({});
    setTocadas(new Set());
    setBusqueda('');
    setVisibles(GRUPOS_POR_PAGINA);
    setErrorReport(null);
    setLectura(null);
    setFormatoAntiguo(false);
    setFileName('');
    setWarnings([]);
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
            <Button variant="outline" onClick={() => descargarPlantillaTercol(catalogo.filter(c => c.activo))}>
              <Download className="w-4 h-4 mr-2" />
              Descargar Plantilla
            </Button>
          </div>

          <div className="bg-muted/50 rounded-lg p-4 text-sm space-y-1 text-muted-foreground">
            <p className="font-medium text-foreground">Cómo llenar la plantilla</p>
            <p>La hoja define dónde se audita: <strong>Almacen</strong>, <strong>Produccion</strong> (Planta) o <strong>Producto terminado</strong>.</p>
            <p><strong>Bodega</strong> es la bodega física (Bodega 1, Bodega 3…) y <strong>Ubicación</strong> el punto dentro de ella (S, T, AB…).</p>
            <p><strong>Metodo de conteo</strong>: UNA A UNA, POR LIOS, TARADO o MEDIDO. <strong>Lio de conteo</strong>: unidades por lío.</p>
            <p>Las filas sin Bodega o sin Ubicación no se cargan y quedan como pendientes de ubicar. Puedes subir el archivo por partes, varias veces.</p>
            <p>Los costos y la Nota se ignoran. Nunca se eliminan ubicaciones ni conteos.</p>
          </div>
        </>
      )}

      {state === 'tercol' && lectura && (
        <UbicacionesTercolImport lectura={lectura} fileName={fileName} onSuccess={onSuccess} onClose={onClose} onReset={resetState} />
      )}

      {formatoAntiguo && state !== 'idle' && state !== 'tercol' && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-lg p-3 text-sm flex gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <p>Este archivo usa el <strong>formato antiguo</strong> (una hoja con Bodega = Almacén o Planta). Se procesa como antes; para método y lío de conteo usa la plantilla nueva.</p>
        </div>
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
          {cambios.length > 0 && (
            <Button variant="outline" onClick={downloadCambios} className="w-full">
              <Download className="w-4 h-4 mr-2" />
              Descargar lista de cambios
            </Button>
          )}
          <Button variant="outline" onClick={resetState} className="w-full">
            Intentar de nuevo
          </Button>
        </div>
      )}

      {/* Estado: Referencias repetidas */}
      {state === 'resolving' && (
        <>
          <div className="space-y-1">
            <p className="font-medium text-foreground">Referencias repetidas</p>
            <p className="text-sm text-muted-foreground">
              Una referencia solo puede estar una vez por bodega física. Elige en cada una cuál queda como ubicación final;
              si no cambias nada, queda la primera.
            </p>
          </div>

          <div className="flex gap-2 flex-wrap items-center">
            <Badge variant="outline" className="bg-yellow-500/10 text-yellow-600 border-yellow-500/30">
              {grupos.length} {grupos.length === 1 ? 'grupo repetido' : 'grupos repetidos'} · {tocadas.size} ya revisados
            </Badge>
            <Button type="button" variant="outline" size="sm" onClick={() => elegirEnTodas('primera')}>
              Usar la primera en todas
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => elegirEnTodas('ultima')}>
              Usar la última en todas
            </Button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={busqueda}
              onChange={e => { setBusqueda(e.target.value); setVisibles(GRUPOS_POR_PAGINA); }}
              placeholder="Buscar referencia"
              aria-label="Buscar referencia repetida"
              className="pl-9"
            />
          </div>

          <div className="max-h-[45vh] overflow-y-auto space-y-3 pr-1">
            {gruposFiltrados.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-4">No se encontraron referencias repetidas con esa búsqueda.</p>
            )}
            {gruposFiltrados.slice(0, visibles).map(g => {
              const actual = eleccionEfectiva(g, elecciones[g.clave]);
              const opciones: Array<{ value: string; titulo: string; d: Pick<UbicacionExistente, 'punto_referencia' | 'location_detail' | 'subcategoria' | 'metodo_conteo' | 'observaciones'> }> = [
                ...(g.existente ? [{ value: 'existente', titulo: 'Ya está en el inventario', d: g.existente }] : []),
                ...g.filas.map((f, i) => ({ value: String(i), titulo: `Fila ${f.loc.rowNumber} del archivo`, d: f.loc })),
              ];
              return (
                <div key={g.clave} className="border rounded-lg p-3 space-y-2" data-testid={`grupo-${g.clave}`}>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-foreground break-all">{g.referencia}</span>
                    <Badge variant="outline">{bodegaLabel(g.bodega)}</Badge>
                    <Badge variant="outline">{g.location_name}</Badge>
                    {tocadas.has(g.clave) && !g.bloqueado && <Badge variant="secondary">Revisada</Badge>}
                  </div>
                  {g.bloqueado && (
                    <p className="text-xs text-muted-foreground flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      La ubicación del inventario ya tiene conteos; no se puede cambiar y queda como ubicación final.
                    </p>
                  )}
                  <RadioGroup
                    value={String(actual)}
                    onValueChange={v => elegir(g.clave, v === 'existente' ? 'existente' : Number(v))}
                    disabled={g.bloqueado}
                    className="gap-2"
                  >
                    {opciones.map(o => {
                      const id = `${g.clave}-${o.value}`;
                      const elegida = String(actual) === o.value;
                      return (
                        <div
                          key={o.value}
                          className={`flex items-start gap-3 rounded-md border p-2 ${elegida ? 'border-primary bg-primary/5' : 'border-border'}`}
                        >
                          <RadioGroupItem value={o.value} id={id} className="mt-1" />
                          <Label htmlFor={id} className="flex-1 cursor-pointer font-normal space-y-1">
                            <span className="flex items-center gap-2 flex-wrap">
                              <span className="font-medium text-foreground">{o.titulo}</span>
                              {elegida && <Badge className="bg-primary">Ubicación final</Badge>}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              Punto: <span className="text-foreground">{o.d.punto_referencia || '—'}</span>
                              {' · '}Detalle: <span className="text-foreground">{o.d.location_detail || '—'}</span>
                              {' · '}Subcategoría: <span className="text-foreground">{o.d.subcategoria || '—'}</span>
                              {' · '}Método: <span className="text-foreground">{o.d.metodo_conteo || '—'}</span>
                              {o.d.observaciones ? <>{' · '}Obs.: <span className="text-foreground">{o.d.observaciones}</span></> : null}
                            </span>
                          </Label>
                        </div>
                      );
                    })}
                  </RadioGroup>
                </div>
              );
            })}
            {gruposFiltrados.length > visibles && (
              <Button type="button" variant="outline" size="sm" className="w-full" onClick={() => setVisibles(v => v + GRUPOS_POR_PAGINA)}>
                Mostrar más ({gruposFiltrados.length - visibles} restantes)
              </Button>
            )}
          </div>

          <div className="flex gap-3 justify-end">
            <Button variant="outline" onClick={resetState}>
              Cancelar
            </Button>
            <Button onClick={() => setState('preview')}>
              Continuar
            </Button>
          </div>
        </>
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
            {resolucion.actualizar.length > 0 && (
              <Badge variant="outline" className="bg-blue-500/10 text-blue-600 border-blue-500/30">
                {resolucion.actualizar.length} existentes a actualizar
              </Badge>
            )}
            {grupos.length > 0 && (
              <Badge variant="outline" className="bg-yellow-500/10 text-yellow-600 border-yellow-500/30">
                {grupos.length === 1 ? '1 repetida resuelta' : `${grupos.length} repetidas resueltas`}
              </Badge>
            )}
          </div>

          {grupos.length > 0 && (
            <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-lg p-3 text-sm space-y-2">
              <p className="font-medium text-foreground">
                {grupos.length === 1 ? '1 referencia venía repetida' : `${grupos.length} referencias venían repetidas`} en la misma bodega física: {descartadas === 1 ? '1 fila queda descartada' : `${descartadas} filas quedan descartadas`}
                {resolucion.actualizar.length > 0 ? ` y ${resolucion.actualizar.length} ubicaciones del inventario se actualizan con los datos del archivo` : ''}.
              </p>
              <div className="flex gap-2 flex-wrap">
                <Button variant="outline" size="sm" onClick={() => setState('resolving')}>
                  Revisar repetidas
                </Button>
                <Button variant="outline" size="sm" onClick={downloadCambios}>
                  <Download className="w-4 h-4 mr-2" />
                  Descargar lista de cambios
                </Button>
              </div>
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
            <Button onClick={handleImport} disabled={validCount + resolucion.actualizar.length === 0}>
              <MapPin className="w-4 h-4 mr-2" />
              {validCount > 0 || resolucion.actualizar.length === 0
                ? `Importar ${validCount} ubicaciones`
                : `Actualizar ${resolucion.actualizar.length} ubicaciones`}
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
              {grupos.length > 0 && (
                <Badge variant="outline">
                  {grupos.length === 1 ? '1 repetida resuelta' : `${grupos.length} repetidas resueltas`}
                </Badge>
              )}
            </div>
          </div>
          <div className="flex gap-3 justify-center flex-wrap">
            {cambios.length > 0 && (
              <Button variant="outline" onClick={downloadCambios}>
                <Download className="w-4 h-4 mr-2" />
                Descargar lista de cambios
              </Button>
            )}
            <Button onClick={onClose}>
              Cerrar
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default LocationsImport;
