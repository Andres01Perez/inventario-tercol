import { usePuntosConteo } from '@/hooks/usePuntosConteo';
import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useInventory } from '@/contexts/InventoryContext';
import { useAuth } from '@/contexts/AuthContext';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { friendlyCountError } from '@/lib/countErrorMessage';
import { Loader2, Check, ChevronsUpDown, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import UbicacionExistenteAviso, { UbicacionExistente } from '@/components/shared/UbicacionExistenteAviso';
import NuevaReferenciaCampos from '@/components/shared/NuevaReferenciaCampos';
import { Bodega, bodegasPermitidas, Familia, normalizarReferencia } from '@/lib/referenciaNueva';

interface AddLocationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Conteo que se está capturando en la pantalla (1 a 5). */
  roundNumber?: number;
  /** Lleva a la referencia en la lista de captura. */
  onGoToReference?: (referencia: string) => void;
  /** Abre el formulario directamente para crear esta referencia nueva. */
  initialNewReference?: string | null;
  onSuccess?: (referencia: string) => void;
}

interface ResultadoCrear {
  estado: 'ok' | 'ubicacion_existente';
  referencia: string;
  creada: boolean;
  bodega: Bodega;
  ronda?: number;
  bodega_cerrada?: boolean;
  existente?: UbicacionExistente;
  validacion?: {
    error?: string;
    almacen?: { action?: string; new_round?: number };
    planta?: { action?: string; new_round?: number };
  } | null;
}

const BODEGA_LABEL: Record<Bodega, string> = { planta: 'Planta', almacen: 'Almacén' };

