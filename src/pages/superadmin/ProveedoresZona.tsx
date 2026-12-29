import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { Truck } from 'lucide-react';
import AppLayout, { EmbeddedLayout } from '@/components/layout/AppLayout';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import Proveedores from '@/pages/superadmin/Proveedores';
import InventarioProveedores from '@/pages/superadmin/InventarioProveedores';

/** Catálogo e inventario de proveedores en una sola pantalla. */
const ProveedoresZona: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'inventario' ? 'inventario' : 'catalogo';

  return (
    <AppLayout
      title="Proveedores"
      subtitle="Catálogo, líderes asignados y saldos de MP y PP en proveedores"
      showBackButton
      backPath="/dashboard"
      roleConfig={{ label: 'Proveedores', icon: Truck, colorClass: 'text-orange-500', bgClass: 'bg-orange-500/10' }}
    >
      <Tabs value={tab} onValueChange={(t) => setParams({ tab: t }, { replace: true })}>
        <TabsList className="mb-4">
          <TabsTrigger value="catalogo">Catálogo</TabsTrigger>
          <TabsTrigger value="inventario">Inventario</TabsTrigger>
        </TabsList>
        <EmbeddedLayout>
          <TabsContent value="catalogo"><Proveedores /></TabsContent>
          <TabsContent value="inventario"><InventarioProveedores /></TabsContent>
        </EmbeddedLayout>
      </Tabs>
    </AppLayout>
  );
};

export default ProveedoresZona;
