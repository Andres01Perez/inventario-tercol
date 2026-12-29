import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { usePuntosConteo } from '@/hooks/usePuntosConteo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

/** Catálogo global de bodegas físicas y puntos. Solo el superadmin lo edita. */
const BodegasPuntosPanel: React.FC = () => {
  const { role } = useAuth();
  const puedeEditar = role === 'superadmin';
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data = [], isLoading, bodegas } = usePuntosConteo();
  const [nuevaBodega, setNuevaBodega] = useState('');
  const [nuevos, setNuevos] = useState<Record<string, string>>({});

  const listo = () => queryClient.invalidateQueries({ queryKey: ['puntos-conteo'] });
  const fallo = (e: Error) => toast({ title: 'No se pudo guardar', description: e.message, variant: 'destructive' });

  const agregar = useMutation({
    mutationFn: async ({ bodega, punto }: { bodega: string; punto: string }) => {
      const { error } = await supabase.from('puntos_conteo').insert({ bodega_fisica: bodega, punto });
      if (error) throw new Error(error.code === '23505' ? 'Ya está en el catálogo' : error.message);
    },
    onSuccess: listo,
    onError: fallo,
  });
  const quitar = useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase.from('puntos_conteo').delete().in('id', ids);
      if (error) throw new Error(error.message);
    },
    onSuccess: listo,
    onError: fallo,
  });

  if (isLoading) {
    return <div className="py-12 text-center"><Loader2 className="w-8 h-8 animate-spin text-primary mx-auto" /></div>;
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Bodegas físicas y sus puntos de conteo. Este catálogo alimenta las listas de la plantilla y de los formularios, y la carga de ubicaciones avisa cuando algo no está aquí.
        {!puedeEditar && ' Solo el superadmin puede cambiarlo.'}
      </p>

      {puedeEditar && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!nuevaBodega.trim()) return;
            agregar.mutate({ bodega: nuevaBodega, punto: '' }, { onSuccess: () => setNuevaBodega('') });
          }}
        >
          <Input value={nuevaBodega} onChange={(e) => setNuevaBodega(e.target.value)} placeholder="Nueva bodega física (ej. Bodega 6)" className="max-w-xs" aria-label="Nueva bodega física" />
          <Button type="submit" variant="outline" disabled={!nuevaBodega.trim() || agregar.isPending}><Plus className="w-4 h-4 mr-2" />Agregar bodega</Button>
        </form>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {bodegas.map((b) => {
          const filas = data.filter(p => p.bodega_fisica === b);
          const puntos = filas.filter(p => p.punto !== '');
          return (
            <Card key={b}>
              <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
                <CardTitle className="text-base">{b}</CardTitle>
                {puedeEditar && puntos.length === 0 && (
                  <Button variant="ghost" size="sm" className="text-destructive" onClick={() => quitar.mutate(filas.map(f => f.id))}>Quitar</Button>
                )}
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  {puntos.length === 0 && <span className="text-sm text-muted-foreground">Sin puntos todavía</span>}
                  {puntos.map(p => (
                    <Badge key={p.id} variant="secondary" className="gap-1 text-sm">
                      {p.punto}
                      {puedeEditar && (
                        <button type="button" aria-label={`Quitar ${p.punto} de ${b}`} onClick={() => quitar.mutate([p.id])} className="hover:text-destructive">
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </Badge>
                  ))}
                </div>
                {puedeEditar && (
                  <form
                    className="flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const punto = (nuevos[b] ?? '').trim();
                      if (!punto) return;
                      agregar.mutate({ bodega: b, punto }, { onSuccess: () => setNuevos(prev => ({ ...prev, [b]: '' })) });
                    }}
                  >
                    <Input value={nuevos[b] ?? ''} onChange={(e) => setNuevos(prev => ({ ...prev, [b]: e.target.value.toUpperCase() }))} placeholder="Nuevo punto" className="h-9" aria-label={`Nuevo punto en ${b}`} />
                    <Button type="submit" size="sm" variant="outline" disabled={!(nuevos[b] ?? '').trim() || agregar.isPending}>Agregar</Button>
                  </form>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
};

export default BodegasPuntosPanel;
