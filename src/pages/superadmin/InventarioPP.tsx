import ColumnPicker, { useColumnas } from '@/components/shared/ColumnPicker';
import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useInventory } from '@/contexts/InventoryContext';
import ReadOnlyBanner from '@/components/shared/ReadOnlyBanner';
import AppLayout from '@/components/layout/AppLayout';
import { useAuth } from '@/contexts/AuthContext';
import { useNavigate } from 'react-router-dom';
import { 
  Boxes, 
  Search, 
  RefreshCw,
  AlertCircle,
  Download,
  DollarSign
} from 'lucide-react';
import { useExportToExcel } from '@/hooks/useExportToExcel';
import ActualizarCostosDialog from '@/components/superadmin/ActualizarCostosDialog';
import ReferenciasCreadasPanel from '@/components/superadmin/ReferenciasCreadasPanel';
import { Badge } from '@/components/ui/badge';
import { etiquetaNueva, ORIGEN_CREADA } from '@/lib/referenciaNueva';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useToast } from '@/hooks/use-toast';
import EditableCell from '@/components/shared/EditableCell';
import { formatoCantidad, formatoCosto } from '@/lib/formatoNumero';

/** El Control se guarda como un candado; en pantalla se explica. */
const formatoControl = (v: unknown) => (String(v ?? '').trim() === '🔒' ? 'Con Control (Almacén)' : String(v ?? ''));
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from '@/components/ui/pagination';

const ITEMS_PER_PAGE = 20;

