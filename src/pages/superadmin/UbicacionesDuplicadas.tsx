import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as XLSX from 'xlsx';
import { toast } from 'sonner';
import { ChevronDown, ChevronRight, Download, ExternalLink, Loader2, RefreshCw, Undo2 } from 'lucide-react';
import AppLayout from '@/components/layout/AppLayout';
import ReadOnlyBanner from '@/components/shared/ReadOnlyBanner';
import { supabase } from '@/integrations/supabase/client';
import { useInventory } from '@/contexts/InventoryContext';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { descuadreColorClass, formatQty, formatSignedMoney, formatSignedQty } from '@/lib/format';
import {
  ACCION_LABEL, AccionSugerida, Decision, DupGrupo, DupPtGrupo, evaluarGrupo,
} from '@/lib/ubicacionesDuplicadas';

interface Reporte { grupos: DupGrupo[]; pt: DupPtGrupo[] }
interface Lote {
  id: string; created_at: string; total_grupos: number; ubicaciones_desactivadas: number;
  estado: string; revertido_at: string | null; motivo_reversion: string | null;
}
interface Resultado {
  lote_id: string; grupos: number; desactivadas: number;
  revalidadas: Array<{ referencia: string; bodega: string; estado: string | null }>;
  auditadas_con_cambio: Array<{ referencia: string; bodega: string; total_antes: number; total_despues: number }>;
}

