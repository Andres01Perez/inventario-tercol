import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download, Loader2, Undo2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { descargarHojas, type Celda } from '@/lib/aMontar';
import { downloadBlob } from '@/lib/valorizacionExport';
import { descargarArchivoErp, erpRpc, fetchErpCargas, fetchErpDetalle, fetchErpExcluidos, mensajeErp, type ErpCarga } from '@/hooks/useErpCarga';
import { fetchProveedores } from '@/hooks/useProveedores';

const CAMPO: Record<string, string> = {
  control: 'Control', cant_alm: 'Cant.Alm', cant_pld: 'Cant.PLd', cant_plr: 'Cant.PLr', cant_za: 'Cant.ZA', cant_prov_d: 'Cant.ProvD', cant_prov_r: 'Cant.ProvR',
  cant_prov_pp: 'Proveedor (PP)', cant_total: 'Total', erp_ausente: 'No viene en ERP', cant_erp: 'Cantidad PT', erp_disponible: 'ERP disponible', erp_reservada: 'ERP reservada',
};
const TABLA: Record<string, string> = { inventory_master: 'Maestra MP/PP', pt_master: 'Maestra PT', prov_inventario: 'Zona Proveedores' };
const valor = (v: unknown): Celda => (v === null || v === undefined ? '' : typeof v === 'boolean' ? (v ? 'Sí' : 'No') : typeof v === 'number' ? v : String(v));
const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' });
const fechaCorta = (iso: string) => iso.split('-').reverse().join('/');

