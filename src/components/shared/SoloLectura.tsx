import React from 'react';
import { useInventory } from '@/contexts/InventoryContext';

/** ¿La pantalla está en solo lectura (inventario histórico o modo "Ver como") y por qué? */
export const useSoloLectura = () => {
  const { isReadOnly, motivoSoloLectura } = useInventory();
  return { bloqueado: isReadOnly, motivo: motivoSoloLectura ?? undefined };
};

/**
 * Envuelve un botón que escribe: en solo lectura muestra el motivo al pasar el cursor.
 * El botón debe recibir además `disabled={bloqueado}`.
 */
export const ConMotivo: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => {
  const { bloqueado, motivo } = useSoloLectura();
  if (!bloqueado) return <>{children}</>;
  return <span title={motivo} className={`inline-flex cursor-not-allowed ${className ?? ''}`}>{children}</span>;
};