const BODEGA_LABEL: Record<string, string> = { almacen: 'Almacén', planta: 'Planta', pt: 'PT' };
const ACCION_CLASS: Record<AccionSugerida, string> = {
  desactivar: 'bg-green-500/10 text-green-600 border-green-500/30 dark:text-green-400',
  requiere_decision: 'bg-yellow-500/10 text-yellow-700 border-yellow-500/30 dark:text-yellow-400',
  revision_manual: 'bg-red-500/10 text-red-600 border-red-500/30 dark:text-red-400',
};
const fecha = (v: string | null) => (v ? new Date(v).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const num = (v: number | null | undefined) => (v == null ? '—' : formatQty(Number(v)));
const errMsg = (e: unknown) => (e as { message?: string })?.message ?? String(e);

const UbicacionesDuplicadas: React.FC = () => {
  const { inventoryId, isReadOnly, inventory } = useInventory();
  const cache = useQueryClient();
  const [params, setParams] = useSearchParams();
  const bodega = params.get('bodega') ?? 'all';
  const familia = params.get('familia') ?? 'all';
  const accion = params.get('accion') ?? 'all';
  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value === 'all') next.delete(key); else next.set(key, value);
    setParams(next, { replace: true });
  };

  const [open, setOpen] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [decisiones, setDecisiones] = useState<Record<string, Decision>>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [revert, setRevert] = useState<string | null>(null);
  const [motivo, setMotivo] = useState('');

  const reporte = useQuery({
    queryKey: ['ubicaciones-duplicadas', inventoryId],
    enabled: !!inventoryId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('reporte_ubicaciones_duplicadas', { _inventory_id: inventoryId! });
      if (error) throw error;
      return data as unknown as Reporte;
    },
  });
  const lotes = useQuery({
    queryKey: ['depuracion-lotes', inventoryId],
    enabled: !!inventoryId,
    queryFn: async () => {
      const { data, error } = await supabase.from('depuracion_ubicaciones_lotes').select('*')
        .eq('inventory_id', inventoryId!).order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as Lote[];
    },
  });

  const filas = useMemo(() => (reporte.data?.grupos ?? []).map(g => ({ g, ev: evaluarGrupo(g, decisiones[g.clave]) })), [reporte.data, decisiones]);
  const visibles = filas.filter(({ g, ev }) =>
    (bodega === 'all' || g.bodega === bodega) && (familia === 'all' || g.familia === familia) && (accion === 'all' || ev.accion === accion));
  const ptVisibles = (bodega === 'all' || bodega === 'pt') && (familia === 'all' || familia === 'PT') && (accion === 'all' || accion === 'revision_manual')
    ? (reporte.data?.pt ?? []) : [];
  const listos = filas.filter(({ g, ev }) => selected.has(g.clave) && ev.decision);
  const resumen = (['almacen', 'planta'] as const).map(b => ({ b, n: filas.filter(f => f.g.bodega === b).length }));
  const impactoListos = listos.reduce((s, f) => s + f.ev.impactoValor, 0);

  const toggle = (set: Set<string>, key: string) => { const n = new Set(set); if (n.has(key)) n.delete(key); else n.add(key); return n; };
  const seleccionables = visibles.filter(f => f.ev.decision);
  const todos = seleccionables.length > 0 && seleccionables.every(f => selected.has(f.g.clave));

  const exportar = () => {
    const rows = filas.flatMap(({ g, ev }) => g.ubicaciones.map(u => ({
      Referencia: g.referencia, Familia: g.familia, Bodega: BODEGA_LABEL[g.bodega], 'Bodega física': g.location_name ?? '',
      Estado: g.estado ?? '', 'Ajuste de cierre vigente': g.ajuste_vigente ? 'SI' : 'NO',
      'Acción sugerida': ACCION_LABEL[ev.accion], Motivo: ev.motivo,
      Ganadora: u.id === g.ganadora_id ? 'SI' : 'NO', 'ID ubicación': u.id, Registrada: fecha(u.created_at),
      Punto: u.punto_referencia ?? '', Líder: u.lider ?? '',
      C1: u.c1, C2: u.c2, C3: u.c3, C4: u.c4, C5: u.c5, Validado: u.validado,
      'Costo U': g.costo_u, 'Impacto (und)': ev.impactoUnidades, 'Impacto ($)': ev.impactoValor,
    })));
    const pt = (reporte.data?.pt ?? []).flatMap(g => g.ubicaciones.map(u => ({
      Referencia: g.referencia, Piso: g.piso, UBIC: g.ubic, PRODC: u.prodc ?? '', Línea: u.linea ?? '', Líder: u.lider ?? '',
      Registrada: fecha(u.created_at), C1: u.c1, C2: u.c2, C3: u.c3, C4: u.c4, Validado: u.validado, 'ID ubicación': u.id,
    })));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Duplicadas MP-PP');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(pt.length ? pt : [{ Referencia: 'Sin posibles duplicados PT' }]), 'Posibles PT');
    XLSX.writeFile(wb, `Ubicaciones_duplicadas_${(inventory?.nombre ?? 'inventario').replace(/[^\w-]+/g, '_')}.xlsx`);
  };

  const depurar = async () => {
    if (!inventoryId || isReadOnly || busy || confirm !== 'DEPURAR' || !listos.length) return;
    setBusy(true);
    try {
      const payload = listos.map(({ g, ev }) => ({ clave: g.clave, ganadora_id: g.ganadora_id, decision: ev.decision, ubicaciones: g.ubicaciones.map(u => u.id) }));
      const { data, error } = await supabase.rpc('depurar_ubicaciones_duplicadas', { _inventory_id: inventoryId, _decisiones: payload as never });
      if (error) throw error;
      setResultado(data as unknown as Resultado);
      setSelected(new Set()); setConfirmOpen(false);
      toast.success('Depuración aplicada');
    } catch (e) { toast.error(errMsg(e)); }
    finally { setConfirm(''); setBusy(false); await cache.invalidateQueries(); }
  };
  const revertir = async () => {
    if (!revert || !motivo.trim() || busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('revertir_depuracion_ubicaciones', { _lote_id: revert, _motivo: motivo.trim() });
      if (error) throw error;
      toast.success('Lote revertido; las ubicaciones volvieron a su estado anterior');
      setRevert(null); setMotivo('');
    } catch (e) { toast.error(errMsg(e)); }
    finally { setBusy(false); await cache.invalidateQueries(); }
  };

  return (
    <AppLayout title="Ubicaciones duplicadas" subtitle="Una referencia, una sola vez por bodega física" showBackButton backPath="/dashboard">
      <div className="space-y-4">
        <ReadOnlyBanner />

        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge variant="outline">{filas.length} grupos duplicados</Badge>
          {resumen.map(r => <Badge key={r.b} variant="outline">{BODEGA_LABEL[r.b]}: {r.n}</Badge>)}
          <Badge variant="outline">Posibles PT: {reporte.data?.pt.length ?? 0}</Badge>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1"><Label>Bodega</Label>
            <Select value={bodega} onValueChange={v => setFilter('bodega', v)}>
              <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">Todas</SelectItem><SelectItem value="almacen">Almacén</SelectItem><SelectItem value="planta">Planta</SelectItem><SelectItem value="pt">PT</SelectItem></SelectContent>
            </Select></div>
          <div className="space-y-1"><Label>Familia</Label>
            <Select value={familia} onValueChange={v => setFilter('familia', v)}>
              <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">Todas</SelectItem><SelectItem value="MP">MP</SelectItem><SelectItem value="PP">PP</SelectItem><SelectItem value="PT">PT</SelectItem></SelectContent>
            </Select></div>
          <div className="space-y-1"><Label>Estado</Label>
            <Select value={accion} onValueChange={v => setFilter('accion', v)}>
              <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">Todos</SelectItem>
                {(Object.keys(ACCION_LABEL) as AccionSugerida[]).map(a => <SelectItem key={a} value={a}>{ACCION_LABEL[a]}</SelectItem>)}
              </SelectContent>
            </Select></div>
          <div className="ml-auto flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => reporte.refetch()} disabled={reporte.isFetching}><RefreshCw className="w-4 h-4 mr-2" />Actualizar</Button>
            <Button variant="outline" onClick={exportar} disabled={!reporte.data}><Download className="w-4 h-4 mr-2" />Exportar</Button>
            <Button onClick={() => { setConfirm(''); setConfirmOpen(true); }} disabled={isReadOnly || !listos.length}>Depurar seleccionados ({listos.length})</Button>
          </div>
        </div>

        {reporte.isLoading && <div className="py-10 text-center text-muted-foreground"><Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />Cargando reporte…</div>}
        {reporte.error && <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">{errMsg(reporte.error)}</div>}

        {reporte.data && (
          <div className="glass-card overflow-x-auto">
            <Table>
              <TableHeader><TableRow>
                <TableHead className="w-10"><Checkbox aria-label="Seleccionar todos" checked={todos} disabled={!seleccionables.length || isReadOnly}
                  onCheckedChange={v => setSelected(v ? new Set([...selected, ...seleccionables.map(f => f.g.clave)]) : new Set())} /></TableHead>
                <TableHead>Referencia</TableHead><TableHead>Bodega</TableHead><TableHead>Bodega física</TableHead><TableHead>Estado ref.</TableHead>
                <TableHead className="text-right">Ubic.</TableHead><TableHead>Acción sugerida</TableHead><TableHead>Decisión</TableHead>
                <TableHead className="text-right">Impacto (und)</TableHead><TableHead className="text-right">Impacto ($)</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {visibles.length === 0 && ptVisibles.length === 0 && <TableRow><TableCell colSpan={10} className="py-8 text-center text-muted-foreground">No hay ubicaciones duplicadas con estos filtros</TableCell></TableRow>}
                {visibles.map(({ g, ev }) => (
                  <React.Fragment key={g.clave}>
                    <TableRow>
                      <TableCell><Checkbox aria-label={`Seleccionar ${g.referencia}`} checked={selected.has(g.clave)} disabled={!ev.decision || isReadOnly} onCheckedChange={() => setSelected(toggle(selected, g.clave))} /></TableCell>
                      <TableCell className="font-medium whitespace-nowrap">
                        <button type="button" className="inline-flex items-center gap-1" onClick={() => setOpen(toggle(open, g.clave))} aria-expanded={open.has(g.clave)}>
                          {open.has(g.clave) ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}{g.referencia}
                        </button>
                        <Link to={`/superadmin/auditoria/${g.bodega}?familia=${g.familia}&q=${encodeURIComponent(g.referencia)}`} className="ml-2 inline-flex text-muted-foreground hover:text-foreground" aria-label={`Ver ${g.referencia} en auditoría`}><ExternalLink className="w-3.5 h-3.5" /></Link>
                      </TableCell>
                      <TableCell>{BODEGA_LABEL[g.bodega]} · {g.familia}</TableCell>
                      <TableCell>{g.location_name}</TableCell>
                      <TableCell className="capitalize">{g.estado}{g.ajuste_vigente && <Badge variant="outline" className="ml-2">Ajuste</Badge>}</TableCell>
                      <TableCell className="text-right">{g.ubicaciones.length}</TableCell>
                      <TableCell><Badge variant="outline" className={ACCION_CLASS[ev.accion]} title={ev.motivo}>{ACCION_LABEL[ev.accion]}</Badge></TableCell>
                      <TableCell>
                        {ev.accion === 'requiere_decision' ? (
                          <Select value={ev.decision ?? ''} onValueChange={v => setDecisiones({ ...decisiones, [g.clave]: v as Decision })} disabled={isReadOnly}>
                            <SelectTrigger className="h-8 w-36" aria-label={`Decisión para ${g.referencia}`}><SelectValue placeholder="Elegir…" /></SelectTrigger>
                            <SelectContent>{ev.permitidas.map(d => <SelectItem key={d} value={d}>{d === 'desactivar' ? 'Desactivar' : 'Fusionar'}</SelectItem>)}</SelectContent>
                          </Select>
                        ) : ev.accion === 'desactivar' ? 'Desactivar' : '—'}
                      </TableCell>
                      <TableCell className={`text-right ${descuadreColorClass(ev.impactoUnidades)}`}>{formatSignedQty(ev.impactoUnidades)}</TableCell>
                      <TableCell className={`text-right ${descuadreColorClass(ev.impactoValor)}`}>{formatSignedMoney(ev.impactoValor)}</TableCell>
                    </TableRow>
                    {open.has(g.clave) && (
                      <TableRow className="bg-muted/30 hover:bg-muted/30"><TableCell colSpan={10} className="p-3">
                        <p className="mb-2 text-xs text-muted-foreground">{ev.motivo}</p>
                        <Table>
                          <TableHeader><TableRow>
                            <TableHead>Ubicación</TableHead><TableHead>Registrada</TableHead><TableHead>Punto</TableHead><TableHead>Líder</TableHead>
                            {['C1', 'C2', 'C3', 'C4', 'C5', 'Validado'].map(h => <TableHead key={h} className="text-right">{h}</TableHead>)}<TableHead>Activo</TableHead>
                          </TableRow></TableHeader>
                          <TableBody>{g.ubicaciones.map(u => (
                            <TableRow key={u.id}>
                              <TableCell className="font-mono text-xs">{u.id.slice(0, 8)}{u.id === g.ganadora_id && <Badge className="ml-2">Ganadora</Badge>}</TableCell>
                              <TableCell className="whitespace-nowrap">{fecha(u.created_at)}</TableCell>
                              <TableCell>{u.punto_referencia || '—'}</TableCell><TableCell>{u.lider || 'Sin líder'}</TableCell>
                              {[u.c1, u.c2, u.c3, u.c4, u.c5, u.validado].map((v, i) => <TableCell key={i} className="text-right">{num(v)}</TableCell>)}
                              <TableCell>{u.activo ? 'Sí' : 'No'}</TableCell>
                            </TableRow>))}</TableBody>
                        </Table>
                      </TableCell></TableRow>
                    )}
                  </React.Fragment>
                ))}
                {ptVisibles.map(g => (
                  <TableRow key={`pt-${g.referencia}-${g.piso}-${g.ubic}`}>
                    <TableCell /><TableCell className="font-medium">{g.referencia}</TableCell><TableCell>PT · piso {g.piso}</TableCell><TableCell>{g.ubic || '—'}</TableCell>
                    <TableCell>—</TableCell><TableCell className="text-right">{g.ubicaciones.length}</TableCell>
                    <TableCell><Badge variant="outline">Posible duplicado PT</Badge></TableCell><TableCell>—</TableCell><TableCell /><TableCell />
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Lotes de depuración</h2>
          <div className="glass-card overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Fecha</TableHead><TableHead className="text-right">Grupos</TableHead><TableHead className="text-right">Ubicaciones desactivadas</TableHead><TableHead>Estado</TableHead><TableHead /></TableRow></TableHeader>
              <TableBody>
                {(lotes.data ?? []).length === 0 && <TableRow><TableCell colSpan={5} className="py-6 text-center text-muted-foreground">Aún no se ha depurado nada</TableCell></TableRow>}
                {(lotes.data ?? []).map(l => (
                  <TableRow key={l.id}>
                    <TableCell>{fecha(l.created_at)}</TableCell><TableCell className="text-right">{l.total_grupos}</TableCell>
                    <TableCell className="text-right">{l.ubicaciones_desactivadas}</TableCell>
                    <TableCell className="capitalize">{l.estado}{l.revertido_at && <span className="text-muted-foreground"> · {fecha(l.revertido_at)} · {l.motivo_reversion}</span>}</TableCell>
                    <TableCell className="text-right">{l.estado === 'aplicado' && !isReadOnly && <Button size="sm" variant="outline" onClick={() => { setMotivo(''); setRevert(l.id); }}><Undo2 className="w-4 h-4 mr-2" />Revertir</Button>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      </div>

      <Dialog open={confirmOpen} onOpenChange={v => !busy && setConfirmOpen(v)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Depurar {listos.length} grupos</DialogTitle>
            <DialogDescription>Las ubicaciones repetidas quedan inactivas con la nota "DUPLICADA"; no se borra ningún conteo y el lote se puede revertir.</DialogDescription></DialogHeader>
          <ul className="text-sm space-y-1">
            <li>Desactivar: {listos.filter(f => f.ev.decision === 'desactivar').length} grupos</li>
            <li>Fusionar: {listos.filter(f => f.ev.decision === 'fusionar').length} grupos</li>
            <li>Ubicaciones que quedan inactivas: {listos.reduce((s, f) => s + f.g.ubicaciones.length - 1, 0)}</li>
            <li>Impacto estimado en cantidad a montar: <span className={descuadreColorClass(impactoListos)}>{formatSignedMoney(impactoListos)}</span></li>
          </ul>
          <div className="space-y-1"><Label htmlFor="confirm-depurar">Escribe DEPURAR para confirmar</Label><Input id="confirm-depurar" value={confirm} onChange={e => setConfirm(e.target.value)} disabled={busy} /></div>
          <DialogFooter><Button variant="outline" disabled={busy} onClick={() => setConfirmOpen(false)}>Cancelar</Button><Button disabled={busy || confirm !== 'DEPURAR'} onClick={depurar}>{busy ? 'Aplicando…' : 'Depurar'}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!resultado} onOpenChange={v => !v && setResultado(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader><DialogTitle>Depuración aplicada</DialogTitle>
            <DialogDescription>{resultado?.grupos} grupos depurados · {resultado?.desactivadas} ubicaciones desactivadas</DialogDescription></DialogHeader>
          <div className="space-y-3 text-sm max-h-80 overflow-y-auto">
            <div><p className="font-medium">Referencias revalidadas ({resultado?.revalidadas.length ?? 0})</p>
              {resultado?.revalidadas.map(r => <p key={r.referencia + r.bodega}>{r.referencia} · {BODEGA_LABEL[r.bodega]} → {r.estado}</p>)}</div>
            <div><p className="font-medium">Auditadas cuyo total cambió, sin revalidar ({resultado?.auditadas_con_cambio.length ?? 0})</p>
              {resultado?.auditadas_con_cambio.map(r => <p key={r.referencia + r.bodega}>{r.referencia} · {BODEGA_LABEL[r.bodega]}: {formatQty(r.total_antes)} → {formatQty(r.total_despues)}</p>)}</div>
          </div>
          <DialogFooter><Button onClick={() => setResultado(null)}>Cerrar</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!revert} onOpenChange={v => !v && !busy && setRevert(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Revertir lote de depuración</DialogTitle>
            <DialogDescription>Las ubicaciones vuelven a quedar activas con sus conteos anteriores. Se rechaza si hubo cambios después de la depuración.</DialogDescription></DialogHeader>
          <div className="space-y-1"><Label htmlFor="motivo-revertir">Motivo</Label><Input id="motivo-revertir" value={motivo} onChange={e => setMotivo(e.target.value)} disabled={busy} /></div>
          <DialogFooter><Button variant="outline" disabled={busy} onClick={() => setRevert(null)}>Cancelar</Button><Button variant="destructive" disabled={busy || !motivo.trim()} onClick={revertir}>Revertir</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
};

export default UbicacionesDuplicadas;