const ErpHistorial: React.FC<{ inventoryId: string; abierto: boolean }> = ({ inventoryId, abierto }) => {
  const queryClient = useQueryClient();
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [revertir, setRevertir] = useState<ErpCarga | null>(null);
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);

  const { data: cargas = [], isLoading, error } = useQuery({ queryKey: ['erp', 'cargas', inventoryId], queryFn: () => fetchErpCargas(inventoryId) });
  const ultimaAplicada = cargas.find((c) => c.estado === 'aplicada');

  const con = async (c: ErpCarga, accion: () => Promise<void>) => {
    setOcupada(c.id);
    try { await accion(); } catch (e) { toast.error(mensajeErp(e)); } finally { setOcupada(null); }
  };
  const bajarArchivo = (c: ErpCarga) => con(c, async () => {
    if (!c.archivo) throw new Error('Esta carga no guardó el archivo original');
    downloadBlob(await descargarArchivoErp(c.archivo), c.archivo_nombre ?? 'carga_erp.xlsx');
  });
  const bajarDetalle = (c: ErpCarga) => con(c, async () => {
    const [detalle, excluidos, provs] = await Promise.all([fetchErpDetalle(c.id), fetchErpExcluidos(c.id), fetchProveedores()]);
    const nombre = new Map(provs.map((p) => [p.id, p.nombre]));
    const conc = (c.conciliacion ?? []) as { referencia: string; familia: string; maestra: number; detalle: number; diferencia: number; porProveedor: { proveedor: string; total: number; fuera: boolean }[] }[];
    descargarHojas([
      { nombre: 'Cambios', anchos: [20, 26, 28, 10, 20, 16, 16, 12], filas: [['TABLA', 'REFERENCIA', 'PROVEEDOR', 'FAMILIA', 'CAMPO', 'VALOR ANTERIOR', 'VALOR NUEVO', 'INSERTADA'],
        ...detalle.map((d) => [TABLA[d.tabla] ?? d.tabla, d.referencia, d.proveedor_id ? nombre.get(d.proveedor_id) ?? '' : '', d.familia ?? '', CAMPO[d.campo] ?? d.campo, valor(d.valor_anterior), valor(d.valor_nuevo), d.insertada ? 'Sí' : ''])] },
      { nombre: 'Conciliación', anchos: [26, 10, 16, 18, 16, 60], filas: [['REFERENCIA', 'FAMILIA', 'MAESTRA', 'HOJA PROVEEDORES', 'DIFERENCIA', 'DETALLE POR PROVEEDOR'],
        ...conc.map((x) => [x.referencia, x.familia, x.maestra, x.detalle, x.diferencia, (x.porProveedor ?? []).map((p) => `${p.proveedor}: ${p.total}${p.fuera ? ' (fuera de auditoría)' : ''}`).join(' | ')])] },
      { nombre: 'Fuera de auditoría', anchos: [30, 26, 8, 14, 14, 14, 30], filas: [['PROVEEDOR', 'REFERENCIA', 'TIPO', 'DISPONIBLE', 'RESERVADA', 'TOTAL', 'MOTIVO'],
        ...excluidos.map((x) => [x.proveedor, x.referencia, x.tipo ?? '', Number(x.disponible), Number(x.reservada), Number(x.total), x.motivo])] },
    ], `Carga_ERP_detalle_${c.created_at.slice(0, 10)}.xlsx`);
  });
  const confirmarReversion = async () => {
    if (!revertir) return;
    setBusy(true);
    try {
      const r = await erpRpc<{ campos_restaurados: number }>('erp_carga_revertir', { _carga_id: revertir.id, _motivo: motivo });
      toast.success(`Carga revertida: ${r.campos_restaurados} ${r.campos_restaurados === 1 ? 'campo restaurado' : 'campos restaurados'}`);
      queryClient.invalidateQueries();
      setRevertir(null); setMotivo('');
    } catch (e) {
      toast.error(mensajeErp(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="glass-card p-4 space-y-3">
      <p className="font-medium text-foreground">Historial de cargas de este inventario</p>
      {error && <p className="text-sm text-destructive">No se pudo cargar el historial: {mensajeErp(error)}</p>}
      {isLoading ? <p className="text-sm text-muted-foreground">Cargando…</p> : cargas.length === 0 ? <p className="text-sm text-muted-foreground">Aún no hay cargas del ERP en este inventario.</p> : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table>
            <TableHeader><TableRow>
              <TableHead>Fecha</TableHead><TableHead>Modo</TableHead><TableHead>Archivo</TableHead><TableHead>Corte ERP</TableHead>
              <TableHead className="text-right">Campos cambiados</TableHead><TableHead>Estado</TableHead><TableHead className="text-right min-w-[300px]">Acciones</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {cargas.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="whitespace-nowrap">{fechaHora(c.created_at)}</TableCell>
                  <TableCell>{c.modo === 'nuevo' ? 'Inventario nuevo' : 'Actualizar ERP'}</TableCell>
                  <TableCell className="text-sm max-w-[260px]"><span className="block truncate" title={c.archivo_nombre ?? undefined}>{c.archivo_nombre ?? '—'}</span></TableCell>
                  <TableCell>{fechaCorta(c.fecha_corte)}</TableCell>
                  <TableCell className="text-right">{c.cambios}</TableCell>
                  <TableCell>
                    {c.estado === 'aplicada' ? <Badge variant="outline">Aplicada</Badge>
                      : <Badge variant="outline" className="border-amber-500/50 text-amber-700 dark:text-amber-400" title={c.motivo_reversion ?? undefined}>Revertida</Badge>}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap space-x-1">
                    <Button type="button" size="sm" variant="outline" disabled={!c.archivo || ocupada === c.id} onClick={() => bajarArchivo(c)}><Download className="h-3.5 w-3.5 mr-1" />Archivo</Button>
                    <Button type="button" size="sm" variant="outline" disabled={ocupada === c.id} onClick={() => bajarDetalle(c)}>
                      {ocupada === c.id ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Download className="h-3.5 w-3.5 mr-1" />}Detalle
                    </Button>
                    {abierto && c.id === ultimaAplicada?.id && c.modo === 'actualizar' && (
                      <Button type="button" size="sm" variant="outline" className="text-destructive border-destructive/40 hover:text-destructive" title="Revertir la última carga" onClick={() => setRevertir(c)}>
                        <Undo2 className="h-3.5 w-3.5 mr-1" />Revertir
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={!!revertir} onOpenChange={(o) => { if (!o) { setRevertir(null); setMotivo(''); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Revertir la última carga</DialogTitle>
            <DialogDescription>
              Se restauran solo los campos de ERP y los saldos de proveedores que cambió esta carga. Las referencias que la carga insertó no se borran: quedan con ERP 0
              y la marca "no viene en ERP". Se rechaza si algún dato cambió después de la carga.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label htmlFor="erp-revertir-motivo">Motivo *</Label>
            <Input id="erp-revertir-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRevertir(null)}>Cancelar</Button>
            <Button type="button" variant="destructive" disabled={!motivo.trim() || busy} onClick={confirmarReversion}>{busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}Revertir</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ErpHistorial;
