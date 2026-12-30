import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Download, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  type AMontarPendiente,
  BODEGA_LABEL,
  ESTADO_LABEL,
  descargarHojas,
  hojaPendientes,
  rutaAuditoria,
} from '@/lib/aMontar';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pendientes: AMontarPendiente[];
  inventario: string;
}

const uniq = (xs: string[]) => Array.from(new Set(xs)).sort();

const AMontarPendientesDialog: React.FC<Props> = ({ open, onOpenChange, pendientes, inventario }) => {
  const [q, setQ] = useState('');
  const [familia, setFamilia] = useState('all');
  const [bodega, setBodega] = useState('all');
  const [estado, setEstado] = useState('all');

  const referencias = useMemo(() => new Set(pendientes.map((p) => p.referencia)).size, [pendientes]);
  const deProveedores = useMemo(() => pendientes.filter((p) => p.bodega === 'proveedores').length, [pendientes]);
  const familias = useMemo(() => uniq(pendientes.map((p) => p.familia)), [pendientes]);
  const bodegas = useMemo(() => uniq(pendientes.map((p) => p.bodega)), [pendientes]);
  const estados = useMemo(() => uniq(pendientes.map((p) => p.estado)), [pendientes]);

  const filtradas = useMemo(() => {
    const t = q.trim().toLowerCase();
    return pendientes.filter(
      (p) =>
        (!t || p.referencia.toLowerCase().includes(t) || (p.proveedor ?? '').toLowerCase().includes(t)) &&
        (familia === 'all' || p.familia === familia) &&
        (bodega === 'all' || p.bodega === bodega) &&
        (estado === 'all' || p.estado === estado),
    );
  }, [pendientes, q, familia, bodega, estado]);

  const exportar = () => {
    const limpio = (inventario || 'inventario').replace(/[^A-Za-z0-9-]+/g, '_');
    descargarHojas([hojaPendientes(filtradas)], `Sin_cerrar_${limpio}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>No se puede exportar: {referencias} referencias sin cerrar</DialogTitle>
          <DialogDescription>
            No se descargó nada. Estas referencias siguen en Pendiente, Conflicto o Crítico; al cerrarlas se podrá exportar.
            {deProveedores > 0 && ` Incluye ${deProveedores} filas de proveedores sin validar.`}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar referencia o proveedor..." className="pl-9" />
          </div>
          {familias.length > 1 && (
            <Select value={familia} onValueChange={setFamilia}>
              <SelectTrigger className="w-[130px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Familia: todas</SelectItem>
                {familias.map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          {bodegas.length > 1 && (
            <Select value={bodega} onValueChange={setBodega}>
              <SelectTrigger className="w-[150px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Bodega: todas</SelectItem>
                {bodegas.map((b) => <SelectItem key={b} value={b}>{BODEGA_LABEL[b] ?? b}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <Select value={estado} onValueChange={setEstado}>
            <SelectTrigger className="w-[150px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Estado: todos</SelectItem>
              {estados.map((s) => <SelectItem key={s} value={s}>{ESTADO_LABEL[s] ?? s}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button variant="outline" size="sm" onClick={exportar} disabled={filtradas.length === 0}>
            <Download className="w-4 h-4 mr-2" />Exportar pendientes
          </Button>
        </div>

        <div className="max-h-[55vh] overflow-auto rounded-lg border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Referencia</TableHead>
                <TableHead>Familia</TableHead>
                <TableHead>Bodega</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead className="text-right">Ronda</TableHead>
                <TableHead className="text-right">Ubicaciones sin conteo en la ronda</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtradas.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center text-muted-foreground py-8">No se encontraron resultados</TableCell>
                </TableRow>
              ) : (
                filtradas.map((p) => (
                  <TableRow key={`${p.referencia}|${p.bodega}|${p.proveedor ?? ''}`}>
                    <TableCell className="font-medium break-all">{p.referencia}</TableCell>
                    <TableCell>{p.familia}</TableCell>
                    <TableCell>{BODEGA_LABEL[p.bodega] ?? p.bodega}{p.proveedor && <span className="block text-xs text-muted-foreground">{p.proveedor}</span>}</TableCell>
                    <TableCell><Badge variant="outline">{ESTADO_LABEL[p.estado] ?? p.estado}</Badge></TableCell>
                    <TableCell className="text-right">{p.ronda ?? '-'}</TableCell>
                    <TableCell className="text-right">{p.ubicaciones_sin_conteo}</TableCell>
                    <TableCell className="text-right">
                      <Button asChild variant="ghost" size="sm">
                        <Link to={rutaAuditoria(p)} onClick={() => onOpenChange(false)}>
                          Ir<ArrowRight className="w-4 h-4 ml-1" />
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
        <p className="text-sm text-muted-foreground">{filtradas.length} de {pendientes.length} filas</p>
      </DialogContent>
    </Dialog>
  );
};

export default AMontarPendientesDialog;
