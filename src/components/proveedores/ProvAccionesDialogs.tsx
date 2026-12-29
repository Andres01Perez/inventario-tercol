import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatQty } from '@/lib/format';
import { PROV_STATUS_LABEL } from '@/lib/provValidacion';
import { mensajeError, provRpc, subirSoporte, type ProvAuditoriaRow } from '@/hooks/useProveedores';

export type ProvAccion = 'historial' | 'reabrir' | 'manual' | 'forzado';

interface Props { accion: ProvAccion | null; fila: ProvAuditoriaRow | null; onClose: () => void }

interface Evento {
  fecha: string; accion: string; ronda: number | null; usuario: string | null;
  antes: Record<string, unknown> | null; despues: Record<string, unknown> | null;
}

const ACCION_LABEL: Record<string, string> = {
  prov_conteo: 'Conteo guardado', prov_revalidar: 'Re-validación', prov_reabrir: 'Reapertura', prov_validar_manual: 'Validación manual',
  prov_cerrar_forzado: 'Cierre forzado', prov_agregar_referencia: 'Referencia agregada',
  prov_import_cambia_conteo: 'Conteo reemplazado por importación',
};

const resumenEstado = (e: Record<string, unknown> | null) => {
  if (!e) return '—';
  const n = (v: unknown) => (v === null || v === undefined ? '—' : formatQty(Number(v)));
  return `${PROV_STATUS_LABEL[String(e.status)] ?? e.status} · C1 ${n(e.c1)} · C2 ${n(e.c2)} · C3 ${n(e.c3)} · Validado ${n(e.validado)}${e.motivo ? ` (${e.motivo})` : ''}`;
};

const ProvAccionesDialogs: React.FC<Props> = ({ accion, fila, onClose }) => {
  const queryClient = useQueryClient();
  const [motivo, setMotivo] = useState('');
  const [soporte, setSoporte] = useState('');
  const [cantidad, setCantidad] = useState('');
  const [archivo, setArchivo] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const cerrar = () => { setMotivo(''); setSoporte(''); setCantidad(''); setArchivo(null); onClose(); };

  const { data: historial = [], isLoading } = useQuery({
    queryKey: ['prov', 'historial', fila?.id],
    enabled: accion === 'historial' && !!fila,
    queryFn: () => provRpc<Evento[]>('prov_historial', { _id: fila!.id }),
    staleTime: 0,
  });

  if (!accion || !fila) return null;

  const ejecutar = async () => {
    setBusy(true);
    try {
      if (accion === 'reabrir') {
        await provRpc('prov_reabrir', { _id: fila.id, _motivo: motivo });
        toast.success(`${fila.referencia} reabierta`);
      } else if (accion === 'forzado') {
        await provRpc('prov_cerrar_forzado', { _id: fila.id, _motivo: motivo });
        toast.success(`${fila.referencia} cerrada de forma forzada`);
      } else if (accion === 'manual') {
        const ruta = archivo ? await subirSoporte(fila.proveedor_id, archivo) : null;
        await provRpc('prov_validar_manual', { _id: fila.id, _cantidad: Number(cantidad), _motivo: motivo, _soporte: soporte, _soporte_archivo: ruta });
        toast.success(`${fila.referencia} validada manualmente`);
      }
      queryClient.invalidateQueries({ queryKey: ['prov'] });
      cerrar();
    } catch (e) {
      toast.error(mensajeError(e));
    } finally {
      setBusy(false);
    }
  };

  const titulo = { historial: 'Historial', reabrir: 'Reabrir', manual: 'Validar manualmente', forzado: 'Cerrar forzado' }[accion];
  const ultimo = fila.c3 ?? fila.c2 ?? fila.c1;
  const cantidadOk = cantidad.trim() !== '' && Number(cantidad) >= 0 && Number.isFinite(Number(cantidad));
  const listo = accion === 'manual' ? cantidadOk && motivo.trim() !== '' && soporte.trim() !== '' : motivo.trim() !== '';

  return (
    <Dialog open onOpenChange={(o) => { if (!o) cerrar(); }}>
      <DialogContent className={accion === 'historial' ? 'max-w-3xl max-h-[85vh] overflow-y-auto' : 'max-w-lg'}>
        <DialogHeader>
          <DialogTitle>{titulo}: {fila.referencia}</DialogTitle>
          <DialogDescription>{fila.proveedor} · ERP {formatQty(fila.erp_total)} · {PROV_STATUS_LABEL[fila.status] ?? fila.status}</DialogDescription>
        </DialogHeader>

        {accion === 'historial' && (
          isLoading ? <p className="text-sm text-muted-foreground">Cargando…</p>
            : historial.length === 0 ? <p className="text-sm text-muted-foreground">Sin movimientos registrados para esta referencia.</p>
              : (
                <ol className="space-y-3">
                  {historial.map((h, i) => (
                    <li key={i} className="rounded-lg border border-border p-3 text-sm">
                      <p className="font-medium">{ACCION_LABEL[h.accion] ?? h.accion}{h.ronda ? ` · conteo ${h.ronda}` : ''}</p>
                      <p className="text-xs text-muted-foreground">{new Date(h.fecha).toLocaleString('es-CO')} · {h.usuario ?? 'Usuario desconocido'}</p>
                      {h.antes && <p className="text-xs mt-1"><span className="text-muted-foreground">Antes:</span> {resumenEstado(h.antes)}</p>}
                      <p className="text-xs"><span className="text-muted-foreground">Después:</span> {resumenEstado(h.despues)}</p>
                      {h.despues?.motivo_accion ? <p className="text-xs"><span className="text-muted-foreground">Motivo:</span> {String(h.despues.motivo_accion)}</p> : null}
                      {h.despues?.soporte ? <p className="text-xs"><span className="text-muted-foreground">Soporte:</span> {String(h.despues.soporte)}</p> : null}
                    </li>
                  ))}
                </ol>
              )
        )}

        {accion !== 'historial' && (
          <div className="space-y-3">
            {accion === 'reabrir' && <p className="text-sm text-muted-foreground">Se quita la cantidad validada y la referencia vuelve a quedar por contar. Los conteos ya digitados se conservan.</p>}
            {accion === 'forzado' && (
              <p className="text-sm text-muted-foreground">
                {ultimo === null ? 'Esta referencia no tiene conteos; usa Validar manualmente.' : `Se cierra con el último conteo registrado: ${formatQty(ultimo * fila.factor_um)}.`}
              </p>
            )}
            {accion === 'manual' && (
              <div className="space-y-1">
                <Label htmlFor="prov-cantidad">Cantidad validada (en la unidad del ERP) *</Label>
                <Input id="prov-cantidad" type="number" min="0" step="any" value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
              </div>
            )}
            <div className="space-y-1">
              <Label htmlFor="prov-motivo">Motivo *</Label>
              <Textarea id="prov-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} />
            </div>
            {accion === 'manual' && (
              <>
                <div className="space-y-1">
                  <Label htmlFor="prov-soporte">Soporte * <span className="font-normal text-muted-foreground">(acta, correo, remisión…)</span></Label>
                  <Input id="prov-soporte" value={soporte} onChange={(e) => setSoporte(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="prov-archivo">Archivo de soporte (opcional)</Label>
                  <Input id="prov-archivo" type="file" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
                </div>
              </>
            )}
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={cerrar}>{accion === 'historial' ? 'Cerrar' : 'Cancelar'}</Button>
          {accion !== 'historial' && (
            <Button type="button" onClick={ejecutar} disabled={busy || !listo || (accion === 'forzado' && ultimo === null)}>
              {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}{titulo}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ProvAccionesDialogs;
