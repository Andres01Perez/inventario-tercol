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
import { bodegaDeRol, nombreBodega } from '@/lib/verComo';
import { useCompartidas } from '@/hooks/useCompartidas';

const GestionOperativa: React.FC = () => {
  const { role, user } = useAuth();
  const { inventoryId } = useInventory();
  // Referencias que no avanzan porque falta el conteo de otra ubicación (el líder recibe solo las suyas).
  const { data: compartidas } = useCompartidas(inventoryId, role !== 'lider_proveedores');
  const miBodega = bodegaDeRol(role);
  const esperando = [...(compartidas?.esperando ?? [])].filter((k) => !miBodega || k.endsWith(`|${miBodega}`));

  const isSupervisor = role === 'supervisor';
  const esLiderProv = role === 'lider_proveedores';

  const subtitle = React.useMemo(() => {
    switch (role) {
      case 'admin_mp':
      case 'admin_pp':
        return nombreBodega(bodegaDeRol(role));
      case 'superadmin':
        return undefined;
      case 'lider_proveedores':
        return 'Tus proveedores asignados';
      default:
        return 'Tus ubicaciones asignadas';
    }
  }, [role]);

  // Pisos de PT: los del inventario (admins) o los del líder en cualquier inventario (así se reconoce a un líder de PT
  // aunque en este inventario todavía no le hayan asignado piso).
  const { data: ptFloors = 0 } = useQuery({
    queryKey: ['pt-floors-count', user?.id, inventoryId, isSupervisor],
    enabled: !!user?.id && !!inventoryId && !esLiderProv,
    queryFn: async () => {
      let query = supabase
        .from('pt_floor_assignments')
        .select('id', { count: 'exact', head: true });
      query = isSupervisor ? query.eq('supervisor_id', user!.id) : query.eq('inventory_id', inventoryId!);
      const { count, error } = await query;
      if (error) throw error;
      return count ?? 0;
    },
  });

  // Ubicaciones PT del inventario que ve este usuario (el líder, solo las suyas).
  const { data: ptLocations = 0 } = useQuery({
    queryKey: ['pt-locations-count', user?.id, inventoryId, isSupervisor],
    enabled: !!user?.id && !!inventoryId && !esLiderProv,
    queryFn: async () => {
      let query = supabase
        .from('pt_locations')
        .select('id', { count: 'exact', head: true })
        .eq('inventory_id', inventoryId!)
        .eq('activo', true);
      if (isSupervisor) query = query.eq('assigned_supervisor_id', user!.id);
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
  const showProv = role === 'superadmin' || esLiderProv || provCount > 0;

  // PT: siempre para el superadmin; para los demás, si tienen pisos o ubicaciones PT.
  const showPt = !esLiderProv && (role === 'superadmin' || ptFloors > 0 || ptLocations > 0);
  const showMpPp = !esLiderProv && (!isSupervisor || mpppLocations > 0 || (!showPt && !showProv));
  const tituloMpPp = bodegaDeRol(role) ? nombreBodega(bodegaDeRol(role)) : 'Almacén / Planta (MP y PP)';

  return (
    <AppLayout
      title="Gestión Operativa"
      subtitle={subtitle}
      showBackButton={!isSupervisor && !esLiderProv}
      backPath="/dashboard"
    >
      <div className="space-y-8">
        {showMpPp && (
          <section className="space-y-4">
            <div>
              <h2 className="text-xl font-semibold text-foreground">{tituloMpPp}</h2>
              <p className="text-muted-foreground">
                {isSupervisor
                  ? 'Transcribe los conteos para tus ubicaciones asignadas'
                  : 'Gestiona y transcribe conteos de inventario'}
              </p>
            </div>
            <RoundSelectorCards />
            {esperando.length > 0 && (
              <p className="text-sm text-amber-700 dark:text-amber-400" title={esperando.slice(0, 30).map((k) => k.split('|')[0]).join(', ')}>
                <span className="font-semibold">{esperando.length.toLocaleString('es-CO')}</span>{' '}
                {esperando.length === 1 ? 'referencia está' : 'referencias están'} esperando otra ubicación: ya tienen el conteo de la ronda en una ubicación y falta el de otra.
              </p>
            )}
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
            {ptLocations > 0 ? (
              <RoundSelectorCards basePath="/gestion-operativa/pt/conteo" />
            ) : (
              <p className="rounded-xl border border-dashed border-border bg-muted/30 p-6 text-sm text-muted-foreground">
                {isSupervisor ? 'Aún no hay ubicaciones PT asignadas' : 'Aún no hay ubicaciones PT cargadas'}
              </p>
            )}
          </section>
        )}

        {showProv && (
          <section className="space-y-4">
            <div>
              <h2 className="text-xl font-semibold text-foreground">Proveedores</h2>
              <p className="text-muted-foreground">MP y PP en poder de proveedores: conteo del proveedor y conteos TERCOL</p>
            </div>
            {esLiderProv && provCount === 0 ? (
              <p className="rounded-xl border border-dashed border-border bg-muted/30 p-6 text-sm text-muted-foreground">
                Aún no tienes proveedores asignados. Pídeselo al superadmin.
              </p>
            ) : (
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
            )}
          </section>
        )}
      </div>
    </AppLayout>
  );
};

export default GestionOperativa;
