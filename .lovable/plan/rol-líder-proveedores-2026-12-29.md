# Rol "Líder Proveedores"

## Qué va a poder hacer

- Rol interno `lider_proveedores`, nombre visible "Líder Proveedores", ícono de camión.
- Al entrar va directo a Gestión Operativa > Proveedores. No ve menú, Almacén/Planta, PT, auditorías, ubicaciones, saldos, Carga ERP ni administración; cualquier otra dirección lo devuelve a Proveedores.
- Ve solo los proveedores que tenga en "Líderes asignados". Sin ninguno: "Aún no tienes proveedores asignados. Pídeselo al superadmin."
- Registra conteos (C1/C2/C3), crea la sesión de conteo, sube soportes y agrega referencias al proveedor, con las mismas reglas de validación y solo en inventario abierto.
- No puede validar manualmente, reabrir, cerrar forzado, importar saldos o conteos, editar catálogo, alias o exclusiones, ni ver costos o valorización.
- La cuenta de analista.documental@tercol.com.co hoy no existe: la crea esa persona desde "Crear Cuenta" y el superadmin le pone el rol en Usuarios. El código no crea cuentas ni contraseñas.

## Una decisión que tomé y puedes cambiar

Pediste que vea el ERP/NAGO de sus proveedores "igual que un Supervisor asignado", pero hoy el Supervisor asignado **no** ve el ERP (solo lo ven superadmin, visualizador y los admins asignados).
El plan deja que el Líder Proveedores **sí vea** las cantidades ERP/NAGO de sus proveedores (unidades, nunca costos) y que el Supervisor siga sin verlas. Si prefieres que tampoco las vea, es quitar una línea.

## Lo que encontré al revisar los permisos actuales

Para que el rol no tenga acceso a nada más hay que cerrar tres puertas que hoy están abiertas para "cualquier usuario con rol":

1. Lectura: ubicaciones, conteos, maestra (incluye costos), PT, validaciones y puntos de conteo se dejan leer a todo usuario con rol.
2. Escritura: `inventory_counts` acepta filas de cualquier usuario que se ponga a sí mismo como responsable, sin mirar el rol.
3. La vista `locations_bodega_view` y diez funciones (por ejemplo `registrar_conteo_en_existente`, `validate_and_close_round`, `mover_punto_referencia`, `referencias_parecidas`) no comprueban rol.

## Pasos

### 1. Base de datos (dos cambios, en este orden)

- Cambio A: agregar `lider_proveedores` a la lista de roles (debe ir solo; no se puede usar en el mismo cambio que lo crea).
- Cambio B:
  - `prov_puede_capturar`: acepta también `lider_proveedores` asignado. Con eso quedan cubiertos guardar conteo, guardar sesión, agregar referencia y subir/ver soportes en `prov-soportes`.
  - `prov_ve_erp`: acepta `lider_proveedores` asignado (la decisión de arriba).
  - Lectura de proveedores, sesiones, conteos y validados ya va por asignación; no cambia.
  - Nueva función `es_lider_proveedores(usuario)` y una regla restrictiva "este rol no entra" en todas las tablas de `public` salvo: `inventories`, `profiles` y `user_roles` (solo su propia fila), `task_statuses`, `proveedores` y las `prov_*`. Cubre lectura y escritura.
  - `locations_bodega_view` pasa a respetar los permisos de quien consulta.
  - Las funciones sin comprobación de rol rechazan a este rol al inicio. Reviso una por una las demás para confirmar que ninguna lo admite por "tiene algún rol".
  - Las acciones de superadmin de la zona (validar manual, reabrir, cerrar forzado, importar, vaciar) ya exigen superadmin; solo se confirma.

### 2. Aplicación

- Rol en `AuthContext`, nombre en `etiquetaRol` y permisos de rutas en un archivo propio (`src/lib/accesoRol.ts`: qué rol entra a qué ruta y cuál es su pantalla de entrada), usado por `App.tsx`, `ProtectedRoute` y `Dashboard`.
- `Dashboard` / `UnifiedDashboard`: el Líder Proveedores va directo a `/gestion-operativa/proveedores`.
- `AppLayout`: etiqueta "Líder Proveedores" con ícono de camión.
- Gestión Operativa: para este rol solo la sección Proveedores, sin consultar ubicaciones ni PT; sin botón de volver al menú.
- Conteo de proveedores: mensaje de "sin proveedores asignados"; botones de superadmin siguen ocultos.
- Proveedores > "Líderes asignados": la lista incluye Supervisor y Líder Proveedores (y los admins, como hoy), con el nombre del rol al lado.
- Usuarios: opción "Líder Proveedores — Cuenta los inventarios en proveedores" y su distintivo.
- "Ver como": se agrega el rol con usuario obligatorio; la pantalla filtra a los proveedores de ese usuario y muestra el ERP como lo vería.
- Inicio de sesión: tarjeta "Líder Proveedores" junto a las otras.

### 3. Reglas guardadas

- `AGENTS.md`: regla del rol (solo circuito `prov_*`, regla restrictiva para toda tabla nueva de `public`).
- Memoria: actualizar "Zona Proveedores" y "Ver como y nombres de rol".

## Verificación

- Pruebas automáticas nuevas: rutas permitidas y negadas para el rol, pantalla de entrada, nombre visible, rol en "Ver como" con usuario obligatorio. Las 146 actuales deben seguir pasando.
- En la base de datos, dentro de una operación que se deshace al final (nada queda guardado): un usuario con el rol y un proveedor asignado
  - guarda un conteo de ese proveedor: aceptado;
  - guarda en otro proveedor: rechazado;
  - inserta en `inventory_counts`: rechazado;
  - lee `inventory_master` (costos), `locations`, `pt_*` y la vista de ubicaciones: 0 filas;
  - llama una función de Almacén/Planta: rechazado.
  Y la misma prueba con un Supervisor y un admin, para confirmar que a ellos no les cambió nada.
- Con la cuenta de prueba, "Ver como" Líder Proveedores + usuario: entrada directa, solo sección Proveedores, mensaje de sin asignados y lista filtrada. Hoy no hay ninguna asignación en "Líderes asignados", así que la lista con proveedores solo se podrá ver si antes asignas uno.

## Detalles técnicos

- `ALTER TYPE app_role ADD VALUE 'lider_proveedores'` en migración aparte.
- Regla restrictiva: `CREATE POLICY ... AS RESTRICTIVE FOR ALL TO public USING (NOT es_lider_proveedores((select auth.uid()))) WITH CHECK (igual)`, generada en bucle sobre las tablas de `public` fuera de la lista permitida. No toca las políticas existentes ni `validate_bucket`, `erp_bodega_ctl` o los circuitos MP/PP/PT.
- `ALTER VIEW locations_bodega_view SET (security_invoker = on)`; antes compruebo que admins, líder y visualizador siguen leyendo las mismas filas.
- Funciones a proteger: `buscar_ubicacion_existente`, `get_bodega_admin`, `mover_punto_referencia`, `pt_upsert_validated_count`, `pt_validate_and_close_round`, `puntos_de_bodega`, `referencias_parecidas`, `registrar_conteo_en_existente`, `ubicaciones_movibles`, `validate_and_close_round`. Si `prov_agregar_referencia` necesita `referencias_parecidas`, se le deja solo por esa vía.
- `prov_asignaciones.supervisor_id` conserva su nombre.
- La prueba en base de datos usa `SET LOCAL ROLE authenticated` con el usuario simulado y termina con un error provocado para deshacer todo.