const InventarioPP: React.FC = () => {
  const { role } = useAuth();
  const { inventoryId, isReadOnly } = useInventory();
  const navigate = useNavigate();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { isExporting, exportInventoryPP } = useExportToExcel();
  
  const [searchTerm, setSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [costsOpen, setCostsOpen] = useState(false);
  const [soloCreadas, setSoloCreadas] = useState(false);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['inventory-pp', searchTerm, currentPage, inventoryId, soloCreadas],
    enabled: !!inventoryId,
    queryFn: async () => {
      let query = supabase
        .from('inventory_master')
        .select('*', { count: 'exact' })
        .eq('inventory_id', inventoryId!)
        .eq('material_type', 'PP')
        .order('referencia');

      if (searchTerm) {
        query = query.ilike('referencia', `%${searchTerm}%`);
      }
      if (soloCreadas) {
        query = query.eq('origen', ORIGEN_CREADA);
      }

      const from = (currentPage - 1) * ITEMS_PER_PAGE;
      const to = from + ITEMS_PER_PAGE - 1;
      query = query.range(from, to);

      const { data, error, count } = await query;
      if (error) throw error;
      return { items: data || [], total: count || 0 };
    }
  });

  const updateMutation = useMutation({
    mutationFn: async ({ referencia, field, value }: { referencia: string; field: string; value: string }) => {
      const updateData: Record<string, unknown> = {};
      // Handle numeric fields
      const numericFields = ['cant_pld', 'cant_plr', 'cant_za', 'cant_prov_pp', 'cant_total_pp', 'cant_alm_pp', 'costo_u_pp', 'mp_costo', 'mo_costo', 'servicio', 'costo_t'];
      if (numericFields.includes(field)) {
        updateData[field] = value === '' ? null : parseFloat(value);
      } else {
        updateData[field] = value === '' ? null : value;
      }

      const { error } = await supabase
        .from('inventory_master')
        .update(updateData as never)
        .eq('inventory_id', inventoryId!)
        .eq('referencia', referencia);

      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['inventory-pp'] });
      toast({ title: 'Guardado', description: 'Campo actualizado correctamente' });
    },
    onError: (error) => {
      toast({ title: 'Error', description: 'No se pudo guardar el cambio', variant: 'destructive' });
      console.error('Update error:', error);
    }
  });

  const handleSave = async (referencia: string, field: string, value: string) => {
    await updateMutation.mutateAsync({ referencia, field, value });
  };

  const totalPages = Math.ceil((data?.total || 0) / ITEMS_PER_PAGE);

  const columns = [
    { key: 'referencia', label: 'Referencia', editable: false },
    { key: 'descripcion', label: 'Descripción', editable: true, type: 'text' as const },
    { key: 'cant_pld', label: 'Cant. PLD', editable: true, type: 'number' as const, formato: formatoCantidad },
    { key: 'cant_plr', label: 'Cant. PLR', editable: true, type: 'number' as const, formato: formatoCantidad },
    { key: 'cant_za', label: 'Cant. ZA', editable: true, type: 'number' as const, formato: formatoCantidad },
    { key: 'cant_prov_pp', label: 'Cant. Prov', editable: true, type: 'number' as const, formato: formatoCantidad },
    { key: 'cant_total_pp', label: 'Cant. Total', editable: true, type: 'number' as const, formato: formatoCantidad },
    { key: 'costo_u_pp', label: 'Costo Unit.', editable: true, type: 'number' as const, formato: formatoCantidad },
    { key: 'costo_t', label: 'Costo Total', editable: true, type: 'number' as const, formato: formatoCosto },
  ];

  // Columnas sin ningún dato en todo el inventario (hoy Descripción) quedan ocultas por defecto.
  const { data: conDescripcion = 1 } = useQuery({
    queryKey: ['inventory-pp', 'con-descripcion', inventoryId],
    enabled: !!inventoryId,
    queryFn: async () => {
      const { count, error } = await supabase
        .from('inventory_master')
        .select('referencia', { count: 'exact', head: true })
        .eq('inventory_id', inventoryId!)
        .eq('material_type', 'PP')
        .not('descripcion', 'is', null);
      if (error) throw error;
      return count ?? 0;
    },
  });
  const columnas = useColumnas(
    'saldos-pp',
    columns.map((c) => ({ id: c.key, label: c.label, fija: c.key === 'referencia' })),
    conDescripcion === 0 ? ['descripcion'] : [],
  );
  const visibles = columns.filter((c) => columnas.ve(c.key));

  return (
    <AppLayout
      title="Saldos PP"
      subtitle="Doble clic en una celda para editar"
      showBackButton
      backPath="/dashboard"
      fullWidth
    >

      {/* Controls */}
      <div className="border border-border rounded-xl bg-card/50 px-4 py-4 mb-6">
        <div className="flex items-center gap-4 flex-wrap">
          <div className="relative flex-1 min-w-[260px] max-w-md">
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
          <Button variant="outline" size="icon" onClick={() => refetch()}>
            <RefreshCw className="w-4 h-4" />
          </Button>
          <Button 
            variant="outline" 
            size="sm" 
            onClick={() => exportInventoryPP(searchTerm)}
            disabled={isExporting}
          >
            <Download className="w-4 h-4 mr-2" />
            {isExporting ? 'Exportando...' : 'Exportar'}
          </Button>
          {role === 'superadmin' && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCostsOpen(true)}
              disabled={isReadOnly || !inventoryId}
            >
              <DollarSign className="w-4 h-4 mr-2" />
              Actualizar costos
            </Button>
          )}
          <Button
            variant={soloCreadas ? 'default' : 'outline'}
            size="sm"
            aria-pressed={soloCreadas}
            onClick={() => { setSoloCreadas(v => !v); setCurrentPage(1); }}
          >
            Creadas en conteo
          </Button>
          <span className="text-sm text-muted-foreground">
            {data?.total || 0} referencias
          </span>
          <div className="ml-auto"><ColumnPicker columnas={columnas} /></div>
        </div>
      </div>

      {/* Table */}
      <main>
        <ReadOnlyBanner />
        <ReferenciasCreadasPanel familia="PP" />
        <div className="bg-card rounded-lg border border-border overflow-hidden">
          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <RefreshCw className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
          ) : data?.items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12">
              <AlertCircle className="w-12 h-12 text-muted-foreground mb-4" />
              <p className="text-muted-foreground">No hay referencias de PP</p>
              <p className="text-sm text-muted-foreground">Importa la maestra desde el panel de superadmin</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    {visibles.map((col) => (
                      <TableHead key={col.key} className={`whitespace-nowrap ${col.key === 'referencia' ? 'sticky left-0 z-10 bg-card' : ''}`}>
                        {col.label}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data?.items.map((item) => (
                    <TableRow key={item.referencia}>
                      {visibles.map((col) => (
                        <TableCell key={col.key} className={`py-1 ${col.key === 'referencia' ? 'sticky left-0 z-10 bg-card' : ''}`}>
                          {col.editable && !isReadOnly ? (
                            <EditableCell
                              value={item[col.key as keyof typeof item] as string | number | null}
                              onSave={(value) => handleSave(item.referencia, col.key, value)}
                              type={col.type}
                              formato={'formato' in col ? col.formato : undefined}
                              placeholder={col.key === 'control' ? '—' : undefined}
                            />
                          ) : (
                            <span className="font-medium">
                              {'formato' in col && item[col.key as keyof typeof item] != null
                                ? col.formato(item[col.key as keyof typeof item] as string | number)
                                : (item[col.key as keyof typeof item] as string) ?? (col.key === 'referencia' ? '' : '—')}
                              {col.key === 'referencia' && item.origen === ORIGEN_CREADA && (
                                <Badge variant="outline" className="ml-2 border-amber-500/40 text-amber-700 dark:text-amber-400" title={item.descripcion ?? undefined}>
                                  {etiquetaNueva(item.costo_u_pp)}
                                </Badge>
                              )}
                            </span>
                          )}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="border-t border-border p-4">
              <Pagination>
                <PaginationContent>
                  <PaginationItem>
                    <PaginationPrevious
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className={currentPage === 1 ? 'pointer-events-none opacity-50' : 'cursor-pointer'}
                    />
                  </PaginationItem>
                  {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                    const page = currentPage <= 3 ? i + 1 : currentPage - 2 + i;
                    if (page > totalPages) return null;
                    return (
                      <PaginationItem key={page}>
                        <PaginationLink
                          onClick={() => setCurrentPage(page)}
                          isActive={page === currentPage}
                          className="cursor-pointer"
                        >
                          {page}
                        </PaginationLink>
                      </PaginationItem>
                    );
                  })}
                  <PaginationItem>
                    <PaginationNext
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      className={currentPage === totalPages ? 'pointer-events-none opacity-50' : 'cursor-pointer'}
                    />
                  </PaginationItem>
                </PaginationContent>
              </Pagination>
            </div>
          )}
        </div>
      </main>

      {role === 'superadmin' && inventoryId && (
        <ActualizarCostosDialog
          open={costsOpen}
          onOpenChange={setCostsOpen}
          materialType="PP"
          inventoryId={inventoryId}
          onSuccess={() => refetch()}
        />
      )}
    </AppLayout>
  );
};

export default InventarioPP;
