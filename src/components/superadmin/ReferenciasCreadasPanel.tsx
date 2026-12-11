import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { GitMerge } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useInventory } from '@/contexts/InventoryContext';
import { useAuth } from '@/contexts/AuthContext';
import { ReferenciaCreada, useReferenciasCreadas } from '@/hooks/useReferenciasCreadas';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { etiquetaNueva, normalizarReferencia } from '@/lib/referenciaNueva';
import { formatMoney, formatQty } from '@/lib/format';

interface Props {
  /** Qué referencias creadas mostrar. */
  familia: 'MP' | 'PP' | 'PT';
}

interface ResultadoFusion {
  destino: string; eliminada: string; ubicaciones_movidas: number;
  revalidadas: Array<{ bodega: string; estado: string | null }>;
  auditadas: Array<{ bodega: string; estado: string; aumento: number }>;
}

const BODEGA: Record<string, string> = { almacen: 'Almacén', planta: 'Planta', pt: 'PT' };
const fecha = (v: string | null) => (v ? new Date(v).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) : '—');

/** Referencias creadas durante el conteo, con la opción de fusionarlas con una existente. */
const ReferenciasCreadasPanel: React.FC<Props> = ({ familia }) => {
  const { inventoryId, isReadOnly } = useInventory();
  const { role } = useAuth();
  const cache = useQueryClient();
  const { data = [] } = useReferenciasCreadas(inventoryId, familia === 'PT' ? 'pt' : 'mppp', role === 'superadmin');
  const rows = data.filter(r => r.familia === familia);

  const [fusion, setFusion] = useState<ReferenciaCreada | null>(null);
  const [destino, setDestino] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);

  if (role !== 'superadmin' || rows.length === 0) return null;

  const fusionar = async () => {
    if (!fusion || !inventoryId || busy || confirm !== 'FUSIONAR' || !normalizarReferencia(destino)) return;
    setBusy(true);
    try {
      const args = { _inventory_id: inventoryId, _referencia_nueva: fusion.referencia, _referencia_destino: normalizarReferencia(destino) };
      const { data: res, error } = familia === 'PT'
        ? await supabase.rpc('fusionar_referencia_pt_creada', args)
        : await supabase.rpc('fusionar_referencia_creada', args);
      if (error) throw error;
      const r = res as unknown as ResultadoFusion;
      toast.success(`${r.eliminada} fusionada con ${r.destino}: ${r.ubicaciones_movidas} ubicaciones movidas`);
      r.revalidadas.forEach(x => toast.info(`${r.destino} · ${BODEGA[x.bodega]} revalidada: ${x.estado}`));
      r.auditadas.forEach(x => toast.warning(Number(x.aumento) > 0
        ? `${r.destino} ya estaba auditada en ${BODEGA[x.bodega]}: su cantidad a montar aumentó en ${formatQty(Number(x.aumento))}.`
        : `${r.destino} ya estaba auditada en ${BODEGA[x.bodega]}: use Re-validar en Auditoría para que las ubicaciones movidas cuenten.`,
        { duration: 12000 }));
      setFusion(null);
      await cache.invalidateQueries();
    } catch (e) {
      toast.error((e as { message?: string }).message ?? String(e), { duration: 12000 });
    } finally { setBusy(false); setConfirm(''); }
  };

  return (
    <section className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Creadas en conteo</h2>
        <Badge variant="outline">{rows.length}</Badge>
        <p className="text-sm text-muted-foreground">No venían en la maestra; complete su costo o fusiónelas con la referencia correcta.</p>
      </div>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Referencia</TableHead><TableHead>Descripción</TableHead><TableHead>Creada por</TableHead><TableHead>Fecha</TableHead>
            {familia !== 'PT' && <TableHead className="text-right">Costo unit.</TableHead>}<TableHead />
          </TableRow></TableHeader>
          <TableBody>
            {rows.map(r => (
              <TableRow key={r.referencia}>
                <TableCell className="font-medium whitespace-nowrap">{r.referencia}
                  <Badge variant="outline" className="ml-2 border-amber-500/40 text-amber-700 dark:text-amber-400">{familia === 'PT' ? 'Nueva' : etiquetaNueva(r.costo_u)}</Badge>
                </TableCell>
                <TableCell>{r.descripcion || '—'}</TableCell>
                <TableCell>{r.creada_por_nombre || '—'}</TableCell>
                <TableCell className="whitespace-nowrap">{fecha(r.creada_at)}</TableCell>
                {familia !== 'PT' && <TableCell className="text-right">{r.costo_u ? formatMoney(Number(r.costo_u)) : 'Sin costo'}</TableCell>}
                <TableCell className="text-right">
                  <Button size="sm" variant="outline" disabled={isReadOnly} onClick={() => { setDestino(''); setConfirm(''); setFusion(r); }}>
                    <GitMerge className="w-4 h-4 mr-2" />Fusionar
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!fusion} onOpenChange={v => !v && !busy && setFusion(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Fusionar {fusion?.referencia}</DialogTitle>
            <DialogDescription>
              Sus ubicaciones, conteos y cantidades validadas pasan a la referencia que indique{familia !== 'PT' ? ` (debe ser ${familia})` : ''}; {fusion?.referencia} se elimina y queda registro en el historial. No se puede deshacer.
            </DialogDescription></DialogHeader>
          <div className="space-y-1"><Label htmlFor="fusion-destino">Referencia existente</Label>
            <Input id="fusion-destino" value={destino} onChange={e => setDestino(e.target.value.toUpperCase())} disabled={busy} placeholder="Referencia correcta de la maestra" /></div>
          <div className="space-y-1"><Label htmlFor="fusion-confirm">Escribe FUSIONAR para confirmar</Label>
            <Input id="fusion-confirm" value={confirm} onChange={e => setConfirm(e.target.value)} disabled={busy} /></div>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setFusion(null)}>Cancelar</Button>
            <Button disabled={busy || confirm !== 'FUSIONAR' || !normalizarReferencia(destino)} onClick={fusionar}>{busy ? 'Fusionando…' : 'Fusionar'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
};

export default ReferenciasCreadasPanel;
