import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download, FileText, History, Lock, MoreHorizontal, RefreshCw, RotateCcw, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/contexts/AuthContext';
import { useInventory } from '@/contexts/InventoryContext';
import { descuadreColorClass, formatMoney, formatQty, formatSignedMoney, formatSignedQty } from '@/lib/format';
import { descargarHojas } from '@/lib/aMontar';
import { PROV_STATUS_CLASS, PROV_STATUS_LABEL } from '@/lib/provValidacion';
import { abrirSoporte, fetchProvAuditoria, mensajeError, provRpc, type ProvAuditoriaRow } from '@/hooks/useProveedores';
import ProvAccionesDialogs, { type ProvAccion } from './ProvAccionesDialogs';

const POR_PAGINA = 100;
const TODOS = 'todos';
const n = (v: number | null) => (v === null ? '—' : formatQty(v));

const AuditoriaProvTable: React.FC = () => {
  const { role } = useAuth();
  const { inventoryId, inventory, isReadOnly } = useInventory();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [accion, setAccion] = useState<{ tipo: ProvAccion; fila: ProvAuditoriaRow } | null>(null);
  const puedeActuar = role === 'superadmin' && !isReadOnly;

  const filtro = (k: string) => params.get(k) ?? TODOS;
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

  // N/A no aplica al proveedor: no se muestra, igual que en las otras auditorías.
  const base = useMemo(() => filas.filter((f) => f.status !== 'n/a'), [filas]);
  const proveedores = useMemo(() => [...new Map(base.map((f) => [f.proveedor_id, f.proveedor])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'es')), [base]);

  const filtradas = useMemo(() => {
    const q = texto.trim().toUpperCase();
    const prov = filtro('proveedor'), estado = filtro('estado'), familia = filtro('familia'), desc = filtro('desc');
    return base.filter((f) => {
      if (prov !== TODOS && f.proveedor_id !== prov) return false;
      if (estado !== TODOS && f.status !== estado) return false;
      if (familia !== TODOS && f.material_type !== familia) return false;
      if (desc === 'sobrante' && !((f.dif_und ?? 0) > 0)) return false;
      if (desc === 'faltante' && !((f.dif_und ?? 0) < 0)) return false;
      if (desc === 'cuadra' && !(f.dif_und !== null && f.dif_und === 0)) return false;
      if (desc === 'con' && !(f.dif_und !== null && f.dif_und !== 0)) return false;
      if (desc === 'sin_validar' && f.dif_und !== null) return false;
      if (q && !f.referencia.toUpperCase().includes(q) && !(f.descripcion ?? '').toUpperCase().includes(q)) return false;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, params]);

  const totalPaginas = Math.max(1, Math.ceil(filtradas.length / POR_PAGINA));
  const pag = Math.min(pagina, totalPaginas);
  const visibles = filtradas.slice((pag - 1) * POR_PAGINA, pag * POR_PAGINA);

  const totales = useMemo(() => ({
    auditadas: filtradas.filter((f) => f.status === 'auditado' || f.status === 'cerrado_forzado').length,
    abiertas: filtradas.filter((f) => f.status === 'pendiente' || f.status === 'conflicto').length,
    sobrante: filtradas.reduce((s, f) => s + Math.max(f.dif_valor ?? 0, 0), 0),
    faltante: filtradas.reduce((s, f) => s + Math.min(f.dif_valor ?? 0, 0), 0),
  }), [filtradas]);

  const revalidar = async (f: ProvAuditoriaRow) => {
    try {
      const r = await provRpc<{ status: string }>('prov_revalidar', { _id: f.id });
      toast.success(`${f.referencia}: ${PROV_STATUS_LABEL[r.status] ?? r.status}`);
      queryClient.invalidateQueries({ queryKey: ['prov'] });
    } catch (e) {
      toast.error(mensajeError(e));
    }
  };

  const exportar = () => descargarHojas([{
    nombre: 'Auditoría Proveedores', anchos: [14, 30, 22, 36, 8, 8, 12, 12, 12, 12, 12, 12, 12, 12, 14, 16, 16, 8, 34, 26, 12],
    filas: [
      ['CÓDIGO', 'PROVEEDOR', 'REFERENCIA', 'DESCRIPCIÓN', 'FAMILIA', 'U.M.', 'ERP DISPONIBLE', 'ERP RESERVADA', 'ERP TOTAL', 'CONTEO 1', 'CONTEO 2', 'CONTEO 3',
        'VALIDADO', 'DESC. (UND)', 'COSTO U.', 'DESC. ($)', 'ESTADO', 'RONDA', 'MOTIVO', 'SOPORTE', 'FECHA CORTE'],
      ...filtradas.map((f) => [f.codigo_erp, f.proveedor, f.referencia, f.descripcion ?? '', f.material_type, f.um ?? '', f.erp_disponible, f.erp_reservada, f.erp_total,
        f.c1, f.c2, f.c3, f.validado, f.dif_und, f.costo_u, f.dif_valor === null ? null : Math.round(f.dif_valor), PROV_STATUS_LABEL[f.status] ?? f.status,
        f.audit_round, f.motivo ?? '', f.soporte ?? '', f.fecha_corte_erp ?? '']),
    ],
  }], `Auditoria_Proveedores_${(inventory?.nombre ?? 'inventario').replace(/[^A-Za-z0-9]+/g, '_')}_${new Date().toISOString().slice(0, 10)}.xlsx`);

  if (error) return <p className="text-sm text-destructive">No se pudo cargar la auditoría: {mensajeError(error)}</p>;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="glass-card p-4"><p className="text-xs text-muted-foreground">Auditadas</p><p className="text-2xl font-bold">{totales.auditadas}</p></div>
        <div className="glass-card p-4"><p className="text-xs text-muted-foreground">Pendientes o en conflicto</p><p className="text-2xl font-bold">{totales.abiertas}</p></div>
        <div className="glass-card p-4"><p className="text-xs text-muted-foreground">Sobrante</p><p className={`text-2xl font-bold ${descuadreColorClass(totales.sobrante)}`}>{formatSignedMoney(totales.sobrante)}</p></div>
        <div className="glass-card p-4"><p className="text-xs text-muted-foreground">Faltante</p><p className={`text-2xl font-bold ${descuadreColorClass(totales.faltante)}`}>{formatSignedMoney(totales.faltante)}</p></div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input value={texto} onChange={(e) => poner('q', e.target.value)} placeholder="Buscar referencia o descripción" className="w-64" aria-label="Buscar referencia" />
        <Select value={filtro('proveedor')} onValueChange={(v) => poner('proveedor', v)}>
          <SelectTrigger className="w-56" aria-label="Proveedor"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS}>Todos los proveedores</SelectItem>
            {proveedores.map(([id, nombre]) => <SelectItem key={id} value={id}>{nombre}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filtro('estado')} onValueChange={(v) => poner('estado', v)}>
          <SelectTrigger className="w-44" aria-label="Estado"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS}>Todos los estados</SelectItem>
            {['pendiente', 'conflicto', 'auditado', 'cerrado_forzado'].map((s) => <SelectItem key={s} value={s}>{PROV_STATUS_LABEL[s]}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filtro('familia')} onValueChange={(v) => poner('familia', v)}>
          <SelectTrigger className="w-36" aria-label="Familia"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS}>MP y PP</SelectItem><SelectItem value="MP">MP</SelectItem><SelectItem value="PP">PP</SelectItem>
          </SelectContent>
        </Select>
        <Select value={filtro('desc')} onValueChange={(v) => poner('desc', v)}>
          <SelectTrigger className="w-48" aria-label="Descuadre"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS}>Cualquier descuadre</SelectItem>
            <SelectItem value="con">Con descuadre</SelectItem>
            <SelectItem value="sobrante">Sobrante (+)</SelectItem>
            <SelectItem value="faltante">Faltante (−)</SelectItem>
            <SelectItem value="cuadra">Sin descuadre</SelectItem>
            <SelectItem value="sin_validar">Sin validar</SelectItem>
          </SelectContent>
        </Select>
        <span className="text-sm text-muted-foreground">{filtradas.length} de {base.length}</span>
        <Button type="button" variant="outline" className="ml-auto" onClick={exportar} disabled={filtradas.length === 0}>
          <Download className="h-4 w-4 mr-2" />Exportar
        </Button>
      </div>

      <div className="glass-card overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Proveedor</TableHead><TableHead className="min-w-[180px]">Referencia</TableHead><TableHead>Fam.</TableHead>
              <TableHead className="text-right">ERP</TableHead><TableHead className="text-right">C1</TableHead><TableHead className="text-right">C2</TableHead>
              <TableHead className="text-right">C3</TableHead><TableHead className="text-right">Validado</TableHead>
              <TableHead className="text-right">Desc. (und)</TableHead><TableHead className="text-right">Desc. ($)</TableHead>
              <TableHead>Estado</TableHead><TableHead className="text-center">Ronda</TableHead><TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && <TableRow><TableCell colSpan={13} className="text-center text-muted-foreground py-8">Cargando…</TableCell></TableRow>}
            {!isLoading && visibles.length === 0 && (
              <TableRow><TableCell colSpan={13} className="text-center text-muted-foreground py-8">
                {base.length === 0 ? 'Aún no hay referencias en la zona de proveedores para este inventario.' : 'No se encontraron resultados.'}
              </TableCell></TableRow>
            )}
            {visibles.map((f) => (
              <TableRow key={f.id}>
                <TableCell className="text-sm">{f.proveedor}</TableCell>
                <TableCell>
                  <p className="font-mono text-sm break-all">{f.referencia}</p>
                  <p className="text-xs text-muted-foreground">{f.descripcion}</p>
                  <div className="flex flex-wrap gap-1 mt-0.5">
                    {f.origen_ref === 'creada_en_conteo' && <Badge variant="outline" className="text-[10px]">{f.costo_u ? 'Nueva' : 'Nueva · sin costo'}</Badge>}
                    {f.factor_um !== 1 && <Badge variant="outline" className="text-[10px]">Factor U.M. {f.factor_um}</Badge>}
                  </div>
                </TableCell>
                <TableCell>{f.material_type}</TableCell>
                <TableCell className="text-right">{formatQty(f.erp_total)}</TableCell>
                <TableCell className="text-right">{n(f.c1)}</TableCell>
                <TableCell className="text-right">{n(f.c2)}</TableCell>
                <TableCell className="text-right">{n(f.c3)}</TableCell>
                <TableCell className="text-right font-medium" title={f.motivo ?? undefined}>
                  {n(f.validado)}
                  {f.motivo && <p className="text-[10px] font-normal text-muted-foreground max-w-[160px] ml-auto truncate">{f.motivo}</p>}
                </TableCell>
                <TableCell className={`text-right ${descuadreColorClass(f.dif_und)}`}>{f.dif_und === null ? '—' : formatSignedQty(f.dif_und)}</TableCell>
                <TableCell className={`text-right ${descuadreColorClass(f.dif_valor)}`} title={`Costo unitario: ${formatMoney(f.costo_u)}`}>
                  {f.dif_valor === null ? '—' : formatSignedMoney(f.dif_valor)}
                </TableCell>
                <TableCell><Badge variant="outline" className={PROV_STATUS_CLASS[f.status]}>{PROV_STATUS_LABEL[f.status] ?? f.status}</Badge></TableCell>
                <TableCell className="text-center">{f.audit_round}</TableCell>
                <TableCell className="text-right">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" aria-label={`Acciones de ${f.referencia}`}><MoreHorizontal className="h-4 w-4" /></Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => setAccion({ tipo: 'historial', fila: f })}><History className="h-4 w-4 mr-2" />Ver historial</DropdownMenuItem>
                      {f.soporte_archivo && <DropdownMenuItem onClick={() => abrirSoporte(f.soporte_archivo!).catch((e) => toast.error(mensajeError(e)))}><FileText className="h-4 w-4 mr-2" />Abrir soporte</DropdownMenuItem>}
                      {puedeActuar && (
                        <>
                          <DropdownMenuItem onClick={() => revalidar(f)}><RefreshCw className="h-4 w-4 mr-2" />Re-validar</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setAccion({ tipo: 'reabrir', fila: f })}><RotateCcw className="h-4 w-4 mr-2" />Reabrir</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setAccion({ tipo: 'manual', fila: f })}><ShieldCheck className="h-4 w-4 mr-2" />Validar manualmente</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setAccion({ tipo: 'forzado', fila: f })}><Lock className="h-4 w-4 mr-2" />Cerrar forzado</DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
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

      <ProvAccionesDialogs accion={accion?.tipo ?? null} fila={accion?.fila ?? null} onClose={() => setAccion(null)} />
    </div>
  );
};

export default AuditoriaProvTable;
