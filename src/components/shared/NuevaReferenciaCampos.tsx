import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { Familia } from '@/lib/referenciaNueva';

interface Parecida { referencia: string; descripcion: string | null; familia: string }

interface Props {
  inventoryId: string | null;
  tipo: 'mppp' | 'pt';
  referencia: string;
  familia?: Familia | '';
  onFamilia?: (f: Familia) => void;
  descripcion: string;
  onDescripcion: (d: string) => void;
  confirmada: boolean;
  onConfirmada: (c: boolean) => void;
  /** El usuario eligió una referencia parecida en lugar de crear una nueva. */
  onUsarExistente: (referencia: string) => void;
  onCancelar: () => void;
}

/** Campos extra cuando la referencia digitada no existe en la maestra. */
const NuevaReferenciaCampos: React.FC<Props> = ({
  inventoryId, tipo, referencia, familia, onFamilia, descripcion, onDescripcion, confirmada, onConfirmada, onUsarExistente, onCancelar,
}) => {
  const { data: parecidas = [] } = useQuery({
    queryKey: ['referencias-parecidas', tipo, inventoryId, referencia],
    enabled: !!inventoryId && referencia.length >= 2,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('referencias_parecidas', { _inventory_id: inventoryId!, _texto: referencia, _tipo: tipo });
      if (error) throw error;
      return (data ?? []) as unknown as Parecida[];
    },
  });

  return (
    <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-medium text-foreground">Referencia nueva: <span className="font-mono">{referencia}</span></p>
        <Button type="button" size="sm" variant="ghost" onClick={onCancelar}>Cancelar</Button>
      </div>

      {parecidas.length > 0 && (
        <div className="space-y-1 text-sm">
          <p className="text-muted-foreground">¿Quisiste decir…?</p>
          <div className="flex flex-wrap gap-2">
            {parecidas.map(p => (
              <Button key={p.referencia} type="button" size="sm" variant="outline" onClick={() => onUsarExistente(p.referencia)}
                title={p.descripcion ?? undefined}>
                {p.referencia} <span className="ml-1 text-muted-foreground">· {p.familia}</span>
              </Button>
            ))}
          </div>
        </div>
      )}

      {tipo === 'mppp' && (
        <div className="space-y-2">
          <Label htmlFor="nueva-familia">Familia *</Label>
          <Select value={familia ?? ''} onValueChange={v => onFamilia?.(v as Familia)}>
            <SelectTrigger id="nueva-familia"><SelectValue placeholder="Seleccione familia" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="MP">Materia Prima (MP)</SelectItem>
              <SelectItem value="PP">Producto en Proceso (PP)</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="nueva-descripcion">Descripción *</Label>
        <Input id="nueva-descripcion" value={descripcion} onChange={e => onDescripcion(e.target.value)} placeholder="Qué es el material" />
      </div>

      <div className="flex items-start gap-2">
        <Checkbox id="nueva-confirmo" checked={confirmada} onCheckedChange={v => onConfirmada(v === true)} className="mt-0.5" />
        <Label htmlFor="nueva-confirmo" className="font-normal leading-snug">
          Confirmo que es una referencia nueva. Queda con ERP en 0 y sin costo hasta que el superadmin la complete.
        </Label>
      </div>
    </div>
  );
};

export default NuevaReferenciaCampos;
