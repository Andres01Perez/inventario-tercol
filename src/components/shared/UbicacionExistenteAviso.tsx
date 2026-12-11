import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface UbicacionExistente {
  location_id: string;
  location_name: string | null;
  punto_referencia: string | null;
  lider: string | null;
  bodega: 'almacen' | 'planta';
  ronda: number;
  tiene_conteo: boolean;
  cantidad_ronda: number | null;
  validada: boolean;
}

interface Props {
  referencia: string;
  existente: UbicacionExistente;
  /** Cantidad digitada en el formulario, si la hay. */
  cantidad?: number | null;
  busy?: boolean;
  onIr?: () => void;
  onRegistrar?: () => void;
}

/** Aviso de "esta referencia ya está en esa bodega física", con las salidas posibles. */
const UbicacionExistenteAviso: React.FC<Props> = ({ referencia, existente, cantidad, busy, onIr, onRegistrar }) => {
  const hayCantidad = cantidad != null && Number.isFinite(cantidad);
  const puedeRegistrar = hayCantidad && !existente.tiene_conteo && !existente.validada && !!onRegistrar;
  return (
    <div role="alert" className="rounded-lg border border-yellow-500/40 bg-yellow-500/10 p-3 text-sm space-y-2">
      <p className="flex items-start gap-2 font-medium text-foreground">
        <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-yellow-600" />
        {referencia} ya está registrada en {existente.location_name ?? 'esa bodega'} de {existente.bodega === 'almacen' ? 'Almacén' : 'Planta'}
      </p>
      <p className="text-muted-foreground">
        Punto: {existente.punto_referencia || 'sin punto'} · Líder: {existente.lider || 'sin líder'}. No se crea una ubicación nueva.
      </p>
      {hayCantidad && existente.validada && (
        <p className="text-destructive">Esa ubicación ya fue validada y cerrada: no admite más conteos.</p>
      )}
      {hayCantidad && !existente.validada && existente.tiene_conteo && (
        <p className="text-destructive">
          Esa ubicación ya tiene el conteo {existente.ronda} registrado ({existente.cantidad_ronda}). La cantidad digitada no se guardó; si hay que corregirla, debe hacerlo su líder o el superadmin.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {onIr && <Button type="button" size="sm" variant="outline" onClick={onIr} disabled={busy}>Ir a esa ubicación</Button>}
        {puedeRegistrar && (
          <Button type="button" size="sm" onClick={onRegistrar} disabled={busy}>
            Registrar {cantidad} allí como conteo {existente.ronda}
          </Button>
        )}
      </div>
    </div>
  );
};

export default UbicacionExistenteAviso;
