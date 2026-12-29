import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useInventory } from '@/contexts/InventoryContext';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

const ROUNDS = [1, 2, 3, 4] as const;
const FINALES = '("auditado","cerrado_forzado","n/a")';

interface RoundSelectorCardsProps {
  /** Base de la ruta de conteo. Por defecto MP/PP. */
  basePath?: string;
}

interface Resumen { pendientes: number; transcritas: number }

/** Ubicaciones pendientes y transcritas por ronda, con el mismo alcance que ve cada rol al transcribir. */
const RoundSelectorCards: React.FC<RoundSelectorCardsProps> = ({ basePath = '/gestion-operativa/conteo' }) => {
  const navigate = useNavigate();
  const { role, user } = useAuth();
  const { inventoryId } = useInventory();
  const esPt = basePath.includes('/pt/');

  const { data } = useQuery({
    queryKey: ['rondas-resumen', esPt ? 'pt' : 'mppp', inventoryId, role, user?.id],
    enabled: !!inventoryId && !!user?.id,
    staleTime: 30 * 1000,
    queryFn: async (): Promise<Record<number, Resumen>> => {
      const contar = async (round: number, estado: 'pendiente' | 'contado') => {
        const ronda = round <= 2 ? 1 : round;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let q: any;
        if (esPt) {
          q = supabase.from('pt_locations')
            .select('id, pt_master!inner(audit_round, status_slug)', { count: 'exact', head: true })
            .eq('inventory_id', inventoryId!)
            .eq('activo', true)
            .eq('pt_master.audit_round', ronda)
            .not('pt_master.status_slug', 'in', FINALES);
        } else {
          q = supabase.from('locations_bodega_view')
            .select('id', { count: 'exact', head: true })
            .eq('inventory_id', inventoryId!)
            .eq('bodega_round', ronda)
            .not('bodega_status', 'in', FINALES);
          if (role === 'admin_mp') q = q.eq('bodega', 'almacen');
          if (role === 'admin_pp') q = q.eq('bodega', 'planta');
        }
        q = q.eq(`status_c${round}`, estado);
        if (estado === 'pendiente') q = q.is('validated_at_round', null);
        if (role === 'supervisor') q = q.eq('assigned_supervisor_id', user!.id);
        const { count, error } = await q;
        if (error) throw error;
        return count ?? 0;
      };
      const out: Record<number, Resumen> = {};
      await Promise.all(ROUNDS.map(async (r) => {
        const [pendientes, transcritas] = await Promise.all([contar(r, 'pendiente'), contar(r, 'contado')]);
        out[r] = { pendientes, transcritas };
      }));
      return out;
    },
  });

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
      {ROUNDS.map((round) => {
        const r = data?.[round];
        const activa = !!r && r.pendientes > 0;
        const sinNada = !!r && r.pendientes === 0 && r.transcritas === 0;
        const motivo = !r ? null
          : activa ? null
          : sinNada ? (round <= 2 ? 'Aún no hay ubicaciones para contar' : 'Solo aplica si hay diferencias en la ronda anterior')
          : 'Todo transcrito';
        return (
          <Card
            key={round}
            role="button"
            tabIndex={0}
            onClick={() => navigate(`${basePath}/${round}`)}
            onKeyDown={(e) => { if (e.key === 'Enter') navigate(`${basePath}/${round}`); }}
            className={`cursor-pointer transition-all duration-300 hover:shadow-lg border p-6 space-y-3 ${
              activa ? 'bg-card border-primary/40 hover:scale-[1.02]' : 'bg-muted/40 text-muted-foreground'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className={`text-2xl font-semibold ${activa ? 'text-foreground' : ''}`}>Conteo {round}</h3>
              {activa && <Badge>Activa</Badge>}
            </div>
            {r ? (
              sinNada ? (
                <p className="text-sm">{motivo}</p>
              ) : (
                <div className="text-sm space-y-0.5">
                  <p><span className={`font-semibold ${activa ? 'text-foreground' : ''}`}>{r.pendientes.toLocaleString('es-CO')}</span> pendientes</p>
                  <p><span className="font-semibold">{r.transcritas.toLocaleString('es-CO')}</span> transcritas</p>
                  {motivo && <p className="text-xs italic pt-1">{motivo}</p>}
                </div>
              )
            ) : (
              <p className="text-sm">—</p>
            )}
          </Card>
        );
      })}
    </div>
  );
};

export default RoundSelectorCards;
