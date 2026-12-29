import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useInventory } from '@/contexts/InventoryContext';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { Check, ChevronsUpDown, Loader2, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import NuevaReferenciaCampos from '@/components/shared/NuevaReferenciaCampos';
import { normalizarReferencia, pisosPermitidos } from '@/lib/referenciaNueva';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onGoToReference?: (referencia: string) => void;
}

interface Resultado {
  estado: 'ok' | 'ubicacion_existente';
  referencia: string;
  creada: boolean;
  bodega_cerrada?: boolean;
  existente?: { location_id: string; piso: string; ubic: string | null; lider: string | null };
  validacion?: { action?: string; new_round?: number; error?: string } | null;
}

const AddPtLocationDialog: React.FC<Props> = ({ open, onOpenChange, onGoToReference }) => {
  const { user, role } = useAuth();
  const { inventoryId, isReadOnly, motivoSoloLectura } = useInventory();
  const queryClient = useQueryClient();

  const [referencia, setReferencia] = useState('');
  const [esNueva, setEsNueva] = useState(false);
  const [descripcion, setDescripcion] = useState('');
  const [confirmada, setConfirmada] = useState(false);
  const [piso, setPiso] = useState('');
  const [prodc, setProdc] = useState('');
  const [ubic, setUbic] = useState('');
  const [linea, setLinea] = useState('');
  const [ue, setUe] = useState('');
  const [cantidad, setCantidad] = useState('');
  const [existente, setExistente] = useState<Resultado['existente'] | null>(null);
  const [comboOpen, setComboOpen] = useState(false);
  const [busqueda, setBusqueda] = useState('');

  const { data: references = [], isLoading } = useQuery({
    queryKey: ['pt-all-references', inventoryId],
    enabled: open && !!inventoryId,
    queryFn: async () => {
      const all: { referencia: string; descripcion: string | null }[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from('pt_master').select('referencia, descripcion')
          .eq('inventory_id', inventoryId!).order('referencia').range(from, from + 999);
        if (error) throw error;
        all.push(...(data ?? []));
        if ((data?.length ?? 0) < 1000) break;
      }
      return all;
    },
  });

  const { data: pisos = [] } = useQuery({
    queryKey: ['pt-pisos-permitidos', inventoryId, user?.id, role],
    enabled: open && !!inventoryId,
    queryFn: async () => {
      const { data, error } = await supabase.from('pt_floor_assignments').select('piso, supervisor_id').eq('inventory_id', inventoryId!);
      if (error) throw error;
      return pisosPermitidos(role, user?.id, data ?? []);
    },
  });

  const reset = () => {
    setReferencia(''); setEsNueva(false); setDescripcion(''); setConfirmada(false); setPiso(''); setProdc(''); setUbic('');
    setLinea(''); setUe(''); setCantidad(''); setExistente(null); setBusqueda('');
  };
  React.useEffect(() => { setExistente(null); }, [referencia, piso, prodc, ubic, linea]);

  const elegirNueva = (texto: string) => {
    const ref = normalizarReferencia(texto);
    if (!ref) return;
    const existe = references.find(r => r.referencia.toUpperCase() === ref);
    if (existe) { setReferencia(existe.referencia); setEsNueva(false); }
    else { setReferencia(ref); setEsNueva(true); setConfirmada(false); }
    setComboOpen(false);
  };

  const guardar = useMutation({
    mutationFn: async () => {
      if (isReadOnly) throw new Error((motivoSoloLectura ?? 'Solo lectura'));
      const qty = cantidad === '' ? null : parseFloat(cantidad);
      if (qty !== null && (isNaN(qty) || qty < 0)) throw new Error('Cantidad inválida');
      const unidad = ue === '' ? null : parseFloat(ue);
      if (unidad !== null && isNaN(unidad)) throw new Error('U.E inválida');
      const { data, error } = await supabase.rpc('crear_referencia_pt_y_ubicacion', {
        _inventory_id: inventoryId!, _referencia: referencia, _descripcion: esNueva ? descripcion.trim() : null,
        _piso: piso, _prodc: prodc, _ubic: ubic, _linea: linea, _ue: unidad, _cantidad: qty,
        _confirmar_nueva: esNueva && confirmada,
      });
      if (error) throw error;
      return data as unknown as Resultado;
    },
    onSuccess: (res) => {
      if (res.estado === 'ubicacion_existente') {
        if (!res.creada) { setEsNueva(false); setReferencia(res.referencia); }
        setExistente(res.existente ?? null);
        return;
      }
      toast.success(res.creada ? `Referencia PT ${res.referencia} creada` : `${res.referencia} agregada`);
      if (res.bodega_cerrada) toast.warning(`${res.referencia} ya estaba auditada: el superadmin debe re-validarla para que esta ubicación cuente.`);
      else if (res.validacion?.action === 'closed') toast.success(`✅ ${res.referencia} - AUDITADO automáticamente`);
      else if (res.validacion?.action === 'next_round') toast.warning(`⚠️ ${res.referencia} - Pasó a Conteo ${res.validacion.new_round}`);
      ['pt-transcription', 'pt-all-references', 'referencias-creadas', 'pt-master-stats'].forEach(k => queryClient.invalidateQueries({ queryKey: [k] }));
      reset();
      onOpenChange(false);
    },
    onError: (e: Error) => toast.error(`Error al agregar: ${e.message}`),
  });

  const textoNuevo = normalizarReferencia(busqueda);
  const incompleta = !referencia || !piso || (esNueva && (!descripcion.trim() || !confirmada));

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) reset(); onOpenChange(v); }}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{esNueva ? 'Crear referencia PT nueva' : 'Agregar Referencia PT'}</DialogTitle></DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); guardar.mutate(); }}>
          <div className="space-y-2">
            <Label>Referencia *</Label>
            <Popover open={comboOpen} onOpenChange={setComboOpen}>
              <PopoverTrigger asChild>
                <Button variant="outline" role="combobox" aria-expanded={comboOpen} className="w-full justify-between">
                  {referencia || 'Buscar referencia...'}<ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-full p-0 bg-popover" align="start">
                <Command>
                  <CommandInput placeholder="Buscar referencia..." value={busqueda} onValueChange={setBusqueda} />
                  <CommandList>
                    <CommandEmpty className="p-2 text-sm">
                      {isLoading ? 'Cargando...' : (
                        <div className="space-y-2">
                          <p className="text-muted-foreground">No se encontró la referencia en la maestra PT.</p>
                          {textoNuevo && (
                            <Button type="button" size="sm" variant="outline" className="w-full justify-start" onClick={() => elegirNueva(busqueda)}>
                              <Plus className="mr-2 h-4 w-4" />Crear referencia nueva '{textoNuevo}'
                            </Button>
                          )}
                        </div>
                      )}
                    </CommandEmpty>
                    <CommandGroup className="max-h-60 overflow-y-auto">
                      {references.map((r) => (
                        <CommandItem key={r.referencia} value={r.referencia} onSelect={() => { setReferencia(r.referencia); setEsNueva(false); setComboOpen(false); }}>
                          <Check className={cn('mr-2 h-4 w-4', referencia === r.referencia ? 'opacity-100' : 'opacity-0')} />{r.referencia}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          </div>

          {esNueva && (
            <NuevaReferenciaCampos
              inventoryId={inventoryId} tipo="pt" referencia={referencia}
              descripcion={descripcion} onDescripcion={setDescripcion}
              confirmada={confirmada} onConfirmada={setConfirmada}
              onUsarExistente={(ref) => { setReferencia(ref); setEsNueva(false); }}
              onCancelar={() => { setReferencia(''); setEsNueva(false); }}
            />
          )}

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="pt-piso">Piso *</Label>
              {pisos.length > 0 ? (
                <Select value={piso} onValueChange={setPiso}>
                  <SelectTrigger id="pt-piso"><SelectValue placeholder="Seleccione piso" /></SelectTrigger>
                  <SelectContent>{pisos.map(p => <SelectItem key={p} value={p}>Piso {p}</SelectItem>)}</SelectContent>
                </Select>
              ) : role === 'supervisor' ? (
                <p className="text-sm text-destructive">No tiene pisos asignados.</p>
              ) : (
                <Input id="pt-piso" value={piso} onChange={e => setPiso(e.target.value)} />
              )}
            </div>
            <div className="space-y-2"><Label htmlFor="pt-prodc">PRODC</Label><Input id="pt-prodc" value={prodc} onChange={e => setProdc(e.target.value.toUpperCase())} /></div>
            <div className="space-y-2"><Label htmlFor="pt-ubic">UBIC</Label><Input id="pt-ubic" value={ubic} onChange={e => setUbic(e.target.value.toUpperCase())} /></div>
            <div className="space-y-2"><Label htmlFor="pt-linea">Línea</Label><Input id="pt-linea" value={linea} onChange={e => setLinea(e.target.value.toUpperCase())} /></div>
            <div className="space-y-2"><Label htmlFor="pt-ue">U.E</Label><Input id="pt-ue" type="number" min="0" step="0.01" value={ue} onChange={e => setUe(e.target.value)} /></div>
            <div className="space-y-2"><Label htmlFor="pt-cantidad">Cantidad Encontrada</Label><Input id="pt-cantidad" type="number" min="0" step="0.01" value={cantidad} onChange={e => setCantidad(e.target.value)} placeholder="0" /></div>
          </div>

          {existente && (
            <div role="alert" className="rounded-lg border border-yellow-500/40 bg-yellow-500/10 p-3 text-sm space-y-2">
              <p className="font-medium text-foreground">{referencia} ya tiene esa misma ubicación en el piso {existente.piso}.</p>
              <p className="text-muted-foreground">Líder: {existente.lider || 'sin líder'}. No se crea otra; registre el conteo en la que ya existe.</p>
              {onGoToReference && (
                <Button type="button" size="sm" variant="outline" onClick={() => { const ref = referencia; reset(); onOpenChange(false); onGoToReference(ref); }}>
                  Ir a esa ubicación
                </Button>
              )}
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={guardar.isPending} onClick={() => { reset(); onOpenChange(false); }}>Cancelar</Button>
            <Button type="submit" disabled={guardar.isPending || incompleta || !!existente}>
              {guardar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{esNueva ? 'Crear y guardar' : 'Guardar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default AddPtLocationDialog;
