import { METODOS_CONTEO, parseLio } from '@/lib/metodoConteo';
import { usePuntosConteo } from '@/hooks/usePuntosConteo';
import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useInventory } from '@/contexts/InventoryContext';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import SupervisorSelect from '@/components/shared/SupervisorSelect';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import UbicacionExistenteAviso, { UbicacionExistente } from '@/components/shared/UbicacionExistenteAviso';

export interface NewLocationPayload {
  master_reference: string;
  inventory_id: string;
  location_name: string | null;
  location_detail: string | null;
  punto_referencia: string | null;
  metodo_conteo: string | null;
  lio_conteo?: number | null;
  subcategoria: string | null;
  observaciones: string | null;
  assigned_supervisor_id: string | null;
  assigned_admin_id: string;
  activo: boolean;
  terminado: boolean;
}

interface AdminOption {
  id: string;
  full_name: string | null;
  email: string | null;
  role: 'admin_mp' | 'admin_pp';
  label: string;
}

interface CreateLocationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  masterReference: string;
  defaultBodega?: 'almacen' | 'planta' | null;
  onSuccess?: () => void;
  /** Lleva a la referencia en la lista de ubicaciones. */
  onGoToReference?: (referencia: string) => void;
}

const CreateLocationDialog: React.FC<CreateLocationDialogProps> = ({
  open,
  onOpenChange,
  masterReference,
  defaultBodega = null,
  onSuccess,
  onGoToReference,
}) => {
  const { profile, role } = useAuth();
  const { inventoryId, isReadOnly } = useInventory();
  const { toast } = useToast();

  const isSuperadmin = role === 'superadmin';
  const isAdminMP = role === 'admin_mp';
  const isAdminPP = role === 'admin_pp';

  const [bodega, setBodega] = useState<'almacen' | 'planta' | ''>(defaultBodega || '');
  const [locationName, setLocationName] = useState('');
  const [locationDetail, setLocationDetail] = useState('');
  const [puntoReferencia, setPuntoReferencia] = useState('');
  const [metodoConteo, setMetodoConteo] = useState('');
  const [lioConteo, setLioConteo] = useState('');
  const { bodegas: bodegasCatalogo, puntosDe } = usePuntosConteo();
  const [subcategoria, setSubcategoria] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [supervisorId, setSupervisorId] = useState<string | null>(null);
  const [activo, setActivo] = useState(true);
  const [terminado, setTerminado] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [existente, setExistente] = useState<UbicacionExistente | null>(null);
  // El aviso deja de aplicar en cuanto cambia la bodega o la ubicación.
  React.useEffect(() => { setExistente(null); }, [bodega, locationName, activo]);

  const { data: adminOptions } = useQuery<AdminOption[]>({
    queryKey: ['admin-bodega-options'],
    queryFn: async () => {
      if (!isSuperadmin) return [];
      const { data: roles, error: rolesError } = await supabase
        .from('user_roles')
        .select('user_id, role')
        .in('role', ['admin_mp', 'admin_pp']);
      if (rolesError) throw rolesError;
      if (!roles || roles.length === 0) return [];

      const userIds = roles.map((r) => r.user_id);
      const { data: profiles, error: profilesError } = await supabase
        .from('profiles')
        .select('id, full_name, email')
        .in('id', userIds);
      if (profilesError) throw profilesError;

      const profileMap = new Map(profiles?.map((p) => [p.id, p]) || []);
      return roles.map((r) => {
        const p = profileMap.get(r.user_id);
        return {
          id: r.user_id,
          full_name: p?.full_name ?? null,
          email: p?.email ?? null,
          role: r.role as 'admin_mp' | 'admin_pp',
          label: `${r.role === 'admin_mp' ? 'Almacén' : 'Planta'} — ${p?.full_name || p?.email || r.user_id}`,
        };
      });
    },
    enabled: isSuperadmin && open,
    staleTime: 5 * 60 * 1000,
  });

  const assignedAdminId = useMemo(() => {
    if (isAdminMP) return profile?.id || null;
    if (isAdminPP) return profile?.id || null;
    if (!isSuperadmin || !bodega) return null;
    const targetRole = bodega === 'almacen' ? 'admin_mp' : 'admin_pp';
    return adminOptions?.find((a) => a.role === targetRole)?.id || null;
  }, [isAdminMP, isAdminPP, isSuperadmin, profile?.id, bodega, adminOptions]);

  const resetForm = () => {
    setBodega(defaultBodega || '');
    setLocationName('');
    setLocationDetail('');
    setPuntoReferencia('');
    setMetodoConteo('');
    setSubcategoria('');
    setObservaciones('');
    setSupervisorId(null);
    setExistente(null);
  };

  const handleClose = () => {
    resetForm();
    onOpenChange(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inventoryId || !assignedAdminId) {
      toast({
        title: 'Error',
        description: 'Faltan datos obligatorios para crear la ubicación',
        variant: 'destructive',
      });
      return;
    }
    if (isReadOnly) {
      toast({
        title: 'Inventario cerrado',
        description: 'No se pueden crear ubicaciones en un inventario histórico',
        variant: 'destructive',
      });
      return;
    }

    setIsSaving(true);

    // Una referencia solo puede estar una vez por bodega física
    if (activo && locationName.trim()) {
      const bodegaForm = isSuperadmin ? bodega : isAdminMP ? 'almacen' : 'planta';
      const { data: found, error: foundError } = await supabase.rpc('buscar_ubicacion_existente', {
        _inventory_id: inventoryId,
        _referencia: masterReference,
        _bodega: bodegaForm,
        _location_name: locationName,
      });
      if (foundError) {
        setIsSaving(false);
        toast({ title: 'Error', description: foundError.message, variant: 'destructive' });
        return;
      }
      if (found) {
        setIsSaving(false);
        setExistente(found as unknown as UbicacionExistente);
        return;
      }
    }

    const payload: NewLocationPayload = {
      master_reference: masterReference,
      inventory_id: inventoryId,
      location_name: locationName.trim() || null,
      location_detail: locationDetail.trim() || null,
      punto_referencia: puntoReferencia.trim() || null,
      metodo_conteo: metodoConteo.trim() || null,
      lio_conteo: metodoConteo === 'POR LIOS' ? parseLio(lioConteo) : null,
      subcategoria: subcategoria.trim() || null,
      observaciones: observaciones.trim() || null,
      assigned_supervisor_id: supervisorId,
      assigned_admin_id: assignedAdminId,
      activo,
      terminado,
    };

    const { error } = await supabase.from('locations').insert(payload);
    setIsSaving(false);

    if (error) {
      toast({
        title: 'Error',
        description: error.message || 'No se pudo crear la ubicación',
        variant: 'destructive',
      });
      return;
    }

    toast({ title: 'Ubicación creada', description: `Nueva ubicación para ${masterReference}` });
    handleClose();
    onSuccess?.();
  };

  const canSubmit = !!assignedAdminId && !isReadOnly && !existente;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Agregar ubicación — {masterReference}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {isSuperadmin && (
            <div className="space-y-2">
              <Label htmlFor="bodega">Bodega *</Label>
              <Select value={bodega} onValueChange={(v) => setBodega(v as 'almacen' | 'planta')}>
                <SelectTrigger id="bodega">
                  <SelectValue placeholder="Seleccionar bodega" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="almacen">Almacén (MP)</SelectItem>
                  <SelectItem value="planta">Planta (PP)</SelectItem>
                </SelectContent>
              </Select>
              {!assignedAdminId && bodega && (
                <p className="text-xs text-destructive">
                  No hay un admin configurado para esta bodega.
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="location_name">Bodega física</Label>
              <Input
                id="location_name"
                list="catalogo-bodegas"
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
                placeholder="Ej. Bodega 1"
              />
              <datalist id="catalogo-bodegas">
                {bodegasCatalogo.map(b => <option key={b} value={b} />)}
              </datalist>
            </div>
            <div className="space-y-2">
              <Label htmlFor="location_detail">Detalle</Label>
              <Input
                id="location_detail"
                value={locationDetail}
                onChange={(e) => setLocationDetail(e.target.value)}
                placeholder="Ej. Estante A"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="punto_referencia">Punto</Label>
              <Input
                id="punto_referencia"
                list="catalogo-puntos"
                value={puntoReferencia}
                onChange={(e) => setPuntoReferencia(e.target.value.toUpperCase())}
                placeholder="Ej. S, T, AB"
              />
              <datalist id="catalogo-puntos">
                {puntosDe(locationName.trim() || null).map(p => <option key={p} value={p} />)}
              </datalist>
            </div>
            <div className="space-y-2">
              <Label htmlFor="metodo_conteo">Método de conteo</Label>
              <div className="flex gap-2">
                <Select value={metodoConteo || 'sin'} onValueChange={(v) => setMetodoConteo(v === 'sin' ? '' : v)}>
                  <SelectTrigger id="metodo_conteo"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="sin">Sin método</SelectItem>
                    {METODOS_CONTEO.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                  </SelectContent>
                </Select>
                {metodoConteo === 'POR LIOS' && (
                  <Input
                    aria-label="Lío de conteo"
                    type="number"
                    min="1"
                    className="w-24"
                    value={lioConteo}
                    onChange={(e) => setLioConteo(e.target.value)}
                    placeholder="×lío"
                  />
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="subcategoria">Subcategoría</Label>
              <Input
                id="subcategoria"
                value={subcategoria}
                onChange={(e) => setSubcategoria(e.target.value)}
                placeholder="Ej. MP crítica"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="observaciones">Observaciones</Label>
              <Input
                id="observaciones"
                value={observaciones}
                onChange={(e) => setObservaciones(e.target.value)}
                placeholder="Notas adicionales"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="flex items-center justify-between rounded-md border p-3">
              <Label htmlFor="activo">Activo</Label>
              <Switch id="activo" checked={activo} onCheckedChange={setActivo} />
            </div>
            <div className="flex items-center justify-between rounded-md border p-3">
              <Label htmlFor="terminado">Terminado</Label>
              <Switch id="terminado" checked={terminado} onCheckedChange={setTerminado} />
            </div>
          </div>

          <div className="space-y-2">
            <Label>Líder de conteo</Label>
            <SupervisorSelect
              value={supervisorId}
              onValueChange={setSupervisorId}
              placeholder="Sin asignar"
            />
          </div>

          {existente && (
            <UbicacionExistenteAviso
              referencia={masterReference}
              existente={existente}
              busy={isSaving}
              onIr={onGoToReference ? () => { const ref = masterReference; handleClose(); onGoToReference(ref); } : undefined}
            />
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={handleClose} disabled={isSaving}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!canSubmit || isSaving}>
              {isSaving ? 'Guardando...' : 'Guardar ubicación'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default CreateLocationDialog;
