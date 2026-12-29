import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { MapPin } from 'lucide-react';
import AppLayout, { EmbeddedLayout } from '@/components/layout/AppLayout';
import { useAuth } from '@/contexts/AuthContext';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import GestionUbicacion from '@/pages/admin/GestionUbicacion';
import GestionResponsables from '@/pages/admin/GestionResponsables';
import UbicacionesPT from '@/pages/pt/UbicacionesPT';
import ResponsablesPT from '@/pages/pt/ResponsablesPT';
import BodegasPuntosPanel from '@/components/shared/BodegasPuntosPanel';

const TABS = ['ubicaciones', 'responsables', 'catalogo', 'pt'] as const;
type Tab = (typeof TABS)[number];

/** Ubicaciones, asignación de líderes, catálogo de bodegas y PT en una sola pantalla. */
const UbicacionesResponsables: React.FC = () => {
  const { role } = useAuth();
  const [params, setParams] = useSearchParams();
  const verPt = role === 'superadmin';
  const pedido = params.get('tab') as Tab | null;
  const tab: Tab = pedido && TABS.includes(pedido) && (pedido !== 'pt' || verPt) ? pedido : 'ubicaciones';
  const cambiar = (t: string) => setParams({ tab: t }, { replace: true });

  return (
    <AppLayout
      title="Ubicaciones y responsables"
      subtitle={role === 'admin_mp' ? 'Almacén' : role === 'admin_pp' ? 'Planta' : undefined}
      showBackButton
      backPath="/dashboard"
      fullWidth
      roleConfig={{ label: 'Ubicaciones', icon: MapPin, colorClass: 'text-cyan-500', bgClass: 'bg-cyan-500/10' }}
    >
      <Tabs value={tab} onValueChange={cambiar}>
        <TabsList className="mb-4">
          <TabsTrigger value="ubicaciones">Ubicaciones</TabsTrigger>
          <TabsTrigger value="responsables">Responsables</TabsTrigger>
          <TabsTrigger value="catalogo">Bodegas y puntos</TabsTrigger>
          {verPt && <TabsTrigger value="pt">PT</TabsTrigger>}
        </TabsList>
        <EmbeddedLayout>
          <TabsContent value="ubicaciones"><GestionUbicacion /></TabsContent>
          <TabsContent value="responsables"><GestionResponsables /></TabsContent>
          <TabsContent value="catalogo"><BodegasPuntosPanel /></TabsContent>
          {verPt && (
            <TabsContent value="pt" className="space-y-10">
              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-foreground">Ubicaciones de Producto Terminado</h2>
                <UbicacionesPT />
              </section>
              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-foreground">Responsables por piso</h2>
                <ResponsablesPT />
              </section>
            </TabsContent>
          )}
        </EmbeddedLayout>
      </Tabs>
    </AppLayout>
  );
};

export default UbicacionesResponsables;
