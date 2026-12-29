import React from 'react';
import { Link } from 'react-router-dom';
import { Info } from 'lucide-react';

/** Aviso en las pantallas anteriores de carga: ahora los saldos del ERP entran por Carga ERP. */
const CargaErpAviso: React.FC<{ texto?: string }> = ({ texto }) => (
  <div className="flex items-start gap-3 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
    <Info className="h-4 w-4 mt-0.5 shrink-0 text-primary" />
    <p className="text-foreground">
      {texto ?? 'Los saldos del ERP ahora se cargan desde una sola pantalla, con un Excel de hasta 4 hojas (MP, PP, PT y PROVEEDORES).'}{' '}
      <Link to="/superadmin/carga-erp" className="font-medium text-primary underline underline-offset-2">Ir a Carga ERP</Link>
    </p>
  </div>
);

export default CargaErpAviso;
