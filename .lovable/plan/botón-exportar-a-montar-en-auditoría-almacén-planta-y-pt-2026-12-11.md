# Botón "Exportar A Montar" en Auditoría Almacén, Planta y PT

## Qué se va a ver

En las tres pantallas de Auditoría aparecerá un botón nuevo, **Exportar A Montar**, junto al botón Exportar actual. Lo verán el superadmin y el visualizador.

- En **Auditoría Almacén** y **Auditoría Planta** el botón descarga el mismo libro (lleva las dos bodegas).
- En **Auditoría PT** descarga un libro propio de PT.

Al pulsarlo, primero se revisa que todo esté cerrado. Si no lo está, no se descarga nada y se abre la lista de lo que falta.

## Estado actual del inventario abierto (Semestral 2026-1)

Consultado hoy, el botón quedaría bloqueado hasta resolver esto:

| Bodega | Sin cerrar | Detalle |
|---|---|---|
| Almacén | 31 | 15 MP en conflicto, 16 PP pendientes |
| Planta | 29 | 20 PP pendientes, 9 PP en conflicto |
| PT | 2 | 2 pendientes |

La maestra tiene 2.551 referencias MP/PP y 408 de PT; esos son los números de filas que debe traer cada archivo.

## 1. Revisión previa

- Permiten exportar: **Auditado** (incluye el cierre automático de C4) y **Cerrado forzado**.
- No bloquean: referencias sin ERP y sin ubicaciones en una bodega (N/A o sin registro). Salen con 0.
- Bloquean: **Pendiente**, **Conflicto** y **Crítico**.
- MP y PP se revisan en las dos bodegas a la vez, sin importar desde cuál auditoría se pulse.
- PT se revisa con el mismo criterio sobre su propia maestra.

## 2. Si algo bloquea

Se abre la ventana **"No se puede exportar: N referencias sin cerrar"** con:

- Tabla: Referencia, Familia, Bodega, Estado, Ronda, Ubicaciones sin conteo en la ronda.
- Buscador por referencia y filtros por Familia, Bodega y Estado.
- Botón **Ir** en cada fila, que abre la auditoría correspondiente con esa referencia ya buscada.
- Botón **Exportar pendientes** que descarga ese listado en Excel.

El visualizador ve la lista y puede ir a la referencia, pero como hoy, no puede corregirla.

## 3. Si todo está cerrado (MP y PP)

Se descarga `A_Montar_<inventario>_<AAAA-MM-DD>.xlsx`:

| Hoja | Columnas |
|---|---|
| MP | REFERENCIA, CANTIDAD ALMACEN, CANTIDAD PLANTA |
| PP | REFERENCIA, CANTIDAD ALMACEN, CANTIDAD PLANTA |
| PROVEEDORES | REFERENCIA, CANTIDAD, PROVEEDOR |

- Una fila por cada referencia de la maestra de esa familia, de la A a la Z, incluidas las que no tienen nada contado (con 0).
- Las cantidades son las mismas "A montar" de Valorización por bodega: lo validado en ubicaciones activas, con ajustes de cierre y cierres forzados incluidos.
- Una PP queda con cantidad en una sola columna, según su Control.
- Números reales, sin fórmulas, encabezados en la fila 1, anchos 22 / 21 / 20.

**Control antes de descargar:** el número de filas debe ser igual al de la maestra y la suma de unidades igual al total a montar de Valorización. Si no cuadra, no se descarga y se muestra el motivo con las dos cifras.

## 4. Proveedores

- Se crea un listado nuevo de conteos de proveedor por inventario: referencia, cantidad, proveedor, soporte, quién lo cargó y cuándo.
- En Auditoría Almacén y Planta, solo el superadmin verá **Importar proveedores**: sube un Excel con REFERENCIA, CANTIDAD, PROVEEDOR (SOPORTE opcional).
- Antes de guardar se muestra una vista previa con filas válidas, referencias que no existen en la maestra, cantidades inválidas y filas repetidas. Si hay errores no se guarda nada.
- Cada importación **reemplaza** el listado anterior de ese inventario; la ventana avisa cuántas filas hay cargadas y pide confirmar. Antes de reemplazar se puede descargar el listado vigente.
- Se exporta tal cual en la hoja PROVEEDORES y no se suma a Almacén ni a Planta.
- Si no hay proveedores cargados, la hoja sale solo con encabezados.

