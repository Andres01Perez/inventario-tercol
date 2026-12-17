# Líderes de bodega: mover una referencia de punto y agregar referencias

## Qué se podrá hacer

1. **Mover de punto de referencia.** En la pantalla de conteo, el líder tendrá la opción **Mover de punto**. Busca la referencia, ve en qué bodega y punto está hoy, elige el punto nuevo (uno existente de esa bodega o uno escrito a mano) y confirma.
2. **Agregar referencias que no estaban.** El botón **Agregar Referencia** ya existe para el líder y sirve también para referencias que no están en la maestra. No se cambia; se verifica que funcione con el rol de líder.

## Reglas del movimiento (según tus respuestas)

- El líder puede mover cualquier referencia de las bodegas físicas donde él tiene ubicaciones, aunque esté asignada a otro líder. No puede tocar otras bodegas.
- Solo se puede mover si esa ubicación todavía no tiene ningún conteo registrado. Si ya tiene conteos, la opción no aparece.
- Solo cambia el punto: la bodega, el responsable asignado y la cantidad no se tocan. Si se quiere que también cambie el líder al mover, se agrega aparte.
- Solo con inventario abierto. No aplica a "AJUSTE DE CIERRE" ni a ubicaciones inactivas.
- Cada movimiento queda en el historial: quién, cuándo, punto anterior y punto nuevo.
- Superadmin y administradores conservan la edición que ya tienen en Gestión de Ubicación.
- Producto Terminado no entra en este cambio (allí no hay punto de referencia).

## Pasos

1. Crear la operación del servidor que hace el movimiento y comprueba todas las reglas anteriores.
2. Ajustar la regla automática que hoy devuelve el punto al "primero registrado", para que respete un movimiento hecho por esta vía y mantenga el mismo punto en los registros inactivos de esa referencia en la bodega.
3. Agregar en la pantalla de conteo el botón **Mover de punto** con su ventana (buscador, punto actual, punto nuevo, confirmación) y refrescar la lista al terminar.
4. Pruebas automáticas de las reglas (bodega propia / ajena, con y sin conteos, inventario cerrado).
5. Verificar **Agregar Referencia** con las reglas del rol de líder y revisar la pantalla en la vista previa.

## Detalles técnicos

- Migración: RPC `mover_punto_referencia(_location_id uuid, _punto text)` SECURITY DEFINER. Roles: supervisor, admin_mp, admin_pp, superadmin. Para supervisor exige una ubicación activa propia (`assigned_supervisor_id = auth.uid()`) con el mismo inventario, misma bodega de auditoría (`location_bodega`) y mismo `normalize_location_name`. Rechaza si existe alguna fila en `inventory_counts` para la ubicación, si `validated_at_round` no es nulo, si el inventario no está abierto, o si el punto queda vacío o igual. Inserta en `audit_logs` (`action_type = 'mover_punto'`, old/new).
- `locations_normalize`: omitir el reemplazo del punto cuando la RPC marca `set_config('app.mover_punto','1', true)`; la RPC actualiza también las filas de la misma referencia + bodega física para que la regla del "primer registro" siga coherente.
- No se cambian políticas de `locations`, `trg_locations_zz_unicidad`, `validate_bucket`, `erp_bodega_ctl` ni conteos.
- Frontend: `src/components/supervisor/MoverPuntoDialog.tsx`, botón en `GroupedTranscriptionTab.tsx`; reglas puras en `src/lib/moverPunto.ts` con `moverPunto.test.ts`.
- Limitación de verificación: no hay sesión de líder disponible para probar de punta a punta; se comprobará con pruebas y con la sesión abierta en la vista previa.
- Añadir la regla a `AGENTS.md` (el punto solo cambia vía esta RPC para líderes).
