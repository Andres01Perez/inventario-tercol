import React, { useState } from 'react';
import { Calculator } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { unidadesDesdeLios } from '@/lib/metodoConteo';

interface Props {
  lio: number;
  disabled?: boolean;
  onUnidades: (unidades: number) => void;
}

/** Ayuda opcional para ubicaciones POR LIOS: líos × lío + sueltas. La cantidad se guarda en unidades. */
const LiosHelper: React.FC<Props> = ({ lio, disabled, onUnidades }) => {
  const [open, setOpen] = useState(false);
  const [lios, setLios] = useState('');
  const [sueltas, setSueltas] = useState('');
  const total = lios === '' ? null : unidadesDesdeLios(Number(lios), lio, sueltas === '' ? 0 : Number(sueltas));

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" size="sm" variant="outline" className="h-9 px-2" disabled={disabled} aria-label="Calcular por líos">
          <Calculator className="w-4 h-4 mr-1" />×{lio}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 space-y-3" align="end">
        <p className="text-sm font-medium">Líos de {lio} unidades</p>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label htmlFor="lios-n" className="text-xs">N.º de líos</Label>
            <Input id="lios-n" type="number" min="0" step="1" inputMode="numeric" value={lios} onChange={(e) => setLios(e.target.value)} autoFocus />
          </div>
          <div className="space-y-1">
            <Label htmlFor="lios-s" className="text-xs">Sueltas</Label>
            <Input id="lios-s" type="number" min="0" step="0.01" inputMode="decimal" value={sueltas} onChange={(e) => setSueltas(e.target.value)} />
          </div>
        </div>
        <p className="text-sm text-muted-foreground">
          Total: <span className="font-semibold text-foreground">{total === null ? '—' : `${total.toLocaleString('es-CO')} unidades`}</span>
        </p>
        <Button
          type="button"
          size="sm"
          className="w-full"
          disabled={total === null}
          onClick={() => { onUnidades(total!); setOpen(false); setLios(''); setSueltas(''); }}
        >
          Usar esta cantidad
        </Button>
      </PopoverContent>
    </Popover>
  );
};

export default LiosHelper;
