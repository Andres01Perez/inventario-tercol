// @ts-ignore bun:test is provided by the Bun test runner
import { describe, it, expect } from 'bun:test';
import { clasificarPeticion, etiquetaRol, nombreSaludo, bodegaDeRol, nombreBodega, RPC_LECTURA } from './verComo';
import { referenciaEnBodega, referenciaPropiaDeBodega, bodegaDeUbicacion, ubicacionEnBodega, filtroMaestraPropia, filtroUbicacionesBodega } from './bodegaAuditoria';
import { formatoCosto, formatoCantidad } from './formatoNumero';

describe('Ver como: candado de solo lectura', () => {
  it('deja pasar las lecturas de tablas', () => {
    expect(clasificarPeticion('GET', '/rest/v1/locations')).toBe('lectura');
    expect(clasificarPeticion('HEAD', '/rest/v1/inventory_master')).toBe('lectura');
  });
  it('cancela toda escritura directa a tablas', () => {
    for (const m of ['POST', 'PATCH', 'PUT', 'DELETE']) {
      expect(clasificarPeticion(m, '/rest/v1/inventory_counts')).toBe('escritura');
    }
  });
  it('cancela las funciones que guardan, validan, importan, mueven o ajustan', () => {
    for (const fn of ['validate_and_close_round', 'pt_validate_and_close_round', 'ubicaciones_importar', 'crear_referencia_y_ubicacion',
      'mover_punto_referencia', 'registrar_exportacion_a_montar', 'aplicar_ajustes_cierre', 'prov_guardar_conteo', 'erp_carga_aplicar',
      'update_master_costs', 'ver_como_registrar', 'una_funcion_nueva']) {
      expect(clasificarPeticion('POST', `/rest/v1/rpc/${fn}`)).toBe('escritura');
      expect(RPC_LECTURA.has(fn)).toBe(false);
    }
  });
  it('deja pasar solo las funciones de consulta de la lista', () => {
    expect(clasificarPeticion('POST', '/rest/v1/rpc/get_user_role')).toBe('lectura');
    expect(clasificarPeticion('POST', '/rest/v1/rpc/valorizacion_bodega')).toBe('lectura');
    expect(clasificarPeticion('POST', '/rest/v1/rpc/prov_captura')).toBe('lectura');
  });
  it('cancela subir o borrar archivos y deja descargar', () => {
    expect(clasificarPeticion('POST', '/storage/v1/object/erp/archivo.xlsx')).toBe('escritura');
    expect(clasificarPeticion('DELETE', '/storage/v1/object/erp/archivo.xlsx')).toBe('escritura');
    expect(clasificarPeticion('GET', '/storage/v1/object/erp/archivo.xlsx')).toBe('lectura');
    expect(clasificarPeticion('POST', '/storage/v1/object/sign/erp/archivo.xlsx')).toBe('lectura');
  });
  it('no toca la sesión', () => {
    expect(clasificarPeticion('POST', '/auth/v1/token')).toBe('ajena');
    expect(clasificarPeticion('POST', '/auth/v1/logout')).toBe('ajena');
  });
});

describe('nombres visibles de rol', () => {
  it('los admins se llaman por su bodega', () => {
    expect(etiquetaRol('admin_mp')).toBe('Admin Almacén');
    expect(etiquetaRol('admin_pp')).toBe('Admin Planta');
    expect(bodegaDeRol('admin_mp')).toBe('almacen');
    expect(bodegaDeRol('admin_pp')).toBe('planta');
    expect(bodegaDeRol('superadmin')).toBe(null);
    expect(nombreBodega('almacen')).toBe('Almacén');
    expect(nombreBodega('planta')).toBe('Planta');
  });
  it('el saludo usa el primer nombre de una persona y el nombre completo de una cuenta de zona', () => {
    expect(nombreSaludo('Alejandra Londoño')).toBe('Alejandra');
    expect(nombreSaludo('Piso 4 PT')).toBe('Piso 4 PT');
    expect(nombreSaludo('Yuliana Q - Sebastian R (Bodega 1)')).toBe('Yuliana Q - Sebastian R (Bodega 1)');
    expect(nombreSaludo('ALMACEN 2 digitador')).toBe('ALMACEN 2 digitador');
    expect(nombreSaludo('Andres Cuartas Lider Planta')).toBe('Andres');
    expect(nombreSaludo('Edwin Jimenez (Aux Almacen)')).toBe('Edwin');
    expect(nombreSaludo(null)).toBe('Usuario');
  });
});

describe('bodega de auditoría', () => {
  const admins = { mpIds: ['mp1'], ppIds: ['pp1'] };
  it('MP y PP con Control van en Almacén y en Planta; PP sin Control solo en Planta', () => {
    expect(referenciaEnBodega('MP', '🔒', 'almacen')).toBe(true);
    expect(referenciaEnBodega('MP', '🔒', 'planta')).toBe(true);
    expect(referenciaEnBodega('PP', '🔒', 'almacen')).toBe(true);
    expect(referenciaEnBodega('PP', '🔒', 'planta')).toBe(true);
    expect(referenciaEnBodega('PP', null, 'planta')).toBe(true);
    expect(referenciaEnBodega('PP', null, 'almacen')).toBe(false);
  });
  it('una MP sin ubicar cuenta para Almacén, no para Planta', () => {
    expect(referenciaPropiaDeBodega('MP', '🔒', 'almacen')).toBe(true);
    expect(referenciaPropiaDeBodega('MP', '🔒', 'planta')).toBe(false);
    expect(referenciaPropiaDeBodega('PP', null, 'planta')).toBe(true);
    expect(filtroMaestraPropia('planta')).toBe('and(material_type.eq.PP,control.is.null),and(material_type.eq.PP,cant_pld.gt.0),and(material_type.eq.PP,cant_plr.gt.0)');
  });
  it('la bodega de una ubicación sale de su admin; sin admin, de su referencia', () => {
    expect(bodegaDeUbicacion('mp1', admins)).toBe('almacen');
    expect(bodegaDeUbicacion('pp1', admins)).toBe('planta');
    expect(bodegaDeUbicacion(null, admins)).toBe(null);
    expect(ubicacionEnBodega({ assigned_admin_id: 'pp1' }, { material_type: 'MP', control: '🔒' }, 'planta', admins)).toBe(true);
    expect(ubicacionEnBodega({ assigned_admin_id: 'pp1' }, { material_type: 'MP', control: '🔒' }, 'almacen', admins)).toBe(false);
    expect(ubicacionEnBodega({ assigned_admin_id: 'mp1' }, { material_type: 'PP', control: '🔒' }, 'planta', admins)).toBe(false);
    expect(ubicacionEnBodega({ assigned_admin_id: null }, { material_type: 'PP', control: null }, 'planta', admins)).toBe(true);
    expect(filtroUbicacionesBodega('planta')).toContain('bodega.eq.planta');
  });
});

describe('formato colombiano de números', () => {
  it('costos sin decimales y con punto de miles', () => {
    expect(formatoCosto(4627587.89)).toBe('4.627.588');
    expect(formatoCosto('1500')).toBe('1.500');
  });
  it('cantidades con hasta 2 decimales', () => {
    expect(formatoCantidad(1234.5)).toBe('1.234,5');
    expect(formatoCantidad(10)).toBe('10');
    expect(formatoCantidad(0.126)).toBe('0,13');
  });
  it('vacío se muestra como raya', () => {
    expect(formatoCosto(null)).toBe('—');
    expect(formatoCantidad('')).toBe('—');
  });
});