const AddLocationDialog: React.FC<AddLocationDialogProps> = ({
  open, onOpenChange, roundNumber, onGoToReference, initialNewReference, onSuccess,
}) => {
  const { role } = useAuth();
  const queryClient = useQueryClient();
  const { inventoryId, isReadOnly, motivoSoloLectura } = useInventory();
  const bodegas = bodegasPermitidas(role);

  const [bodega, setBodega] = useState<Bodega>(bodegas[0] ?? 'planta');
  const [referencia, setReferencia] = useState('');
  const [ubicacion, setUbicacion] = useState('');
  const { bodegas: bodegasCatalogo, puntosDe } = usePuntosConteo();
  const [puntoReferencia, setPuntoReferencia] = useState('');
  const [cantidad, setCantidad] = useState('');
  const [existente, setExistente] = useState<UbicacionExistente | null>(null);

  // Referencia nueva (no existe en la maestra)
  const [esNueva, setEsNueva] = useState(false);
  const [familia, setFamilia] = useState<Familia | ''>('');
  const [descripcion, setDescripcion] = useState('');
  const [confirmada, setConfirmada] = useState(false);

  const [comboboxOpen, setComboboxOpen] = useState(false);
  const [busqueda, setBusqueda] = useState('');

  // Todas las referencias de la maestra, por lotes para no quedar en el límite de 1000 filas
  const { data: references = [], isLoading: loadingRefs } = useQuery({
    queryKey: ['all-inventory-references', inventoryId],
    queryFn: async () => {
      const allData: { referencia: string; material_type: string }[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase
          .from('inventory_master')
          .select('referencia, material_type')
          .eq('inventory_id', inventoryId!)
          .order('referencia')
          .range(from, from + 999);
        if (error) throw error;
        allData.push(...(data ?? []));
        if ((data?.length ?? 0) < 1000) break;
      }
      return allData;
    },
    enabled: open && !!inventoryId,
  });

  const elegirNueva = (texto: string) => {
    const ref = normalizarReferencia(texto);
    if (!ref) return;
    const existe = references.find(r => r.referencia.toUpperCase() === ref);
    if (existe) { setReferencia(existe.referencia); setEsNueva(false); }
    else { setReferencia(ref); setEsNueva(true); setConfirmada(false); }
    setComboboxOpen(false);
  };

  const resetForm = () => {
    setBodega(bodegas[0] ?? 'planta');
    setReferencia(''); setUbicacion(''); setPuntoReferencia(''); setCantidad('');
    setExistente(null); setEsNueva(false); setFamilia(''); setDescripcion(''); setConfirmada(false); setBusqueda('');
  };

  // Al abrir desde "Crear referencia nueva" llega la referencia ya digitada.
  React.useEffect(() => {
    if (open && initialNewReference) {
      setReferencia(normalizarReferencia(initialNewReference));
      setEsNueva(true); setConfirmada(false);
    }
  }, [open, initialNewReference]);

  // El aviso deja de aplicar en cuanto cambia la referencia, la bodega o la ubicación.
  React.useEffect(() => { setExistente(null); }, [referencia, bodega, ubicacion]);

  const invalidar = () => {
    ['supervisor-locations-transcription', 'supervisor-counts', 'grouped-transcription-locations', 'all-inventory-references',
      'admin-inventory', 'locations-responsables', 'referencias-creadas', 'inventory-mp', 'inventory-pp']
      .forEach(key => queryClient.invalidateQueries({ queryKey: [key] }));
  };

  const addLocationMutation = useMutation({
    mutationFn: async () => {
      if (!referencia || !ubicacion || !puntoReferencia) throw new Error('Referencia, ubicación y punto de referencia son requeridos');
      if (isReadOnly) throw new Error((motivoSoloLectura ?? 'Solo lectura'));
      if (esNueva && (!familia || !descripcion.trim() || !confirmada)) throw new Error('Complete la familia, la descripción y la confirmación');
      const qty = cantidad === '' ? null : parseFloat(cantidad);
      if (qty !== null && (isNaN(qty) || qty < 0)) throw new Error('Cantidad inválida');

      // Una sola operación: referencia (si es nueva), ubicación, conteo y validación
      const { data, error } = await supabase.rpc('crear_referencia_y_ubicacion', {
        _inventory_id: inventoryId!,
        _referencia: referencia,
        _familia: esNueva ? familia : null,
        _bodega: bodega,
        _ubicacion: ubicacion,
        _punto: puntoReferencia,
        _descripcion: esNueva ? descripcion.trim() : null,
        _cantidad: qty,
        _round: roundNumber ?? null,
        _confirmar_nueva: esNueva && confirmada,
      });
      if (error) throw error;
      return data as unknown as ResultadoCrear;
    },
    onSuccess: (res) => {
      if (res.estado === 'ubicacion_existente' && res.existente) {
        // La referencia ya existía en la maestra: se sigue con el flujo normal sobre ella.
        if (!res.creada) { setEsNueva(false); setReferencia(res.referencia); }
        setExistente(res.existente);
        return;
      }
      toast.success(res.creada
        ? `Referencia ${res.referencia} creada en ${BODEGA_LABEL[res.bodega]}`
        : `${res.referencia} agregada en ${BODEGA_LABEL[res.bodega]}`);
      const bucket = res.validacion?.[res.bodega];
      if (res.bodega_cerrada) {
        toast.warning(`${res.referencia} ya estaba auditada en ${BODEGA_LABEL[res.bodega]}: el superadmin debe re-validarla para que esta ubicación cuente.`);
      } else if (bucket?.action === 'closed') {
        toast.success(`✅ ${res.referencia} - AUDITADO automáticamente`);
      } else if (bucket?.action === 'next_round') {
        toast.warning(`⚠️ ${res.referencia} - Pasó a Conteo ${bucket.new_round}`);
      }
      invalidar();
      const ref = res.referencia;
      resetForm();
      onOpenChange(false);
      onSuccess?.(ref);
    },
    onError: (error: Error) => {
      toast.error(`Error al agregar: ${friendlyCountError(error)}`);
    },
  });

  const registrarEnExistente = useMutation({
    mutationFn: async () => {
      const qty = parseFloat(cantidad);
      if (!existente || isNaN(qty) || qty < 0) throw new Error('Cantidad inválida');
      const { error } = await supabase.rpc('registrar_conteo_en_existente', {
        _location_id: existente.location_id,
        _cantidad: qty,
        _round: roundNumber ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success('Conteo registrado en la ubicación existente');
      invalidar();
      resetForm();
      onOpenChange(false);
    },
    onError: (error: Error) => {
      toast.error(friendlyCountError(error));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    addLocationMutation.mutate();
  };

  const isSubmitting = addLocationMutation.isPending || registrarEnExistente.isPending;
  const textoNuevo = normalizarReferencia(busqueda);
  const nuevaIncompleta = esNueva && (!familia || !descripcion.trim() || !confirmada);

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) resetForm(); onOpenChange(v); }}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{esNueva ? 'Crear referencia nueva' : 'Agregar Nuevo Item'}</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label>Bodega *</Label>
            <Select value={bodega} onValueChange={(v) => setBodega(v as Bodega)} disabled={bodegas.length < 2}>
              <SelectTrigger><SelectValue placeholder="Seleccione bodega" /></SelectTrigger>
              <SelectContent>
                {bodegas.map(b => <SelectItem key={b} value={b}>{BODEGA_LABEL[b]}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Referencia *</Label>
            <Popover open={comboboxOpen} onOpenChange={setComboboxOpen}>
              <PopoverTrigger asChild>
                <Button variant="outline" role="combobox" aria-expanded={comboboxOpen} className="w-full justify-between">
                  {referencia || 'Buscar referencia...'}
                  <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-full p-0 bg-popover" align="start">
                <Command>
                  <CommandInput placeholder="Buscar referencia..." value={busqueda} onValueChange={setBusqueda} />
                  <CommandList>
                    <CommandEmpty className="p-2 text-sm">
                      {loadingRefs ? 'Cargando...' : (
                        <div className="space-y-2">
                          <p className="text-muted-foreground">No se encontró la referencia en la maestra.</p>
                          {textoNuevo && (
                            <Button type="button" size="sm" variant="outline" className="w-full justify-start" onClick={() => elegirNueva(busqueda)}>
                              <Plus className="mr-2 h-4 w-4" />Crear referencia nueva '{textoNuevo}'
                            </Button>
                          )}
                        </div>
                      )}
                    </CommandEmpty>
                    <CommandGroup className="max-h-60 overflow-y-auto">
                      {references.map((ref) => (
                        <CommandItem
                          key={ref.referencia}
                          value={ref.referencia}
                          onSelect={() => { setReferencia(ref.referencia); setEsNueva(false); setComboboxOpen(false); }}
                        >
                          <Check className={cn('mr-2 h-4 w-4', referencia === ref.referencia ? 'opacity-100' : 'opacity-0')} />
                          {ref.referencia}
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
              inventoryId={inventoryId}
              tipo="mppp"
              referencia={referencia}
              familia={familia}
              onFamilia={setFamilia}
              descripcion={descripcion}
              onDescripcion={setDescripcion}
              confirmada={confirmada}
              onConfirmada={setConfirmada}
              onUsarExistente={(ref) => { setReferencia(ref); setEsNueva(false); }}
              onCancelar={() => { setReferencia(''); setEsNueva(false); }}
            />
          )}

          <div className="space-y-2">
            <Label htmlFor="ubicacion">Ubicación *</Label>
            <Input id="ubicacion" list="add-catalogo-bodegas" value={ubicacion} onChange={(e) => setUbicacion(e.target.value)} placeholder="Ej: Bodega 1" required />
            <datalist id="add-catalogo-bodegas">
              {bodegasCatalogo.map(b => <option key={b} value={b} />)}
            </datalist>
            <p className="text-xs text-muted-foreground">
              Bodega física donde está el material. Elige una de la lista o escríbela.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="puntoReferencia">Punto de Referencia *</Label>
            <Input id="puntoReferencia" value={puntoReferencia} list="add-catalogo-puntos" onChange={(e) => setPuntoReferencia(e.target.value.toUpperCase())} placeholder="Ej: AA, V, S..." required />
            <datalist id="add-catalogo-puntos">
              {puntosDe(ubicacion.trim() || null).map(p => <option key={p} value={p} />)}
            </datalist>
            <p className="text-xs text-muted-foreground">
              Ubicación exacta o punto exacto donde se encuentra el material. Ejemplos: AA, V, S
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="cantidad">Cantidad Encontrada</Label>
            <Input id="cantidad" type="number" min="0" step="0.01" value={cantidad} onChange={(e) => setCantidad(e.target.value)} placeholder="0" />
          </div>

          {existente && (
            <UbicacionExistenteAviso
              referencia={referencia}
              existente={existente}
              cantidad={cantidad === '' ? null : parseFloat(cantidad)}
              busy={isSubmitting}
              onIr={onGoToReference ? () => {
                const ref = referencia;
                resetForm();
                onOpenChange(false);
                onGoToReference(ref);
              } : undefined}
              onRegistrar={() => registrarEnExistente.mutate()}
            />
          )}

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => { resetForm(); onOpenChange(false); }} disabled={isSubmitting}>
              Cancelar
            </Button>
            <Button type="submit" disabled={isSubmitting || !!existente || !referencia || !ubicacion || !puntoReferencia || nuevaIncompleta || bodegas.length === 0}>
              {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {esNueva ? 'Crear y guardar' : 'Guardar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default AddLocationDialog;
