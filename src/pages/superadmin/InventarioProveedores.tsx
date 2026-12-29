import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Loader2, Trash2, Upload } from 'lucide-react';
import AppLayout from '@/components/layout/AppLayout';
import ReadOnlyBanner from '@/components/shared/ReadOnlyBanner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAuth } from '@/contexts/AuthContext';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useInventory } from '@/contexts/InventoryContext';
import { formatMoney, formatQty, formatSignedQty } from '@/lib/format';
import { descargarHojas } from '@/lib/aMontar';
import { downloadBlob } from '@/lib/valorizacionExport';
import { buildPlanilla, escribirPlanilla, nombrePlanilla } from '@/lib/provPlanilla';
import { fetchProvAuditoria, fetchProvControl, mensajeError, provRpc } from '@/hooks/useProveedores';
import ImportarSaldosDialog from '@/components/proveedores/ImportarSaldosDialog';
import ImportarConteosDialog from '@/components/proveedores/ImportarConteosDialog';

const POR_PAGINA = 100;
const TODOS = 'todos';

const InventarioProveedores: React.FC = () => {
  const { inventoryId, isReadOnly, inventory } = useInventory();
  const { role } = useAuth();
  const queryClient = useQueryClient();
  const [vaciar, setVaciar] = useState(false);
  const [textoVaciar, setTextoVaciar] = useState('');
  const [vaciando, setVaciando] = useState(false);
  const [params, setParams] = useSearchParams();
  const [saldos, setSaldos] = useState(false);
  const [conteos, setConteos] = useState(false);
  const [verDiferencias, setVerDiferencias] = useState(false);
  const [generando, setGenerando] = useState(false);

  const proveedor = params.get('proveedor') ?? TODOS;
  const texto = params.get('q') ?? '';
  const pagina = Math.max(1, Number(params.get('p') ?? 1) || 1);
  const poner = (k: string, v: string) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    if (!v || v === TODOS) next.delete(k); else next.set(k, v);
    if (k !== 'p') next.delete('p');
    return next;
  }, { replace: true });

  const { data: filas = [], isLoading, error } = useQuery({
    queryKey: ['prov', 'auditoria', inventoryId],
    enabled: !!inventoryId,
    queryFn: () => fetchProvAuditoria(inventoryId!),
    staleTime: 30_000,
  });
  const { data: control } = useQuery({
    queryKey: ['prov', 'control', inventoryId],
    enabled: !!inventoryId,
    queryFn: () => fetchProvControl(inventoryId!),
    staleTime: 30_000,
  });

  const proveedores = useMemo(() => [...new Map(filas.map((f) => [f.proveedor_id, f.proveedor])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'es')), [filas]);
  const filtradas = useMemo(() => {
    const q = texto.trim().toUpperCase();
    return filas.filter((f) => (proveedor === TODOS || f.proveedor_id === proveedor)
      && (!q || f.referencia.toUpperCase().includes(q) || (f.descripcion ?? '').toUpperCase().includes(q)));
  }, [filas, proveedor, texto]);
  const totalPaginas = Math.max(1, Math.ceil(filtradas.length / POR_PAGINA));
  const pag = Math.min(pagina, totalPaginas);
  const visibles = filtradas.slice((pag - 1) * POR_PAGINA, pag * POR_PAGINA);
  const valorTotal = filtradas.reduce((s, f) => s + f.erp_total * f.costo_u, 0);

  const planilla = async () => {
    if (proveedor === TODOS) return;
    const delProveedor = filas.filter((f) => f.proveedor_id === proveedor);
    const conSaldo = delProveedor.filter((f) => f.erp_total !== 0);
    if (conSaldo.length === 0) { toast.error('Este proveedor no tiene referencias con saldo ERP'); return; }
    setGenerando(true);
    try {
      const nombre = delProveedor[0].proveedor;
      const fecha = delProveedor.map((f) => f.fecha_corte_erp).filter(Boolean).sort().pop() ?? null;
      const modelo = buildPlanilla(nombre, fecha, delProveedor.map((f) => ({
        referencia: f.referencia, tipo: f.material_type, descripcion: f.descripcion, um: f.um, erpDisponible: f.erp_disponible, erpReservada: f.erp_reservada,
      })));
      downloadBlob(await escribirPlanilla(modelo), nombrePlanilla(nombre, new Date()));
    } catch (e) {
      toast.error(mensajeError(e));
    } finally {
      setGenerando(false);
    }
  };

  const vaciarZona = async () => {
    if (!inventoryId) return;
    setVaciando(true);
    try {
      const r = await provRpc<{ referencias: number; conteos: number; validaciones: number; sesiones: number }>('prov_vaciar_zona', {
        _inventory_id: inventoryId, _confirmacion: textoVaciar,
      });
      toast.success(`Zona de proveedores vaciada: ${r.referencias} saldos, ${r.conteos} conteos, ${r.validaciones} validaciones y ${r.sesiones} sesiones`);
      queryClient.invalidateQueries({ queryKey: ['prov'] });
      setVaciar(false); setTextoVaciar('');
    } catch (e) {
      toast.error(mensajeError(e));
    } finally {
      setVaciando(false);
    }
  };

  const descargarDiferencias = () => control && descargarHojas([{
    nombre: 'Control vs maestra', anchos: [24, 10, 16, 16, 16],
    filas: [['REFERENCIA', 'FAMILIA', 'MAESTRA', 'ZONA PROVEEDORES', 'DIFERENCIA'],
      ...control.diferencias.map((d) => [d.referencia, d.familia ?? '', Number(d.maestra), Number(d.zona), Number(d.diferencia)])],
  }], `Control_proveedores_vs_maestra_${new Date().toISOString().slice(0, 10)}.xlsx`);

  const cuadra = control && control.diferencias_total === 0;

  return (
    <AppLayout title="Inventario Proveedores" subtitle="Saldo ERP de MP y PP en poder de proveedores" showBackButton backPath="/dashboard" fullWidth>
      <div className="space-y-4">
        <ReadOnlyBanner />

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" onClick={() => setSaldos(true)} disabled={!inventoryId || isReadOnly}><Upload className="h-4 w-4 mr-2" />Importar saldos NAGO</Button>
          <Button type="button" variant="outline" onClick={() => setConteos(true)} disabled={!inventoryId || isReadOnly}><Upload className="h-4 w-4 mr-2" />Importar conteos</Button>
          <Button type="button" variant="outline" onClick={planilla} disabled={proveedor === TODOS || generando} title={proveedor === TODOS ? 'Elige un proveedor en el filtro' : undefined}>
            <FileSpreadsheet className="h-4 w-4 mr-2" />Planilla para proveedor
          </Button>
          {proveedor === TODOS && <span className="text-xs text-muted-foreground">Para la planilla, elige un proveedor en el filtro.</span>}
          {role === 'superadmin' && !isReadOnly && (
            <Button type="button" variant="outline" className="ml-auto text-destructive border-destructive/40 hover:text-destructive" onClick={() => setVaciar(true)} disabled={!inventoryId || filas.length === 0}>
              <Trash2 className="h-4 w-4 mr-2" />Vaciar zona de proveedores de este inventario
            </Button>
          )}
        </div>

        {control && (
          <div className={`glass-card p-4 space-y-2 ${cuadra ? '' : 'border-amber-500/50'}`}>
            <div className="flex flex-wrap items-center gap-3">
              {cuadra ? <CheckCircle2 className="h-5 w-5 text-green-600" /> : <AlertTriangle className="h-5 w-5 text-amber-600" />}
              <div>
                <p className="font-medium text-foreground">Control contra la maestra</p>
                <p className="text-sm text-muted-foreground">
                  Maestra: {formatQty(Number(control.total_maestra))} und en {control.referencias_maestra} referencias · Zona proveedores: {formatQty(Number(control.total_zona))} und en {control.referencias_zona} referencias
                </p>
              </div>
              <span className="ml-auto text-sm font-medium">{cuadra ? 'Cuadra referencia por referencia' : `${control.diferencias_total} referencias con diferencia`}</span>
              {!cuadra && (
                <>
                  <Button type="button" size="sm" variant="outline" onClick={() => setVerDiferencias((v) => !v)}>{verDiferencias ? 'Ocultar' : 'Ver diferencias'}</Button>
                  <Button type="button" size="sm" variant="outline" onClick={descargarDiferencias}><Download className="h-3.5 w-3.5 mr-1" />Descargar</Button>
                </>
              )}
            </div>
            {verDiferencias && !cuadra && (
              <div className="max-h-64 overflow-auto rounded-lg border border-border">
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>Referencia</TableHead><TableHead>Familia</TableHead><TableHead className="text-right">Maestra</TableHead>
                    <TableHead className="text-right">Zona proveedores</TableHead><TableHead className="text-right">Diferencia</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {control.diferencias.slice(0, 300).map((d) => (
                      <TableRow key={d.referencia}>
                        <TableCell className="font-mono text-xs">{d.referencia}</TableCell><TableCell>{d.familia ?? '—'}</TableCell>
                        <TableCell className="text-right">{formatQty(Number(d.maestra))}</TableCell><TableCell className="text-right">{formatQty(Number(d.zona))}</TableCell>
                        <TableCell className="text-right">{formatSignedQty(Number(d.diferencia))}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Input value={texto} onChange={(e) => poner('q', e.target.value)} placeholder="Buscar referencia o descripción" className="w-64" aria-label="Buscar referencia" />
          <Select value={proveedor} onValueChange={(v) => poner('proveedor', v)}>
            <SelectTrigger className="w-64" aria-label="Proveedor"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={TODOS}>Todos los proveedores</SelectItem>
              {proveedores.map(([id, nombre]) => <SelectItem key={id} value={id}>{nombre}</SelectItem>)}
            </SelectContent>
          </Select>
          <span className="text-sm text-muted-foreground">{filtradas.length} filas · Valor ERP {formatMoney(valorTotal)}</span>
        </div>

        {error && <p className="text-sm text-destructive">No se pudo cargar: {mensajeError(error)}</p>}

        <div className="glass-card overflow-x-auto">
          <Table>
            <TableHeader><TableRow>
              <TableHead>Proveedor</TableHead><TableHead className="min-w-[180px]">Referencia</TableHead><TableHead>Familia</TableHead><TableHead>U.M.</TableHead>
              <TableHead className="text-right">ERP disponible</TableHead><TableHead className="text-right">ERP reservada</TableHead><TableHead className="text-right">ERP total</TableHead>
              <TableHead>Fecha de corte</TableHead><TableHead className="text-right">Costo</TableHead><TableHead className="text-right">Valor ERP</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={10} className="text-center text-muted-foreground py-8">Cargando…</TableCell></TableRow>}
              {!isLoading && visibles.length === 0 && (
                <TableRow><TableCell colSpan={10} className="text-center text-muted-foreground py-8">
                  {filas.length === 0 ? 'Aún no hay saldos de proveedores en este inventario. Empieza con "Importar saldos NAGO".' : 'No se encontraron resultados.'}
                </TableCell></TableRow>
              )}
              {visibles.map((f) => (
                <TableRow key={f.id}>
                  <TableCell className="text-sm">{f.proveedor}</TableCell>
                  <TableCell><p className="font-mono text-sm break-all">{f.referencia}</p><p className="text-xs text-muted-foreground">{f.descripcion}</p></TableCell>
                  <TableCell>{f.material_type}</TableCell><TableCell>{f.um ?? '—'}</TableCell>
                  <TableCell className="text-right">{formatQty(f.erp_disponible)}</TableCell><TableCell className="text-right">{formatQty(f.erp_reservada)}</TableCell>
                  <TableCell className="text-right font-medium">{formatQty(f.erp_total)}</TableCell>
                  <TableCell>{f.fecha_corte_erp ? f.fecha_corte_erp.split('-').reverse().join('/') : '—'}</TableCell>
                  <TableCell className="text-right">{formatMoney(f.costo_u)}</TableCell><TableCell className="text-right">{formatMoney(f.erp_total * f.costo_u)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        {totalPaginas > 1 && (
          <div className="flex items-center justify-end gap-2 text-sm">
            <Button type="button" variant="outline" size="sm" disabled={pag <= 1} onClick={() => poner('p', String(pag - 1))}>Anterior</Button>
            <span className="text-muted-foreground">Página {pag} de {totalPaginas}</span>
            <Button type="button" variant="outline" size="sm" disabled={pag >= totalPaginas} onClick={() => poner('p', String(pag + 1))}>Siguiente</Button>
          </div>
        )}
      </div>

      {inventoryId && <ImportarSaldosDialog open={saldos} onOpenChange={setSaldos} inventoryId={inventoryId} />}
      {inventoryId && <ImportarConteosDialog open={conteos} onOpenChange={setConteos} inventoryId={inventoryId} />}

      <Dialog open={vaciar} onOpenChange={(o) => { setVaciar(o); if (!o) setTextoVaciar(''); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Vaciar zona de proveedores</DialogTitle>
            <DialogDescription>
              Se borran los saldos, conteos, validaciones y sesiones de proveedores del inventario «{inventory?.nombre ?? 'actual'}». El catálogo de
              proveedores, los alias, los líderes asignados y la lista de excluidos se conservan. No se puede deshacer.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label htmlFor="vaciar-confirmar">Para confirmar, escribe <strong className="text-destructive">BORRAR</strong></Label>
            <Input id="vaciar-confirmar" value={textoVaciar} onChange={(e) => setTextoVaciar(e.target.value)} placeholder="Escribe BORRAR" autoComplete="off" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setVaciar(false)}>Cancelar</Button>
            <Button type="button" variant="destructive" onClick={vaciarZona} disabled={textoVaciar !== 'BORRAR' || vaciando}>
              {vaciando && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}Vaciar zona
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
};

export default InventarioProveedores;
