import { textoMetodo } from '@/lib/metodoConteo';
import React, { useState, useMemo } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useInventory } from '@/contexts/InventoryContext';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { 
  Loader2, 
  AlertTriangle, 
  Save, 
  CheckCircle2,
  Package,
  History
} from 'lucide-react';

interface Location {
  id: string;
  master_reference: string;
  location_name: string | null;
  location_detail: string | null;
  subcategoria: string | null;
  observaciones: string | null;
  punto_referencia: string | null;
  metodo_conteo: string | null;
  lio_conteo?: number | null;
}

interface CountHistoryEntry {
  round: number;
  sum_c1?: number;
  sum_c2?: number;
  sum?: number;
  sum_validated?: number;
}

interface CountSummary {
  c1: number;
  c2: number;
  c3: number;
  c4: number;
}

interface CriticalReference {
  referencia: string;
  material_type: string;
  control: string | null;
  cant_total_erp: number | null;
  erp_bodega?: number;
  bodegas_criticas?: Array<'almacen' | 'planta'>;
  count_history: CountHistoryEntry[] | null;
  locations: Location[];
  count_summary?: CountSummary;
}

interface CriticalReferenceCardProps {
  reference: CriticalReference;
  onClosed?: () => void;
}

const CriticalReferenceCard: React.FC<CriticalReferenceCardProps> = ({ reference, onClosed }) => {
  const { user } = useAuth();
  const { inventoryId } = useInventory();
  const queryClient = useQueryClient();
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);

  // Calculate the sum of C5 counts
  const totalC5 = useMemo(() => {
    return Object.values(quantities).reduce((sum, val) => {
      const num = parseFloat(val);
      return sum + (isNaN(num) ? 0 : num);
    }, 0);
  }, [quantities]);

  // Check if all locations have a quantity
  const allLocationsHaveQuantity = useMemo(() => {
    return reference.locations.every(loc => {
      const val = quantities[loc.id];
      return val !== undefined && val !== '' && !isNaN(parseFloat(val));
    });
  }, [quantities, reference.locations]);

  // Extract count history - use count_summary if available (from actual counts), fallback to count_history
  const countHistory = useMemo(() => {
    // If we have count_summary (calculated from inventory_counts), use it
    if (reference.count_summary) {
      return reference.count_summary;
    }
    
    // Fallback to parsing count_history from the master record
    const history = reference.count_history || [];
    let c1 = 0, c2 = 0, c3 = 0, c4 = 0;

    history.forEach(entry => {
      if (entry.round === 1) {
        c1 = entry.sum_c1 || entry.sum_validated || 0;
        c2 = entry.sum_c2 || 0;
      } else if (entry.round === 3) {
        c3 = entry.sum || entry.sum_validated || 0;
      } else if (entry.round === 4) {
        c4 = entry.sum || entry.sum_validated || 0;
      }
    });

    return { c1, c2, c3, c4 };
  }, [reference.count_history, reference.count_summary]);

  const saveAndCloseMutation = useMutation({
    mutationFn: async () => {
      // 1. Insert all C5 counts
      const countsToInsert = reference.locations.map(loc => ({
        location_id: loc.id,
        supervisor_id: user!.id,
        audit_round: 5,
        quantity_counted: parseFloat(quantities[loc.id]),
      }));

      const { error: insertError } = await supabase
        .from('inventory_counts')
        .upsert(countsToInsert, { onConflict: 'location_id,audit_round' });

      if (insertError) throw insertError;

      // 2. Call validate_and_close_round for forced closure
      const { data: result, error: rpcError } = await supabase.rpc('validate_and_close_round', {
        _reference: reference.referencia,
        _admin_id: user!.id,
        _inventory_id: inventoryId!,
      });

      if (rpcError) throw rpcError;

      return result;
    },
    onSuccess: (result) => {
      const validationResult = result as unknown as {
        reference_status?: string;
        almacen?: { action?: string; status?: string };
        planta?: { action?: string; status?: string };
      } | null;

      const closed =
        validationResult?.reference_status === 'cerrado_forzado' ||
        validationResult?.reference_status === 'auditado';

      if (closed) {
        toast.success(`✅ ${reference.referencia} - CERRADO exitosamente`);
      } else {
        toast.success(`✅ ${reference.referencia} - Procesado correctamente`);
      }

      // Invalidate queries to refresh data
      queryClient.invalidateQueries({ queryKey: ['critical-references'] });
      queryClient.invalidateQueries({ queryKey: ['validation-references'] });
      
      onClosed?.();
    },
    onError: (error: Error) => {
      toast.error(`Error al guardar: ${error.message}`);
      setIsSaving(false);
    },
  });

  const handleSaveAndClose = () => {
    if (!allLocationsHaveQuantity) {
      toast.error('Ingrese cantidad para todas las ubicaciones');
      return;
    }

    setIsSaving(true);
    saveAndCloseMutation.mutate();
  };

  // Se compara contra el ERP de la bodega de auditoría en Críticos, no contra el total de la referencia.
  const erp = reference.erp_bodega ?? reference.cant_total_erp ?? 0;
  const erpTotal = reference.cant_total_erp || 0;
  const bodegasTxt = (reference.bodegas_criticas ?? []).map((b) => (b === 'almacen' ? 'Almacén' : 'Planta')).join(' y ');

  return (
    <Card className="border-red-500/30 bg-red-500/5">
      <CardHeader className="pb-4">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-red-500/20 rounded-lg">
              <AlertTriangle className="w-6 h-6 text-red-500" />
            </div>
            <div>
              <CardTitle className="text-lg font-bold flex items-center gap-2">
                {reference.referencia}
                <Badge variant="outline" className="text-xs">
                  {reference.material_type}
                </Badge>
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                {reference.control ? `Control: ${reference.control}` : 'Sin Control'}
              </p>
            </div>
          </div>
          <div className="text-right">
            <div className="flex items-center gap-2 text-lg font-bold">
              <Package className="w-5 h-5 text-muted-foreground" />
              <span>ERP{bodegasTxt ? ` ${bodegasTxt}` : ''}: {erp.toLocaleString('es-CO')}</span>
            </div>
            {erpTotal !== erp && (
              <p className="text-xs text-muted-foreground">ERP total de la referencia: {erpTotal.toLocaleString('es-CO')}</p>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        {/* Count History */}
        <div className="bg-card border rounded-lg p-4">
          <div className="flex items-center gap-2 mb-3">
            <History className="w-4 h-4 text-muted-foreground" />
            <span className="font-medium text-sm">Historial de Conteos</span>
          </div>
          <div className="grid grid-cols-4 gap-3">
            <div className="text-center p-3 bg-blue-500/10 rounded-lg border border-blue-500/30">
              <div className="text-xs text-muted-foreground mb-1">C1</div>
              <div className="font-bold text-blue-600 dark:text-blue-400">{countHistory.c1.toLocaleString()}</div>
            </div>
            <div className="text-center p-3 bg-purple-500/10 rounded-lg border border-purple-500/30">
              <div className="text-xs text-muted-foreground mb-1">C2</div>
              <div className="font-bold text-purple-600 dark:text-purple-400">{countHistory.c2.toLocaleString()}</div>
            </div>
            <div className="text-center p-3 bg-amber-500/10 rounded-lg border border-amber-500/30">
              <div className="text-xs text-muted-foreground mb-1">C3</div>
              <div className="font-bold text-amber-600 dark:text-amber-400">{countHistory.c3.toLocaleString()}</div>
            </div>
            <div className="text-center p-3 bg-orange-500/10 rounded-lg border border-orange-500/30">
              <div className="text-xs text-muted-foreground mb-1">C4</div>
              <div className="font-bold text-orange-600 dark:text-orange-400">{countHistory.c4.toLocaleString()}</div>
            </div>
          </div>
        </div>

        {/* Locations Table */}
        <div>
          <h4 className="font-medium mb-3 flex items-center gap-2">
            <span>Ubicaciones para Conteo Final (C5)</span>
            <Badge variant="secondary">{reference.locations.length} ubicaciones</Badge>
          </h4>
          <div className="overflow-x-auto border rounded-lg">
            <table className="w-full text-sm">
              <thead className="bg-muted/50">
                <tr className="border-b">
                  <th className="p-3 text-left font-medium">Ubicación</th>
                  <th className="p-3 text-left font-medium">Detalle</th>
                  <th className="p-3 text-left font-medium">Subcategoría</th>
                  <th className="p-3 text-left font-medium">Método Conteo</th>
                  <th className="p-3 text-left font-medium">P. Referencia</th>
                  <th className="p-3 text-center font-medium">Cantidad C5</th>
                </tr>
              </thead>
              <tbody>
                {reference.locations.map(loc => (
                  <tr key={loc.id} className="border-b hover:bg-muted/30">
                    <td className="p-3 font-medium">{loc.location_name || '-'}</td>
                    <td className="p-3 text-muted-foreground">{loc.location_detail || '-'}</td>
                    <td className="p-3">{loc.subcategoria || '-'}</td>
                    <td className="p-3">{textoMetodo(loc.metodo_conteo, loc.lio_conteo) || '-'}</td>
                    <td className="p-3 text-muted-foreground">{loc.punto_referencia || '-'}</td>
                    <td className="p-3">
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="0"
                        className="w-28 text-center font-bold h-9 mx-auto"
                        value={quantities[loc.id] || ''}
                        onChange={(e) => setQuantities(prev => ({
                          ...prev,
                          [loc.id]: e.target.value
                        }))}
                        disabled={isSaving}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Total and Save Button */}
        <div className="flex items-center justify-between bg-card border rounded-lg p-4">
          <div className="flex items-center gap-4">
            <div className="text-center">
              <div className="text-xs text-muted-foreground mb-1">Suma Total C5</div>
              <div className={`text-2xl font-bold ${totalC5 === erp ? 'text-green-500' : 'text-foreground'}`}>
                {totalC5.toLocaleString()}
              </div>
            </div>
            {totalC5 === erp && (
              <div className="flex items-center gap-1 text-green-500">
                <CheckCircle2 className="w-4 h-4" />
                <span className="text-sm">Coincide con ERP</span>
              </div>
            )}
          </div>
          
          <Button
            size="lg"
            onClick={handleSaveAndClose}
            disabled={isSaving || !allLocationsHaveQuantity}
            className="gap-2"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                Guardando...
              </>
            ) : (
              <>
                <Save className="w-5 h-5" />
                Guardar y Cerrar Referencia
              </>
            )}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
};

export default CriticalReferenceCard;
