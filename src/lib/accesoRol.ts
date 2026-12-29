/** Qué rol entra a qué ruta y cuál es su pantalla de entrada. Única fuente para App.tsx, ProtectedRoute y Dashboard. */

export type RolApp = 'superadmin' | 'admin_mp' | 'admin_pp' | 'supervisor' | 'visualizador' | 'lider_proveedores';

const CONTEO: RolApp[] = ['superadmin', 'admin_mp', 'admin_pp', 'supervisor'];
const SUPER: RolApp[] = ['superadmin'];
const CONSULTA: RolApp[] = ['superadmin', 'visualizador'];
const ADMINS: RolApp[] = ['superadmin', 'admin_mp', 'admin_pp'];

export const RUTA_PROVEEDORES = '/gestion-operativa/proveedores';

/** Roles permitidos por ruta. El Líder Proveedores solo entra a Gestión Operativa y al conteo de proveedores. */
export const RUTAS: Record<string, RolApp[]> = {
  '/gestion-operativa': [...CONTEO, 'lider_proveedores'],
  '/gestion-operativa/conteo/:round': CONTEO,
  '/gestion-operativa/pt/conteo/:round': CONTEO,
  [RUTA_PROVEEDORES]: [...CONTEO, 'lider_proveedores'],
  '/superadmin/inventario-mp': SUPER,
  '/superadmin/inventario-pp': SUPER,
  '/superadmin/usuarios': SUPER,
  '/superadmin/importar': SUPER,
  '/superadmin/carga-erp': SUPER,
  '/superadmin/criticos': SUPER,
  '/superadmin/auditoria/dashboard': CONSULTA,
  '/superadmin/auditoria/almacen': CONSULTA,
  '/superadmin/auditoria/planta': CONSULTA,
  '/superadmin/auditoria/pt': CONSULTA,
  '/superadmin/auditoria/duplicadas': SUPER,
  '/superadmin/exportar-conteos': SUPER,
  '/superadmin/impresion-masiva': ADMINS,
  '/admin/ubicaciones': ADMINS,
  '/admin/gestion-ubicacion': ADMINS,
  '/admin/gestion-responsables': ADMINS,
  '/pt/maestra': SUPER,
  '/pt/ubicaciones': SUPER,
  '/pt/responsables': SUPER,
  '/superadmin/proveedores': SUPER,
  '/superadmin/inventario-proveedores': SUPER,
  '/superadmin/auditoria/proveedores': CONSULTA,
};

export const rolesDeRuta = (ruta: string): RolApp[] => {
  const roles = RUTAS[ruta];
  if (!roles) throw new Error(`Ruta sin permisos definidos: ${ruta}`);
  return roles;
};

export const rolPuedeRuta = (role: string | null | undefined, ruta: string): boolean =>
  !!role && (RUTAS[ruta] ?? []).includes(role as RolApp);

/** Pantalla a la que llega un rol que no usa el menú (null = usa el menú). */
export const entradaDeRol = (role: string | null | undefined): string | null =>
  role === 'lider_proveedores' ? RUTA_PROVEEDORES : null;

/** Roles que pueden quedar en "Líderes asignados" de un proveedor. */
export const ROLES_LIDER_PROVEEDOR: RolApp[] = ['supervisor', 'lider_proveedores', 'admin_mp', 'admin_pp'];

/** En "Ver como", estos roles exigen elegir el usuario. */
export const verComoExigeUsuario = (role: string | null | undefined): boolean =>
  role === 'supervisor' || role === 'lider_proveedores';

/** Ve las cantidades ERP/NAGO en el conteo de proveedores. Conteo ciego: ni el líder de conteo ni el Líder Proveedores. */
export const rolVeErpProveedores = (role: string | null | undefined): boolean =>
  !!role && role !== 'supervisor' && role !== 'lider_proveedores';
