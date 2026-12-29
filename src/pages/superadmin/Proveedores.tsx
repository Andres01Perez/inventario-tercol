import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2, Pencil, Plus, X } from 'lucide-react';
import AppLayout from '@/components/layout/AppLayout';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { supabase } from '@/integrations/supabase/client';
import { fetchAsignaciones, fetchExcluidos, fetchLideres, fetchProveedores, mensajeError, type Proveedor } from '@/hooks/useProveedores';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const ROL_LABEL: Record<string, string> = { supervisor: 'Supervisor', lider_proveedores: 'Líder Proveedores', admin_mp: 'Admin Almacén', admin_pp: 'Admin Planta' };

interface Form { id: string | null; codigo_erp: string; nombre: string; tipo: 'externo' | 'interno'; activo: boolean; alias: string; lideres: string[] }
const VACIO: Form = { id: null, codigo_erp: '', nombre: '', tipo: 'externo', activo: true, alias: '', lideres: [] };

const Proveedores: React.FC = () => {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [nuevoExcluido, setNuevoExcluido] = useState('');
  const [texto, setTexto] = useState('');

  const { data: proveedores = [], isLoading } = useQuery({ queryKey: ['prov', 'catalogo'], queryFn: fetchProveedores });
  const { data: asignaciones = [] } = useQuery({ queryKey: ['prov', 'asignaciones'], queryFn: fetchAsignaciones });
  const { data: lideres = [] } = useQuery({ queryKey: ['prov', 'lideres'], queryFn: fetchLideres });
  const { data: excluidos = [] } = useQuery({ queryKey: ['prov', 'excluidos'], queryFn: fetchExcluidos });

  const nombreLider = new Map(lideres.map((l) => [l.id, l.nombre]));
  const lideresDe = (id: string) => asignaciones.filter((a) => a.proveedor_id === id).map((a) => a.supervisor_id);
  const refrescar = () => queryClient.invalidateQueries({ queryKey: ['prov'] });

  const editar = (p: Proveedor) => setForm({ id: p.id, codigo_erp: p.codigo_erp, nombre: p.nombre, tipo: p.tipo, activo: p.activo, alias: p.alias.join(', '), lideres: lideresDe(p.id) });

  const guardar = async () => {
    if (!form) return;
    setBusy(true);
    try {
      const datos = {
        codigo_erp: form.codigo_erp.trim(), nombre: form.nombre.trim(), tipo: form.tipo, activo: form.activo,
        alias: [...new Set(form.alias.split(',').map((a) => a.trim()).filter(Boolean))],
      };
      let id = form.id;
      if (id) {
        const { error } = await db.from('proveedores').update(datos).eq('id', id);
        if (error) throw error;
      } else {
        const { data, error } = await db.from('proveedores').insert(datos).select('id').single();
        if (error) throw error;
        id = data.id as string;
      }
      const antes = form.id ? lideresDe(form.id) : [];
      const quitar = antes.filter((l) => !form.lideres.includes(l));
      const agregar = form.lideres.filter((l) => !antes.includes(l));
      if (quitar.length) {
        const { error } = await db.from('prov_asignaciones').delete().eq('proveedor_id', id).in('supervisor_id', quitar);
        if (error) throw error;
      }
      if (agregar.length) {
        const { error } = await db.from('prov_asignaciones').insert(agregar.map((supervisor_id) => ({ proveedor_id: id, supervisor_id })));
        if (error) throw error;
      }
      toast.success('Proveedor guardado');
      setForm(null);
      refrescar();
    } catch (e) {
      const m = mensajeError(e);
      toast.error(m.includes('proveedores_codigo_erp_key') ? 'Ya existe un proveedor con ese código ERP' : m);
    } finally {
      setBusy(false);
    }
  };

  const agregarExcluido = async () => {
    const nombre = nuevoExcluido.trim().toUpperCase();
    if (!nombre) return;
    const { error } = await db.from('prov_excluidos').insert({ nombre });
    if (error) { toast.error(error.code === '23505' ? 'Ya está en la lista' : mensajeError(error)); return; }
    setNuevoExcluido('');
    refrescar();
  };

  const quitarExcluido = async (nombre: string) => {
    const { error } = await db.from('prov_excluidos').delete().eq('nombre', nombre);
    if (error) { toast.error(mensajeError(error)); return; }
    refrescar();
  };

  const q = texto.trim().toUpperCase();
  const visibles = proveedores.filter((p) => !q || p.nombre.toUpperCase().includes(q) || p.codigo_erp.toUpperCase().includes(q));
  const formOk = !!form && form.codigo_erp.trim() !== '' && form.nombre.trim() !== '';

  return (
    <AppLayout title="Proveedores" subtitle="Catálogo, alias y líderes TERCOL asignados" showBackButton backPath="/dashboard">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-2">
          <Input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar proveedor o código" className="w-64" aria-label="Buscar proveedor" />
          <span className="text-sm text-muted-foreground">{visibles.length} {visibles.length === 1 ? 'proveedor' : 'proveedores'}</span>
          <Button type="button" className="ml-auto" onClick={() => setForm(VACIO)}><Plus className="h-4 w-4 mr-2" />Nuevo proveedor</Button>
        </div>

        <div className="glass-card overflow-x-auto">
          <Table>
            <TableHeader><TableRow>
              <TableHead>Código ERP</TableHead><TableHead>Nombre</TableHead><TableHead>Tipo</TableHead><TableHead>Alias</TableHead>
              <TableHead>Líderes asignados</TableHead><TableHead>Estado</TableHead><TableHead />
            </TableRow></TableHeader>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-8">Cargando…</TableCell></TableRow>}
              {!isLoading && visibles.length === 0 && (
                <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                  {proveedores.length === 0 ? 'Aún no hay proveedores. Se crean solos al importar los saldos NAGO, o puedes agregarlos aquí.' : 'No se encontraron resultados.'}
                </TableCell></TableRow>
              )}
              {visibles.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-mono text-xs">{p.codigo_erp}</TableCell>
                  <TableCell className="font-medium">{p.nombre}</TableCell>
                  <TableCell>{p.tipo === 'interno' ? 'Interno' : 'Externo'}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{p.alias.join(', ') || '—'}</TableCell>
                  <TableCell className="text-xs">{lideresDe(p.id).map((l) => nombreLider.get(l) ?? '—').join(', ') || <span className="text-muted-foreground">Sin asignar</span>}</TableCell>
                  <TableCell><Badge variant="outline">{p.activo ? 'Activo' : 'Inactivo'}</Badge></TableCell>
                  <TableCell className="text-right"><Button variant="ghost" size="icon" onClick={() => editar(p)} aria-label={`Editar ${p.nombre}`}><Pencil className="h-4 w-4" /></Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        <div className="glass-card p-4 space-y-3">
          <div>
            <p className="font-medium text-foreground">No son proveedores</p>
            <p className="text-sm text-muted-foreground">Los códigos o nombres de esta lista se excluyen al importar los saldos NAGO.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {excluidos.map((e) => (
              <Badge key={e} variant="secondary" className="gap-1">
                {e}
                <button type="button" onClick={() => quitarExcluido(e)} aria-label={`Quitar ${e}`}><X className="h-3 w-3" /></button>
              </Badge>
            ))}
            {excluidos.length === 0 && <span className="text-sm text-muted-foreground">La lista está vacía.</span>}
          </div>
          <div className="flex items-center gap-2">
            <Input value={nuevoExcluido} onChange={(e) => setNuevoExcluido(e.target.value)} placeholder="Código o nombre" className="w-56" aria-label="Agregar a no son proveedores"
              onKeyDown={(e) => { if (e.key === 'Enter') agregarExcluido(); }} />
            <Button type="button" variant="outline" onClick={agregarExcluido} disabled={!nuevoExcluido.trim()}>Agregar</Button>
          </div>
        </div>
      </div>

      <Dialog open={!!form} onOpenChange={(o) => { if (!o) setForm(null); }}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{form?.id ? 'Editar proveedor' : 'Nuevo proveedor'}</DialogTitle>
            <DialogDescription>El código ERP es el idproveedor de NAGO. Los alias sirven para reconocer el nombre que viene en los archivos de conteo.</DialogDescription>
          </DialogHeader>
          {form && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1"><Label htmlFor="prov-codigo">Código ERP *</Label>
                  <Input id="prov-codigo" value={form.codigo_erp} onChange={(e) => setForm({ ...form, codigo_erp: e.target.value })} /></div>
                <div className="space-y-1"><Label htmlFor="prov-tipo">Tipo</Label>
                  <Select value={form.tipo} onValueChange={(v) => setForm({ ...form, tipo: v as Form['tipo'] })}>
                    <SelectTrigger id="prov-tipo"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="externo">Externo</SelectItem><SelectItem value="interno">Interno (Calidad ZA, Innovación…)</SelectItem></SelectContent>
                  </Select></div>
              </div>
              <div className="space-y-1"><Label htmlFor="prov-nombre">Nombre *</Label>
                <Input id="prov-nombre" value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} /></div>
              <div className="space-y-1"><Label htmlFor="prov-alias">Alias <span className="font-normal text-muted-foreground">(separados por coma)</span></Label>
                <Input id="prov-alias" value={form.alias} onChange={(e) => setForm({ ...form, alias: e.target.value })} /></div>
              <div className="flex items-center gap-2">
                <Switch id="prov-activo" checked={form.activo} onCheckedChange={(v) => setForm({ ...form, activo: v })} />
                <Label htmlFor="prov-activo" className="font-normal">Activo</Label>
              </div>
              <div className="space-y-1">
                <Label>Líderes TERCOL asignados</Label>
                <div className="max-h-48 overflow-auto rounded-lg border border-border p-2 space-y-1">
                  {lideres.map((l) => (
                    <div key={l.id} className="flex items-center gap-2">
                      <Checkbox id={`lider-${l.id}`} checked={form.lideres.includes(l.id)}
                        onCheckedChange={(v) => setForm({ ...form, lideres: v === true ? [...form.lideres, l.id] : form.lideres.filter((x) => x !== l.id) })} />
                      <Label htmlFor={`lider-${l.id}`} className="font-normal">{l.nombre} <span className="text-muted-foreground">· {ROL_LABEL[l.rol] ?? l.rol}</span></Label>
                    </div>
                  ))}
                  {lideres.length === 0 && <p className="text-sm text-muted-foreground">No hay líderes ni administradores de bodega registrados.</p>}
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setForm(null)}>Cancelar</Button>
            <Button type="button" onClick={guardar} disabled={busy || !formOk}>{busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}Guardar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
};

export default Proveedores;
