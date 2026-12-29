import React from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import AppLayout from '@/components/layout/AppLayout';
import GroupedTranscriptionTab from '@/components/supervisor/GroupedTranscriptionTab';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { FileEdit } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useInventory } from '@/contexts/InventoryContext';

const roundLabels: Record<number, { title: string; color: string }> = {
  1: { title: 'Conteo 1', color: 'text-blue-500' },
  2: { title: 'Conteo 2', color: 'text-purple-500' },
  3: { title: 'Conteo 3 - Desempate', color: 'text-amber-500' },
  4: { title: 'Conteo 4 - Final', color: 'text-orange-500' },
};

const ConteoRound: React.FC = () => {
  const { round } = useParams<{ round: string }>();
  const navigate = useNavigate();
  const { role, user } = useAuth();
  const { inventoryId } = useInventory();

  // Bodegas físicas y puntos del líder, para que sepa qué le corresponde contar
  const { data: zonaLider } = useQuery({
    queryKey: ['zona-lider', inventoryId, user?.id],
    enabled: role === 'supervisor' && !!inventoryId && !!user?.id,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('locations')
        .select('location_name, punto_referencia')
        .eq('inventory_id', inventoryId!)
        .eq('assigned_supervisor_id', user!.id)
        .eq('activo', true)
        .limit(5000);
      if (error) throw error;
      const porBodega = new Map<string, Set<string>>();
      (data ?? []).forEach((l) => {
        if (!l.location_name) return;
        const puntos = porBodega.get(l.location_name) ?? new Set<string>();
        if (l.punto_referencia) puntos.add(l.punto_referencia);
        porBodega.set(l.location_name, puntos);
      });
      return [...porBodega.entries()]
        .map(([b, p]) => (p.size ? `${b} (${[...p].sort().join(', ')})` : b))
        .sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))
        .join(' · ');
    },
  });
  
  const parsedRound = parseInt(round || '1', 10);
  const roundNumber = (parsedRound >= 1 && parsedRound <= 4 ? parsedRound : 1) as 1 | 2 | 3 | 4;

  // Validate round number
  if (parsedRound < 1 || parsedRound > 4) {
    navigate('/gestion-operativa');
    return null;
  }

  // Determine control filter based on role
  const controlFilter = React.useMemo(() => {
    switch (role) {
      case 'admin_mp':
        return 'not_null' as const;
      case 'admin_pp':
        return 'null' as const;
      default:
        return 'all' as const;
    }
  }, [role]);

  const isAdminMode = role !== 'supervisor';

  const subtitle = React.useMemo(() => {
    switch (role) {
      case 'admin_mp':
        return 'Materia Prima';
      case 'admin_pp':
        return 'Producto en Proceso';
      case 'superadmin':
        return undefined;
      default:
        return zonaLider || 'Tus ubicaciones asignadas';
    }
  }, [role, zonaLider]);

  const roundConfig = roundLabels[roundNumber] || roundLabels[1];

  return (
    <AppLayout
      title={roundConfig.title}
      subtitle={subtitle}
      showBackButton={true}
      backPath="/gestion-operativa"
      fullWidth={true}
    >
      <div className="h-[calc(100vh-200px)] min-h-[500px]">
        <Card className="h-full">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2">
              <FileEdit className="h-5 w-5 text-primary" />
              Transcripción de Conteos
            </CardTitle>
          </CardHeader>
          <CardContent className="h-[calc(100%-60px)] overflow-auto">
            <GroupedTranscriptionTab 
              roundNumber={roundNumber}
              isAdminMode={isAdminMode}
              controlFilter={controlFilter}
            />
          </CardContent>
        </Card>
      </div>
    </AppLayout>
  );
};

export default ConteoRound;
