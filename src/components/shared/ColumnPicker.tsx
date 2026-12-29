import React, { useCallback, useMemo, useState } from 'react';
import { Columns3 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export interface ColumnaDef {
  id: string;
  label: string;
  /** Siempre visible: no aparece en el selector. */
  fija?: boolean;
  /** Oculta mientras el usuario no la active. */
  oculta?: boolean;
}

export interface Columnas {
  defs: ColumnaDef[];
  ve: (id: string) => boolean;
  alternar: (id: string) => void;
  visibles: number;
}

const leer = (clave: string): Record<string, boolean> => {
  try {
    return JSON.parse(localStorage.getItem(`tercol.columnas.${clave}`) || '{}');
  } catch {
    return {};
  }
};

/**
 * Columnas visibles de una tabla ancha. La elección del usuario se recuerda en el navegador.
 * `vacias` son columnas sin ningún dato: quedan ocultas hasta que el usuario las active.
 */
export function useColumnas(clave: string, defs: ColumnaDef[], vacias: string[] = []): Columnas {
  const [elegidas, setElegidas] = useState<Record<string, boolean>>(() => leer(clave));
  const vaciasKey = vacias.join('|');

  const ve = useCallback((id: string) => {
    const def = defs.find(d => d.id === id);
    if (!def || def.fija) return true;
    if (id in elegidas) return elegidas[id];
    return !def.oculta && !vaciasKey.split('|').includes(id);
  }, [defs, elegidas, vaciasKey]);

  const alternar = useCallback((id: string) => {
    setElegidas(prev => {
      const next = { ...prev, [id]: !ve(id) };
      try { localStorage.setItem(`tercol.columnas.${clave}`, JSON.stringify(next)); } catch { /* sin almacenamiento */ }
      return next;
    });
  }, [clave, ve]);

  const visibles = useMemo(() => defs.filter(d => ve(d.id)).length, [defs, ve]);
  return { defs, ve, alternar, visibles };
}

const ColumnPicker: React.FC<{ columnas: Columnas }> = ({ columnas }) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button variant="outline" size="sm" className="gap-2">
        <Columns3 className="w-4 h-4" />
        Columnas
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-56">
      <DropdownMenuLabel>Columnas visibles</DropdownMenuLabel>
      <DropdownMenuSeparator />
      {columnas.defs.filter(d => !d.fija).map(d => (
        <DropdownMenuCheckboxItem
          key={d.id}
          checked={columnas.ve(d.id)}
          onCheckedChange={() => columnas.alternar(d.id)}
          onSelect={(e) => e.preventDefault()}
        >
          {d.label}
        </DropdownMenuCheckboxItem>
      ))}
    </DropdownMenuContent>
  </DropdownMenu>
);

export default ColumnPicker;
