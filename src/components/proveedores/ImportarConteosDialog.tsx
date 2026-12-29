import React, { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, Download, Loader2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import NuevaReferenciaCampos from '@/components/shared/NuevaReferenciaCampos';
import { formatQty } from '@/lib/format';
import { descargarHojas } from '@/lib/aMontar';
import { createImportErrorReport, type ImportErrorReport } from '@/lib/importErrors';
import type { Familia } from '@/lib/referenciaNueva';
import {
  avisosPorProveedor, claveProveedor, evaluarConteos, hayBloqueos, normTexto, parseConteosProveedor, payloadConteos, resumenDecisiones, sesionesDeCarga,
  type ConteoFila, type ConteoHechos,
} from '@/lib/provParser';
import { PROV_STATUS_CLASS, PROV_STATUS_LABEL } from '@/lib/provValidacion';
import { fetchProveedores, provRpc } from '@/hooks/useProveedores';
import ProvErrorPanel from './ProvErrorPanel';

interface Props { open: boolean; onOpenChange: (o: boolean) => void; inventoryId: string }

const fechaCorta = (iso: string) => iso.split('-').reverse().join('/');

/** Resolver una referencia que no está en la maestra: emparejar con una existente o crearla. */
const ResolverReferencia: React.FC<{
  inventoryId: string; referencia: string; filas: number;
  onEmparejar: (existente: string) => void; onCreada: () => void;
}> = ({ inventoryId, referencia, filas, onEmparejar, onCreada }) => {
  const [manual, setManual] = useState('');
  const [creando, setCreando] = useState(false);
  const [familia, setFamilia] = useState<Familia | ''>('');
  const [descripcion, setDescripcion] = useState('');
  const [confirmada, setConfirmada] = useState(false);
  const [busy, setBusy] = useState(false);

  const { data: parecidas = [] } = useQuery({
    queryKey: ['referencias-parecidas', 'mppp', inventoryId, referencia],
    enabled: !creando,
    queryFn: () => provRpc<{ referencia: string; descripcion: string | null; familia: string }[]>('referencias_parecidas', {
      _inventory_id: inventoryId, _texto: referencia, _tipo: 'mppp',
    }),
  });

  const crear = async () => {
    setBusy(true);
    try {
      await provRpc('prov_crear_referencia', {
        _inventory_id: inventoryId, _referencia: referencia, _familia: familia, _descripcion: descripcion, _confirmar_nueva: true,
      });
      toast.success(`Referencia ${referencia} creada`);
      onCreada();
    } catch (e) {
      toast.error((e as Error).message || 'No se pudo crear la referencia');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-lg border border-border p-3 space-y-2">
      <p className="text-sm"><span className="font-mono font-medium">{referencia}</span> <span className="text-muted-foreground">· {filas} {filas === 1 ? 'fila' : 'filas'}</span></p>
      {creando ? (
        <div className="space-y-2">
          <NuevaReferenciaCampos
            inventoryId={inventoryId} tipo="mppp" referencia={referencia} familia={familia} onFamilia={setFamilia}
            descripcion={descripcion} onDescripcion={setDescripcion} confirmada={confirmada} onConfirmada={setConfirmada}
            onUsarExistente={onEmparejar} onCancelar={() => setCreando(false)}
          />
          <Button type="button" size="sm" onClick={crear} disabled={busy || !familia || !descripcion.trim() || !confirmada}>
            {busy && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />}Crear referencia
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {parecidas.map((p) => (
            <Button key={p.referencia} type="button" size="sm" variant="outline" title={p.descripcion ?? undefined} onClick={() => onEmparejar(p.referencia)}>
              {p.referencia} <span className="ml-1 text-muted-foreground">· {p.familia}</span>
            </Button>
          ))}
          <Input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Otra referencia existente" className="h-8 w-52" />
          <Button type="button" size="sm" variant="secondary" disabled={!manual.trim()} onClick={() => onEmparejar(normTexto(manual))}>Emparejar</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setCreando(true)}>Crear como nueva</Button>
        </div>
      )}
    </div>
  );
};

const ImportarConteosDialog: React.FC<Props> = ({ open, onOpenChange, inventoryId }) => {
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [archivos, setArchivos] = useState<string[]>([]);
  const [filas, setFilas] = useState<ConteoFila[]>([]);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [refMap, setRefMap] = useState<Record<string, string>>({});
  const [provMap, setProvMap] = useState<Record<string, string>>({});
  const [factores, setFactores] = useState<Record<string, number | undefined>>({});
  const [historica, setHistorica] = useState(false);
  const [confirmaCambios, setConfirmaCambios] = useState(false);
  const [confirmacion, setConfirmacion] = useState('');
  const [error, setError] = useState<{ report: ImportErrorReport; etapa: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [soloProblemas, setSoloProblemas] = useState(false);
  const [version, setVersion] = useState(0);

  const limpiar = () => {
    setArchivos([]); setFilas([]); setAvisos([]); setRefMap({}); setProvMap({}); setFactores({}); setError(null); setConfirmacion(''); setConfirmaCambios(false);
  };

  const { data: proveedores = [] } = useQuery({ queryKey: ['prov', 'catalogo'], queryFn: fetchProveedores, enabled: open });

  const consulta = useMemo(() => filas.map((f) => ({
    fila: f.fila, hoja: f.hoja, codigo: f.codigo, proveedor: f.proveedor,
    proveedor_id: provMap[claveProveedor(f)] ?? '', referencia: refMap[f.referencia] ?? f.referencia,
  })), [filas, refMap, provMap]);

  const { data: hechos, isFetching, error: errorPreview } = useQuery({
    queryKey: ['prov', 'preview-conteos', inventoryId, consulta, version],
    enabled: open && filas.length > 0,
    queryFn: () => provRpc<ConteoHechos[]>('prov_previsualizar_conteos', { _inventory_id: inventoryId, _filas: consulta }),
    staleTime: 0,
  });

  const evaluadas = useMemo(
    () => (hechos && hechos.length === filas.length ? evaluarConteos(filas, hechos, { factores, historica }) : []),
    [filas, hechos, factores, historica],
  );

  const onFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const lista = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (lista.length === 0) return;
    limpiar();
    setBusy(true);
    let actual = '';
    try {
      const todas: ConteoFila[] = [];
      const av: string[] = [];
      for (const file of lista) {
        actual = file.name;
        const p = parseConteosProveedor(await file.arrayBuffer(), file.name);
        todas.push(...p.filas);
        av.push(...p.avisos);
      }
      if (todas.length === 0) throw new Error('Los archivos no tienen filas de conteo.');
      setFilas(todas); setAvisos(av); setArchivos(lista.map((f) => f.name));
    } catch (err) {
      setError({ etapa: 'Lectura del archivo Excel', report: createImportErrorReport(err, { stage: 'archivo', fileName: actual }) });
    } finally {
      setBusy(false);
    }
  };

  const provPendientes = useMemo(() => {
    const m = new Map<string, { nombre: string; filas: number }>();
    evaluadas.forEach((e) => {
      if (e.hechos.proveedor_id) return;
      const k = claveProveedor(e.fila);
      const x = m.get(k) ?? { nombre: e.fila.proveedor || e.fila.codigo || '(vacío)', filas: 0 };
      x.filas++;
      m.set(k, x);
    });
    return [...m.entries()];
  }, [evaluadas]);

  const refPendientes = useMemo(() => {
    const m = new Map<string, number>();
    evaluadas.forEach((e) => { if (!e.hechos.referencia_maestra && e.fila.referencia) m.set(e.fila.referencia, (m.get(e.fila.referencia) ?? 0) + 1); });
    return [...m.entries()];
  }, [evaluadas]);

  const conFactor = evaluadas.filter((e) => e.umDistinta);
  const otros = evaluadas.filter((e) => e.bloqueos.some((b) => b.tipo === 'cantidad' || b.tipo === 'duplicado'));
  const bloqueada = evaluadas.length === 0 || hayBloqueos(evaluadas);
  const nAdvertencias = evaluadas.filter((e) => e.advertencias.length > 0).length;
  const resumen = resumenDecisiones(evaluadas);
  const visibles = (soloProblemas ? evaluadas.filter((e) => e.bloqueos.length || e.advertencias.length) : evaluadas).slice(0, 300);
  const exigeConfirmar = historica;
  const cambian = evaluadas.filter((e) => e.cambiaConteo);
  const sinCambios = evaluadas.filter((e) => e.sinCambios).length;
  const porProveedor = useMemo(() => avisosPorProveedor(evaluadas), [evaluadas]);
  const puedeAplicar = !bloqueada && !busy && !isFetching && (!exigeConfirmar || confirmacion.trim().toUpperCase() === 'APLICAR')
    && (cambian.length === 0 || confirmaCambios);

  const aplicar = async () => {
    setBusy(true);
    try {
      const alias = Object.entries(provMap).map(([k, proveedor_id]) => ({ proveedor_id, alias: k.split('|')[1] })).filter((a) => a.alias);
      const r = await provRpc<{ filas: number; auditadas: number; conflictos: number; pendientes: number }>('prov_importar_conteos', {
        _inventory_id: inventoryId, _filas: payloadConteos(evaluadas), _sesiones: sesionesDeCarga(evaluadas), _historica: historica, _alias: alias,
        _confirmar_cambios: cambian.length > 0 && confirmaCambios,
      });
      toast.success(`Conteos cargados: ${r.filas} filas · ${r.auditadas} auditadas · ${r.conflictos} en conflicto · ${r.pendientes} pendientes`);
      queryClient.invalidateQueries({ queryKey: ['prov'] });
      limpiar();
      onOpenChange(false);
    } catch (err) {
      setError({ etapa: 'Guardado de conteos', report: createImportErrorReport(err, { stage: 'guardado', fileName: archivos.join(', '), title: 'No se guardó ningún conteo' }) });
    } finally {
      setBusy(false);
    }
  };

  const descargarRevision = () => descargarHojas([{
    nombre: 'Revisión', anchos: [24, 8, 28, 22, 8, 10, 10, 10, 12, 16, 60, 60],
    filas: [
      ['ARCHIVO', 'FILA', 'PROVEEDOR', 'REFERENCIA', 'U.M.', 'CONTEO 1', 'CONTEO 2', 'CONTEO 3', 'ERP', 'RESULTADO', 'BLOQUEOS', 'ADVERTENCIAS'],
      ...evaluadas.map((e) => [
        e.fila.archivo, e.fila.fila, e.hechos.proveedor_nombre ?? e.fila.proveedor, e.hechos.referencia_maestra ?? e.fila.referencia, e.fila.um,
        e.fila.c1, e.fila.c2, e.fila.c3, e.erpTotal, PROV_STATUS_LABEL[e.decision.status],
        e.bloqueos.map((b) => b.texto).join(' | '), e.advertencias.join(' | '),
      ]),
    ],
  }], `Revision_conteos_proveedores_${new Date().toISOString().slice(0, 10)}.xlsx`);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) limpiar(); onOpenChange(o); }}>
      <DialogContent className="max-w-6xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Importar conteos de proveedores</DialogTitle>
          <DialogDescription>
            Acepta la plantilla "REGISTRO DE INVENTARIO A PROVEEDORES" (hojas Conteo Proveedor y Control TERCOL) o el archivo plano consolidado.
            Puedes elegir varios archivos a la vez. Nada se guarda hasta que pulses Aplicar, y se guarda todo o nada. Solo se carga en el inventario abierto;
            si vuelves a cargar el mismo archivo, se actualiza y no se duplica.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-3">
          <input ref={fileRef} type="file" accept=".xlsx,.xls" multiple className="hidden" onChange={onFiles} />
          <Button type="button" variant="outline" onClick={() => fileRef.current?.click()} disabled={busy}>
            {busy && filas.length === 0 ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Upload className="h-4 w-4 mr-2" />}
            {archivos.length ? 'Cambiar archivos' : 'Seleccionar archivos'}
          </Button>
          {archivos.length > 0 && <span className="text-sm text-muted-foreground">{archivos.length === 1 ? archivos[0] : `${archivos.length} archivos`} · {filas.length} filas</span>}
          <div className="flex items-center gap-2 ml-auto">
            <Checkbox id="carga-historica" checked={historica} onCheckedChange={(v) => setHistorica(v === true)} />
            <Label htmlFor="carga-historica" className="font-normal">Carga histórica: cerrar con el último conteo de la plantilla</Label>
          </div>
        </div>

        {error && <ProvErrorPanel report={error.report} etapa={error.etapa} />}
        {errorPreview && <ProvErrorPanel etapa="Revisión contra la maestra" report={createImportErrorReport(errorPreview, { stage: 'referencias' })} />}
        {avisos.length > 0 && (
          <div className="text-xs text-muted-foreground">
            <p className="font-medium">Avisos informativos (no impiden importar):</p>
            <ul className="list-disc pl-5">{avisos.map((a, i) => <li key={i}>{a}</li>)}</ul>
          </div>
        )}

        {filas.length > 0 && isFetching && evaluadas.length === 0 && (
          <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />Revisando contra la maestra…</p>
        )}

        {evaluadas.length > 0 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {bloqueada
                ? <Badge variant="outline" className="border-destructive/50 text-destructive"><AlertTriangle className="h-3.5 w-3.5 mr-1" />{evaluadas.filter((e) => e.bloqueos.length).length} filas con errores que bloquean</Badge>
                : <Badge variant="outline" className="border-green-500/50 text-green-700 dark:text-green-400"><CheckCircle2 className="h-3.5 w-3.5 mr-1" />Sin errores que bloqueen</Badge>}
              <Badge variant="outline">{nAdvertencias} con advertencias</Badge>
              <span className="text-muted-foreground">
                Resultado al aplicar: {resumen.auditado} auditadas · {resumen.conflicto} en conflicto · {resumen.pendiente} pendientes{resumen.na ? ` · ${resumen.na} N/A` : ''}
              </span>
              <Button type="button" size="sm" variant="outline" className="ml-auto" onClick={descargarRevision}><Download className="h-3.5 w-3.5 mr-1" />Descargar revisión</Button>
            </div>

            {porProveedor.sinSaldos.length > 0 && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
                <p className="font-medium">{porProveedor.sinSaldos.length === 1 ? 'Un proveedor no tiene' : `${porProveedor.sinSaldos.length} proveedores no tienen`} saldos NAGO cargados en este inventario.</p>
                <p className="text-xs text-muted-foreground mt-1">El orden esperado es maestra → saldos NAGO → conteos. Puedes continuar, pero sin saldos no se compara contra el ERP: {porProveedor.sinSaldos.join(', ')}.</p>
              </div>
            )}

            {porProveedor.cortes.length > 0 && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
                <p className="font-medium">La fecha de corte de los saldos NAGO y la del conteo difieren en más de 7 días.</p>
                <ul className="list-disc pl-5 text-xs text-muted-foreground mt-1">
                  {porProveedor.cortes.map((c) => (
                    <li key={`${c.proveedor}|${c.fechaSesion}`}>{c.proveedor}: saldos del {fechaCorta(c.fechaSaldos)}, conteo del {fechaCorta(c.fechaSesion)} ({c.dias} días)</li>
                  ))}
                </ul>
              </div>
            )}

            {provPendientes.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Proveedores que no reconozco ({provPendientes.length}). Elige a cuál corresponde; el nombre queda guardado como alias.</p>
                {provPendientes.map(([k, p]) => (
                  <div key={k} className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2 text-sm">
                    <span className="font-medium">{p.nombre}</span><span className="text-muted-foreground">· {p.filas} filas</span>
                    <Select onValueChange={(v) => setProvMap((m) => ({ ...m, [k]: v }))}>
                      <SelectTrigger className="h-8 w-72 ml-auto"><SelectValue placeholder="Emparejar con…" /></SelectTrigger>
                      <SelectContent>
                        {proveedores.map((pr) => <SelectItem key={pr.id} value={pr.id}>{pr.nombre} · {pr.codigo_erp}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
                {proveedores.length === 0 && <p className="text-xs text-muted-foreground">Aún no hay proveedores en el catálogo: créalos en Administración → Proveedores o importa primero los saldos NAGO.</p>}
              </div>
            )}

            {refPendientes.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Referencias que no están en la maestra ({refPendientes.length})</p>
                {refPendientes.slice(0, 30).map(([ref, n]) => (
                  <ResolverReferencia
                    key={ref} inventoryId={inventoryId} referencia={ref} filas={n}
                    onEmparejar={(existente) => setRefMap((m) => ({ ...m, [ref]: existente }))}
                    onCreada={() => setVersion((v) => v + 1)}
                  />
                ))}
                {refPendientes.length > 30 && <p className="text-xs text-muted-foreground">Se muestran 30; al resolverlas aparecen las siguientes.</p>}
              </div>
            )}

            {conFactor.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Unidad de medida distinta a la registrada ({conFactor.length}). Indica cuántas unidades del ERP equivalen a una unidad contada.</p>
                {conFactor.slice(0, 50).map((e) => (
                  <div key={e.fila.key} className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2 text-sm">
                    <span className="font-mono">{e.hechos.referencia_maestra ?? e.fila.referencia}</span>
                    <span className="text-muted-foreground">archivo: {e.fila.um} · registrada: {normTexto(e.hechos.um_registrada)}</span>
                    <Label htmlFor={`factor-${e.fila.key}`} className="ml-auto font-normal">Factor</Label>
                    <Input
                      id={`factor-${e.fila.key}`} type="number" min="0" step="any" className="h-8 w-28"
                      value={factores[e.fila.key] ?? ''}
                      onChange={(ev) => setFactores((m) => ({ ...m, [e.fila.key]: ev.target.value === '' ? undefined : Number(ev.target.value) }))}
                    />
                  </div>
                ))}
              </div>
            )}

            {otros.length > 0 && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
                <p className="font-medium text-destructive">Hay que corregir el archivo y volver a cargarlo:</p>
                <ul className="list-disc pl-5 text-xs mt-1 max-h-32 overflow-auto">
                  {otros.slice(0, 100).map((e) => (
                    <li key={e.fila.key}>{e.fila.archivo} · fila {e.fila.fila} · {e.fila.referencia}: {e.bloqueos.filter((b) => b.tipo === 'cantidad' || b.tipo === 'duplicado').map((b) => b.texto).join('; ')}</li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <div className="flex items-center gap-2 mb-1">
                <Checkbox id="solo-problemas" checked={soloProblemas} onCheckedChange={(v) => setSoloProblemas(v === true)} />
                <Label htmlFor="solo-problemas" className="font-normal text-sm">Ver solo filas con errores o advertencias</Label>
              </div>
              <div className="max-h-80 overflow-auto rounded-lg border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Fila</TableHead><TableHead>Proveedor</TableHead><TableHead>Referencia</TableHead><TableHead>U.M.</TableHead>
                      <TableHead className="text-right">ERP</TableHead><TableHead className="text-right">C1</TableHead><TableHead className="text-right">C2</TableHead>
                      <TableHead className="text-right">C3</TableHead><TableHead className="text-right">Validado</TableHead><TableHead>Resultado</TableHead><TableHead>Avisos</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibles.map((e) => (
                      <TableRow key={e.fila.key} className={e.bloqueos.length ? 'bg-destructive/5' : undefined}>
                        <TableCell className="text-xs text-muted-foreground">{e.fila.fila}</TableCell>
                        <TableCell className="text-xs">{e.hechos.proveedor_nombre ?? e.fila.proveedor}</TableCell>
                        <TableCell className="font-mono text-xs break-all">{e.hechos.referencia_maestra ?? e.fila.referencia}</TableCell>
                        <TableCell className="text-xs">{e.fila.um}</TableCell>
                        <TableCell className="text-right">{formatQty(e.erpTotal)}</TableCell>
                        <TableCell className="text-right">{e.fila.c1 ?? '—'}</TableCell>
                        <TableCell className="text-right">{e.fila.c2 ?? '—'}</TableCell>
                        <TableCell className="text-right">{e.fila.c3 ?? '—'}</TableCell>
                        <TableCell className="text-right font-medium">{e.decision.cantidad === null ? '—' : formatQty(e.decision.cantidad)}</TableCell>
                        <TableCell><Badge variant="outline" className={PROV_STATUS_CLASS[e.decision.status]}>{PROV_STATUS_LABEL[e.decision.status]}</Badge></TableCell>
                        <TableCell className="text-xs max-w-xs">
                          {e.bloqueos.map((b, i) => <p key={`b${i}`} className="text-destructive">{b.texto}</p>)}
                          {e.advertencias.map((a, i) => <p key={`a${i}`} className="text-amber-700 dark:text-amber-400">{a}</p>)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {evaluadas.length > visibles.length && !soloProblemas && <p className="text-xs text-muted-foreground mt-1">Se muestran 300 de {evaluadas.length} filas; la revisión completa está en el Excel.</p>}
            </div>

            {cambian.length > 0 && !bloqueada && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 space-y-2 text-sm">
                <p className="font-medium">Cambia conteo en {cambian.length} {cambian.length === 1 ? 'referencia ya validada' : 'referencias ya validadas'}</p>
                <ul className="list-disc pl-5 text-xs max-h-32 overflow-auto">
                  {cambian.slice(0, 100).map((e) => (
                    <li key={e.fila.key}>
                      {e.hechos.proveedor_nombre} · <span className="font-mono">{e.hechos.referencia_maestra}</span>:
                      {' '}antes C1 {e.hechos.c1_actual ?? '—'} · C2 {e.hechos.c2_actual ?? '—'} · C3 {e.hechos.c3_actual ?? '—'} (validado {e.hechos.validado_actual ?? '—'});
                      {' '}el archivo trae C1 {e.fila.c1 ?? '—'} · C2 {e.fila.c2 ?? '—'} · C3 {e.fila.c3 ?? '—'}
                    </li>
                  ))}
                </ul>
                <div className="flex items-center gap-2">
                  <Checkbox id="confirma-cambios" checked={confirmaCambios} onCheckedChange={(v) => setConfirmaCambios(v === true)} />
                  <Label htmlFor="confirma-cambios" className="font-normal">Confirmo que quiero reemplazar esos conteos y volver a validar</Label>
                </div>
              </div>
            )}
            {sinCambios > 0 && (
              <p className="text-xs text-muted-foreground">{sinCambios} {sinCambios === 1 ? 'fila ya estaba validada' : 'filas ya estaban validadas'} con los mismos conteos: no se {sinCambios === 1 ? 'toca' : 'tocan'}.</p>
            )}

            {exigeConfirmar && !bloqueada && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 space-y-2 text-sm">
                <p>La carga histórica deja <strong>auditadas</strong> todas las filas que traen conteos, con el último conteo de la plantilla (C3; si no hay, C2; si no hay, C1). Escribe <strong>APLICAR</strong> para confirmar.</p>
                <Input value={confirmacion} onChange={(e) => setConfirmacion(e.target.value)} placeholder="APLICAR" className="w-40" aria-label="Confirmación de carga histórica" />
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button type="button" onClick={aplicar} disabled={!puedeAplicar}>
            {busy && filas.length > 0 && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Aplicar {evaluadas.length || ''} {evaluadas.length === 1 ? 'fila' : 'filas'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ImportarConteosDialog;
