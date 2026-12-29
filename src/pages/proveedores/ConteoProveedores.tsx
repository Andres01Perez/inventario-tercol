import React, { useEffect, useMemo, useState } from 'react';
import { rolVeErpProveedores, verComoExigeUsuario } from '@/lib/accesoRol';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2, Plus } from 'lucide-react';
import AppLayout from '@/components/layout/AppLayout';
import ReadOnlyBanner from '@/components/shared/ReadOnlyBanner';
import NuevaReferenciaCampos from '@/components/shared/NuevaReferenciaCampos';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/contexts/AuthContext';
import { useInventory } from '@/contexts/InventoryContext';
import { formatQty } from '@/lib/format';
import type { Familia } from '@/lib/referenciaNueva';
import { PROV_STATUS_CLASS, PROV_STATUS_LABEL, RONDA_LABEL } from '@/lib/provValidacion';
import {
  fetchProvCaptura, fetchProveedores, fetchAsignaciones, fetchSesiones, mensajeError, provRpc, subirSoporte, type ProvCapturaRow,
} from '@/hooks/useProveedores';

const fechaCorta = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : '—');

/** Celda de conteo: guarda sola al salir o con Enter. */
const CeldaConteo: React.FC<{
  fila: ProvCapturaRow; ronda: 1 | 2 | 3; habilitada: boolean; onGuardar: (ronda: number, valor: number) => Promise<void>;
}> = ({ fila, ronda, habilitada, onGuardar }) => {
  const actual = ronda === 1 ? fila.c1 : ronda === 2 ? fila.c2 : fila.c3;
  const [valor, setValor] = useState(actual === null ? '' : String(actual));
  const [guardando, setGuardando] = useState(false);
  useEffect(() => { setValor(actual === null ? '' : String(actual)); }, [actual]);

  const guardar = async () => {
    const t = valor.trim();
    if (t === '') { setValor(actual === null ? '' : String(actual)); return; }
    const num = Number(t.replace(',', '.'));
    if (!Number.isFinite(num) || num < 0) { toast.error('La cantidad debe ser un número igual o mayor que cero'); setValor(actual === null ? '' : String(actual)); return; }
    if (num === actual) return;
    setGuardando(true);
    try { await onGuardar(ronda, num); } finally { setGuardando(false); }
  };

  return (
    <div className="flex items-center justify-end gap-1">
      {guardando && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
      <Input
        inputMode="decimal" value={valor} disabled={!habilitada || guardando} className="h-8 w-24 text-right"
        aria-label={`${RONDA_LABEL[ronda]} de ${fila.referencia}`}
        onChange={(e) => setValor(e.target.value)} onBlur={guardar}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      />
    </div>
  );
};

const ConteoProveedores: React.FC = () => {
  const { role, user, soloLectura } = useAuth();
  const { inventoryId, isReadOnly } = useInventory();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const proveedorId = params.get('proveedor') ?? '';
  const sesionId = params.get('sesion') ?? '';
  const texto = params.get('q') ?? '';
  const poner = (cambios: Record<string, string>) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    Object.entries(cambios).forEach(([k, v]) => { if (v) next.set(k, v); else next.delete(k); });
    return next;
  }, { replace: true });

  const esSuper = role === 'superadmin';
  const [nuevaSesion, setNuevaSesion] = useState(false);
  const [agregar, setAgregar] = useState(false);

  const { data: proveedores = [], isLoading: cargandoProv } = useQuery({ queryKey: ['prov', 'catalogo'], queryFn: fetchProveedores });
  // En modo "Ver como" los datos se leen con permisos de superadmin: aquí se filtran como los vería ese líder.
  const comoLider = soloLectura && verComoExigeUsuario(role);
  const esLiderProv = role === 'lider_proveedores';
  const { data: asignaciones = [] } = useQuery({ queryKey: ['prov', 'asignaciones'], queryFn: fetchAsignaciones, enabled: comoLider });
  const activos = proveedores.filter((p) => p.activo && (!comoLider || asignaciones.some((a) => a.proveedor_id === p.id && a.supervisor_id === user?.id)));
  const proveedor = activos.find((p) => p.id === proveedorId) ?? null;

  const { data: sesiones = [] } = useQuery({
    queryKey: ['prov', 'sesiones', inventoryId, proveedorId],
    enabled: !!inventoryId && !!proveedor,
    queryFn: () => fetchSesiones(inventoryId!, proveedorId),
  });
  const sesion = sesiones.find((s) => s.id === sesionId) ?? sesiones[0] ?? null;

  const { data: filas = [], isLoading, error } = useQuery({
    queryKey: ['prov', 'captura', inventoryId, proveedorId],
    enabled: !!inventoryId && !!proveedor,
    queryFn: () => fetchProvCaptura(inventoryId!, proveedorId),
    staleTime: 0,
  });

  const visibles = useMemo(() => {
    const q = texto.trim().toUpperCase();
    return filas.filter((f) => !q || f.referencia.toUpperCase().includes(q) || (f.descripcion ?? '').toUpperCase().includes(q));
  }, [filas, texto]);
  const verErp = rolVeErpProveedores(role) && filas.some((f) => f.erp_total !== null);
  const refrescar = () => queryClient.invalidateQueries({ queryKey: ['prov'] });

  const guardarConteo = (fila: ProvCapturaRow) => async (ronda: number, valor: number) => {
    try {
      const r = await provRpc<{ status: string; cantidad: number | null; motivo: string | null }>('prov_guardar_conteo', { _id: fila.id, _ronda: ronda, _cantidad: valor });
      if (r.status === 'auditado') toast.success(`${fila.referencia}: auditada con ${formatQty(Number(r.cantidad))} (${r.motivo})`);
      else if (r.status === 'conflicto') toast.warning(`${fila.referencia}: los conteos no coinciden, pasa a conteo 3`);
      else toast.success(`${fila.referencia}: conteo ${ronda} guardado`);
    } catch (e) {
      toast.error(mensajeError(e));
    } finally {
      await queryClient.invalidateQueries({ queryKey: ['prov', 'captura', inventoryId, proveedorId] });
      queryClient.invalidateQueries({ queryKey: ['prov', 'auditoria'] });
    }
  };

  const cerrada = (f: ProvCapturaRow) => f.status === 'auditado' || f.status === 'cerrado_forzado';
  const habilitada = (f: ProvCapturaRow, ronda: number) => !isReadOnly && (esSuper || (!cerrada(f) && (ronda < 3 || f.status === 'conflicto')));

  return (
    <AppLayout title="Conteo de Proveedores" subtitle="MP y PP en poder de proveedores" showBackButton={!esLiderProv} backPath="/gestion-operativa" fullWidth>
      <div className="space-y-4">
        <ReadOnlyBanner />

        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="sel-proveedor">Proveedor</Label>
            <Select value={proveedor?.id ?? ''} onValueChange={(v) => poner({ proveedor: v, sesion: '', q: '' })}>
              <SelectTrigger id="sel-proveedor" className="w-72"><SelectValue placeholder={cargandoProv ? 'Cargando…' : 'Elige un proveedor'} /></SelectTrigger>
              <SelectContent>{activos.map((p) => <SelectItem key={p.id} value={p.id}>{p.nombre}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {proveedor && (
            <>
              <div className="space-y-1">
                <Label htmlFor="sel-sesion">Sesión</Label>
                <Select value={sesion?.id ?? ''} onValueChange={(v) => poner({ sesion: v })} disabled={sesiones.length === 0}>
                  <SelectTrigger id="sel-sesion" className="w-64"><SelectValue placeholder="Sin sesiones" /></SelectTrigger>
                  <SelectContent>
                    {sesiones.map((s) => <SelectItem key={s.id} value={s.id}>Corte {fechaCorta(s.fecha_corte)}{s.tipo_inventario ? ` · ${s.tipo_inventario}` : ''}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              {!isReadOnly && <Button type="button" variant="outline" onClick={() => setNuevaSesion(true)}>{sesion ? 'Editar o crear sesión' : 'Nueva sesión'}</Button>}
              {!isReadOnly && <Button type="button" className="ml-auto" onClick={() => setAgregar(true)}><Plus className="h-4 w-4 mr-2" />Agregar Referencia</Button>}
            </>
          )}
        </div>

        {!cargandoProv && activos.length === 0 && (
          <p className="rounded-xl border border-dashed border-border bg-muted/30 p-6 text-sm text-muted-foreground">
            {esSuper ? 'No hay proveedores activos.' : 'Aún no tienes proveedores asignados. Pídeselo al superadmin.'}
          </p>
        )}

        {sesion && (
          <p className="text-sm text-muted-foreground">
            Inventario del {fechaCorta(sesion.fecha_inventario)} · {sesion.hora_inicio?.slice(0, 5) ?? '—'} a {sesion.hora_fin?.slice(0, 5) ?? '—'} ·
            Delegado TERCOL: {sesion.delegado_tercol ?? '—'} · Delegado del proveedor: {sesion.delegado_proveedor ?? '—'}
          </p>
        )}

        {proveedor && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Input value={texto} onChange={(e) => poner({ q: e.target.value })} placeholder="Buscar referencia" className="w-64" aria-label="Buscar referencia" />
              {texto && <Button type="button" variant="ghost" size="sm" onClick={() => poner({ q: '' })}>Limpiar</Button>}
              <span className="text-sm text-muted-foreground">{visibles.length} de {filas.length} referencias</span>
            </div>
            <p className="text-xs text-muted-foreground">
              El conteo 1 se digita del reporte del proveedor; el 2 y el 3 son de TERCOL. Cada cantidad se guarda al salir de la casilla. El conteo 3 se habilita cuando el 1 y el 2 no coinciden.
            </p>
            {error && <p className="text-sm text-destructive">No se pudo cargar: {mensajeError(error)}</p>}

            <div className="glass-card overflow-x-auto">
              <Table>
                <TableHeader><TableRow>
                  <TableHead className="min-w-[200px]">Referencia</TableHead><TableHead>Fam.</TableHead><TableHead>U.M.</TableHead>
                  {verErp && <TableHead className="text-right">ERP</TableHead>}
                  <TableHead className="text-right">C1 Proveedor</TableHead><TableHead className="text-right">C2 TERCOL</TableHead><TableHead className="text-right">C3 TERCOL</TableHead>
                  <TableHead className="text-right">Validado</TableHead><TableHead>Estado</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {isLoading && <TableRow><TableCell colSpan={9} className="text-center text-muted-foreground py-8">Cargando…</TableCell></TableRow>}
                  {!isLoading && visibles.length === 0 && (
                    <TableRow><TableCell colSpan={9} className="text-center text-muted-foreground py-8">
                      {filas.length === 0 ? 'Este proveedor aún no tiene referencias en el inventario.' : 'No se encontraron resultados.'}
                    </TableCell></TableRow>
                  )}
                  {visibles.map((f) => (
                    <TableRow key={f.id}>
                      <TableCell>
                        <p className="font-mono text-sm break-all">{f.referencia}</p>
                        <p className="text-xs text-muted-foreground">{f.descripcion}</p>
                        {f.origen_ref === 'creada_en_conteo' && <Badge variant="outline" className="text-[10px] mt-0.5">Nueva</Badge>}
                      </TableCell>
                      <TableCell>{f.material_type}</TableCell>
                      <TableCell>{f.um ?? '—'}{f.factor_um !== 1 && <span className="text-xs text-muted-foreground"> ×{f.factor_um}</span>}</TableCell>
                      {verErp && <TableCell className="text-right">{f.erp_total === null ? '—' : formatQty(f.erp_total)}</TableCell>}
                      {([1, 2, 3] as const).map((r) => (
                        <TableCell key={r}><CeldaConteo fila={f} ronda={r} habilitada={habilitada(f, r)} onGuardar={guardarConteo(f)} /></TableCell>
                      ))}
                      <TableCell className="text-right font-medium" title={f.motivo ?? undefined}>{f.validado === null ? '—' : formatQty(f.validado)}</TableCell>
                      <TableCell><Badge variant="outline" className={PROV_STATUS_CLASS[f.status]}>{PROV_STATUS_LABEL[f.status] ?? f.status}</Badge></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </div>

      {proveedor && inventoryId && nuevaSesion && (
        <SesionDialog inventoryId={inventoryId} proveedorId={proveedor.id} base={sesion} onClose={(id) => { setNuevaSesion(false); if (id) { poner({ sesion: id }); refrescar(); } }} />
      )}
      {proveedor && inventoryId && agregar && (
        <AgregarDialog inventoryId={inventoryId} proveedorId={proveedor.id} proveedor={proveedor.nombre} onClose={(ok) => { setAgregar(false); if (ok) refrescar(); }} />
      )}
    </AppLayout>
  );
};

const SesionDialog: React.FC<{
  inventoryId: string; proveedorId: string; base: { fecha_corte: string; fecha_inventario: string | null; hora_inicio: string | null; hora_fin: string | null;
    tipo_inventario: string | null; delegado_tercol: string | null; delegado_proveedor: string | null } | null;
  onClose: (id?: string) => void;
}> = ({ inventoryId, proveedorId, base, onClose }) => {
  const [d, setD] = useState({
    fecha_corte: base?.fecha_corte ?? '', fecha_inventario: base?.fecha_inventario ?? '', hora_inicio: base?.hora_inicio?.slice(0, 5) ?? '', hora_fin: base?.hora_fin?.slice(0, 5) ?? '',
    tipo_inventario: base?.tipo_inventario ?? '', delegado_tercol: base?.delegado_tercol ?? '', delegado_proveedor: base?.delegado_proveedor ?? '',
  });
  const [archivo, setArchivo] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const campo = (k: keyof typeof d) => (e: React.ChangeEvent<HTMLInputElement>) => setD({ ...d, [k]: e.target.value });

  const guardar = async () => {
    setBusy(true);
    try {
      const archivo_soporte = archivo ? await subirSoporte(proveedorId, archivo) : '';
      const id = await provRpc<string>('prov_guardar_sesion', { _inventory_id: inventoryId, _proveedor_id: proveedorId, _datos: { ...d, archivo_soporte } });
      toast.success('Sesión guardada');
      onClose(id);
    } catch (e) {
      toast.error(mensajeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Sesión de inventario</DialogTitle>
          <DialogDescription>Hay una sesión por fecha de corte. Si la fecha de corte ya existe, se actualizan sus datos.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1"><Label htmlFor="ses-corte">Fecha de corte *</Label><Input id="ses-corte" type="date" value={d.fecha_corte} onChange={campo('fecha_corte')} /></div>
          <div className="space-y-1"><Label htmlFor="ses-inv">Fecha de inventario</Label><Input id="ses-inv" type="date" value={d.fecha_inventario} onChange={campo('fecha_inventario')} /></div>
          <div className="space-y-1"><Label htmlFor="ses-ini">Hora de inicio</Label><Input id="ses-ini" type="time" value={d.hora_inicio} onChange={campo('hora_inicio')} /></div>
          <div className="space-y-1"><Label htmlFor="ses-fin">Hora de fin</Label><Input id="ses-fin" type="time" value={d.hora_fin} onChange={campo('hora_fin')} /></div>
          <div className="space-y-1 col-span-2"><Label htmlFor="ses-tipo">Tipo de inventario</Label><Input id="ses-tipo" value={d.tipo_inventario} onChange={campo('tipo_inventario')} /></div>
          <div className="space-y-1"><Label htmlFor="ses-dt">Delegado TERCOL</Label><Input id="ses-dt" value={d.delegado_tercol} onChange={campo('delegado_tercol')} /></div>
          <div className="space-y-1"><Label htmlFor="ses-dp">Delegado del proveedor</Label><Input id="ses-dp" value={d.delegado_proveedor} onChange={campo('delegado_proveedor')} /></div>
          <div className="space-y-1 col-span-2"><Label htmlFor="ses-arch">Archivo de soporte (planilla firmada)</Label><Input id="ses-arch" type="file" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} /></div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onClose()}>Cancelar</Button>
          <Button type="button" onClick={guardar} disabled={busy || !d.fecha_corte}>{busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}Guardar sesión</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const AgregarDialog: React.FC<{ inventoryId: string; proveedorId: string; proveedor: string; onClose: (ok?: boolean) => void }> = ({ inventoryId, proveedorId, proveedor, onClose }) => {
  const [referencia, setReferencia] = useState('');
  const [um, setUm] = useState('');
  const [nueva, setNueva] = useState(false);
  const [familia, setFamilia] = useState<Familia | ''>('');
  const [descripcion, setDescripcion] = useState('');
  const [confirmada, setConfirmada] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = referencia.trim().replace(/\s+/g, ' ').toUpperCase();

  const guardar = async (refFinal = ref, crear = nueva) => {
    setBusy(true);
    try {
      const r = await provRpc<{ estado: string; referencia: string; creada?: boolean }>('prov_agregar_referencia', {
        _inventory_id: inventoryId, _proveedor_id: proveedorId, _referencia: refFinal, _um: um,
        _familia: crear ? familia : null, _descripcion: crear ? descripcion : null, _confirmar_nueva: crear && confirmada,
      });
      if (r.estado === 'no_existe') { setNueva(true); return; }
      if (r.estado === 'ya_existe') { toast.info(`${r.referencia} ya está en la lista de ${proveedor}`); onClose(true); return; }
      toast.success(r.creada ? `Referencia nueva ${r.referencia} creada y agregada` : `${r.referencia} agregada a ${proveedor}`);
      onClose(true);
    } catch (e) {
      toast.error(mensajeError(e));
    } finally {
      setBusy(false);
    }
  };

  const listo = ref !== '' && (!nueva || (!!familia && descripcion.trim() !== '' && confirmada));

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Agregar Referencia</DialogTitle>
          <DialogDescription>Agrega a {proveedor} una referencia que no estaba en su lista. Después digita sus conteos en la tabla.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1 col-span-2"><Label htmlFor="agr-ref">Referencia *</Label>
              <Input id="agr-ref" value={referencia} disabled={nueva} onChange={(e) => setReferencia(e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="agr-um">U.M.</Label><Input id="agr-um" value={um} onChange={(e) => setUm(e.target.value)} /></div>
          </div>
          {nueva && (
            <NuevaReferenciaCampos
              inventoryId={inventoryId} tipo="mppp" referencia={ref} familia={familia} onFamilia={setFamilia}
              descripcion={descripcion} onDescripcion={setDescripcion} confirmada={confirmada} onConfirmada={setConfirmada}
              onUsarExistente={(existente) => { setReferencia(existente); setNueva(false); guardar(existente, false); }}
              onCancelar={() => setNueva(false)}
            />
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onClose()}>Cancelar</Button>
          <Button type="button" onClick={() => guardar()} disabled={busy || !listo}>{busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}{nueva ? 'Crear y agregar' : 'Agregar'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ConteoProveedores;
