import { Link } from 'react-router-dom';
import React, { useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, ChevronDown, Download, Loader2, RefreshCw, Upload } from 'lucide-react';
import AppLayout from '@/components/layout/AppLayout';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useInventory } from '@/contexts/InventoryContext';
import { descargarHojas } from '@/lib/aMontar';
import { normTexto } from '@/lib/provParser';
import { evaluarCarga, HECHOS_VACIOS, parseErpArchivo, payloadDatos, payloadResoluciones, SIN_RESOLUCIONES, type ErpArchivo, type Resoluciones } from '@/lib/erpCarga';
import { erpRpc, fetchErpHechos, mensajeErp, subirArchivoErp, type ErpResultado } from '@/hooks/useErpCarga';
import { fetchProveedores } from '@/hooks/useProveedores';
import ErpPrevisualizacion from '@/components/erp/ErpPrevisualizacion';
import ErpHistorial from '@/components/erp/ErpHistorial';

const USO: [string, string][] = [
  ['Control', 'Bodega donde se audita la PP: con Control, Almacén; sin Control, Planta.'],
  ['Cant.Alm / C.Alm', 'ERP de Almacén.'],
  ['PLd + PLr', 'ERP de Planta.'],
  ['ProvD / ProvR / Proveedor', 'Control de cuadre de la Zona Proveedores.'],
  ['Hoja PROVEEDORES', 'ERP de la Zona Proveedores, por proveedor.'],
  ['Cant.ZA', 'Informativo: ningún circuito lo audita.'],
  ['PT Cantidad', 'ERP de Producto Terminado.'],
  ['Cant.T / C.Total', 'Control de cuadre contra la suma de las columnas.'],
];

type Modo = 'actualizar' | 'nuevo';

