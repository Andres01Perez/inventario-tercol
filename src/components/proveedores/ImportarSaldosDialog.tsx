import React, { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download, Loader2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatQty } from '@/lib/format';
import { descargarHojas } from '@/lib/aMontar';
import { createImportErrorReport, type ImportErrorReport } from '@/lib/importErrors';
import { parseSaldosNago, type SaldoNagoFila } from '@/lib/provParser';
import { fetchCortesDeSesion, fetchProveedores, provRpc, type SaldosPreview } from '@/hooks/useProveedores';
import { diasEntreCortes, DIAS_TOLERANCIA_CORTE } from '@/lib/provValidacion';
import ProvErrorPanel from './ProvErrorPanel';
import CargaErpAviso from '@/components/erp/CargaErpAviso';

interface Props { open: boolean; onOpenChange: (o: boolean) => void; inventoryId: string }

const Dato: React.FC<{ titulo: string; valor: React.ReactNode; alerta?: boolean }> = ({ titulo, valor, alerta }) => (
  <div className={`rounded-lg border p-3 ${alerta ? 'border-amber-500/40 bg-amber-500/5' : 'border-border'}`}>
    <p className="text-xs text-muted-foreground">{titulo}</p>
    <p className="text-lg font-semibold text-foreground">{valor}</p>
  </div>
);

