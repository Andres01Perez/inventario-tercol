import { textoMetodo } from '@/lib/metodoConteo';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useInventory } from '@/contexts/InventoryContext';
import ReadOnlyBanner from '@/components/shared/ReadOnlyBanner';
import AppLayout from '@/components/layout/AppLayout';
import { useAuth } from '@/contexts/AuthContext';
import { useNavigate } from 'react-router-dom';
import { 
  Users, 
  Search, 
  RefreshCw,
  X
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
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
import { useDebounce } from '@/hooks/useDebounce';
import SupervisorSelect from '@/components/shared/SupervisorSelect';
import { useSoloLectura } from '@/components/shared/SoloLectura';
import { usePuntosConteo } from '@/hooks/usePuntosConteo';
import { useSubcategorias } from '@/hooks/useSubcategorias';
import { bodegaDeRol, etiquetaRol, nombreBodega } from '@/lib/verComo';
import { filtroUbicacionesBodega } from '@/lib/bodegaAuditoria';
import { useSupervisors } from '@/hooks/useSupervisors';
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from '@/components/ui/pagination';

const PAGE_SIZE_OPTIONS = [50, 100, 250, 500];

type Bodega = 'almacen' | 'planta';

interface LocationWithReference {
  kind: 'location';
  id: string;
  master_reference: string;
  subcategoria: string | null;
  location_name: string | null;
  punto_referencia: string | null;
  metodo_conteo: string | null;
  lio_conteo?: number | null;
  assigned_supervisor_id: string | null;
  bodega: Bodega | null;
  material_type: 'MP' | 'PP';
}

type ResponsablesRow = LocationWithReference;

const GestionResponsables: React.FC = () => {
  const { role } = useAuth();
  const { inventoryId } = useInventory();
  const { bloqueado, motivo } = useSoloLectura();
  const navigate = useNavigate();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Selection state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkSupervisorId, setBulkSupervisorId] = useState<string | null>(null);

  // Filter states
  const [searchTerm, setSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [filterTipo, setFilterTipo] = useState<string>('all');
  const [filterSubcategoria, setFilterSubcategoria] = useState('');
  const [filterBodegaFisica, setFilterBodegaFisica] = useState<string>('all');
  const [filterPunto, setFilterPunto] = useState<string>('all');
  const [filterSupervisor, setFilterSupervisor] = useState<string>('all');
  const [filterBodega, setFilterBodega] = useState<string>('all');
  const [pageSize, setPageSize] = useState(500);

  const isSuperadmin = role === 'superadmin';
  const isAdminMP = role === 'admin_mp';
  /** Bodega de auditoría del admin (null para el superadmin, que ve las dos). */
  const miBodega = bodegaDeRol(role);

  const adminTypeLabel = nombreBodega(miBodega);
  const adminColorClass = isSuperadmin ? 'text-primary' : isAdminMP ? 'text-orange-500' : 'text-emerald-500';
  const adminBgClass = isSuperadmin ? 'bg-primary/10' : isAdminMP ? 'bg-orange-500/10' : 'bg-emerald-500/10';
  const adminRoleLabel = etiquetaRol(role);

  // Debounce search term for better performance
  const debouncedSearchTerm = useDebounce(searchTerm, 300);

  // Clear selection when filters change
  useEffect(() => {
    setSelectedIds(new Set());
  }, [debouncedSearchTerm, filterTipo, filterSubcategoria, filterBodegaFisica, filterPunto, filterSupervisor, filterBodega, currentPage, pageSize]);

  // Use cached supervisors hook
  const { data: supervisors } = useSupervisors();
  const { bodegas: bodegasCatalogo, puntosDe } = usePuntosConteo();
  const { data: subcategorias = [] } = useSubcategorias(inventoryId);

  const hasActiveFilters = filterTipo !== 'all' || filterSubcategoria || filterBodegaFisica !== 'all' || filterPunto !== 'all' || filterSupervisor !== 'all' || filterBodega !== 'all';

  const clearFilters = () => {
    setFilterTipo('all');
    setFilterSubcategoria('');
    setFilterBodegaFisica('all');
    setFilterPunto('all');
    setFilterSupervisor('all');
    setFilterBodega('all');
    setCurrentPage(1);
  };

  // Solo ubicaciones cargadas, una fila por ubicación, con su bodega de auditoría.
  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['locations-responsables', role, debouncedSearchTerm, currentPage, pageSize, filterTipo, filterSubcategoria, filterBodegaFisica, filterPunto, filterSupervisor, filterBodega, inventoryId],
    queryFn: async () => {
      let query = supabase
        .from('locations_bodega_view')
        .select('id, master_reference, material_type, subcategoria, location_name, punto_referencia, metodo_conteo, lio_conteo, assigned_supervisor_id, bodega', { count: 'exact' })
        .eq('inventory_id', inventoryId!);

      // Cada admin ve las ubicaciones de su bodega de auditoría; las que aún no tienen bodega, por su referencia.
      if (miBodega) query = query.or(filtroUbicacionesBodega(miBodega));

      if (filterTipo === 'MP' || filterTipo === 'PP') query = query.eq('material_type', filterTipo);
      if (debouncedSearchTerm) query = query.ilike('master_reference', `%${debouncedSearchTerm}%`);
      if (filterSubcategoria) query = query.ilike('subcategoria', filterSubcategoria);
      if (filterBodegaFisica !== 'all') query = query.ilike('location_name', filterBodegaFisica);
      if (filterPunto !== 'all') query = query.ilike('punto_referencia', filterPunto);
      if (filterSupervisor === 'unassigned') query = query.is('assigned_supervisor_id', null);
      else if (filterSupervisor !== 'all') query = query.eq('assigned_supervisor_id', filterSupervisor);
      if (isSuperadmin && filterBodega === 'sin-bodega') query = query.is('bodega', null);
      else if (isSuperadmin && filterBodega !== 'all') query = query.eq('bodega', filterBodega);

      const from = (currentPage - 1) * pageSize;
      const { data: rowsData, error, count } = await query
        .order('master_reference')
        .order('location_name')
        .order('id')
        .range(from, from + pageSize - 1);
      if (error) throw error;

      const rows: ResponsablesRow[] = (rowsData ?? []).map((loc) => ({
        kind: 'location',
        id: loc.id as string,
        master_reference: loc.master_reference as string,
        subcategoria: loc.subcategoria,
        location_name: loc.location_name,
        punto_referencia: loc.punto_referencia,
        metodo_conteo: loc.metodo_conteo,
        lio_conteo: loc.lio_conteo,
        assigned_supervisor_id: loc.assigned_supervisor_id,
        bodega: (loc.bodega as Bodega | null) ?? null,
        material_type: loc.material_type as 'MP' | 'PP',
      }));

      return { rows, total: count || 0 };
    },
    staleTime: 2 * 60 * 1000,
    enabled: !!role && !!inventoryId,
  });

  // OPTIMIZED: Memoized selection calculations (only existing locations are selectable)
  const { isAllSelected, isIndeterminate, allIds } = useMemo(() => {
    const ids = data?.rows.filter((r): r is LocationWithReference => r.kind === 'location').map(l => l.id) || [];
    const allSelected = ids.length > 0 && ids.every(id => selectedIds.has(id));
    const indeterminate = selectedIds.size > 0 && !allSelected;
    return { isAllSelected: allSelected, isIndeterminate: indeterminate, allIds: ids };
  }, [data?.rows, selectedIds]);

  // OPTIMIZED: Memoized selection functions
  const toggleSelection = useCallback((id: string) => {
    setSelectedIds(prev => {
      const newSet = new Set(prev);
      if (newSet.has(id)) {
        newSet.delete(id);
      } else {
        newSet.add(id);
      }
      return newSet;
    });
  }, []);

  const toggleSelectAll = useCallback(() => {
    setSelectedIds(isAllSelected ? new Set() : new Set(allIds));
  }, [isAllSelected, allIds]);

  // Memoized handler for supervisor changes
  const handleSupervisorChange = useCallback((row: ResponsablesRow, supervisorId: string | null) => {
    handleAssign(row, supervisorId);
  }, []);

  // Bulk assignment mutation
  const bulkAssignMutation = useMutation({
    mutationFn: async ({ ids, supervisorId }: { ids: string[], supervisorId: string | null }) => {
      const { error } = await supabase
        .from('locations')
        .update({ assigned_supervisor_id: supervisorId })
        .in('id', ids);
      if (error) throw error;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['locations-responsables'] });
      queryClient.invalidateQueries({ queryKey: ['admin-inventory'] });
      setSelectedIds(new Set());
      setBulkSupervisorId(null);
      toast({ 
        title: 'Asignación completada',
        description: `Se actualizaron ${variables.ids.length} ubicaciones`
      });
    },
    onError: () => {
      toast({ 
        title: 'Error', 
        description: 'No se pudo completar la asignación',
        variant: 'destructive'
      });
    }
  });

  // Single assignment mutation
  const updateAssignmentMutation = useMutation({
    mutationFn: async ({ locationId, supervisorId }: { locationId: string, supervisorId: string | null }) => {
      const { error } = await supabase
        .from('locations')
        .update({ assigned_supervisor_id: supervisorId })
        .eq('id', locationId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['locations-responsables'] });
      queryClient.invalidateQueries({ queryKey: ['admin-inventory'] });
      toast({ title: 'Guardado', description: 'Líder asignado correctamente' });
    },
    onError: () => {
      toast({ title: 'Error', description: 'No se pudo asignar el líder', variant: 'destructive' });
    }
  });

  const handleAssign = (row: ResponsablesRow, supervisorId: string | null) => {
    updateAssignmentMutation.mutate({ locationId: row.id, supervisorId });
  };

  const totalPages = Math.ceil((data?.total || 0) / pageSize);

  return (
    <AppLayout
      title="Gestión de Responsables"
      subtitle={`${adminTypeLabel} · Asignación masiva de líderes de conteo`}
      showBackButton
      backPath="/dashboard"
      fullWidth
      roleConfig={{ label: adminRoleLabel, icon: Users, colorClass: adminColorClass, bgClass: adminBgClass }}
    >
      <ReadOnlyBanner />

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
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Mostrar:</span>
            <Select value={pageSize.toString()} onValueChange={(v) => { setPageSize(Number(v)); setCurrentPage(1); }}>
              <SelectTrigger className="w-[100px] h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAGE_SIZE_OPTIONS.map(size => (
                  <SelectItem key={size} value={size.toString()}>
                    {size} filas
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <span className="text-sm text-muted-foreground">
            {data?.total || 0} ubicaciones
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

          {/* Bodega de auditoría (solo superadmin; cada admin ya ve solo la suya) */}
          {isSuperadmin && (
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">Bodega de auditoría:</span>
              <Select value={filterBodega} onValueChange={(value) => { setFilterBodega(value); setCurrentPage(1); }}>
                <SelectTrigger className="w-[140px] h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todas</SelectItem>
                  <SelectItem value="almacen">Almacén</SelectItem>
                  <SelectItem value="planta">Planta</SelectItem>
                  <SelectItem value="sin-bodega">Sin bodega</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Bodega física:</span>
            <Select value={filterBodegaFisica} onValueChange={(v) => { setFilterBodegaFisica(v); setFilterPunto('all'); setCurrentPage(1); }}>
              <SelectTrigger className="w-[150px] h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas</SelectItem>
                {bodegasCatalogo.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Punto:</span>
            <Select value={filterPunto} onValueChange={(v) => { setFilterPunto(v); setCurrentPage(1); }}>
              <SelectTrigger className="w-[110px] h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                {puntosDe(filterBodegaFisica === 'all' ? null : filterBodegaFisica).map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Subcategoría:</span>
            <Select value={filterSubcategoria || 'all'} onValueChange={(value) => { setFilterSubcategoria(value === 'all' ? '' : value); setCurrentPage(1); }}>
              <SelectTrigger className="w-[160px] h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas</SelectItem>
                {subcategorias.map((sub) => <SelectItem key={sub} value={sub}>{sub}</SelectItem>)}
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
                <SelectItem value="unassigned">Sin Asignar</SelectItem>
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

      {/* Bulk Assignment Bar */}
      {selectedIds.size > 0 && (
        <div className="border-b border-border bg-primary/5 px-4 sm:px-6 lg:px-8 py-3">
          <div className="flex items-center gap-4 flex-wrap">
            <Badge variant="secondary" className="text-sm">
              {selectedIds.size} ubicación(es) seleccionada(s)
            </Badge>
            
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">Asignar a:</span>
              <div className="w-[200px]">
                <SupervisorSelect
                  value={bulkSupervisorId}
                  onValueChange={setBulkSupervisorId}
                  placeholder="Seleccionar líder..."
                />
              </div>
            </div>
            
            <Button 
              onClick={() => bulkAssignMutation.mutate({
                ids: Array.from(selectedIds),
                supervisorId: bulkSupervisorId
              })}
              disabled={bulkAssignMutation.isPending || bloqueado}
              title={bloqueado ? motivo : undefined}
              size="sm"
              className="gap-2"
            >
              <Users className="w-4 h-4" />
              {bulkAssignMutation.isPending ? 'Asignando...' : 'Asignar líder'}
            </Button>
            
            <Button 
              variant="ghost" 
              size="sm"
              onClick={() => setSelectedIds(new Set())}
            >
              Cancelar selección
            </Button>
          </div>
        </div>
      )}

      {/* Table */}
      <main>
        <div className="bg-card rounded-lg border border-border overflow-hidden">
          {(isLoading || !role) ? (
            <div className="flex items-center justify-center py-12">
              <RefreshCw className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
          ) : data?.rows.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12">
              <Users className="w-12 h-12 text-muted-foreground mb-4" />
              <p className="text-foreground font-medium">{hasActiveFilters || debouncedSearchTerm ? 'No hay ubicaciones que coincidan con los filtros' : 'Aún no hay ubicaciones cargadas'}</p>
              <p className="text-sm text-muted-foreground">Los líderes se asignan a ubicaciones ya cargadas; impórtalas o créalas en la pestaña Ubicaciones</p>
              <Button 
                variant="outline" 
                className="mt-4"
                onClick={() => navigate('/admin/ubicaciones?tab=ubicaciones')}
              >
                Ir a Ubicaciones
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[50px]">
                      <Checkbox
                        disabled={bloqueado}
                        checked={isAllSelected}
                        onCheckedChange={toggleSelectAll}
                        aria-label="Seleccionar todos"
                        className={isIndeterminate ? 'data-[state=checked]:bg-primary/50' : ''}
                      />
                    </TableHead>
                    <TableHead className="w-[80px]">Tipo</TableHead>
                    {isSuperadmin && <TableHead className="w-[150px]">Bodega de auditoría</TableHead>}
                    <TableHead className="w-[150px]">Referencia</TableHead>
                    <TableHead>Bodega física</TableHead>
                    <TableHead>Punto</TableHead>
                    <TableHead>Subcategoría</TableHead>
                    <TableHead>Método</TableHead>
                    <TableHead className="w-[220px]">Líder de conteo</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data?.rows.map((row) => {
                    return (
                      <TableRow key={row.id}>
                        <TableCell>
                          <Checkbox
                            disabled={bloqueado}
                            checked={selectedIds.has(row.id)}
                            onCheckedChange={() => toggleSelection(row.id)}
                            aria-label={`Seleccionar ${row.master_reference}`}
                          />
                        </TableCell>
                        <TableCell>
                          <Badge 
                            variant="outline" 
                            className={row.material_type === 'MP' 
                              ? 'border-orange-500 text-orange-500' 
                              : 'border-emerald-500 text-emerald-500'
                            }
                          >
                            {row.material_type}
                          </Badge>
                        </TableCell>
                        {isSuperadmin && (
                          <TableCell>
                            {row.bodega === 'almacen' ? (
                              <Badge variant="outline" className="border-orange-500 text-orange-500">Almacén</Badge>
                            ) : row.bodega === 'planta' ? (
                              <Badge variant="outline" className="border-emerald-500 text-emerald-500">Planta</Badge>
                            ) : (
                              <Badge
                                variant="outline"
                                className="text-muted-foreground"
                                title="La ubicación no tiene admin de bodega asignado"
                              >
                                Sin bodega
                              </Badge>
                            )}
                          </TableCell>
                        )}
                        <TableCell className="font-mono text-sm">{row.master_reference}</TableCell>
                        <TableCell className="text-sm">{row.location_name || '—'}</TableCell>
                        <TableCell className="text-sm">{row.punto_referencia || '—'}</TableCell>
                        <TableCell className="text-sm">{row.subcategoria || '—'}</TableCell>
                        <TableCell className="text-sm">{textoMetodo(row.metodo_conteo, row.lio_conteo) || '—'}</TableCell>
                        <TableCell>
                          <SupervisorSelect
                            value={row.assigned_supervisor_id}
                            onValueChange={(value) => handleAssign(row, value)}
                            disabled={updateAssignmentMutation.isPending}
                          />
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
          <div className="mt-4">
            <Pagination>
              <PaginationContent>
                <PaginationItem>
                  <PaginationPrevious 
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    className={currentPage === 1 ? 'pointer-events-none opacity-50' : 'cursor-pointer'}
                  />
                </PaginationItem>
                {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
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
    </AppLayout>
  );
};

export default GestionResponsables;