const CargaErp: React.FC = () => {
  const { activeInventoryId, inventories, refetchInventories, setSelectedInventoryId } = useInventory();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const fileRef = useRef<HTMLInputElement>(null);
  const abierto = inventories.find((i) => i.id === activeInventoryId) ?? null;

  const [modoElegido, setModoElegido] = useState<Modo | null>(null);
  const modo: Modo = modoElegido ?? (abierto ? 'actualizar' : 'nuevo');
  const [fecha, setFecha] = useState('');
  const [nombre, setNombre] = useState('');
  const [fechaInicio, setFechaInicio] = useState(new Date().toISOString().slice(0, 10));
  const [file, setFile] = useState<File | null>(null);
  const [archivo, setArchivo] = useState<ErpArchivo | null>(null);
  const [errorLectura, setErrorLectura] = useState('');
  const [resoluciones, setResoluciones] = useState<Resoluciones>(SIN_RESOLUCIONES);
  const [confirmacion, setConfirmacion] = useState('');
  const [busy, setBusy] = useState(false);
  const [resultado, setResultado] = useState<(ErpResultado & { modo: Modo }) | null>(null);
  const [revalidando, setRevalidando] = useState(false);

  const tab = params.get('tab') ?? 'resumen';
  const ponerTab = (t: string) => setParams((prev) => { const n = new URLSearchParams(prev); n.set('tab', t); return n; }, { replace: true });

  const limpiar = () => { setFile(null); setArchivo(null); setErrorLectura(''); setResoluciones(SIN_RESOLUCIONES); setConfirmacion(''); };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    limpiar(); setResultado(null);
    try {
      const a = parseErpArchivo(await f.arrayBuffer());
      if (!a.hojas.mp && !a.hojas.pp && !a.hojas.pt && !a.hojas.prov) {
        setErrorLectura('El archivo no tiene ninguna hoja llamada MP, PP, PT o PROVEEDORES.');
        return;
      }
      setFile(f); setArchivo(a);
    } catch (err) {
      setErrorLectura(`No se pudo leer el archivo: ${mensajeErp(err)}`);
    }
  };

  const inventarioBase = modo === 'actualizar' ? activeInventoryId : null;
  const nombresProv = useMemo(() => [...new Map((archivo?.prov ?? []).map((f) => [normTexto(f.proveedor), f.proveedor])).values()], [archivo]);
  const refsProv = useMemo(() => [...new Set((archivo?.prov ?? []).map((f) => f.referencia))], [archivo]);

  const { data: hechos, isFetching, error: errorHechos } = useQuery({
    queryKey: ['erp', 'hechos', inventarioBase, nombresProv, refsProv],
    enabled: !!archivo && (modo === 'nuevo' || !!activeInventoryId),
    queryFn: () => fetchErpHechos(inventarioBase, nombresProv, refsProv),
    staleTime: 0,
  });
  const { data: catalogo = [] } = useQuery({ queryKey: ['prov', 'catalogo'], queryFn: fetchProveedores });

  const ev = useMemo(() => (archivo && hechos ? evaluarCarga(archivo, { ...HECHOS_VACIOS, ...hechos }, resoluciones) : null), [archivo, hechos, resoluciones]);

  const faltaNombre = modo === 'nuevo' && !nombre.trim();
  const sinAbierto = modo === 'actualizar' && !abierto;
  const puedeAplicar = !!ev && ev.puedeAplicar && !!fecha && !faltaNombre && !sinAbierto && !busy && !isFetching && confirmacion === 'CARGAR';

  const aplicar = async () => {
    if (!archivo || !file || !ev) return;
    setBusy(true);
    try {
      const ruta = await subirArchivoErp(modo === 'actualizar' ? activeInventoryId! : 'nuevo', file);
      const r = await erpRpc<ErpResultado>('erp_carga_aplicar', {
        _modo: modo, _inventory_id: modo === 'actualizar' ? activeInventoryId : null,
        _nuevo: modo === 'nuevo' ? { nombre: nombre.trim(), fecha_inicio: fechaInicio } : null,
        _fecha_corte: fecha, _archivo: ruta, _archivo_nombre: file.name, _datos: payloadDatos(archivo),
        _resoluciones: payloadResoluciones(resoluciones, archivo), _conciliacion: ev.conciliacion, _confirmacion: confirmacion,
      });
      toast.success(r.cambios === 0 ? 'Carga aplicada: el archivo no cambió nada' : `Carga aplicada: ${r.cambios} campos cambiados`);
      setResultado({ ...r, modo });
      limpiar(); setModoElegido(null); setNombre('');
      await queryClient.invalidateQueries();
      refetchInventories();
      if (modo === 'nuevo') setSelectedInventoryId(r.inventory_id);
    } catch (err) {
      toast.error(mensajeErp(err));
    } finally {
      setBusy(false);
    }
  };

  const revalidar = async () => {
    if (!resultado) return;
    setRevalidando(true);
    try {
      const r = await erpRpc<{ revalidadas: number; con_error: number }>('erp_carga_revalidar', { _carga_id: resultado.carga_id });
      toast.success(`Revalidadas: ${r.revalidadas}${r.con_error ? ` · ${r.con_error} con error` : ''}`);
      queryClient.invalidateQueries();
    } catch (err) {
      toast.error(mensajeErp(err));
    } finally {
      setRevalidando(false);
    }
  };

  const hojas = archivo ? ([['MP', archivo.hojas.mp, archivo.mp.length], ['PP', archivo.hojas.pp, archivo.pp.length], ['PT', archivo.hojas.pt, archivo.pt.length], ['PROVEEDORES', archivo.hojas.prov, archivo.prov.length]] as [string, boolean, number][]) : [];

  return (
    <AppLayout title="Carga ERP" subtitle="Saldos del ERP de MP, PP, PT y proveedores en un solo archivo" showBackButton backPath="/dashboard" fullWidth>
      <div className="space-y-4">
        <div className="glass-card p-4 space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <p className="font-medium text-foreground">¿Qué quieres hacer?</p>
              <RadioGroup value={modo} onValueChange={(v) => { setModoElegido(v as Modo); setResoluciones(SIN_RESOLUCIONES); setConfirmacion(''); }} className="space-y-2" disabled={busy}>
                <div className="flex items-start gap-3">
                  <RadioGroupItem value="actualizar" id="erp-modo-actualizar" className="mt-1" disabled={!abierto} />
                  <Label htmlFor="erp-modo-actualizar" className="font-normal cursor-pointer">
                    <span className="font-medium">Actualizar ERP del inventario abierto{abierto ? `: ${abierto.nombre}` : ''}</span>
                    <span className="block text-sm text-muted-foreground">Solo cambia los saldos del ERP. No borra maestra, ubicaciones, conteos, validaciones, ajustes de cierre ni costos.</span>
                  </Label>
                </div>
                <div className="flex items-start gap-3">
                  <RadioGroupItem value="nuevo" id="erp-modo-nuevo" className="mt-1" />
                  <Label htmlFor="erp-modo-nuevo" className="font-normal cursor-pointer">
                    <span className="font-medium">Inventario nuevo</span>
                    <span className="block text-sm text-muted-foreground">
                      Crea el inventario y carga todo. {abierto ? `"${abierto.nombre}" se cierra y queda de solo lectura. ` : ''}Los costos se copian del último inventario por referencia.
                    </span>
                  </Label>
                </div>
              </RadioGroup>
              {modo === 'nuevo' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1"><Label htmlFor="erp-nombre">Nombre del inventario *</Label><Input id="erp-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej: Semestral 2027-1" /></div>
                  <div className="space-y-1"><Label htmlFor="erp-inicio">Fecha de inicio</Label><Input id="erp-inicio" type="date" value={fechaInicio} onChange={(e) => setFechaInicio(e.target.value)} /></div>
                </div>
              )}
            </div>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="erp-fecha">Fecha de corte del ERP *</Label>
                <Input id="erp-fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="w-48" />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <input ref={fileRef} type="file" accept=".xlsx,.xls,.xlsm" className="hidden" onChange={onFile} />
                <Button type="button" variant="outline" onClick={() => fileRef.current?.click()} disabled={busy}><Upload className="h-4 w-4 mr-2" />{file ? 'Cambiar archivo' : 'Seleccionar archivo'}</Button>
                {file && <span className="text-sm text-muted-foreground break-all">{file.name}</span>}
              </div>
              <p className="text-xs text-muted-foreground">Un Excel con las hojas MP, PP, PT y PROVEEDORES (puede venir cualquiera de ellas). El archivo original queda guardado con la carga.</p>
              {hojas.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {hojas.map(([n, viene, filas]) => <Badge key={n} variant="outline" className={viene ? '' : 'opacity-50'}>{n}: {viene ? `${filas} filas` : 'no viene'}</Badge>)}
                  {archivo!.ignoradas.length > 0 && <span className="text-xs text-muted-foreground self-center">Hojas ignoradas: {archivo!.ignoradas.join(', ')}</span>}
                </div>
              )}
            </div>
          </div>

          <Collapsible>
            <CollapsibleTrigger className="flex items-center gap-1 text-sm text-primary"><ChevronDown className="h-4 w-4" />Para qué sirve cada dato</CollapsibleTrigger>
            <CollapsibleContent className="pt-2">
              <div className="rounded-lg border border-border overflow-hidden">
                <Table>
                  <TableHeader><TableRow><TableHead className="w-64">Dato del archivo</TableHead><TableHead>Uso en el inventario</TableHead></TableRow></TableHeader>
                  <TableBody>{USO.map(([d, u]) => <TableRow key={d}><TableCell className="font-medium">{d}</TableCell><TableCell>{u}</TableCell></TableRow>)}</TableBody>
                </Table>
              </div>
            </CollapsibleContent>
          </Collapsible>
        </div>

        {errorLectura && <p className="text-sm text-destructive">{errorLectura}</p>}
        {errorHechos && <p className="text-sm text-destructive">No se pudo comparar con el inventario: {mensajeErp(errorHechos)}</p>}
        {archivo && !ev && isFetching && <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />Comparando con el inventario…</p>}

        {resultado && (
          <div className="glass-card p-4 space-y-2 border-green-500/40">
            <p className="font-medium text-foreground flex items-center gap-2"><CheckCircle2 className="h-5 w-5 text-green-600" />Carga aplicada</p>
            <p className="text-sm text-muted-foreground">
              {resultado.cambios} campos cambiados · {resultado.insertadas} referencias nuevas · {resultado.no_vienen} que ya no vienen en el ERP
              {resultado.proveedores_nuevos ? ` · ${resultado.proveedores_nuevos} proveedores nuevos` : ''}
            </p>
            <div className="flex flex-wrap gap-2">
              {resultado.sin_costo.length > 0 && (
                <Button type="button" size="sm" variant="outline" onClick={() => descargarHojas([{ nombre: 'Sin costo', anchos: [30, 10],
                  filas: [['REFERENCIA', 'FAMILIA'], ...resultado.sin_costo.map((s) => [s.referencia, s.familia])] }], `Carga_ERP_referencias_sin_costo_${new Date().toISOString().slice(0, 10)}.xlsx`)}>
                  <Download className="h-3.5 w-3.5 mr-1" />{resultado.sin_costo.length} referencias nuevas sin costo
                </Button>
              )}
              {resultado.modo === 'actualizar' && resultado.cambios > 0 && (
                <Button type="button" size="sm" variant="outline" onClick={revalidar} disabled={revalidando}>
                  {revalidando ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5 mr-1" />}Revalidar pendientes y en conflicto
                </Button>
              )}
            </div>
            {resultado.sin_costo.length > 0 && <p className="text-xs text-muted-foreground">Completa esos costos en "Actualizar costos".</p>}
          </div>
        )}

        {ev && (
          <div className="glass-card p-4 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {ev.errores.length > 0
                ? <Badge variant="outline" className="border-destructive/50 text-destructive"><AlertTriangle className="h-3.5 w-3.5 mr-1" />{ev.errores.length} {ev.errores.length === 1 ? 'error que bloquea' : 'errores que bloquean'}</Badge>
                : <Badge variant="outline" className="border-green-500/50 text-green-700 dark:text-green-400"><CheckCircle2 className="h-3.5 w-3.5 mr-1" />Sin errores que bloqueen</Badge>}
              {ev.pendientes > 0 && <Badge variant="outline" className="border-amber-500/50 text-amber-700 dark:text-amber-400">{ev.pendientes} por resolver en Proveedores</Badge>}
              <Badge variant="outline">{ev.advertencias.length} advertencias</Badge>
              {isFetching && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
            </div>

            <ErpPrevisualizacion ev={ev} esActualizar={modo === 'actualizar'} resoluciones={resoluciones} onResoluciones={setResoluciones} catalogo={catalogo} tab={tab} onTab={ponerTab} />

            <div className="rounded-lg border border-border p-3 space-y-2">
              {!ev.puedeAplicar && <p className="text-sm text-muted-foreground">Para aplicar no debe haber errores y todo debe estar resuelto en la pestaña Proveedores.</p>}
              {ev.puedeAplicar && !fecha && <p className="text-sm text-amber-700 dark:text-amber-400">Falta la fecha de corte del ERP.</p>}
              {ev.puedeAplicar && faltaNombre && <p className="text-sm text-amber-700 dark:text-amber-400">Falta el nombre del inventario nuevo.</p>}
              {sinAbierto && <p className="text-sm text-destructive">No hay un inventario abierto: elige "Inventario nuevo".</p>}
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <Label htmlFor="erp-confirmar">Para aplicar, escribe <strong>CARGAR</strong></Label>
                  <Input id="erp-confirmar" value={confirmacion} onChange={(e) => setConfirmacion(e.target.value)} placeholder="CARGAR" className="w-40" autoComplete="off" disabled={!ev.puedeAplicar} />
                </div>
                <Button type="button" onClick={aplicar} disabled={!puedeAplicar}>
                  {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}{modo === 'nuevo' ? 'Crear inventario y cargar' : 'Aplicar al inventario abierto'}
                </Button>
                <span className="text-xs text-muted-foreground">Se guarda todo o nada.</span>
              </div>
            </div>
          </div>
        )}

        {activeInventoryId && <ErpHistorial inventoryId={activeInventoryId} abierto={!!abierto} />}

        <details className="rounded-lg border border-border p-3 text-sm">
          <summary className="cursor-pointer font-medium text-foreground">Importadores anteriores</summary>
          <p className="text-muted-foreground mt-2">Carga ERP los reemplaza. Siguen disponibles mientras se valida la carga nueva.</p>
          <div className="flex flex-wrap gap-4 mt-2">
            <Link to="/superadmin/importar" className="text-primary underline">Importar Maestra (MP/PP)</Link>
            <Link to="/pt/maestra" className="text-primary underline">Maestra PT</Link>
          </div>
        </details>
      </div>
    </AppLayout>
  );
};

export default CargaErp;
