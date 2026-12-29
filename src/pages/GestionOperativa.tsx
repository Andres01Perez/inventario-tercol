import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { useInventory } from '@/contexts/InventoryContext';
import { supabase } from '@/integrations/supabase/client';
import AppLayout from '@/components/layout/AppLayout';
import RoundSelectorCards from '@/components/shared/RoundSelectorCards';
import { Link } from 'react-router-dom';
import { Truck } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';

const GestionOperativa: React.FC = () => {
  const { role, user } = useAuth();
  const { inventoryId } = useInventory();

  const isSupervisor = role === 'supervisor';

  const subtitle = React.useMemo(() => {
    switch (role) {
      case 'admin_mp':
        return 'Materia Prima';
      case 'admin_pp':
        return 'Producto en Proceso';
      case 'superadmin':
        return 'Todas las referencias';
      default:
        return 'Tus ubicaciones asignadas';
    }
  }, [role]);

  // ¿El supervisor tiene pisos de PT asignados?
  const { data: ptFloors = 0 } = useQuery({
    queryKey: ['pt-floors-count', user?.id, inventoryId, isSupervisor],
    enabled: !!user?.id && !!inventoryId,
    queryFn: async () => {
      let query = supabase
        .from('pt_floor_assignments')
        .select('id', { count: 'exact', head: true })
        .eq('inventory_id', inventoryId!);
      if (isSupervisor) query = query.eq('supervisor_id', user!.id);
      const { count, error } = await query;
      if (error) throw error;
      return count ?? 0;
    },
  });

  // ¿El supervisor tiene ubicaciones MP/PP asignadas?
  const { data: mpppLocations = 0 } = useQuery({
    queryKey: ['mppp-locations-count', user?.id, inventoryId, isSupervisor],
    enabled: !!user?.id && !!inventoryId && isSupervisor,
    queryFn: async () => {
      const { count, error } = await supabase
        .from('locations')
        .select('id', { count: 'exact', head: true })
        .eq('inventory_id', inventoryId!)
        .eq('assigned_supervisor_id', user!.id);
      if (error) throw error;
      return count ?? 0;
    },
  });

  // ¿Tiene proveedores a cargo? (el superadmin ve todos)
  const { data: provCount = 0 } = useQuery({
    queryKey: ['prov', 'asignados-count', user?.id, role],
    enabled: !!user?.id,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      const query = role === 'superadmin'
        ? db.from('proveedores').select('id', { count: 'exact', head: true }).eq('activo', true)
        : db.from('prov_asignaciones').select('id', { count: 'exact', head: true }).eq('supervisor_id', user!.id);
      const { count, error } = await query;
      if (error) throw error;
      return count ?? 0;
    },
  });
  const showProv = role === 'superadmin' || provCount > 0;

  const showPt = ptFloors > 0;
  const showMpPp = !isSupervisor || mpppLocations > 0 || (!showPt && !showProv);

  return (
    <AppLayout
      title="Gestión Operativa"
      subtitle={subtitle}
      showBackButton={true}
      backPath="/dashboard"
    >
      <div className="space-y-8">
        {showMpPp && (
          <section className="space-y-4">
            <div>
              <h2 className="text-xl font-semibold text-foreground">Almacén / Planta (MP y PP)</h2>
              <p className="text-muted-foreground">
                {isSupervisor
                  ? 'Transcribe los conteos para tus ubicaciones asignadas'
                  : 'Gestiona y transcribe conteos de inventario'}
              </p>
            </div>
            <RoundSelectorCards />
          </section>
        )}

        {showPt && (
          <section className="space-y-4">
            <div>
              <h2 className="text-xl font-semibold text-foreground">Producto Terminado (PT)</h2>
              <p className="text-muted-foreground">
                {isSupervisor
                  ? 'Transcribe los conteos de los pisos que tienes asignados'
                  : 'Gestiona y transcribe conteos de producto terminado'}
              </p>
            </div>
            <RoundSelectorCards basePath="/gestion-operativa/pt/conteo" />
          </section>
        )}

        {showProv && (
          <section className="space-y-4">
            <div>
              <h2 className="text-xl font-semibold text-foreground">Proveedores</h2>
              <p className="text-muted-foreground">MP y PP en poder de proveedores: conteo del proveedor y conteos TERCOL</p>
            </div>
            <Link to="/gestion-operativa/proveedores" className="block max-w-md">
              <Card className="glass-card-interactive cursor-pointer">
                <CardContent className="p-6 flex items-center gap-4">
                  <div className="w-12 h-12 rounded-xl bg-orange-500/10 flex items-center justify-center">
                    <Truck className="w-6 h-6 text-orange-500" />
                  </div>
                  <div>
                    <p className="font-semibold text-foreground">Conteo de Proveedores</p>
                    <p className="text-sm text-muted-foreground">
                      {role === 'superadmin' ? `${provCount} ${provCount === 1 ? 'proveedor activo' : 'proveedores activos'}` : `${provCount} ${provCount === 1 ? 'proveedor asignado' : 'proveedores asignados'}`}
                    </p>
                  </div>
                </CardContent>
              </Card>
            </Link>
          </section>
        )}
      </div>
    </AppLayout>
  );
};

export default GestionOperativa;
