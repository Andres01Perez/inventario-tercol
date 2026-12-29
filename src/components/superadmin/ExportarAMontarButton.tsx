import React, { useState } from 'react';
import { toast } from 'sonner';
import { FileDown, Loader2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useAuth } from '@/contexts/AuthContext';
import { useInventory } from '@/contexts/InventoryContext';
import {
  type AMontarAmbito,
  type AMontarPendiente,
  buildHojaPt,
  buildHojasMpPp,
  descargarHojas,
  nombreArchivoAMontar,
  verificarCuadreMpPp,
  verificarCuadrePt,
} from '@/lib/aMontar';
import {
  fetchAMontarControl,
  fetchAMontarMpPp,
  fetchAMontarPendientes,
  fetchAMontarPt,
  fetchConteosProveedor,
  registrarExportacionAMontar,
} from '@/hooks/useAMontar';
import AMontarPendientesDialog from './AMontarPendientesDialog';
import ImportarProveedoresDialog from './ImportarProveedoresDialog';

interface Props {
  ambito: AMontarAmbito;
}

const ExportarAMontarButton: React.FC<Props> = ({ ambito }) => {
  const { role } = useAuth();
  const { inventoryId, inventory, isReadOnly } = useInventory();
  const [busy, setBusy] = useState(false);
  const [pendientes, setPendientes] = useState<AMontarPendiente[] | null>(null);
  const [descuadre, setDescuadre] = useState<string[] | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  // El visualizador no ve acciones que dejan registro: solo el superadmin exporta.
  if (role !== 'superadmin') return null;

  const exportar = async () => {
    if (!inventoryId) return;
    setBusy(true);
    try {
      const sinCerrar = await fetchAMontarPendientes(inventoryId, ambito);
      if (sinCerrar.length > 0) {
        setPendientes(sinCerrar);
        return;
      }
      const archivo = nombreArchivoAMontar(inventory?.nombre ?? '', new Date(), ambito);
      if (ambito === 'pt') {
        const [rows, control] = await Promise.all([fetchAMontarPt(inventoryId), fetchAMontarControl(inventoryId, 'pt')]);
        const errores = verificarCuadrePt(rows, control);
        if (errores.length > 0) { setDescuadre(errores); return; }
        await registrarExportacionAMontar(inventoryId, ambito, archivo);
        descargarHojas(buildHojaPt(rows), archivo);
        toast.success(`A Montar PT descargado: ${rows.length} referencias`);
      } else {
        const [rows, proveedores, control] = await Promise.all([
          fetchAMontarMpPp(inventoryId),
          fetchConteosProveedor(inventoryId),
          fetchAMontarControl(inventoryId, 'mp_pp'),
        ]);
        const errores = verificarCuadreMpPp(rows, control);
        if (errores.length > 0) { setDescuadre(errores); return; }
        await registrarExportacionAMontar(inventoryId, ambito, archivo);
        descargarHojas(buildHojasMpPp(rows, proveedores), archivo);
        toast.success(`A Montar descargado: ${rows.length} referencias, ${proveedores.length} filas de proveedores`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo exportar A Montar');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {ambito === 'mp_pp' && role === 'superadmin' && !isReadOnly && (
        <Button variant="outline" size="sm" onClick={() => setImportOpen(true)} disabled={!inventoryId}>
          <Upload className="w-4 h-4 mr-2" />Proveedores para A Montar
        </Button>
      )}
      <Button size="sm" onClick={exportar} disabled={busy || !inventoryId}>
        {busy ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <FileDown className="w-4 h-4 mr-2" />}
        {busy ? 'Revisando...' : 'Exportar A Montar'}
      </Button>

      <AMontarPendientesDialog
        pendientes={pendientes ?? []}
        open={pendientes !== null}
        onOpenChange={(o) => { if (!o) setPendientes(null); }}
        inventario={inventory?.nombre ?? ''}
      />

      <Dialog open={descuadre !== null} onOpenChange={(o) => { if (!o) setDescuadre(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>No se descargó: los totales no cuadran</DialogTitle>
            <DialogDescription>
              El archivo debe tener una fila por cada referencia de la maestra y sumar lo mismo que el total a montar.
            </DialogDescription>
          </DialogHeader>
          <ul className="list-disc pl-5 space-y-1 text-sm text-destructive">
            {(descuadre ?? []).map((m) => <li key={m}>{m}</li>)}
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDescuadre(null)}>Cerrar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {importOpen && inventoryId && (
        <ImportarProveedoresDialog open={importOpen} onOpenChange={setImportOpen} inventoryId={inventoryId} />
      )}
    </>
  );
};

export default ExportarAMontarButton;
