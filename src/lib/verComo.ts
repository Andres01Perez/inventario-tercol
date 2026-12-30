/** Reglas puras del modo "Ver como" (solo lectura) y de los nombres visibles de rol. */

export type RolVerComo = 'admin_mp' | 'admin_pp' | 'supervisor' | 'lider_proveedores' | 'visualizador';

export const ROLES_VER_COMO: RolVerComo[] = ['admin_mp', 'admin_pp', 'supervisor', 'lider_proveedores', 'visualizador'];

export const MOTIVO_VER_COMO = 'Modo Ver como';
export const MENSAJE_VER_COMO = 'Modo Ver como: solo lectura';

/** Nombre visible de cada rol. Los roles internos no cambian. */
export const etiquetaRol = (role: string | null | undefined): string => {
  switch (role) {
    case 'superadmin': return 'Superadmin';
    case 'admin_mp': return 'Admin Almacén';
    case 'admin_pp': return 'Admin Planta';
    case 'supervisor': return 'Líder de conteo';
    case 'lider_proveedores': return 'Líder Proveedores';
    case 'visualizador': return 'Visualizador';
    default: return 'Usuario';
  }
};

/** Bodega de auditoría que maneja un admin (null para los demás roles). */
export const bodegaDeRol = (role: string | null | undefined): 'almacen' | 'planta' | null =>
  role === 'admin_mp' ? 'almacen' : role === 'admin_pp' ? 'planta' : null;

export const nombreBodega = (b: 'almacen' | 'planta' | null): string =>
  b === 'almacen' ? 'Almacén' : b === 'planta' ? 'Planta' : 'Almacén / Planta';

/**
 * Nombre para el saludo: el primer nombre si parece una persona; el nombre completo
 * si es una cuenta de grupo o de zona ("Piso 4 PT", "Yuliana Q - Sebastian R (Bodega 1)").
 */
export const nombreSaludo = (fullName: string | null | undefined): string => {
  const n = (fullName ?? '').trim().replace(/\s+/g, ' ');
  if (!n) return 'Usuario';
  // Cuenta de zona o de varias personas: tiene números, varios nombres con guion o empieza por la zona.
  const noPersona = /\d/.test(n) || / - /.test(n) || /^(piso|bodega|planta|almac[eé]n|zona|turno)\b/i.test(n);
  return noPersona ? n : n.split(' ')[0];
};

/** Funciones del servidor que solo consultan: son las únicas que pasan en modo "Ver como". */
export const RPC_LECTURA = new Set<string>([
  'a_montar_control', 'a_montar_mp_pp', 'a_montar_pendientes', 'a_montar_pt',
  'ajustes_cierre_vigentes', 'buscar_ubicacion_existente', 'erp_carga_previsualizar',
  'get_active_inventory', 'get_bodega_admin', 'get_filter_options', 'get_user_role',
  'has_role', 'is_any_admin', 'is_superadmin', 'is_viewer',
  'previsualizar_ajustes_cierre', 'prov_auditoria', 'prov_captura', 'prov_control_maestra',
  'prov_historial', 'prov_previsualizar_conteos', 'prov_previsualizar_saldos',
  'prov_puede_capturar', 'prov_puede_ver', 'prov_ve_erp', 'puntos_de_bodega',
  'referencias_parecidas', 'reporte_ubicaciones_duplicadas', 'resolver_referencia',
  'ubicaciones_movibles', 'usuario_con_rol', 'valorizacion_bodega', 'valorizacion_resumen', 'simulacion_activa',
  'referencias_sin_ubicacion', 'ubicaciones_compartidas',
  'a_montar_proveedores', 'a_montar_fuente_proveedores', 'valorizacion_matriz', 'valorizacion_proveedores',
]);

export type Peticion = 'lectura' | 'escritura' | 'ajena';

/**
 * Clasifica una petición al backend. `ruta` es el pathname (/rest/v1/..., /storage/v1/..., /auth/v1/...).
 * Todo lo que no sea claramente una consulta cuenta como escritura.
 */
export const clasificarPeticion = (metodo: string, ruta: string): Peticion => {
  const m = (metodo || 'GET').toUpperCase();
  if (ruta.startsWith('/auth/v1')) return 'ajena'; // sesión: renovar token, cerrar sesión
  if (ruta.startsWith('/rest/v1')) {
    if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return 'lectura';
    const rpc = ruta.match(/^\/rest\/v1\/rpc\/([A-Za-z0-9_]+)/);
    if (rpc && m === 'POST' && RPC_LECTURA.has(rpc[1])) return 'lectura';
    return 'escritura';
  }
  if (ruta.startsWith('/storage/v1')) {
    if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return 'lectura';
    if (m === 'POST' && /^\/storage\/v1\/object\/(sign|list)\//.test(ruta)) return 'lectura';
    return 'escritura';
  }
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return 'lectura';
  return 'escritura';
};
