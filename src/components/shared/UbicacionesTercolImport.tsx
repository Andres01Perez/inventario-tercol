import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as XLSX from 'xlsx';
import { AlertCircle, AlertTriangle, CheckCircle2, Download, Loader2, Plus } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useInventory } from '@/contexts/InventoryContext';
import { useToast } from '@/hooks/use-toast';
import {
  ESTADO_LABEL, EstadoFila, filasReporte, HOJA_LABEL, HojaTercol, LecturaTercol, ResultadoFila, resumirPorHoja,
} from '@/lib/ubicacionesTercol';
import { textoMetodo } from '@/lib/metodoConteo';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface Props {
  lectura: LecturaTercol;
  fileName: string;
  onSuccess: () => void;
  onClose: () => void;
  onReset: () => void;
}

type Filtro = 'todos' | 'advertencias' | EstadoFila;
const POR_PAGINA = 100;

const ESTADO_CLASE: Record<EstadoFila, string> = {
  crear: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
  actualizar: 'bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30',
  sin_cambios: 'bg-muted text-muted-foreground border-border',
  pendiente: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30',
  repetida: 'bg-orange-500/15 text-orange-700 dark:text-orange-400 border-orange-500/30',
  error: 'bg-destructive/15 text-destructive border-destructive/30',
  no_procesada: 'bg-muted text-muted-foreground border-border',
};

