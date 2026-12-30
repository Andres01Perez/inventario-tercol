import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatQty, formatSignedQty } from '@/lib/format';
import { descargarHojas, type Celda } from '@/lib/aMontar';
import { normTexto } from '@/lib/provParser';
import type { ErpEvaluacion, Familia, Problema, ReferenciaPendiente, Resoluciones } from '@/lib/erpCarga';
import type { Proveedor } from '@/hooks/useProveedores';

interface Props {
  ev: ErpEvaluacion;
  esActualizar: boolean;
  resoluciones: Resoluciones;
  onResoluciones: (r: Resoluciones) => void;
  catalogo: Proveedor[];
  tab: string;
  onTab: (t: string) => void;
}

const MAX = 200;
const hoy = () => new Date().toISOString().slice(0, 10);
const bajar = (nombre: string, encabezado: string[], filas: Celda[][]) =>
  descargarHojas([{ nombre: nombre.slice(0, 30), anchos: encabezado.map(() => 22), filas: [encabezado, ...filas] }], `Carga_ERP_${nombre.replace(/\s+/g, '_')}_${hoy()}.xlsx`);
const Recorte: React.FC<{ total: number }> = ({ total }) => (total > MAX ? <p className="text-xs text-muted-foreground mt-1">Se muestran {MAX} de {total}; la lista completa está en el Excel.</p> : null);
const Vacio: React.FC<{ texto: string }> = ({ texto }) => <p className="text-sm text-muted-foreground py-6 text-center">{texto}</p>;

