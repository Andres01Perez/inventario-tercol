import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { AdminsBodega } from '@/lib/bodegaAuditoria';

/** Admins de cada bodega de auditoría (admin_mp = Almacén, admin_pp = Planta). */
export const useAdminsBodega = () =>
  useQuery({
    queryKey: ['admins-bodega'],
    staleTime: 1000 * 60 * 10,
    queryFn: async (): Promise<AdminsBodega> => {
      const { data, error } = await supabase.from('user_roles').select('user_id, role').in('role', ['admin_mp', 'admin_pp']);
      if (error) throw error;
      return {
        mpIds: (data ?? []).filter((r) => r.role === 'admin_mp').map((r) => r.user_id),
        ppIds: (data ?? []).filter((r) => r.role === 'admin_pp').map((r) => r.user_id),
      };
    },
  });