const UbicacionesTercolImport: React.FC<Props> = ({ lectura, fileName, onSuccess, onClose, onReset }) => {
  const { role } = useAuth();
  const { inventoryId } = useInventory();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [hoja, setHoja] = useState<'todas' | HojaTercol>('todas');
  const [visibles, setVisibles] = useState(POR_PAGINA);
  const [aplicado, setAplicado] = useState<{ creadas: number; actualizadas: number; filas: ResultadoFila[] } | null>(null);

  const llamar = async (aplicar: boolean) => {
    const { data, error } = await supabase.rpc('ubicaciones_importar', {
      _inventory_id: inventoryId!,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      _filas: lectura.filas as any,
      _aplicar: aplicar,
      _archivo: fileName,
    });
    if (error) throw new Error(error.message);
    return data as unknown as { creadas: number; actualizadas: number; filas: ResultadoFila[] };
  };

  const previa = useQuery({
    queryKey: ['ubicaciones-importar-previa', inventoryId, fileName, lectura.filas.length],
    enabled: !!inventoryId && !aplicado,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    queryFn: () => llamar(false),
  });

  const aplicar = useMutation({
    mutationFn: () => llamar(true),
    onSuccess: (data) => {
      setAplicado(data);
      setFiltro('todos');
      ['admin-inventory', 'locations-responsables', 'pt-locations', 'filter-options-rpc'].forEach(k =>
        queryClient.invalidateQueries({ queryKey: [k] }));
      onSuccess();
    },
    onError: (e: Error) => toast({ title: 'No se pudo cargar', description: e.message, variant: 'destructive' }),
  });

  const filas = useMemo(() => aplicado?.filas ?? previa.data?.filas ?? [], [aplicado, previa.data]);
  const resumen = useMemo(() => resumirPorHoja(filas), [filas]);
  const fueraCatalogo = useMemo(() => {
    const m = new Map<string, { bodega: string; punto: string }>();
    filas.filter(f => f.fuera_catalogo && f.bodega && f.punto).forEach(f => m.set(`${f.bodega}|${f.punto}`, { bodega: f.bodega!, punto: f.punto! }));
    return [...m.values()];
  }, [filas]);

  const agregarCatalogo = useMutation({
    mutationFn: async () => {
      const nuevas = new Map<string, { bodega_fisica: string; punto: string }>();
      fueraCatalogo.forEach(({ bodega, punto }) => {
        nuevas.set(`${bodega}|`, { bodega_fisica: bodega, punto: '' });
        nuevas.set(`${bodega}|${punto}`, { bodega_fisica: bodega, punto });
      });
      for (const fila of nuevas.values()) {
        const { error } = await supabase.from('puntos_conteo').insert(fila);
        if (error && error.code !== '23505') throw new Error(error.message);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['puntos-conteo'] });
      previa.refetch();
      toast({ title: 'Catálogo actualizado' });
    },
    onError: (e: Error) => toast({ title: 'No se pudo agregar al catálogo', description: e.message, variant: 'destructive' }),
  });

  const filtradas = useMemo(() => filas.filter(f =>
    (hoja === 'todas' || f.hoja === hoja) &&
    (filtro === 'todos' || (filtro === 'advertencias' ? f.advertencias.length > 0 : f.estado === filtro))), [filas, filtro, hoja]);

  const total = (k: EstadoFila) => resumen.reduce((s, r) => s + r[k], 0);
  const cambios = total('crear') + total('actualizar');

  const descargarReporte = () => {
    const ws = XLSX.utils.json_to_sheet(filasReporte(filas));
    ws['!cols'] = [{ wch: 20 }, { wch: 7 }, { wch: 24 }, { wch: 24 }, { wch: 80 }, { wch: 16 }, { wch: 12 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Reporte');
    XLSX.writeFile(wb, `Reporte_ubicaciones_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  if (lectura.errores.length > 0) {
    return (
      <div className="space-y-4">
        <div className="bg-destructive/10 border border-destructive/30 rounded-lg p-4 flex gap-3">
          <AlertCircle className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
          <div className="space-y-1 text-sm">
            <p className="font-medium text-destructive">El archivo no se puede leer</p>
            {lectura.errores.map((e, i) => <p key={i}>{e}</p>)}
          </div>
        </div>
        <div className="flex justify-end"><Button variant="outline" onClick={onReset}>Elegir otro archivo</Button></div>
      </div>
    );
  }

  if (previa.isLoading) {
    return (
      <div className="text-center py-8">
        <Loader2 className="w-10 h-10 animate-spin text-primary mx-auto mb-3" />
        <p className="text-foreground">Revisando {lectura.filas.length.toLocaleString('es-CO')} filas…</p>
      </div>
    );
  }

  if (previa.isError && !aplicado) {
    return (
      <div className="space-y-4">
        <div className="bg-destructive/10 border border-destructive/30 rounded-lg p-4 flex gap-3">
          <AlertCircle className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-medium text-destructive">No se pudo revisar el archivo</p>
            <p>{(previa.error as Error).message}</p>
          </div>
        </div>
        <div className="flex justify-end"><Button variant="outline" onClick={onReset}>Elegir otro archivo</Button></div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {aplicado ? (
        <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-lg p-4 flex gap-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-medium text-foreground">Carga terminada</p>
            <p className="text-muted-foreground">
              {aplicado.creadas} {aplicado.creadas === 1 ? 'ubicación creada' : 'ubicaciones creadas'} y {aplicado.actualizadas} {aplicado.actualizadas === 1 ? 'actualizada' : 'actualizadas'}.
            </p>
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{fileName}</span> · {lectura.filas.length.toLocaleString('es-CO')} filas
          {lectura.ignoradas.length > 0 && <> · hojas que no se cargan: {lectura.ignoradas.join(', ')}</>}
        </p>
      )}

      {!aplicado && total('pendiente') > 0 && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-lg p-3 flex gap-3 text-sm">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <p>
            <strong>{total('pendiente').toLocaleString('es-CO')} filas están pendientes de ubicar</strong>: aún no tienen Bodega o Ubicación.
            No se cargan y no son un error; vuelve a subir el archivo cuando las completes.
          </p>
        </div>
      )}

      <div className="rounded-lg border overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Hoja</TableHead>
              <TableHead className="text-right">{aplicado ? 'Creadas' : 'A crear'}</TableHead>
              <TableHead className="text-right">{aplicado ? 'Actualizadas' : 'A actualizar'}</TableHead>
              <TableHead className="text-right">Sin cambios</TableHead>
              <TableHead className="text-right">Pendientes de ubicar</TableHead>
              <TableHead className="text-right">Advertencias</TableHead>
              <TableHead className="text-right">Errores</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {resumen.map(r => (
              <TableRow key={r.hoja}>
                <TableCell className="font-medium">
                  {HOJA_LABEL[r.hoja]}
                  {r.no_procesada > 0 && <span className="block text-xs text-muted-foreground font-normal">No procesada por tu rol</span>}
                  {r.repetida > 0 && <span className="block text-xs text-muted-foreground font-normal">{r.repetida} repetidas en el archivo</span>}
                </TableCell>
                <TableCell className="text-right">{r.crear}</TableCell>
                <TableCell className="text-right">{r.actualizar}</TableCell>
                <TableCell className="text-right">{r.sin_cambios}</TableCell>
                <TableCell className="text-right">{r.pendiente}</TableCell>
                <TableCell className="text-right">{r.advertencias}</TableCell>
                <TableCell className={`text-right ${r.error > 0 ? 'text-destructive font-medium' : ''}`}>{r.error}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {!aplicado && fueraCatalogo.length > 0 && (
        <div className="bg-muted/50 rounded-lg p-3 flex flex-wrap items-center gap-3 text-sm">
          <p className="flex-1 min-w-[220px]">
            {fueraCatalogo.length === 1 ? 'Hay 1 bodega o punto' : `Hay ${fueraCatalogo.length} bodegas o puntos`} que no están en el catálogo:{' '}
            <span className="text-muted-foreground">{fueraCatalogo.slice(0, 6).map(f => `${f.bodega} · ${f.punto}`).join(', ')}{fueraCatalogo.length > 6 ? '…' : ''}</span>
          </p>
          {role === 'superadmin' && (
            <Button size="sm" variant="outline" onClick={() => agregarCatalogo.mutate()} disabled={agregarCatalogo.isPending}>
              {agregarCatalogo.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Plus className="w-4 h-4 mr-2" />}
              Agregar al catálogo
            </Button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Select value={hoja} onValueChange={(v) => { setHoja(v as typeof hoja); setVisibles(POR_PAGINA); }}>
          <SelectTrigger className="w-44" aria-label="Hoja"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todas las hojas</SelectItem>
            {resumen.map(r => <SelectItem key={r.hoja} value={r.hoja}>{HOJA_LABEL[r.hoja]}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filtro} onValueChange={(v) => { setFiltro(v as Filtro); setVisibles(POR_PAGINA); }}>
          <SelectTrigger className="w-56" aria-label="Estado"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos los estados</SelectItem>
            {(Object.keys(ESTADO_LABEL) as EstadoFila[]).filter(k => total(k) > 0).map(k => (
              <SelectItem key={k} value={k}>{ESTADO_LABEL[k]} ({total(k)})</SelectItem>
            ))}
            <SelectItem value="advertencias">Con advertencias</SelectItem>
          </SelectContent>
        </Select>
        <span className="text-sm text-muted-foreground">{filtradas.length.toLocaleString('es-CO')} filas</span>
        <Button variant="outline" size="sm" className="ml-auto" onClick={descargarReporte}>
          <Download className="w-4 h-4 mr-2" />Descargar reporte
        </Button>
      </div>

      <div className="rounded-lg border max-h-[320px] overflow-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Hoja</TableHead>
              <TableHead>Fila</TableHead>
              <TableHead>Referencia</TableHead>
              <TableHead>Bodega · Ubicación</TableHead>
              <TableHead>Método</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead>Motivo</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtradas.slice(0, visibles).map(f => (
              <TableRow key={`${f.hoja}-${f.fila}`}>
                <TableCell className="whitespace-nowrap">{HOJA_LABEL[f.hoja]}</TableCell>
                <TableCell>{f.fila}</TableCell>
                <TableCell className="font-mono text-xs">{f.referencia}</TableCell>
                <TableCell className="whitespace-nowrap">{f.bodega || f.punto ? `${f.bodega ?? '—'} · ${f.punto ?? '—'}` : '—'}</TableCell>
                <TableCell className="whitespace-nowrap">{textoMetodo(f.metodo, f.lio) || '—'}</TableCell>
                <TableCell><Badge variant="outline" className={ESTADO_CLASE[f.estado]}>{ESTADO_LABEL[f.estado]}</Badge></TableCell>
                <TableCell className="text-xs text-muted-foreground min-w-[220px]">{[f.motivo, ...f.advertencias].filter(Boolean).join(' · ')}</TableCell>
              </TableRow>
            ))}
            {filtradas.length === 0 && (
              <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-6">No hay filas con ese filtro</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      {filtradas.length > visibles && (
        <div className="text-center">
          <Button variant="ghost" size="sm" onClick={() => setVisibles(v => v + POR_PAGINA)}>Ver más filas</Button>
        </div>
      )}

      <div className="flex justify-end gap-2 pt-2">
        {aplicado ? (
          <Button onClick={onClose}>Cerrar</Button>
        ) : (
          <>
            <Button variant="outline" onClick={onReset} disabled={aplicar.isPending}>Elegir otro archivo</Button>
            <Button onClick={() => aplicar.mutate()} disabled={cambios === 0 || aplicar.isPending}>
              {aplicar.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              {cambios === 0 ? 'No hay cambios para cargar' : `Cargar ${cambios} ${cambios === 1 ? 'ubicación' : 'ubicaciones'}`}
            </Button>
          </>
        )}
      </div>
    </div>
  );
};

export default UbicacionesTercolImport;
