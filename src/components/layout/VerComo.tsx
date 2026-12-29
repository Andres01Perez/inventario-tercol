import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Eye, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { etiquetaRol, ROLES_VER_COMO, type RolVerComo } from '@/lib/verComo';
import { verComoExigeUsuario } from '@/lib/accesoRol';

const NINGUNO = '__ninguno__';

/** Botón "Ver como…" del encabezado. Solo lo ve el superadmin real, fuera del modo. */
export const VerComoButton: React.FC = () => {
  const { realRole, verComo, iniciarVerComo } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [rol, setRol] = useState<RolVerComo>('admin_mp');
  const [usuarioId, setUsuarioId] = useState<string>(NINGUNO);
  const [busy, setBusy] = useState(false);

  const { data: usuarios = [], isLoading } = useQuery({
    queryKey: ['ver-como-usuarios'],
    enabled: open && realRole === 'superadmin',
    queryFn: async () => {
      const { data: roles, error } = await supabase.from('user_roles').select('user_id, role').in('role', ROLES_VER_COMO);
      if (error) throw error;
      const ids = (roles ?? []).map((r) => r.user_id);
      if (ids.length === 0) return [];
      const { data: perfiles, error: e2 } = await supabase.from('profiles').select('id, full_name, email').in('id', ids);
      if (e2) throw e2;
      const porId = new Map((perfiles ?? []).map((p) => [p.id, p]));
      return (roles ?? [])
        .map((r) => ({ id: r.user_id, role: r.role as string, full_name: porId.get(r.user_id)?.full_name ?? null, email: porId.get(r.user_id)?.email ?? null }))
        .sort((a, b) => (a.full_name ?? a.email ?? '').localeCompare(b.full_name ?? b.email ?? '', 'es'));
    },
  });

  if (realRole !== 'superadmin' || verComo) return null;

  const delRol = usuarios.filter((u) => u.role === rol);
  const obligatorio = verComoExigeUsuario(rol);
  const elegido = delRol.find((u) => u.id === usuarioId) ?? null;

  const activar = async () => {
    setBusy(true);
    try {
      await iniciarVerComo(rol, elegido ? { id: elegido.id, full_name: elegido.full_name, email: elegido.email } : null);
      setOpen(false);
      navigate('/dashboard');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo activar Ver como');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="gap-2">
          <Eye className="w-4 h-4" />
          <span className="hidden sm:inline">Ver como…</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Ver como</DialogTitle>
          <DialogDescription>
            Verás la app como ese rol o usuario, en solo lectura: ningún botón que guarde funciona. Al recargar la página vuelves a tu vista.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="ver-como-rol">Rol</Label>
            <Select value={rol} onValueChange={(v) => { setRol(v as RolVerComo); setUsuarioId(NINGUNO); }}>
              <SelectTrigger id="ver-como-rol"><SelectValue /></SelectTrigger>
              <SelectContent className="bg-popover z-50">
                {ROLES_VER_COMO.map((r) => <SelectItem key={r} value={r}>{etiquetaRol(r)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="ver-como-usuario">Usuario{obligatorio ? '' : ' (opcional)'}</Label>
            <Select value={usuarioId} onValueChange={setUsuarioId} disabled={isLoading}>
              <SelectTrigger id="ver-como-usuario"><SelectValue placeholder={isLoading ? 'Cargando…' : 'Elige un usuario'} /></SelectTrigger>
              <SelectContent className="bg-popover z-50 max-h-72">
                {!obligatorio && <SelectItem value={NINGUNO}>Cualquier {etiquetaRol(rol)}</SelectItem>}
                {delRol.map((u) => (
                  <SelectItem key={u.id} value={u.id}>{u.full_name || u.email || 'Sin nombre'}{u.full_name && u.email ? ` · ${u.email}` : ''}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {obligatorio && <p className="text-xs text-muted-foreground">{rol === 'lider_proveedores' ? 'Hay que elegir a quién ver: así salen solo sus proveedores asignados.' : 'Para un líder hay que elegir a quién ver: así salen sus ubicaciones, su bodega y sus pendientes.'}</p>}
            {!isLoading && delRol.length === 0 && <p className="text-xs text-muted-foreground">No hay usuarios con este rol.</p>}
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
          <Button type="button" onClick={activar} disabled={busy || (obligatorio && !elegido)}>
            {busy && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}Ver como {etiquetaRol(rol)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** Barra fija mientras el modo "Ver como" está activo. */
export const VerComoBar: React.FC = () => {
  const { verComo, salirVerComo } = useAuth();
  const navigate = useNavigate();
  if (!verComo) return null;
  const quien = verComo.nombre || verComo.email;
  return (
    <div role="status" data-testid="ver-como-barra" className="sticky top-0 z-50 bg-amber-400 text-amber-950 border-b border-amber-600">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-10 flex items-center justify-between gap-3">
        <p className="text-sm font-medium truncate flex items-center gap-2">
          <Eye className="w-4 h-4 shrink-0" />
          <span className="truncate">Viendo como {quien ? `${quien} · ` : ''}{etiquetaRol(verComo.rol)} · solo lectura</span>
        </p>
        <Button
          type="button" size="sm" variant="outline"
          className="h-7 gap-1 bg-amber-50 text-amber-950 border-amber-700 hover:bg-white hover:text-amber-950"
          onClick={async () => { await salirVerComo(); navigate('/dashboard'); }}
        >
          <X className="w-3.5 h-3.5" />Salir
        </Button>
      </div>
    </div>
  );
};
