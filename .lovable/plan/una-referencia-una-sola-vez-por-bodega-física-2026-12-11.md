# Una referencia, una sola vez por bodega física

## Cuántos duplicados hay hoy (inventario abierto "Semestral 2026-1")

Clave usada: referencia + bodega de auditoría + nombre de bodega física normalizado, solo ubicaciones activas y sin contar "AJUSTE DE CIERRE".

| Bodega de auditoría | Familia | Grupos duplicados | Ubicaciones en esos grupos | Ubicaciones sobrantes |
|---|---|---|---|---|
| Almacén | MP | 0 | 0 | 0 |
| Almacén | PP | 4 | 9 | 5 |
| Planta | MP | 1 | 3 | 2 |
| Planta | PP | 99 | 205 | 106 |
| **Total** | | **104** | **217** | **113** |

Cómo se reparten esos 104 grupos (conteo preliminar; el reporte definitivo lo calculará grupo por grupo):

| Situación | Grupos | Tratamiento previsto |
|---|---|---|
| Referencia con ajuste de cierre vigente (todas en Planta) | 47 | Revisión manual |
| Referencia auditada, sin ajuste, con conteos distintos entre ubicaciones | 50 (49 Planta, 1 Almacén) | Requiere decisión; si la decisión cambia la cantidad a montar pasa a revisión manual |
| Referencia auditada, sin ajuste, mismos conteos o sin conteos | 2 (1 Planta, 1 Almacén) | Revisión manual si desactivar cambia la cantidad a montar |
| Referencia pendiente o en conflicto | 5 (3 Planta, 2 Almacén) | Desactivar duplicadas (3) o requiere decisión (2) |

Otros datos confirmados:
- En ningún grupo las ubicaciones duplicadas tienen puntos de referencia distintos (ya se unificaron antes).
- No hay duplicados en ubicaciones sin bodega asignada.
- En PT no hay hoy ninguna coincidencia de referencia + piso + UBIC.
- Hay 13 ubicaciones "AJUSTE DE CIERRE" y 100 ubicaciones inactivas; ambas quedan fuera de la regla.

Punto importante: casi todos los duplicados (99 de 104) pertenecen a referencias ya auditadas, y 47 tienen ajuste de cierre. Por eso la depuración automática real cubrirá muy pocos grupos; el resto pasará por decisión del superadmin, tal como lo pide la solicitud.

## 1. Prevención en la base de datos

- Nueva regla sobre las ubicaciones MP/PP que se ejecuta al crear una ubicación o al cambiarle la referencia, la bodega física, la bodega de auditoría o el estado activo.
- Se ejecuta después de las reglas actuales que normalizan el nombre y que ubican las PP según Control, para comparar con los valores definitivos.
- Toma un bloqueo por clave para que dos registros simultáneos no pasen ambos.
- Si ya existe otra ubicación activa con la misma clave, rechaza con: "REF ya está registrada en <bodega física> de <Almacén/Planta> (punto <punto>, líder <nombre>). Registre el conteo en esa ubicación."
- No se aplica a "AJUSTE DE CIERRE", a ubicaciones inactivas ni a ubicaciones sin nombre de bodega física.
- En una edición solo actúa si la clave cambió o si la ubicación pasa de inactiva a activa. Así los 104 grupos que existen hoy pueden seguir editándose (conteos, líder, observaciones) hasta que se depuren.

## 2. Prevención en las pantallas

Una función de consulta en el servidor devuelve, para referencia + bodega + bodega física, la ubicación existente con su punto, líder, ronda actual de esa bodega y si ya tiene conteo en esa ronda. La usan:

- Agregar Referencia (captura MP/PP)
- Crear ubicación en Gestionar Ubicaciones
- Crear ubicación básica en Asignar Responsables
- Importar Ubicaciones MP/PP

En los tres formularios, si la ubicación ya existe:
- Se muestra la ubicación existente (bodega física, punto, líder) con el botón "Ir a esa ubicación", que abre la lista correspondiente filtrada por esa referencia.
- Si se digitó cantidad y esa ubicación no tiene conteo en la ronda de su bodega: se ofrece "Registrar la cantidad allí". Se guarda sobre la ubicación existente (un solo conteo por ubicación y ronda) y luego se ejecuta la validación automática habitual.
- Si ya tiene conteo en esa ronda: se bloquea y se explica que el conteo ya existe y quién es el líder.

En Importar Ubicaciones:
- Antes de insertar se comparan todas las filas contra la base y entre sí dentro del archivo.
- Las filas repetidas no se insertan; la vista previa y el resumen final muestran cuántas se crearon y cuáles se omitieron por duplicadas (contra la base o dentro del archivo), con opción de descargar la lista.
- Reimportar el mismo archivo no crea nada nuevo.

## 3. Depuración de lo existente (solo superadmin)

### Reporte
Consulta de solo lectura `reporte_ubicaciones_duplicadas` que devuelve un grupo por clave con todas sus ubicaciones: identificador, fecha de registro, punto, líder, C1–C5, validado, activo, estado de la referencia en esa bodega, si tiene ajuste de cierre vigente, costo unitario, ganadora propuesta, acción sugerida e impacto en unidades y en pesos.