const ImportarSaldosDialog: React.FC<Props> = ({ open, onOpenChange, inventoryId }) => {
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fecha, setFecha] = useState('');
  const [archivo, setArchivo] = useState('');
  const [filas, setFilas] = useState<SaldoNagoFila[]>([]);
  const [erroresLectura, setErroresLectura] = useState<string[]>([]);
  const [preview, setPreview] = useState<SaldosPreview | null>(null);
  const [error, setError] = useState<{ report: ImportErrorReport; etapa: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const limpiar = () => { setArchivo(''); setFilas([]); setErroresLectura([]); setPreview(null); setError(null); };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    limpiar();
    setBusy(true);
    let etapa = 'Lectura del archivo Excel';
    try {
      const parsed = parseSaldosNago(await file.arrayBuffer());
      if (parsed.filas.length === 0 && parsed.errores.length === 0) throw new Error('El archivo no tiene filas de saldos.');
      etapa = 'Revisión contra la maestra';
      const p = await provRpc<SaldosPreview>('prov_previsualizar_saldos', { _inventory_id: inventoryId, _filas: parsed.filas });
      setArchivo(file.name); setFilas(parsed.filas); setErroresLectura(parsed.errores); setPreview(p);
    } catch (err) {
      setError({ etapa, report: createImportErrorReport(err, { stage: etapa.startsWith('Lectura') ? 'archivo' : 'referencias', fileName: file.name }) });
    } finally {
      setBusy(false);
    }
  };

  const aplicar = async () => {
    if (!preview || !fecha) return;
    setBusy(true);
    try {
      const r = await provRpc<{ aplicadas: number; proveedores_nuevos: number; sin_maestra: number }>('prov_importar_saldos', {
        _inventory_id: inventoryId, _fecha_corte: fecha, _filas: filas,
      });
      toast.success(`Saldos cargados: ${r.aplicadas} referencias por proveedor${r.proveedores_nuevos ? `, ${r.proveedores_nuevos} proveedores nuevos` : ''}`);
      queryClient.invalidateQueries({ queryKey: ['prov'] });
      limpiar();
      onOpenChange(false);
    } catch (err) {
      setError({ etapa: 'Guardado de saldos', report: createImportErrorReport(err, { stage: 'guardado', fileName: archivo, title: 'No se pudieron guardar los saldos' }) });
    } finally {
      setBusy(false);
    }
  };

  const descargarSinMaestra = () => preview && descargarHojas([{
    nombre: 'Fuera de la maestra', anchos: [8, 24, 34, 14],
    filas: [['FILA', 'REFERENCIA', 'PROVEEDOR', 'TOTAL'], ...preview.sin_maestra.map((s) => [s.fila, s.referencia, s.proveedor, Number(s.total)])],
  }], `Saldos_NAGO_fuera_de_maestra_${new Date().toISOString().slice(0, 10)}.xlsx`);

  const { data: catalogo = [] } = useQuery({ queryKey: ['prov', 'catalogo'], queryFn: fetchProveedores, enabled: open });
  const { data: cortesSesion = {} } = useQuery({ queryKey: ['prov', 'cortes-sesion', inventoryId], queryFn: () => fetchCortesDeSesion(inventoryId), enabled: open });
  const cortesLejanos = (preview && fecha ? preview.proveedores : []).flatMap((p) => {
    const prov = catalogo.find((c) => c.codigo_erp.trim().toUpperCase() === p.codigo.trim().toUpperCase());
    const sesion = prov ? cortesSesion[prov.id] : undefined;
    const dias = diasEntreCortes(fecha, sesion);
    return dias !== null && dias > DIAS_TOLERANCIA_CORTE ? [{ nombre: p.nombre, sesion: sesion as string, dias }] : [];
  });
  const nuevos = preview?.proveedores.filter((p) => p.nuevo) ?? [];
  const bloqueado = erroresLectura.length > 0 || (preview?.invalidas.length ?? 0) > 0;
  const puedeAplicar = !!preview && !!fecha && !bloqueado && preview.aplicables > 0 && !busy;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) limpiar(); onOpenChange(o); }}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Importar saldos NAGO</DialogTitle>
          <DialogDescription>
            Excel exportado de NAGO con las columnas id, idproveedor, proveedor, ref, tipo, disponible y reservado. Actualiza el catálogo de
            proveedores y el saldo ERP de cada referencia; no toca los conteos. Solo se carga en el inventario abierto; si vuelves a cargar
            el mismo archivo, se actualiza y no se duplica.
          </DialogDescription>
        </DialogHeader>

        <CargaErpAviso texto="Los saldos de proveedores ahora también entran con la hoja PROVEEDORES del archivo del ERP." />

        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="saldos-fecha">Fecha de corte *</Label>
            <Input id="saldos-fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="w-44" />
          </div>
          <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={onFile} />
          <Button type="button" variant="outline" onClick={() => fileRef.current?.click()} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Upload className="h-4 w-4 mr-2" />}
            {archivo ? 'Cambiar archivo' : 'Seleccionar archivo'}
          </Button>
          {archivo && <span className="text-sm text-muted-foreground">{archivo}</span>}
        </div>

        {error && <ProvErrorPanel report={error.report} etapa={error.etapa} />}

        {erroresLectura.length > 0 && (
          <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
            <p className="font-medium text-destructive">Hay {erroresLectura.length} filas que no se pueden leer. Corrige el archivo y vuelve a cargarlo.</p>
            <ul className="list-disc pl-5 text-xs mt-1 max-h-32 overflow-auto">{erroresLectura.slice(0, 100).map((e, i) => <li key={i}>{e}</li>)}</ul>
          </div>
        )}

        {preview && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
              <Dato titulo="Filas del archivo" valor={preview.total_filas} />
              <Dato titulo="Saldos a cargar" valor={preview.aplicables} />
              <Dato titulo="Proveedores nuevos" valor={nuevos.length} alerta={nuevos.length > 0} />
              <Dato titulo="Filas en 0" valor={preview.en_cero} />
              <Dato titulo="No son proveedores" valor={preview.excluidas} />
              <Dato titulo="Fuera de la maestra" valor={preview.sin_maestra_total} alerta={preview.sin_maestra_total > 0} />
            </div>

            {preview.excluidos_detalle.length > 0 && (
              <p className="text-sm text-muted-foreground">
                Excluidos por la lista "no son proveedores": {preview.excluidos_detalle.map((e) => `${e.proveedor} (${e.filas})`).join(', ')}.
              </p>
            )}
            {preview.repetidas > 0 && (
              <p className="text-sm text-muted-foreground">{preview.repetidas} combinaciones proveedor + referencia vienen en varias filas: se suman.</p>
            )}

            <div>
              <p className="text-sm font-medium mb-1">Totales por proveedor</p>
              <div className="max-h-64 overflow-auto rounded-lg border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Código</TableHead><TableHead>Proveedor</TableHead><TableHead className="text-right">Referencias</TableHead>
                      <TableHead className="text-right">Disponible</TableHead><TableHead className="text-right">Reservado</TableHead>
                      <TableHead className="text-right">Total</TableHead><TableHead className="text-right">Fuera de maestra</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.proveedores.map((p) => (
                      <TableRow key={p.codigo}>
                        <TableCell className="font-mono text-xs">{p.codigo}</TableCell>
                        <TableCell>{p.nombre} {p.nuevo && <Badge variant="outline" className="ml-1">Nuevo</Badge>}</TableCell>
                        <TableCell className="text-right">{p.referencias}</TableCell>
                        <TableCell className="text-right">{formatQty(Number(p.disponible))}</TableCell>
                        <TableCell className="text-right">{formatQty(Number(p.reservado))}</TableCell>
                        <TableCell className="text-right font-medium">{formatQty(Number(p.total))}</TableCell>
                        <TableCell className="text-right">{p.sin_maestra || ''}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>

            {cortesLejanos.length > 0 && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
                <p className="font-medium">Esta fecha de corte difiere en más de 7 días de la sesión de conteo ya registrada.</p>
                <ul className="list-disc pl-5 text-xs text-muted-foreground mt-1">
                  {cortesLejanos.map((c) => <li key={c.nombre}>{c.nombre}: conteo del {c.sesion.split('-').reverse().join('/')} ({c.dias} días)</li>)}
                </ul>
              </div>
            )}

            {preview.sin_maestra_total > 0 && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">{preview.sin_maestra_total} filas tienen referencias que no están en la maestra: no se cargan.</p>
                  <Button type="button" size="sm" variant="outline" onClick={descargarSinMaestra}><Download className="h-3.5 w-3.5 mr-1" />Descargar lista</Button>
                </div>
                <p className="text-xs text-muted-foreground break-words">
                  {preview.sin_maestra.slice(0, 40).map((s) => s.referencia).join(', ')}{preview.sin_maestra_total > 40 ? '…' : ''}
                </p>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button type="button" onClick={aplicar} disabled={!puedeAplicar}>
            {busy && preview ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
            {preview && !fecha ? 'Elige la fecha de corte' : `Importar ${preview?.aplicables ?? 0} saldos`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ImportarSaldosDialog;
