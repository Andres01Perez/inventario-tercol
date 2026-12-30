import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useInventory } from '@/contexts/InventoryContext';
import { supabase } from '@/integrations/supabase/client';
import { puedeBorrarSimulacion } from '@/lib/simulacion';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';

export default function BorrarSimulacion() {
  const { role } = useAuth();
  const { inventoryId, inventory, isReadOnly, motivoSoloLectura } = useInventory();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [texto, setTexto] = useState('');
  const [error, setError] = useState('');
  const { data: lote, isError } = useQuery({
    queryKey: ['simulacion-activa', inventoryId, role],
    enabled: role === 'superadmin' && !!inventoryId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('simulacion_activa', { _inventory_id: inventoryId! });
      if (error) throw error;
      return data as { lote_id: string } | null;
    },
  });
  const limpiar = useMutation({
    mutationFn: async () => {
      if (!puedeBorrarSimulacion(role, !!lote, inventory?.status, isReadOnly, texto)) throw new Error('Escribe BORRAR para confirmar.');
      const { error } = await supabase.rpc('simulacion_limpiar', { _inventory_id: inventoryId! });
      if (error) throw error;
    },
    onSuccess: async () => {
      setOpen(false); setTexto(''); setError('');
      await client.invalidateQueries();
      toast.success('Simulación borrada. Las referencias quedaron como estaban antes.');
    },
    onError: (e: { message?: string }) => setError(e.message ?? 'No se pudo borrar la simulación. No se borró nada.'),
  });
  if (role !== 'superadmin') return null;
  if (isError) return <p className="text-sm text-destructive">No se pudo comprobar si hay una simulación activa.</p>;
  if (!lote) return null;
  return <>
    <span title={motivoSoloLectura ?? undefined}>
      <Button variant="outline" size="sm" disabled={isReadOnly} onClick={() => { setTexto(''); setError(''); setOpen(true); }}>
        <Trash2 className="h-4 w-4 mr-2" />Borrar simulación
      </Button>
    </span>
    <Dialog open={open} onOpenChange={(value) => { if (!limpiar.isPending) setOpen(value); }}>
      <DialogContent onEscapeKeyDown={(e) => { if (limpiar.isPending) e.preventDefault(); }} onPointerDownOutside={(e) => { if (limpiar.isPending) e.preventDefault(); }}>
        <DialogHeader>
          <DialogTitle>Borrar simulación</DialogTitle>
          <DialogDescription>Se borrarán solo las ubicaciones, conteos y validaciones del lote simulado de {inventory?.nombre}, incluidos los conteos ficticios de proveedores. Las referencias quedarán como estaban antes. Si hubo cambios posteriores, no se borrará nada.</DialogDescription>
        </DialogHeader>
        <p className="text-sm">No se tocan saldos ERP, costos, los conteos reales de la Zona Proveedores ni otros inventarios.</p>
        <label htmlFor="confirmar-borrar-simulacion" className="text-sm font-medium">Escribe BORRAR para confirmar</label>
        <Input id="confirmar-borrar-simulacion" value={texto} onChange={(e) => setTexto(e.target.value)} disabled={limpiar.isPending} autoComplete="off" />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" disabled={limpiar.isPending} onClick={() => setOpen(false)}>Cancelar</Button>
          <Button variant="destructive" disabled={limpiar.isPending || !puedeBorrarSimulacion(role, !!lote, inventory?.status, isReadOnly, texto)} onClick={() => limpiar.mutate()}>
            {limpiar.isPending ? 'Borrando…' : 'Confirmar borrado'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