Ganadora:
1. La primera registrada.
2. Si la primera no tiene conteos y otra sí: la que tenga más conteos; si empatan, la de mayor cantidad total; si sigue el empate, la más antigua.

Acción sugerida:
- **Desactivar duplicadas**: las perdedoras no tienen conteos o tienen exactamente los mismos conteos por ronda que la ganadora.
- **Requiere decisión**: tienen conteos distintos. El superadmin elige Desactivar (doble registro) o Fusionar (sumar los conteos de cada ronda en la ganadora).
- **Revisión manual**: la referencia tiene ajuste de cierre vigente, o está auditada y la acción cambiaría su cantidad a montar. Estos grupos no se pueden ejecutar desde la pantalla; quedan listados y exportables.

En PT el reporte solo lista, como "posible duplicado PT", las ubicaciones con la misma referencia + piso + UBIC. No se les aplica regla ni depuración.

### Pantalla "Ubicaciones duplicadas" (menú Auditoría, solo superadmin)
- Tabla de grupos, cada uno desplegable para ver sus ubicaciones con C1–C5 y validado, la ganadora marcada, la acción sugerida y el impacto en unidades y en $.
- Filtros por bodega (Almacén / Planta / PT), familia (MP / PP / PT) y estado (acción sugerida).
- En los grupos "Requiere decisión", selector Desactivar / Fusionar; el impacto se recalcula al elegir.
- Exportar a Excel (una fila por ubicación, con su grupo, ganadora, acción e impacto).
- Botón "Depurar seleccionados" con resumen previo y confirmación escrita.
- Sección "Lotes de depuración" con historial y botón Revertir.

### Ejecución
Función `depurar_ubicaciones_duplicadas`, todo o nada:
- Vuelve a calcular cada grupo al momento de ejecutar; si cambió desde que se cargó la pantalla, o es de revisión manual, lo rechaza.
- Las perdedoras quedan inactivas con la observación "DUPLICADA de <id ganadora> · fecha · usuario". No se borra nada: sus conteos se conservan.
- Si la decisión es Fusionar, suma en la ganadora los conteos de cada ronda.
- Registra el movimiento en la bitácora de auditoría y en el historial de la referencia.
- Guarda un lote con la foto anterior y posterior de cada ubicación y sus conteos. La reversión restaura ese estado y se rechaza si hubo cambios posteriores, igual que en Ajustes de Cierre.

Al terminar:
- Revalida automáticamente solo las referencias pendientes o en conflicto afectadas.
- Muestra y permite exportar la lista de referencias auditadas cuyo total cambió, sin revalidarlas.

## Lo que no se toca
`validate_bucket`, `erp_bodega_ctl`, `auto_close_c4`, la agrupación visual de la auditoría, los conteos existentes (salvo la suma al fusionar) y todo PT.

## Detalles técnicos

- Migración: función y trigger `BEFORE INSERT OR UPDATE OF master_reference, location_name, assigned_admin_id, activo` en `locations`, con nombre que ordene después de `trg_locations_normalize` y `trg_locations_pp_bodega`; `pg_advisory_xact_lock(hashtextextended(inventory_id||ref||bodega||nombre, 0))`; bodega vía `location_bodega(assigned_admin_id)` y nombre vía `normalize_location_name`.
- Sin índice único por ahora: los 104 grupos existentes lo impedirían. Opcional más adelante, cuando el reporte quede en cero.
- RPCs nuevas (security definer, `search_path` fijo, permisos de ejecución explícitos): `buscar_ubicacion_existente`, `registrar_conteo_en_existente`, `reporte_ubicaciones_duplicadas`, `depurar_ubicaciones_duplicadas`, `revertir_depuracion_ubicaciones`. Las tres últimas exigen superadmin; las de depurar y revertir, además, inventario abierto.
- Tablas nuevas `depuracion_ubicaciones_lotes` y `depuracion_ubicaciones` (snapshots jsonb), solo lectura para superadmin, escritura únicamente desde las RPCs, con sus GRANT y RLS.
- La suma al fusionar se hace dentro de la RPC, que ya cuenta con el paso libre de superadmin sobre ubicaciones validadas.
- Frontend: `src/lib/ubicacionesDuplicadas.ts` (clave, elección de ganadora, acción sugerida, impacto, detección dentro del archivo) con pruebas; hook `useUbicacionesDuplicadas`; página `src/pages/superadmin/UbicacionesDuplicadas.tsx` y ruta `/superadmin/auditoria/duplicadas`; cambios en `AddLocationDialog.tsx`, `CreateLocationDialog.tsx`, `GestionResponsables.tsx` y `LocationsImport.tsx`; mensaje del trigger traducido en `countErrorMessage.ts`.
- Pruebas: ganadora (primera registrada y su excepción), clasificación de las tres acciones, impacto de Desactivar frente a Fusionar y duplicados dentro del archivo.
- Verificación tras implementar: el reporte debe devolver los mismos 104 grupos de la tabla inicial antes de depurar nada.

## Fuera de este plan
El botón "Exportar A Montar" de la solicitud anterior no está incluido aquí; queda para un plan aparte.