## 5. PT

Se descarga `A_Montar_PT_<inventario>_<AAAA-MM-DD>.xlsx` con la hoja **PT**: REFERENCIA, CANTIDAD.

- Una fila por cada referencia de la maestra PT (408 hoy), de la A a la Z.
- CANTIDAD es la suma de lo validado por ubicación de esa referencia, no el resumen del Respaldo PT.
- Mismo control: filas igual a la maestra PT y suma igual al total validado; si no cuadra, no se descarga.

## 6. Registro de cada exportación

Cada descarga exitosa queda en el historial de auditoría con: usuario, fecha, tipo (MP/PP o PT), filas por hoja, totales por bodega, filas de proveedores y cuántas referencias salieron por cierre forzado. Los intentos bloqueados no se registran.

## Lo que no se toca

Reglas de validación, Control de PP, conteos, ajustes de cierre, Valorización y los botones Exportar actuales quedan igual. Todo lo nuevo es de solo lectura, salvo el listado de proveedores.

## Detalles técnicos

Base de datos (una migración):

- Tabla `conteos_proveedor` (inventory_id, referencia, cantidad, proveedor, soporte, creado_por, created_at, updated_at) con GRANT y RLS: lectura para superadmin y visualizador; sin escritura directa.
- `importar_conteos_proveedor(_inventory_id, _filas jsonb)`: solo superadmin, inventario abierto, valida referencias contra `inventory_master` (trim + mayúsculas), reemplaza en una sola transacción.
- `a_montar_pendientes(_inventory_id, _ambito)` con `_ambito` = `mp_pp` o `pt`: devuelve las filas bloqueantes con ronda de la bodega (`audit_round_alm` / `audit_round_pl` / `audit_round` de PT) y cuántas ubicaciones activas no tienen conteo en esa ronda.
- `a_montar_mp_pp(_inventory_id)`: una fila por referencia con cantidad Almacén y Planta, pivotando `valorizacion_bodega_base` más los ajustes vigentes (misma fuente que `valorizacion_bodega`), ordenada por familia y referencia para paginar.
- `a_montar_pt(_inventory_id)`: `pt_master` LEFT JOIN suma de `pt_validated_counts` en ubicaciones activas (hoy no hay validaciones en ubicaciones inactivas, así que coincide con la suma total).
- `a_montar_control(_inventory_id, _ambito)`: filas esperadas de la maestra, total de unidades a montar de Valorización y conteo de cierres forzados, para el cuadre.
- `registrar_exportacion_a_montar(...)`: inserta en `audit_logs` con `action_type = 'export_a_montar'` y los totales en `new_data`; vuelve a comprobar en servidor que no haya bloqueantes.
- Todas SECURITY DEFINER con `search_path` fijo y comprobación superadmin o visualizador.

Aplicación:

- `src/lib/aMontar.ts`: modelo puro de hojas, cuadre y nombre de archivo; `src/lib/aMontar.test.ts` con pruebas de las reglas (qué estados bloquean, una fila por referencia, PP en una sola columna, cuadre que impide descargar).
- `src/hooks/useAMontar.ts`: llamadas a las RPC paginando con `.range()` de 1000 en 1000.
- `src/components/superadmin/ExportarAMontarButton.tsx`, `AMontarPendientesDialog.tsx`, `ImportarProveedoresDialog.tsx`.
- Excel con `xlsx` (tabular, sin estilos), con celdas numéricas y anchos de columna.
- Botón añadido en `AuditoriaBodegaTable.tsx` y `AuditoriaPtTable.tsx`.
- Las auditorías leen hoy la búsqueda inicial con `?q=` (Almacén/Planta) y `?ref=` (PT); se añade `?search=` como equivalente para que el botón Ir use la ruta pedida.

## Ideas opcionales

- Mostrar en Valorización una tarjeta con el total de proveedores cargados.
- Guardar historial de cada importación de proveedores en lugar de solo el listado vigente.
