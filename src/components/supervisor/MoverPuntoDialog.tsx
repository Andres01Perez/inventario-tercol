import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useInventory } from '@/contexts/InventoryContext';
import { useDebounce } from '@/hooks/useDebounce';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { ArrowRight, Loader2, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { motivoPuntoInvalido, normalizarPunto, puntosSugeridos } from '@/lib/moverPunto';

interface Movible {
  location_id: string;
  referencia: string;
  descripcion: string | null;
  bodega: string | null;
  location_name: string | null;
  punto_referencia: string | null;
  lider: string | null;
}

interface MoverPuntoDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: (referencia: string) => void;
}

const BODEGA_LABEL: Record<string, string> = { planta: 'Planta', almacen: 'Almacén' };

const MoverPuntoDialog: React.FC<MoverPuntoDialogProps> = ({ open, onOpenChange, onSuccess }) => {
  const { inventoryId } = useInventory();
  const queryClient = useQueryClient();
  const [busqueda, setBusqueda] = useState('');
  const termino = useDebounce(busqueda, 300);
  const [elegida, setElegida] = useState<Movible | null>(null);
  const [puntoNuevo, setPuntoNuevo] = useState('');

  const reset = () => { setBusqueda(''); setElegida(null); setPuntoNuevo(''); };

  const { data: movibles = [], isLoading, error } = useQuery({
    queryKey: ['ubicaciones-movibles', inventoryId, termino],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('ubicaciones_movibles' as never, {
        _inventory_id: inventoryId,
        _busqueda: termino.trim() || null,
      } as never);
      if (error) throw error;
      return (data ?? []) as Movible[];
    },
    enabled: open && !!inventoryId,
  });

  const { data: puntos = [] } = useQuery({
    queryKey: ['puntos-de-bodega', elegida?.location_id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('puntos_de_bodega' as never, { _location_id: elegida!.location_id } as never);
      if (error) throw error;
      return (data ?? []) as string[];
    },
    enabled: open && !!elegida,
  });

  const sugeridos = puntosSugeridos(puntos, elegida?.punto_referencia);
  const motivo = elegida ? motivoPuntoInvalido(elegida.punto_referencia, puntoNuevo) : null;

  const mover = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('mover_punto_referencia' as never, {
        _location_id: elegida!.location_id,
        _punto: normalizarPunto(puntoNuevo),
      } as never);
      if (error) throw error;
      return data as { referencia: string; ubicacion: string; punto_anterior: string | null; punto_nuevo: string };
    },
    onSuccess: (r) => {
      toast.success(`${r.referencia} pasó de ${r.punto_anterior || 'sin punto'} a ${r.punto_nuevo} en ${r.ubicacion}`);
      ['ubicaciones-movibles', 'puntos-de-bodega', 'grouped-transcription-locations', 'supervisor-locations-transcription',
        'admin-inventory', 'locations-responsables']
        .forEach(key => queryClient.invalidateQueries({ queryKey: [key] }));
      onSuccess?.(r.referencia);
      reset();
      onOpenChange(false);
    },
    onError: (e: { message?: string }) => {
      toast.error(e?.message || 'No se pudo mover la referencia');
    },
  });

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) reset(); onOpenChange(v); }}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Mover de punto</DialogTitle>
          <DialogDescription>
            Cambia el punto de referencia de una referencia dentro de su bodega. Solo aparecen las que todavía no tienen conteos.
          </DialogDescription>
        </DialogHeader>

        {!elegida ? (
          <div className="space-y-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                autoFocus
                aria-label="Buscar referencia para mover"
                placeholder="Buscar referencia..."
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value.toUpperCase())}
                className="pl-9"
              />
            </div>
            <div className="max-h-72 overflow-y-auto rounded-md border divide-y">
              {isLoading ? (
                <div className="p-4 flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="w-4 h-4 animate-spin" /> Buscando...
                </div>
              ) : error ? (
                <p className="p-4 text-sm text-destructive">{(error as { message?: string }).message || 'No se pudo cargar la lista'}</p>
              ) : movibles.length === 0 ? (
                <p className="p-4 text-sm text-muted-foreground">
                  No hay referencias sin conteos en sus bodegas{termino ? ' con esa búsqueda' : ''}.
                </p>
              ) : movibles.map((m) => (
                <button
                  key={m.location_id}
                  type="button"
                  onClick={() => { setElegida(m); setPuntoNuevo(''); }}
                  className="w-full text-left p-3 hover:bg-muted/60 focus:bg-muted/60 focus:outline-none"
                >
                  <div className="font-medium break-all">{m.referencia}</div>
                  <div className="text-xs text-muted-foreground">
                    {BODEGA_LABEL[m.bodega ?? ''] ?? '-'} · {m.location_name} · Punto {m.punto_referencia || 'sin punto'}
                    {m.lider ? ` · ${m.lider}` : ''}
                  </div>
                </button>
              ))}
            </div>
            {movibles.length === 50 && (
              <p className="text-xs text-muted-foreground">Se muestran las primeras 50. Escriba la referencia para acotar.</p>
            )}
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => { e.preventDefault(); if (!motivo) mover.mutate(); }}
          >
            <div className="rounded-md border p-3 space-y-1">
              <div className="font-medium break-all">{elegida.referencia}</div>
              {elegida.descripcion && <div className="text-xs text-muted-foreground">{elegida.descripcion}</div>}
              <div className="text-xs text-muted-foreground">
                {BODEGA_LABEL[elegida.bodega ?? ''] ?? '-'} · {elegida.location_name}
                {elegida.lider ? ` · ${elegida.lider}` : ''}
              </div>
              <div className="flex items-center gap-2 pt-1 text-sm">
                <Badge variant="secondary">{elegida.punto_referencia || 'Sin punto'}</Badge>
                <ArrowRight className="w-4 h-4 text-muted-foreground" />
                <Badge>{normalizarPunto(puntoNuevo) || '?'}</Badge>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="puntoNuevo">Punto nuevo *</Label>
              <Input
                id="puntoNuevo"
                autoFocus
                value={puntoNuevo}
                onChange={(e) => setPuntoNuevo(e.target.value.toUpperCase())}
                placeholder="Ej: AA, V, S..."
              />
              {sugeridos.length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">Puntos que ya existen en {elegida.location_name}:</p>
                  <div className="flex flex-wrap gap-1.5">
                    {sugeridos.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setPuntoNuevo(p)}
                        className={cn(
                          'rounded-md border px-2 py-1 text-xs hover:bg-muted',
                          normalizarPunto(puntoNuevo) === p && 'bg-primary text-primary-foreground hover:bg-primary',
                        )}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {puntoNuevo && motivo && <p className="text-xs text-destructive">{motivo}</p>}
            </div>

            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={() => setElegida(null)} disabled={mover.isPending}>
                Volver
              </Button>
              <Button type="submit" disabled={!!motivo || mover.isPending}>
                {mover.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Mover de punto
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default MoverPuntoDialog;
