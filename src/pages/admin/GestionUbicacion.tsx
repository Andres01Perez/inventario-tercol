import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useInventory } from '@/contexts/InventoryContext';
import ReadOnlyBanner from '@/components/shared/ReadOnlyBanner';
import AppLayout from '@/components/layout/AppLayout';
import { useAuth } from '@/contexts/AuthContext';
import { useNavigate } from 'react-router-dom';
import { 
  MapPin, 
  Search, 
  RefreshCw,
  CheckCircle,
  Package,
  Boxes,
  X,
  Plus,
  Trash2,
  Users,
  Upload,
  Download
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import LocationsImport from '@/components/shared/LocationsImport';
import CreateLocationDialog from '@/components/shared/CreateLocationDialog';
import AddLocationDialog from '@/components/supervisor/AddLocationDialog';
import { normalizarReferencia } from '@/lib/referenciaNueva';
import { METODOS_CONTEO, parseLio, textoMetodo } from '@/lib/metodoConteo';
import { usePuntosConteo } from '@/hooks/usePuntosConteo';
import { useSubcategorias } from '@/hooks/useSubcategorias';
import { useAdminsBodega } from '@/hooks/useAdminsBodega';
import { useSoloLectura } from '@/components/shared/SoloLectura';
import { bodegaDeRol, etiquetaRol, nombreBodega } from '@/lib/verComo';
import { filtroMaestraBodega, ubicacionEnBodega } from '@/lib/bodegaAuditoria';
import { descargarPlantillaTercol } from '@/lib/ubicacionesPlantilla';
import ColumnPicker, { ColumnaDef, useColumnas } from '@/components/shared/ColumnPicker';
import * as XLSX from 'xlsx';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import EditableCell from '@/components/shared/EditableCell';
import SupervisorSelect from '@/components/shared/SupervisorSelect';
import { useSupervisors } from '@/hooks/useSupervisors';
import { useSinUbicacion } from '@/hooks/useSinUbicacion';
import { formatoCantidad } from '@/lib/formatoNumero';
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from '@/components/ui/pagination';

const ITEMS_PER_PAGE = 200;

const COLUMNAS: ColumnaDef[] = [
  { id: 'tipo', label: 'Tipo', fija: true },
  { id: 'referencia', label: 'Referencia', fija: true },
  { id: 'bodega', label: 'Bodega física' },
  { id: 'punto', label: 'Punto' },
  { id: 'metodo', label: 'Método' },
  { id: 'subcategoria', label: 'Subcategoría', oculta: true },
  { id: 'detalle', label: 'Ubicación detallada', oculta: true },
  { id: 'observaciones', label: 'Observaciones', oculta: true },
  { id: 'activo', label: 'Activo', oculta: true },
  { id: 'terminado', label: 'Terminado', oculta: true },
  { id: 'lider', label: 'Líder' },
  { id: 'acciones', label: 'Acciones', fija: true },
];
const SIN_METODO = '__sin__';

interface LocationData {
  id: string;
  master_reference: string;
  subcategoria: string | null;
  observaciones: string | null;
  location_name: string | null;
  location_detail: string | null;
  punto_referencia: string | null;
  metodo_conteo: string | null;
  lio_conteo: number | null;
  activo: boolean | null;
  terminado: boolean | null;
  assigned_supervisor_id: string | null;
  assigned_admin_id: string | null;
}

interface LocationRow {
  referencia: string;
  material_type: 'MP' | 'PP';
  control: string | null;
  location: LocationData | null;
  isFirstOfGroup: boolean;
  groupSize: number;
  hasNoLocations?: boolean;
  /** Vista "sin ubicación": bodega de auditoría donde hay saldo sin ubicar, con su ERP y el total de la referencia. */
  sinBodega?: 'almacen' | 'planta';
  erpBodega?: number;
  erpTotal?: number;
}

const GestionUbicacion: React.FC = () => {
  const { profile, role } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  
  const [searchTerm, setSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  
  // Filter states
  const [filterTipo, setFilterTipo] = useState<string>('all');
  const [filterSubcategoria, setFilterSubcategoria] = useState('');
  const [filterUbicacion, setFilterUbicacion] = useState('');
  const [filterObservacion, setFilterObservacion] = useState('');
  const [filterPunto, setFilterPunto] = useState<string>('all');
  const [filterBodegaFisica, setFilterBodegaFisica] = useState<string>('all');
  // Por defecto se ven las ubicaciones cargadas; 'sin' lista las referencias con saldo ERP sin ubicación.
  const [vista, setVista] = useState<'cargadas' | 'sin'>('cargadas');
  const [showAdd, setShowAdd] = useState(false);
  const { data: catalogo = [], bodegas: bodegasCatalogo, puntosDe } = usePuntosConteo();
  const columnas = useColumnas('ubicaciones', COLUMNAS);
  const [filterSupervisor, setFilterSupervisor] = useState<string>('all');
  const [showImportDialog, setShowImportDialog] = useState(false);
  const [createDialogRef, setCreateDialogRef] = useState<string | null>(null);
  const [newReference, setNewReference] = useState<string | null>(null);

  const isSuperadmin = role === 'superadmin';
  const isAdminMP = role === 'admin_mp';
  const isAdminPP = role === 'admin_pp';
  
  const miBodega = bodegaDeRol(role);
  const adminTypeLabel = nombreBodega(miBodega);
  const { data: adminsBodega } = useAdminsBodega();
  const { bloqueado, motivo } = useSoloLectura();
  const AdminIcon = isSuperadmin ? Package : isAdminMP ? Package : Boxes;
  const adminColorClass = isSuperadmin ? 'text-primary' : isAdminMP ? 'text-orange-500' : 'text-emerald-500';
  const adminBgClass = isSuperadmin ? 'bg-primary/10' : isAdminMP ? 'bg-orange-500/10' : 'bg-emerald-500/10';
  const adminRoleLabel = etiquetaRol(role);

  // Use cached supervisors hook
  const { data: supervisors } = useSupervisors();
  const { inventoryId } = useInventory();
  // Saldo ERP sin ubicación, por bodega de auditoría: una MP o PP con Control con saldo en Planta y sin
  // ubicación en Planta cuenta como "sin ubicación en Planta" aunque esté ubicada en Almacén.
  const { data: sinRows = [] } = useSinUbicacion(inventoryId, miBodega, !!role);
  const sinUbicacion = sinRows.length;
  const { data: subcategorias = [] } = useSubcategorias(inventoryId);

  const hasActiveFilters = filterTipo !== 'all' || filterSubcategoria || filterBodegaFisica !== 'all' || filterPunto !== 'all' || filterSupervisor !== 'all';

  const clearFilters = () => {
    setFilterTipo('all');
    setFilterSubcategoria('');
    setFilterUbicacion('');
    setFilterObservacion('');
    setFilterBodegaFisica('all');
    setFilterPunto('all');
    setFilterSupervisor('all');
    setCurrentPage(1);
  };

  // Query from inventory_master so references without any location are still visible.
  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['admin-inventory', profile?.id, role, searchTerm, currentPage, filterTipo, filterSubcategoria, filterUbicacion, filterObservacion, filterSupervisor, inventoryId, vista, filterBodegaFisica, filterPunto, adminsBodega?.mpIds.join(','), adminsBodega?.ppIds.join(','), vista === 'sin' ? sinRows.length : 0],
    queryFn: async () => {
      if (vista === 'sin') {
        const term = searchTerm.trim().toLowerCase();
        const filtradas = sinRows.filter((r) =>
          (filterTipo !== 'MP' && filterTipo !== 'PP' || r.familia === filterTipo) && (!term || r.referencia.toLowerCase().includes(term)));
        const from = (currentPage - 1) * ITEMS_PER_PAGE;
        return {
          total: filtradas.length,
          rows: filtradas.slice(from, from + ITEMS_PER_PAGE).map((r): LocationRow => ({
            referencia: r.referencia, material_type: r.familia as 'MP' | 'PP', control: r.control ? '🔒' : null, location: null,
            isFirstOfGroup: true, groupSize: 0, hasNoLocations: true, sinBodega: r.bodega, erpBodega: r.erp_bodega, erpTotal: r.erp_total,
          })),
        };
      }
      const locationRelation = vista === 'cargadas' ? 'locations!inner' : 'locations';

      let query = supabase
        .from('inventory_master')
        .select(`
          referencia,
          material_type,
          control,
          ${locationRelation}(
            id,
            master_reference,
            subcategoria,
            observaciones,
            location_name,
            location_detail,
            punto_referencia,
            metodo_conteo,
            lio_conteo,
            activo,
            terminado,
            assigned_supervisor_id,
            assigned_admin_id
          )
        `, { count: 'exact' })
        .eq('inventory_id', inventoryId!);

      // Role-based filtering on the reference bucket
      // Cada admin ve lo que se audita en su bodega: MP va en cualquiera; PP según el Control.
      // "Sin ubicación" lista solo las referencias propias de la bodega (una MP sin ubicar es de Almacén).
      if (miBodega) {
        query = query.or(filtroMaestraBodega(miBodega));
      }

      // Filter by material type
      if (filterTipo === 'MP' || filterTipo === 'PP') {
        query = query.eq('material_type', filterTipo);
      }

      // Search by reference - server side
      if (searchTerm) {
        query = query.ilike('referencia', `%${searchTerm}%`);
      }

      // Location-specific filters (only apply when there is at least one matching location)
      if (filterSubcategoria) {
        query = query.ilike('locations.subcategoria', filterSubcategoria);
      }
      if (filterBodegaFisica !== 'all') {
        query = query.ilike('locations.location_name', filterBodegaFisica);
      }
      if (filterPunto !== 'all') {
        query = query.ilike('locations.punto_referencia', filterPunto);
      }
      if (filterSupervisor !== 'all') {
        query = query.eq('locations.assigned_supervisor_id', filterSupervisor);
      }

      // Pagination
      const from = (currentPage - 1) * ITEMS_PER_PAGE;
      query = query
        .order('referencia')
        .range(from, from + ITEMS_PER_PAGE - 1);

      const { data: masterData, error, count } = await query;
      if (error) throw error;

      if (!masterData || masterData.length === 0) {
        return { rows: [], total: count || 0 };
      }

      // Build rows: one per location, plus a "no locations" row when needed.
      const rows: LocationRow[] = [];

      masterData.forEach((inv: any) => {
        const referencia = inv.referencia as string;
        const material_type = inv.material_type as 'MP' | 'PP';
        const control = inv.control as string | null;
        const allLocations: LocationData[] = (inv.locations || []) as LocationData[];

        // Cada admin ve solo las ubicaciones de su bodega de auditoría.
        const visibleLocations = !miBodega
          ? allLocations
          : allLocations.filter((loc) => ubicacionEnBodega(loc, { material_type, control }, miBodega, adminsBodega));

        if (visibleLocations.length === 0) {
          if (vista === 'cargadas') return;
          rows.push({
            referencia,
            material_type,
            control,
            location: null,
            isFirstOfGroup: true,
            groupSize: 0,
            hasNoLocations: true,
          });
          return;
        }

        visibleLocations.forEach((loc, index) => {
          rows.push({
            referencia,
            material_type,
            control,
            location: loc,
            isFirstOfGroup: index === 0,
            groupSize: visibleLocations.length,
          });
        });
      });

      return { rows, total: count || 0 };
    },
    enabled: !!role && !!inventoryId,
  });

  // Update existing location
  const updateLocationMutation = useMutation({
    mutationFn: async ({ 
      locationId, 
      field, 
      value 
    }: { 
      locationId: string; 
      field: string; 
      value: string | number | boolean | null; 
    }) => {
      const { error } = await supabase
        .from('locations')
        .update({ [field]: value } as any)
        .eq('id', locationId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-inventory'] });
      toast({ title: 'Guardado', description: 'Campo actualizado correctamente' });
    },
    onError: (error) => {
      toast({ title: 'Error', description: 'No se pudo guardar el cambio', variant: 'destructive' });
      console.error('Update error:', error);
    }
  });

  // Delete location
  const deleteLocationMutation = useMutation({
    mutationFn: async (locationId: string) => {
      const { error } = await supabase
        .from('locations')
        .delete()
        .eq('id', locationId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-inventory'] });
      queryClient.invalidateQueries({ queryKey: ['locations-responsables'] });
      toast({ title: 'Ubicación eliminada', description: 'La ubicación fue eliminada correctamente' });
    },
    onError: (error) => {
      toast({ title: 'Error', description: 'No se pudo eliminar la ubicación', variant: 'destructive' });
      console.error('Delete location error:', error);
    }
  });

  const handleSave = async (locationId: string, field: string, value: string | number | boolean | null) => {
    await updateLocationMutation.mutateAsync({ locationId, field, value });
  };

  const handleAddLocation = (referencia: string) => {
    setCreateDialogRef(referencia);
  };

  const handleDeleteLocation = async (locationId: string) => {
    await deleteLocationMutation.mutateAsync(locationId);
  };

  const totalPages = Math.ceil((data?.total || 0) / ITEMS_PER_PAGE);

  const descargarSinUbicacion = () => {
    const filas = sinRows.map((r) => ({
      Referencia: r.referencia, Tipo: r.familia, Control: r.control ? 'Sí' : 'No',
      'Bodega sin ubicación': r.bodega === 'almacen' ? 'Almacén' : 'Planta',
      'Saldo ERP de la bodega': r.erp_bodega, 'Saldo ERP total': r.erp_total,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filas), 'Sin ubicación');
    XLSX.writeFile(wb, `Referencias_sin_ubicacion_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  // Track alternating group colors
  let groupIndex = 0;
  let lastReferencia = '';

  return (
    <AppLayout
      title="Ubicaciones"
      subtitle={isSuperadmin ? undefined : adminTypeLabel}
      showBackButton
      backPath="/dashboard"
      fullWidth
      roleConfig={{ label: adminRoleLabel, icon: MapPin, colorClass: adminColorClass, bgClass: adminBgClass }}
    >
      <ReadOnlyBanner />

      {/* Acciones */}
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <Button variant="outline" size="sm" onClick={() => setShowImportDialog(true)} className="gap-2" disabled={bloqueado} title={bloqueado ? motivo : undefined}>
          <Upload className="w-4 h-4" />
          Importar
        </Button>
        <Button variant="outline" size="sm" onClick={() => setShowAdd(true)} className="gap-2" disabled={bloqueado} title={bloqueado ? motivo : undefined}>
          <Plus className="w-4 h-4" />
          Crear ubicación
        </Button>
        <Button variant="outline" size="sm" onClick={() => descargarPlantillaTercol(catalogo.filter(c => c.activo))} className="gap-2">
          <Download className="w-4 h-4" />
          Descargar plantilla
        </Button>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {vista === 'sin' ? (
            <>
              <Button variant="outline" size="sm" onClick={descargarSinUbicacion} className="gap-2">
                <Download className="w-4 h-4" />
                Descargar lista
              </Button>
              <Button variant="ghost" size="sm" onClick={() => { setVista('cargadas'); setCurrentPage(1); }}>
                Ver ubicaciones cargadas
              </Button>
            </>
          ) : sinUbicacion > 0 && (
            <Button variant="ghost" size="sm" className="text-amber-600 hover:text-amber-700" onClick={() => { clearFilters(); setVista('sin'); }}>
              {sinUbicacion.toLocaleString('es-CO')} {sinUbicacion === 1 ? 'saldo ERP' : 'saldos ERP'} sin ubicación{miBodega ? ` en ${adminTypeLabel}` : ' (por bodega)'}
            </Button>
          )}
          <ColumnPicker columnas={columnas} />
        </div>
      </div>

      {/* Controls */}
      <div className="border border-border rounded-xl bg-card/50 px-4 py-4 space-y-4 mb-6">
        {/* Search row */}
        <div className="flex items-center gap-4">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="Buscar por referencia..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
              className="pl-10"
            />
          </div>
          <Button 
            variant="outline" 
            size="sm" 
            onClick={() => refetch()}
            disabled={isFetching}
            className="gap-2"
          >
            <RefreshCw className={`w-4 h-4 ${isFetching ? 'animate-spin' : ''}`} />
            Recargar
          </Button>
          <span className="text-sm text-muted-foreground">
            {data?.total || 0} referencias
          </span>
        </div>

        {/* Filters row */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Tipo filter */}
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Tipo:</span>
            <Select value={filterTipo} onValueChange={(value) => { setFilterTipo(value); setCurrentPage(1); }}>
              <SelectTrigger className="w-[100px] h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                <SelectItem value="MP">MP</SelectItem>
                <SelectItem value="PP">PP</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Subcategoría filter */}
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Subcategoría:</span>
            <Select value={filterSubcategoria || 'all'} onValueChange={(v) => { setFilterSubcategoria(v === 'all' ? '' : v); setCurrentPage(1); }}>
              <SelectTrigger className="w-[160px] h-9" aria-label="Subcategoría"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas</SelectItem>
                {subcategorias.map((sub) => <SelectItem key={sub} value={sub}>{sub}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          {/* Bodega física */}
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Bodega física:</span>
            <Select value={filterBodegaFisica} onValueChange={(v) => { setFilterBodegaFisica(v); setFilterPunto('all'); setCurrentPage(1); }}>
              <SelectTrigger className="w-[150px] h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas</SelectItem>
                {bodegasCatalogo.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          {/* Punto */}
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Punto:</span>
            <Select value={filterPunto} onValueChange={(v) => { setFilterPunto(v); setCurrentPage(1); }}>
              <SelectTrigger className="w-[110px] h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                {puntosDe(filterBodegaFisica === 'all' ? null : filterBodegaFisica).map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          {/* Líder Conteo filter */}
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Líder:</span>
            <Select value={filterSupervisor} onValueChange={(value) => { setFilterSupervisor(value); setCurrentPage(1); }}>
              <SelectTrigger className="w-[160px] h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                {supervisors?.map((supervisor) => (
                  <SelectItem key={supervisor.id} value={supervisor.id}>
                    {supervisor.full_name || supervisor.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Clear filters button */}
          {hasActiveFilters && (
            <Button variant="ghost" size="sm" onClick={clearFilters} className="h-9 gap-1">
              <X className="w-4 h-4" />
              Limpiar filtros
            </Button>
          )}
        </div>
      </div>

      {/* Table */}
      <main>
        <div className="bg-card rounded-lg border border-border overflow-hidden">
          {(isLoading || !role) ? (
            <div className="flex items-center justify-center py-12">
              <RefreshCw className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
          ) : data?.rows.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12">
              <MapPin className="w-12 h-12 text-muted-foreground mb-4" />
              <p className="text-foreground font-medium">
                {vista === 'sin' ? 'Todas las referencias con saldo ERP ya tienen ubicación' : hasActiveFilters || searchTerm ? 'No hay ubicaciones que coincidan con los filtros' : 'Aún no hay ubicaciones cargadas'}
              </p>
              {vista === 'cargadas' && !hasActiveFilters && !searchTerm && (
                <p className="text-sm text-muted-foreground">Usa Importar para cargar la plantilla, o Crear ubicación para agregarlas una por una.</p>
              )}
              {normalizarReferencia(searchTerm) && (
                <Button variant="outline" className="mt-4" onClick={() => setNewReference(normalizarReferencia(searchTerm))} disabled={bloqueado} title={bloqueado ? motivo : undefined}>
                  <Plus className="w-4 h-4 mr-2" />
                  Crear referencia nueva '{normalizarReferencia(searchTerm)}'
                </Button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[80px]">Tipo</TableHead>
                    <TableHead className="w-[140px] sticky left-0 z-10 bg-card">Referencia</TableHead>
                    {columnas.ve('bodega') && <TableHead>Bodega física</TableHead>}
                    {columnas.ve('punto') && <TableHead>Punto</TableHead>}
                    {columnas.ve('metodo') && <TableHead>Método</TableHead>}
                    {columnas.ve('subcategoria') && <TableHead>Subcategoría</TableHead>}
                    {columnas.ve('detalle') && <TableHead>Ubicación detallada</TableHead>}
                    {columnas.ve('observaciones') && <TableHead>Observaciones</TableHead>}
                    {columnas.ve('activo') && <TableHead className="w-[80px]">Activo</TableHead>}
                    {columnas.ve('terminado') && <TableHead className="w-[90px]">Terminado</TableHead>}
                    {columnas.ve('lider') && <TableHead className="w-[180px]">Líder</TableHead>}
                    <TableHead className="w-[100px]">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data?.rows.map((row, index) => {
                    // Track group index for alternating colors
                    if (row.referencia !== lastReferencia) {
                      groupIndex++;
                      lastReferencia = row.referencia;
                    }
                    const isEvenGroup = groupIndex % 2 === 0;
                    const rowKey = row.location?.id || `${row.referencia}-${row.sinBodega ?? 'add'}-${index}`;
                    const stickyBg = isEvenGroup ? 'bg-muted' : 'bg-card';

                    // Referencia sin ubicaciones (solo en la vista "sin ubicación")
                    if (row.hasNoLocations) {
                      return (
                        <TableRow key={rowKey} className={isEvenGroup ? 'bg-muted/30' : ''}>
                          <TableCell>
                            <Badge variant="outline" className={row.material_type === 'MP' ? 'border-orange-500 text-orange-500' : 'border-emerald-500 text-emerald-500'}>
                              {row.material_type}
                            </Badge>
                          </TableCell>
                          <TableCell className={`font-medium sticky left-0 z-10 ${stickyBg}`}>{row.referencia}</TableCell>
                          <TableCell colSpan={Math.max(columnas.visibles - 3, 1)} className="text-muted-foreground text-sm italic">
                            Sin ubicación en {row.sinBodega === 'planta' ? 'Planta' : 'Almacén'}
                            {row.erpBodega !== undefined && (
                              <span className="not-italic"> · saldo ERP de la bodega {formatoCantidad(row.erpBodega)}
                                {row.erpTotal !== undefined && row.erpTotal !== row.erpBodega ? ` (total ${formatoCantidad(row.erpTotal)})` : ''}
                              </span>
                            )}
                          </TableCell>
                          <TableCell>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleAddLocation(row.referencia)}
                              disabled={bloqueado}
                              className="text-primary hover:text-primary hover:bg-primary/10"
                              title={bloqueado ? motivo : 'Agregar ubicación'}
                            >
                              <Plus className="w-4 h-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    }

                    const loc = row.location!;
                    const metodoActual = loc.metodo_conteo || SIN_METODO;
                    const esLista = (METODOS_CONTEO as readonly string[]).includes(metodoActual);

                    return (
                      <TableRow key={rowKey} className={isEvenGroup ? 'bg-muted/30' : ''}>
                        <TableCell>
                          {row.isFirstOfGroup && (
                            <Badge variant="outline" className={row.material_type === 'MP' ? 'border-orange-500 text-orange-500' : 'border-emerald-500 text-emerald-500'}>
                              {row.material_type}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className={`font-medium sticky left-0 z-10 ${stickyBg}`}>
                          {row.isFirstOfGroup && row.referencia}
                        </TableCell>
                        {columnas.ve('bodega') && (
                          <TableCell className="py-1">
                            <EditableCell value={loc.location_name} onSave={(value) => handleSave(loc.id, 'location_name', value)} placeholder="Ingresar..." />
                          </TableCell>
                        )}
                        {columnas.ve('punto') && (
                          <TableCell className="py-1">
                            <EditableCell value={loc.punto_referencia} onSave={(value) => handleSave(loc.id, 'punto_referencia', value)} placeholder="Ingresar..." />
                          </TableCell>
                        )}
                        {columnas.ve('metodo') && (
                          <TableCell className="py-1">
                            <div className="flex items-center gap-1">
                              <Select
                                disabled={bloqueado}
                                value={metodoActual}
                                onValueChange={async (v) => {
                                  const metodo = v === SIN_METODO ? null : v;
                                  await handleSave(loc.id, 'metodo_conteo', metodo);
                                  if (metodo !== 'POR LIOS' && loc.lio_conteo !== null) await handleSave(loc.id, 'lio_conteo', null);
                                }}
                              >
                                <SelectTrigger className="h-8 w-[130px]" aria-label={`Método de ${row.referencia}`}><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value={SIN_METODO}>Sin método</SelectItem>
                                  {METODOS_CONTEO.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                                  {!esLista && metodoActual !== SIN_METODO && <SelectItem value={metodoActual}>{metodoActual}</SelectItem>}
                                </SelectContent>
                              </Select>
                              {loc.metodo_conteo === 'POR LIOS' && (
                                <EditableCell
                                  value={loc.lio_conteo}
                                  type="number"
                                  placeholder="×lío"
                                  className="w-16"
                                  onSave={async (value) => {
                                    const lio = value.trim() === '' ? null : parseLio(value);
                                    if (value.trim() !== '' && lio === null) {
                                      toast({ title: 'Lío no válido', description: 'Debe ser un número mayor que 0', variant: 'destructive' });
                                      return;
                                    }
                                    await handleSave(loc.id, 'lio_conteo', lio);
                                  }}
                                />
                              )}
                            </div>
                          </TableCell>
                        )}
                        {columnas.ve('subcategoria') && (
                          <TableCell className="py-1">
                            <EditableCell value={loc.subcategoria} onSave={(value) => handleSave(loc.id, 'subcategoria', value)} placeholder="Ingresar..." />
                          </TableCell>
                        )}
                        {columnas.ve('detalle') && (
                          <TableCell className="py-1">
                            <EditableCell value={loc.location_detail} onSave={(value) => handleSave(loc.id, 'location_detail', value)} placeholder="Ingresar..." />
                          </TableCell>
                        )}
                        {columnas.ve('observaciones') && (
                          <TableCell className="py-1">
                            <EditableCell value={loc.observaciones} onSave={(value) => handleSave(loc.id, 'observaciones', value)} placeholder="Ingresar..." />
                          </TableCell>
                        )}
                        {columnas.ve('activo') && (
                          <TableCell>
                            <button type="button" disabled={bloqueado} title={bloqueado ? motivo : undefined} onClick={() => handleSave(loc.id, 'activo', !(loc.activo ?? true))}>
                              <Badge variant={loc.activo === false ? 'outline' : 'default'}>{loc.activo === false ? 'NO' : 'SI'}</Badge>
                            </button>
                          </TableCell>
                        )}
                        {columnas.ve('terminado') && (
                          <TableCell>
                            <button type="button" disabled={bloqueado} title={bloqueado ? motivo : undefined} onClick={() => handleSave(loc.id, 'terminado', !(loc.terminado ?? false))}>
                              <Badge variant={loc.terminado ? 'default' : 'outline'}>{loc.terminado ? 'SI' : 'NO'}</Badge>
                            </button>
                          </TableCell>
                        )}
                        {columnas.ve('lider') && (
                          <TableCell>
                            <SupervisorSelect
                              value={loc.assigned_supervisor_id}
                              onValueChange={(value) => handleSave(loc.id, 'assigned_supervisor_id', value)}
                            />
                          </TableCell>
                        )}
                        <TableCell>
                          <div className="flex items-center gap-1">
                            {row.isFirstOfGroup && (
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => handleAddLocation(row.referencia)}
                                disabled={bloqueado}
                                className="text-primary hover:text-primary hover:bg-primary/10"
                                title={bloqueado ? motivo : 'Agregar ubicación'}
                              >
                                <Plus className="w-4 h-4" />
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleDeleteLocation(row.location!.id)}
                              disabled={deleteLocationMutation.isPending || bloqueado}
                              className="text-destructive hover:text-destructive hover:bg-destructive/10"
                              title={bloqueado ? motivo : 'Eliminar ubicación'}
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="mt-4 flex justify-center">
            <Pagination>
              <PaginationContent>
                <PaginationItem>
                  <PaginationPrevious 
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    className={currentPage === 1 ? 'pointer-events-none opacity-50' : 'cursor-pointer'}
                  />
                </PaginationItem>
                {[...Array(Math.min(5, totalPages))].map((_, i) => {
                  let pageNum: number;
                  if (totalPages <= 5) {
                    pageNum = i + 1;
                  } else if (currentPage <= 3) {
                    pageNum = i + 1;
                  } else if (currentPage >= totalPages - 2) {
                    pageNum = totalPages - 4 + i;
                  } else {
                    pageNum = currentPage - 2 + i;
                  }
                  return (
                    <PaginationItem key={pageNum}>
                      <PaginationLink
                        onClick={() => setCurrentPage(pageNum)}
                        isActive={currentPage === pageNum}
                        className="cursor-pointer"
                      >
                        {pageNum}
                      </PaginationLink>
                    </PaginationItem>
                  );
                })}
                <PaginationItem>
                  <PaginationNext 
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    className={currentPage === totalPages ? 'pointer-events-none opacity-50' : 'cursor-pointer'}
                  />
                </PaginationItem>
              </PaginationContent>
            </Pagination>
          </div>
        )}
      </main>

      {/* Dialog de importación */}
      <Dialog open={showImportDialog} onOpenChange={setShowImportDialog}>
        <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Importar Ubicaciones</DialogTitle>
          </DialogHeader>
          <LocationsImport 
            onSuccess={() => { refetch(); }}
            onClose={() => setShowImportDialog(false)}
          />
        </DialogContent>
      </Dialog>

      {/* Dialog de creación manual */}
      <CreateLocationDialog
        open={!!createDialogRef}
        onOpenChange={(open) => { if (!open) setCreateDialogRef(null); }}
        masterReference={createDialogRef || ''}
        onGoToReference={(ref) => { setSearchTerm(ref); setCurrentPage(1); }}
        onSuccess={() => {
          refetch();
          queryClient.invalidateQueries({ queryKey: ['locations-responsables'] });
        }}
      />
      {/* Crear ubicación eligiendo la referencia */}
      <AddLocationDialog
        open={showAdd}
        onOpenChange={setShowAdd}
        onGoToReference={(ref) => { setSearchTerm(ref); setCurrentPage(1); }}
        onSuccess={(ref) => { setSearchTerm(ref); setCurrentPage(1); refetch(); }}
      />
      {/* Crear una referencia que no existe en la maestra */}
      <AddLocationDialog
        open={!!newReference}
        onOpenChange={(open) => { if (!open) setNewReference(null); }}
        initialNewReference={newReference}
        onGoToReference={(ref) => { setSearchTerm(ref); setCurrentPage(1); }}
        onSuccess={(ref) => { setSearchTerm(ref); setCurrentPage(1); refetch(); }}
      />
    </AppLayout>
  );
};

export default GestionUbicacion;