const ListaProblemas: React.FC<{ titulo: string; lista: Problema[]; vacio: string; destructivo?: boolean }> = ({ titulo, lista, vacio, destructivo }) => (
  <div className="space-y-2">
    <div className="flex items-center justify-between gap-2">
      <p className="text-sm font-medium">{lista.length} {titulo}</p>
      {lista.length > 0 && (
        <Button type="button" size="sm" variant="outline" onClick={() => bajar(titulo, ['HOJA', 'FILA', 'REFERENCIA', 'DETALLE'], lista.map((p) => [p.hoja, p.fila ?? '', p.referencia, p.texto]))}>
          <Download className="h-3.5 w-3.5 mr-1" />Descargar
        </Button>
      )}
    </div>
    {lista.length === 0 ? <Vacio texto={vacio} /> : (
      <div className="max-h-[28rem] overflow-auto rounded-lg border border-border">
        <Table>
          <TableHeader><TableRow><TableHead>Hoja</TableHead><TableHead>Fila</TableHead><TableHead>Referencia</TableHead><TableHead>Detalle</TableHead></TableRow></TableHeader>
          <TableBody>
            {lista.slice(0, MAX).map((p, i) => (
              <TableRow key={i}>
                <TableCell>{p.hoja}</TableCell><TableCell className="text-muted-foreground">{p.fila ?? '—'}</TableCell>
                <TableCell className="font-mono text-xs break-all">{p.referencia || '—'}</TableCell>
                <TableCell className={`text-sm ${destructivo ? 'text-destructive' : ''}`}>{p.texto}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    )}
    <Recorte total={lista.length} />
  </div>
);

/** Emparejar, crear o excluir una referencia de la hoja PROVEEDORES que no está en la maestra. */
const ResolverRef: React.FC<{ p: ReferenciaPendiente; permiteCrear: boolean; onResolver: (r: Resoluciones['referencias'][string]) => void }> = ({ p, permiteCrear, onResolver }) => {
  const [accion, setAccion] = useState<'emparejar' | 'crear' | 'excluir'>('emparejar');
  const [manual, setManual] = useState('');
  const [familia, setFamilia] = useState<Familia | ''>((['MP', 'PP'] as string[]).includes(p.filas[0]?.tipo) ? (p.filas[0].tipo as Familia) : '');
  const [descripcion, setDescripcion] = useState('');
  const [motivo, setMotivo] = useState('');
  const id = `ref-${p.referencia}`;
  return (
    <div className="rounded-lg border border-border p-3 space-y-2">
      <p className="text-sm">
        <span className="font-mono font-medium">{p.referencia}</span>
        <span className="text-muted-foreground"> · {p.filas.map((f) => `${f.proveedor} (${f.tipo || 's/t'}) ${formatQty(f.total)}`).join(' · ')}</span>
      </p>
      <div className="flex flex-wrap gap-1">
        {(['emparejar', 'crear', 'excluir'] as const).filter((a) => a !== 'crear' || permiteCrear).map((a) => (
          <Button key={a} type="button" size="sm" variant={accion === a ? 'secondary' : 'ghost'} onClick={() => setAccion(a)}>
            {a === 'emparejar' ? 'Emparejar con una existente' : a === 'crear' ? 'Crear la referencia' : 'Excluir'}
          </Button>
        ))}
      </div>
      {accion === 'emparejar' && (
        <div className="flex flex-wrap items-center gap-2">
          {p.sugerencias.map((s) => <Button key={s} type="button" size="sm" variant="outline" onClick={() => onResolver({ accion: 'emparejar', destino: s })}>{s}</Button>)}
          <Input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Otra referencia de la maestra" className="h-8 w-56" aria-label={`Referencia existente para ${p.referencia}`} />
          <Button type="button" size="sm" disabled={!manual.trim()} onClick={() => onResolver({ accion: 'emparejar', destino: normTexto(manual) })}>Emparejar</Button>
          <span className="text-xs text-muted-foreground">La equivalencia queda guardada para las próximas cargas.</span>
        </div>
      )}
      {accion === 'crear' && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label htmlFor={`${id}-fam`}>Familia</Label>
            <Select value={familia} onValueChange={(v) => setFamilia(v as Familia)}>
              <SelectTrigger id={`${id}-fam`} className="h-8 w-24"><SelectValue placeholder="—" /></SelectTrigger>
              <SelectContent><SelectItem value="MP">MP</SelectItem><SelectItem value="PP">PP</SelectItem></SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${id}-desc`}>Descripción</Label>
            <Input id={`${id}-desc`} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} className="h-8 w-72" />
          </div>
          <Button type="button" size="sm" disabled={!familia || !descripcion.trim()} onClick={() => onResolver({ accion: 'crear', familia: familia as Familia, descripcion: descripcion.trim() })}>Crear al aplicar</Button>
        </div>
      )}
      {accion === 'excluir' && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label htmlFor={`${id}-motivo`}>Motivo (obligatorio)</Label>
            <Input id={`${id}-motivo`} value={motivo} onChange={(e) => setMotivo(e.target.value)} className="h-8 w-80" />
          </div>
          <Button type="button" size="sm" variant="outline" disabled={!motivo.trim()} onClick={() => onResolver({ accion: 'excluir', motivo: motivo.trim() })}>Excluir</Button>
        </div>
      )}
    </div>
  );
};

const ErpPrevisualizacion: React.FC<Props> = ({ ev, esActualizar, resoluciones, onResoluciones, catalogo, tab, onTab }) => {
  const nuevosSinResolver = ev.proveedores.filter((p) => p.estado === 'nuevo' && !resoluciones.proveedores[p.clave]);
  const ponerProveedor = (clave: string, v: string) => {
    const proveedores = { ...resoluciones.proveedores };
    if (v === 'ninguno') delete proveedores[clave];
    else proveedores[clave] = v === 'crear' ? { accion: 'crear' } : { accion: 'emparejar', proveedor_id: v };
    onResoluciones({ ...resoluciones, proveedores });
  };
  const ponerReferencia = (ref: string, r?: Resoluciones['referencias'][string]) => {
    const referencias = { ...resoluciones.referencias };
    if (r) referencias[ref] = r; else delete referencias[ref];
    onResoluciones({ ...resoluciones, referencias });
  };
  const mantener = (ref: string, si: boolean) => onResoluciones({
    ...resoluciones, mantenerControl: si ? [...resoluciones.mantenerControl, normTexto(ref)] : resoluciones.mantenerControl.filter((x) => x !== normTexto(ref)),
  });
  const fueraPorMotivo = ev.fuera.reduce<Record<string, { filas: number; total: number }>>((m, f) => {
    const k = f.motivo.startsWith('Excluida') ? 'Excluidas a mano' : f.motivo;
    m[k] = { filas: (m[k]?.filas ?? 0) + 1, total: (m[k]?.total ?? 0) + f.total };
    return m;
  }, {});
  const resueltas = Object.entries(resoluciones.referencias);

  return (
    <Tabs value={tab} onValueChange={onTab}>
      <TabsList className="flex flex-wrap h-auto">
        <TabsTrigger value="resumen">Resumen</TabsTrigger>
        <TabsTrigger value="errores">Errores ({ev.errores.length})</TabsTrigger>
        <TabsTrigger value="advertencias">Advertencias ({ev.advertencias.length})</TabsTrigger>
        <TabsTrigger value="cambios">Cambios</TabsTrigger>
        <TabsTrigger value="proveedores">Proveedores{ev.pendientes ? ` (${ev.pendientes} por resolver)` : ''}</TabsTrigger>
        <TabsTrigger value="conciliacion">Conciliación ({ev.conciliacion.length})</TabsTrigger>
      </TabsList>

      <TabsContent value="resumen" className="space-y-4">
        <div className="rounded-lg border border-border overflow-x-auto">
          <Table>
            <TableHeader><TableRow>
              <TableHead>Hoja</TableHead><TableHead>Columna</TableHead><TableHead className="text-right">Archivo</TableHead>
              <TableHead className="text-right">{esActualizar ? 'Inventario abierto' : 'Inventario nuevo'}</TableHead><TableHead className="text-right">Diferencia</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {ev.resumen.flatMap((h) => [
                <TableRow key={`${h.hoja}-refs`} className="bg-muted/30">
                  <TableCell className="font-medium">{h.hoja}</TableCell><TableCell>{h.hoja === 'PROVEEDORES' ? 'Filas' : 'Referencias'}</TableCell>
                  <TableCell className="text-right font-medium">{h.referencias}</TableCell><TableCell className="text-right">{h.actuales}</TableCell>
                  <TableCell className="text-right">{formatSignedQty(h.referencias - h.actuales)}</TableCell>
                </TableRow>,
                ...h.columnas.map((c) => (
                  <TableRow key={`${h.hoja}-${c.nombre}`}>
                    <TableCell /><TableCell>{c.nombre}</TableCell><TableCell className="text-right">{formatQty(c.archivo)}</TableCell>
                    <TableCell className="text-right">{formatQty(c.actual)}</TableCell><TableCell className="text-right">{formatSignedQty(c.archivo - c.actual)}</TableCell>
                  </TableRow>
                )),
              ])}
            </TableBody>
          </Table>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {ev.controlPP && (
            <div className="rounded-lg border border-border p-3 text-sm">
              <p className="font-medium">Control de PP</p>
              <p>Archivo: <strong>{ev.controlPP.controladas}</strong> controladas (Almacén = C.Alm; Planta = C.PLd + C.PLr) y <strong>{ev.controlPP.noControladas}</strong> no controladas (todo en Planta).</p>
              {ev.repartoPP && (
                <p>PP con Control: <strong>{ev.repartoPP.almacen.toLocaleString('es-CO')}</strong> a Almacén y <strong>{ev.repartoPP.planta.toLocaleString('es-CO')}</strong> a Planta ({ev.repartoPP.conSaldoPlanta} con saldo en Planta).</p>
              )}
              <p className="text-muted-foreground">{esActualizar ? 'Inventario abierto' : 'Inventario nuevo'}: {ev.controlPP.actualControladas} controladas y {ev.controlPP.actualNoControladas} no controladas.</p>
            </div>
          )}
          {ev.za.length > 0 && (
            <div className="rounded-lg border border-border p-3 text-sm">
              <p className="font-medium">ZA (no auditado)</p>
              {ev.za.map((z) => <p key={z.hoja}>{z.hoja}: {z.referencias} {z.referencias === 1 ? 'referencia' : 'referencias'} · {formatQty(z.unidades)} unidades</p>)}
              <p className="text-muted-foreground">Se guarda tal cual; hoy ningún circuito lo audita.</p>
            </div>
          )}
        </div>
      </TabsContent>

      <TabsContent value="errores"><ListaProblemas titulo="errores que bloquean" lista={ev.errores} vacio="Sin errores que bloqueen." destructivo /></TabsContent>
      <TabsContent value="advertencias"><ListaProblemas titulo="advertencias" lista={ev.advertencias} vacio="Sin advertencias." /></TabsContent>

      <TabsContent value="cambios" className="space-y-4">
        <div className="flex flex-wrap gap-2 text-sm">
          <Badge variant="outline">{ev.nuevas.length} nuevas</Badge>
          <Badge variant="outline">{ev.desaparecen.length} ya no vienen</Badge>
          <Badge variant="outline">{ev.cambiosErp.length} cambios de ERP</Badge>
          <Badge variant="outline">{ev.cambiosControl.length} cambios de Control</Badge>
          <Badge variant="outline" className={ev.auditadas.length ? 'border-amber-500/50 text-amber-700 dark:text-amber-400' : ''}>{ev.auditadas.length} auditadas con ERP distinto</Badge>
          <Button type="button" size="sm" variant="outline" className="ml-auto" onClick={() => descargarHojas([
            { nombre: 'ERP que cambia', anchos: [14, 26, 28, 22, 16, 16], filas: [['HOJA', 'REFERENCIA', 'PROVEEDOR', 'CAMPO', 'ANTES', 'DESPUÉS'], ...ev.cambiosErp.map((c) => [c.hoja, c.referencia, c.proveedor ?? '', c.campo, c.antes, c.despues])] },
            { nombre: 'Nuevas', anchos: [14, 40], filas: [['HOJA', 'REFERENCIA'], ...ev.nuevas.map((n) => [n.hoja, n.referencia])] },
            { nombre: 'Ya no vienen', anchos: [14, 26, 28], filas: [['HOJA', 'REFERENCIA', 'PROVEEDOR'], ...ev.desaparecen.map((n) => [n.hoja, n.referencia, n.proveedor ?? ''])] },
            { nombre: 'Control', anchos: [26, 16, 16, 14], filas: [['REFERENCIA', 'ANTES', 'DESPUÉS', 'UBICACIONES'], ...ev.cambiosControl.map((c) => [c.referencia, c.antes ? 'Controlada' : 'No controlada', c.despues ? 'Controlada' : 'No controlada', c.ubicaciones])] },
            { nombre: 'Auditadas con ERP distinto', anchos: [14, 26, 28, 18], filas: [['HOJA', 'REFERENCIA', 'PROVEEDOR', 'ESTADO'], ...ev.auditadas.map((x) => [x.hoja, x.referencia, x.proveedor ?? '', x.estado])] },
          ], `Carga_ERP_cambios_${hoy()}.xlsx`)}><Download className="h-3.5 w-3.5 mr-1" />Descargar cambios</Button>
        </div>
        {!esActualizar && <p className="text-sm text-muted-foreground">En un inventario nuevo todo lo del archivo entra como nuevo.</p>}

        {ev.cambiosControl.length > 0 && (
          <div className="space-y-1">
            <p className="text-sm font-medium">Control de PP que cambia</p>
            <div className="max-h-64 overflow-auto rounded-lg border border-border">
              <Table>
                <TableHeader><TableRow><TableHead>Referencia</TableHead><TableHead>Antes</TableHead><TableHead>Archivo</TableHead><TableHead className="text-right">Ubicaciones</TableHead><TableHead>Decisión</TableHead></TableRow></TableHeader>
                <TableBody>
                  {ev.cambiosControl.slice(0, MAX).map((c) => (
                    <TableRow key={c.referencia} className={c.bloquea && !c.mantener ? 'bg-destructive/5' : undefined}>
                      <TableCell className="font-mono text-xs">{c.referencia}</TableCell>
                      <TableCell>{c.antes ? 'Controlada (Almacén y Planta)' : 'No controlada (solo Planta)'}</TableCell>
                      <TableCell>{c.despues ? 'Controlada (Almacén y Planta)' : 'No controlada (solo Planta)'}</TableCell>
                      <TableCell className="text-right">{c.ubicaciones}</TableCell>
                      <TableCell>
                        {c.bloquea ? (
                          <div className="flex items-center gap-2">
                            <Checkbox id={`mantener-${c.referencia}`} checked={c.mantener} onCheckedChange={(v) => mantener(c.referencia, v === true)} />
                            <Label htmlFor={`mantener-${c.referencia}`} className="font-normal">Mantener el Control actual</Label>
                          </div>
                        ) : <span className="text-muted-foreground text-sm">Se aplica el del archivo</span>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <Recorte total={ev.cambiosControl.length} />
          </div>
        )}

        {ev.auditadas.length > 0 && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
            <p className="font-medium">{ev.auditadas.length} {ev.auditadas.length === 1 ? 'referencia ya auditada o con cierre forzado cambia' : 'referencias ya auditadas o con cierre forzado cambian'} de ERP. No se revalidan solas.</p>
            <p className="text-xs text-muted-foreground break-words mt-1">{ev.auditadas.slice(0, 60).map((x) => `${x.referencia}${x.proveedor ? ` (${x.proveedor})` : ''}`).join(', ')}{ev.auditadas.length > 60 ? '…' : ''}</p>
          </div>
        )}

        {ev.cambiosErp.length > 0 && (
          <div className="space-y-1">
            <p className="text-sm font-medium">ERP que cambia</p>
            <div className="max-h-80 overflow-auto rounded-lg border border-border">
              <Table>
                <TableHeader><TableRow><TableHead>Hoja</TableHead><TableHead>Referencia</TableHead><TableHead>Dato</TableHead><TableHead className="text-right">Antes</TableHead><TableHead className="text-right">Después</TableHead><TableHead className="text-right">Diferencia</TableHead></TableRow></TableHeader>
                <TableBody>
                  {ev.cambiosErp.slice(0, MAX).map((c, i) => (
                    <TableRow key={i}>
                      <TableCell>{c.hoja}</TableCell><TableCell className="font-mono text-xs">{c.referencia}{c.proveedor ? ` · ${c.proveedor}` : ''}</TableCell><TableCell>{c.campo}</TableCell>
                      <TableCell className="text-right">{formatQty(c.antes)}</TableCell><TableCell className="text-right">{formatQty(c.despues)}</TableCell><TableCell className="text-right">{formatSignedQty(c.despues - c.antes)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <Recorte total={ev.cambiosErp.length} />
          </div>
        )}
        {ev.desaparecen.length > 0 && (
          <p className="text-sm text-muted-foreground break-words">
            <span className="font-medium text-foreground">Ya no vienen en el ERP ({ev.desaparecen.length}): quedan con ERP 0 y la marca "no viene en ERP". </span>
            {ev.desaparecen.slice(0, 60).map((d) => d.referencia).join(', ')}{ev.desaparecen.length > 60 ? '…' : ''}
          </p>
        )}
      </TabsContent>

      <TabsContent value="proveedores" className="space-y-4">
        {ev.proveedores.length === 0 ? <Vacio texto="El archivo no trae la hoja PROVEEDORES." /> : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium">Proveedores del archivo ({ev.proveedores.length})</p>
              {nuevosSinResolver.length > 0 && (
                <Button type="button" size="sm" variant="outline" className="ml-auto" onClick={() => onResoluciones({
                  ...resoluciones, proveedores: { ...resoluciones.proveedores, ...Object.fromEntries(nuevosSinResolver.map((p) => [p.clave, { accion: 'crear' as const }])) },
                })}>Crear los {nuevosSinResolver.length} que faltan</Button>
              )}
            </div>
            <div className="max-h-80 overflow-auto rounded-lg border border-border">
              <Table>
                <TableHeader><TableRow><TableHead>Proveedor en el archivo</TableHead><TableHead className="text-right">Filas</TableHead><TableHead>Estado</TableHead><TableHead>Catálogo</TableHead></TableRow></TableHeader>
                <TableBody>
                  {ev.proveedores.map((p) => {
                    const r = resoluciones.proveedores[p.clave];
                    return (
                      <TableRow key={p.clave} className={!p.resuelto ? 'bg-amber-500/5' : undefined}>
                        <TableCell>{p.nombre}</TableCell><TableCell className="text-right">{p.filas}</TableCell>
                        <TableCell>
                          {p.estado === 'excluido' ? <Badge variant="outline">No es proveedor: fuera de auditoría</Badge>
                            : p.estado === 'emparejado' ? <Badge variant="outline" className="border-green-500/50 text-green-700 dark:text-green-400">En el catálogo</Badge>
                            : <Badge variant="outline" className="border-amber-500/50 text-amber-700 dark:text-amber-400">{r ? (r.accion === 'crear' ? 'Se crea al aplicar' : 'Emparejado a mano') : 'No está en el catálogo'}</Badge>}
                        </TableCell>
                        <TableCell>
                          {p.estado === 'nuevo' ? (
                            <Select value={r ? (r.accion === 'crear' ? 'crear' : r.proveedor_id) : 'ninguno'} onValueChange={(v) => ponerProveedor(p.clave, v)}>
                              <SelectTrigger className="h-8 w-72" aria-label={`Resolver proveedor ${p.nombre}`}><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="ninguno">Sin resolver</SelectItem>
                                <SelectItem value="crear">Crear como proveedor nuevo</SelectItem>
                                {catalogo.map((c) => <SelectItem key={c.id} value={c.id}>Es {c.nombre}</SelectItem>)}
                              </SelectContent>
                            </Select>
                          ) : <span className="text-sm text-muted-foreground">{p.proveedorNombre ?? '—'}</span>}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium">Referencias que no están en la maestra ({ev.referenciasPendientes.length} por resolver)</p>
              {ev.referenciasPendientes.length === 0 && resueltas.length === 0 && <p className="text-sm text-muted-foreground">Todas las referencias de la hoja están en la maestra.</p>}
              {ev.referenciasPendientes.slice(0, 40).map((p) => (
                <ResolverRef key={p.referencia} p={p} permiteCrear onResolver={(r) => ponerReferencia(p.referencia, r)} />
              ))}
              {resueltas.map(([ref, r]) => (
                <div key={ref} className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2 text-sm">
                  <CheckCircle2 className="h-4 w-4 text-green-600" />
                  <span className="font-mono">{ref}</span>
                  <span className="text-muted-foreground">
                    {r.accion === 'emparejar' ? `se empareja con ${r.destino}` : r.accion === 'crear' ? `se crea como ${r.familia}: ${r.descripcion}` : `se excluye: ${r.motivo}`}
                  </span>
                  <Button type="button" size="sm" variant="ghost" className="ml-auto" onClick={() => ponerReferencia(ref)}><X className="h-3.5 w-3.5 mr-1" />Cambiar</Button>
                </div>
              ))}
            </div>
          </>
        )}
      </TabsContent>

      <TabsContent value="conciliacion" className="space-y-4">
        {ev.proveedores.length === 0 ? <Vacio texto="El archivo no trae la hoja PROVEEDORES." /> : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {ev.conciliacion.length === 0
                ? <Badge variant="outline" className="border-green-500/50 text-green-700 dark:text-green-400"><CheckCircle2 className="h-3.5 w-3.5 mr-1" />La maestra cuadra con el detalle por proveedor</Badge>
                : <Badge variant="outline" className="border-amber-500/50 text-amber-700 dark:text-amber-400"><AlertTriangle className="h-3.5 w-3.5 mr-1" />{ev.conciliacion.length} {ev.conciliacion.length === 1 ? 'referencia con diferencia' : 'referencias con diferencia'}</Badge>}
              <span className="text-sm text-muted-foreground">La Zona Proveedores toma el saldo de la hoja PROVEEDORES; la maestra conserva sus columnas. La diferencia queda guardada con la carga.</span>
              {ev.conciliacion.length > 0 && (
                <Button type="button" size="sm" variant="outline" className="ml-auto" onClick={() => bajar('conciliacion', ['REFERENCIA', 'FAMILIA', 'MAESTRA', 'HOJA PROVEEDORES', 'DIFERENCIA', 'DETALLE POR PROVEEDOR'],
                  ev.conciliacion.map((c) => [c.referencia, c.familia, c.maestra, c.detalle, c.diferencia, c.porProveedor.map((p) => `${p.proveedor}: ${p.total}${p.fuera ? ' (fuera de auditoría)' : ''}`).join(' | ')]))}>
                  <Download className="h-3.5 w-3.5 mr-1" />Descargar
                </Button>
              )}
            </div>
            {ev.conciliacion.length > 0 && (
              <div className="max-h-96 overflow-auto rounded-lg border border-border">
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>Referencia</TableHead><TableHead>Familia</TableHead><TableHead className="text-right">Maestra</TableHead>
                    <TableHead className="text-right">Hoja PROVEEDORES</TableHead><TableHead className="text-right">Diferencia</TableHead><TableHead>Detalle por proveedor</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {ev.conciliacion.slice(0, MAX).map((c) => (
                      <TableRow key={c.referencia}>
                        <TableCell className="font-mono text-xs">{c.referencia}</TableCell><TableCell>{c.familia}</TableCell>
                        <TableCell className="text-right">{formatQty(c.maestra)}</TableCell><TableCell className="text-right">{formatQty(c.detalle)}</TableCell>
                        <TableCell className="text-right font-medium">{formatSignedQty(c.diferencia)}</TableCell>
                        <TableCell className="text-xs">{c.porProveedor.length === 0 ? 'Sin filas en la hoja' : c.porProveedor.map((p) => `${p.proveedor}: ${formatQty(p.total)}${p.fuera ? ' (fuera de auditoría)' : ''}`).join(' · ')}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            <div className="rounded-lg border border-border p-3 text-sm space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">Saldos fuera de auditoría ({ev.fuera.length} filas)</p>
                {ev.fuera.length > 0 && (
                  <Button type="button" size="sm" variant="outline" onClick={() => bajar('fuera de auditoria', ['PROVEEDOR', 'REFERENCIA', 'TIPO', 'DISPONIBLE', 'RESERVADA', 'TOTAL', 'MOTIVO'],
                    ev.fuera.map((f) => [f.proveedor, f.referencia, f.tipo, f.disponible, f.reservada, f.total, f.motivo]))}><Download className="h-3.5 w-3.5 mr-1" />Descargar</Button>
                )}
              </div>
              {ev.fuera.length === 0 ? <p className="text-muted-foreground">Ninguno.</p> : (
                <ul className="list-disc pl-5">
                  {Object.entries(fueraPorMotivo).map(([m, x]) => <li key={m}>{m === 'Proveedor excluido' ? 'No son proveedores (lista de excluidos)' : m}: {x.filas} filas · {formatQty(x.total)} unidades</li>)}
                </ul>
              )}
              <p className="text-muted-foreground">El ERP sí suma estos saldos en la maestra. No entran a la Zona Proveedores, pero quedan guardados con la carga.</p>
            </div>
            {ev.za.length > 0 && (
              <p className="text-sm text-muted-foreground">ZA (no auditado): {ev.za.map((z) => `${z.hoja} ${z.referencias} referencias, ${formatQty(z.unidades)} unidades`).join(' · ')}.</p>
            )}
          </>
        )}
      </TabsContent>
    </Tabs>
  );
};

export default ErpPrevisualizacion;
