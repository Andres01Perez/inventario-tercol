import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, Download, Loader2, Upload } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatQty } from '@/lib/format';
import {
  type ProveedoresPreview,
  buildProveedoresPreview,
  descargarHojas,
  parseProveedoresExcel,
  previewTieneErrores,
} from '@/lib/aMontar';
import { fetchConteosProveedor, fetchMasterRefs } from '@/hooks/useAMontar';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  inventoryId: string;
  /** El inventario tiene Zona Proveedores: la hoja PROVEEDORES sale de allí y este listado no se usa. */
  zonaActiva?: boolean;
}

const ImportarProveedoresDialog: React.FC<Props> = ({ open, onOpenChange, inventoryId, zonaActiva = false }) => {
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<ProveedoresPreview | null>(null);
  const [busy, setBusy] = useState(false);

  const { data: actuales = [], isLoading } = useQuery({
    queryKey: ['conteos-proveedor', inventoryId],
    queryFn: () => fetchConteosProveedor(inventoryId),
  });

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const [rows, master] = await Promise.all([file.arrayBuffer().then(parseProveedoresExcel), fetchMasterRefs(inventoryId)]);
      if (rows.length === 0) throw new Error('El archivo no tiene filas');
      setPreview(buildProveedoresPreview(rows, master));
      setFileName(file.name);
    } catch (err) {
      setPreview(null);
      toast.error(err instanceof Error ? err.message : 'No se pudo leer el archivo');
    } finally {
      setBusy(false);
    }
  };

  const descargarVigente = () =>
    descargarHojas(
      [{
        nombre: 'PROVEEDORES',
        anchos: [22, 21, 20, 30],
        filas: [['REFERENCIA', 'CANTIDAD', 'PROVEEDOR', 'SOPORTE'], ...actuales.map((p) => [p.referencia, p.cantidad, p.proveedor, p.soporte ?? ''])],
      }],
      `Proveedores_vigente_${new Date().toISOString().slice(0, 10)}.xlsx`,
    );

  const descargarPlantilla = () =>
    descargarHojas(
      [{ nombre: 'PROVEEDORES', anchos: [22, 21, 20, 30], filas: [['REFERENCIA', 'CANTIDAD', 'PROVEEDOR', 'SOPORTE']] }],
      'Plantilla_Proveedores.xlsx',
    );

  const guardar = async () => {
    if (!preview || previewTieneErrores(preview) || preview.validas.length === 0) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('importar_conteos_proveedor', {
        _inventory_id: inventoryId,
        _filas: preview.validas.map((p) => ({
          referencia: p.referencia,
          cantidad: String(p.cantidad),
          proveedor: p.proveedor,
          soporte: p.soporte ?? '',
        })),
      });
      if (error) throw new Error(error.message);
      toast.success(`Proveedores guardados: ${data} filas`);
      queryClient.invalidateQueries({ queryKey: ['conteos-proveedor', inventoryId] });
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setBusy(false);
    }
  };

  const problemas = preview ? [...preview.noEncontradas, ...preview.invalidas, ...preview.repetidas].sort((a, b) => a.excelRow - b.excelRow) : [];
  const conErrores = preview ? previewTieneErrores(preview) : false;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Proveedores para A Montar</DialogTitle>
          <DialogDescription>
            Excel con las columnas REFERENCIA, CANTIDAD y PROVEEDOR (SOPORTE es opcional). Sale tal cual en la hoja
            PROVEEDORES de A Montar y no se suma a Almacén ni a Planta.
          </DialogDescription>
        </DialogHeader>

        {zonaActiva && (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-600" />
            <p>
              Este listado ya no se usa en este inventario: la hoja PROVEEDORES sale de lo validado en la Zona Proveedores.
              Solo sirve de respaldo para inventarios sin Zona Proveedores.{' '}
              <Link to="/superadmin/auditoria/proveedores" className="underline font-medium" onClick={() => onOpenChange(false)}>
                Ir a Auditoría Proveedores
              </Link>
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">
            {isLoading ? 'Consultando listado actual...' : `Listado actual: ${actuales.length} filas`}
          </span>
          {actuales.length > 0 && (
            <Button variant="outline" size="sm" onClick={descargarVigente}>
              <Download className="w-4 h-4 mr-2" />Descargar listado vigente
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={descargarPlantilla}>
            <Download className="w-4 h-4 mr-2" />Plantilla
          </Button>
        </div>

        <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={onFile} />
        <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={busy || zonaActiva}>
          {busy ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Upload className="w-4 h-4 mr-2" />}
          {fileName ? `Cambiar archivo (${fileName})` : 'Seleccionar archivo'}
        </Button>

        {preview && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
              <div className="rounded-lg border border-border p-2"><div className="text-muted-foreground">Válidas</div><div className="font-semibold">{preview.validas.length}</div></div>
              <div className="rounded-lg border border-border p-2"><div className="text-muted-foreground">No están en la maestra</div><div className="font-semibold">{preview.noEncontradas.length}</div></div>
              <div className="rounded-lg border border-border p-2"><div className="text-muted-foreground">Inválidas</div><div className="font-semibold">{preview.invalidas.length}</div></div>
              <div className="rounded-lg border border-border p-2"><div className="text-muted-foreground">Repetidas</div><div className="font-semibold">{preview.repetidas.length}</div></div>
            </div>

            {conErrores ? (
              <>
                <p className="flex items-center gap-2 text-sm text-destructive">
                  <AlertTriangle className="w-4 h-4" />Corrige estas filas en el Excel y vuelve a cargarlo. No se guardó nada.
                </p>
                <div className="max-h-[40vh] overflow-auto rounded-lg border border-border">
                  <Table>
                    <TableHeader><TableRow><TableHead>Fila</TableHead><TableHead>Referencia</TableHead><TableHead>Problema</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {problemas.map((p) => (
                        <TableRow key={`${p.excelRow}-${p.motivo}`}>
                          <TableCell>{p.excelRow}</TableCell>
                          <TableCell className="break-all">{p.referencia || '-'}</TableCell>
                          <TableCell>{p.motivo}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </>
            ) : (
              <>
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <CheckCircle2 className="w-4 h-4" />
                  {actuales.length > 0
                    ? `Al guardar se reemplazan las ${actuales.length} filas actuales por estas ${preview.validas.length}.`
                    : `Se guardarán ${preview.validas.length} filas.`}
                </p>
                <div className="max-h-[40vh] overflow-auto rounded-lg border border-border">
                  <Table>
                    <TableHeader><TableRow><TableHead>Referencia</TableHead><TableHead className="text-right">Cantidad</TableHead><TableHead>Proveedor</TableHead><TableHead>Soporte</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {preview.validas.slice(0, 200).map((p, i) => (
                        <TableRow key={`${p.referencia}-${p.proveedor}-${i}`}>
                          <TableCell className="break-all">{p.referencia}</TableCell>
                          <TableCell className="text-right">{formatQty(p.cantidad)}</TableCell>
                          <TableCell>{p.proveedor}</TableCell>
                          <TableCell>{p.soporte ?? ''}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                {preview.validas.length > 200 && <p className="text-xs text-muted-foreground">Se muestran las primeras 200 filas.</p>}
              </>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
          <Button onClick={guardar} disabled={busy || zonaActiva || !preview || conErrores || preview.validas.length === 0}>
            {actuales.length > 0 ? 'Reemplazar listado' : 'Guardar proveedores'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ImportarProveedoresDialog;
