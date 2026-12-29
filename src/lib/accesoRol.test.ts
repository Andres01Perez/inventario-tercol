// @ts-ignore bun:test is provided by the Bun test runner
import { describe, expect, it } from 'bun:test';
import { RUTAS, RUTA_PROVEEDORES, ROLES_LIDER_PROVEEDOR, entradaDeRol, rolPuedeRuta, rolVeErpProveedores, verComoExigeUsuario } from './accesoRol';
import { ROLES_VER_COMO, etiquetaRol } from './verComo';

describe('Líder Proveedores', () => {
  it('entra directo al conteo de proveedores y no usa el menú', () => {
    expect(entradaDeRol('lider_proveedores')).toBe('/gestion-operativa/proveedores');
    expect(entradaDeRol('supervisor')).toBeNull();
    expect(entradaDeRol('superadmin')).toBeNull();
  });

  it('solo entra a Gestión Operativa y al conteo de proveedores', () => {
    const permitidas = Object.keys(RUTAS).filter((r) => rolPuedeRuta('lider_proveedores', r)).sort();
    expect(permitidas).toEqual(['/gestion-operativa', RUTA_PROVEEDORES].sort());
  });

  it.each([
    '/gestion-operativa/conteo/:round', '/gestion-operativa/pt/conteo/:round', '/superadmin/auditoria/almacen',
    '/superadmin/auditoria/proveedores', '/admin/ubicaciones', '/superadmin/inventario-mp', '/superadmin/carga-erp',
    '/superadmin/usuarios', '/superadmin/proveedores', '/superadmin/inventario-proveedores', '/pt/ubicaciones',
  ])('no entra a %s', (ruta) => {
    expect(rolPuedeRuta('lider_proveedores', ruta)).toBe(false);
  });

  it('los demás roles conservan sus rutas', () => {
    expect(rolPuedeRuta('supervisor', '/gestion-operativa/conteo/:round')).toBe(true);
    expect(rolPuedeRuta('supervisor', RUTA_PROVEEDORES)).toBe(true);
    expect(rolPuedeRuta('admin_pp', '/admin/ubicaciones')).toBe(true);
    expect(rolPuedeRuta('visualizador', '/superadmin/auditoria/proveedores')).toBe(true);
    expect(rolPuedeRuta('visualizador', RUTA_PROVEEDORES)).toBe(false);
    expect(rolPuedeRuta(null, RUTA_PROVEEDORES)).toBe(false);
  });

  it('tiene nombre visible y está en Ver como con usuario obligatorio', () => {
    expect(etiquetaRol('lider_proveedores')).toBe('Líder Proveedores');
    expect(ROLES_VER_COMO).toContain('lider_proveedores');
    expect(verComoExigeUsuario('lider_proveedores')).toBe(true);
    expect(verComoExigeUsuario('supervisor')).toBe(true);
    expect(verComoExigeUsuario('admin_mp')).toBe(false);
  });

  it('se puede asignar a proveedores junto al líder de conteo', () => {
    expect(ROLES_LIDER_PROVEEDOR).toEqual(expect.arrayContaining(['supervisor', 'lider_proveedores']));
    expect(ROLES_LIDER_PROVEEDOR).not.toContain('visualizador');
  });

  it('cuenta a ciegas: no ve el ERP de sus proveedores, igual que el líder de conteo', () => {
    expect(rolVeErpProveedores('lider_proveedores')).toBe(false);
    expect(rolVeErpProveedores('supervisor')).toBe(false);
    expect(rolVeErpProveedores('superadmin')).toBe(true);
    expect(rolVeErpProveedores('admin_mp')).toBe(true);
    expect(rolVeErpProveedores('admin_pp')).toBe(true);
    expect(rolVeErpProveedores('visualizador')).toBe(true);
  });
});
