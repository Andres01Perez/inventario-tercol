# Elegir la ubicación final de las referencias repetidas al importar ubicaciones

## Qué cambia para quien carga el archivo

Hoy, cuando una referencia viene repetida en la misma bodega física, el cargador se queda con la primera fila y omite las demás sin preguntar. Con este cambio el cargador se detiene en un paso nuevo, "Referencias repetidas", antes de la vista previa.

```text
Archivo -> Validaciones -> Referencias repetidas (nuevo) -> Vista previa -> Importar -> Resultado
```

### Paso "Referencias repetidas"

- Una tarjeta por cada referencia repetida (referencia + Almacén/Planta + bodega física).
- Dentro de la tarjeta, una opción por cada lugar repetido, con: fila del archivo (o "Ya está en el inventario"), punto de referencia, ubicación detallada, subcategoría, método de conteo y observaciones.
- Se elige una sola opción por tarjeta: esa será la ubicación final.
- Viene preseleccionada la primera (igual que hoy), así que si no se toca nada el resultado es el mismo de ahora.
- Atajos para cargas grandes: "Usar la primera en todas", "Usar la última en todas" y un buscador por referencia.
- Contador "N grupos repetidos · M ya revisados" y botón "Continuar" hacia la vista previa. Desde la vista previa se puede volver a este paso.
- Si el archivo no trae repetidas, este paso no aparece.

### Cuando la repetida ya existe en el inventario

- Si la ubicación del inventario **no tiene conteos**: se puede elegir entre conservarla como está o reemplazar sus datos (punto, detalle, subcategoría, método, observaciones) por los de una fila del archivo. No se crea una ubicación nueva ni se borra nada; se actualiza la misma.
- Si la ubicación del inventario **ya tiene conteos o está validada**: queda fija como ubicación final y la tarjeta lo explica ("ya tiene conteos, no se puede cambiar"). Es la misma regla que ya definieron para mover de punto: solo sin conteos.

### Lista de cambios (reemplaza a "Descargar lista de omitidas")

El botón pasa a llamarse **Descargar lista de cambios** y aparece en la vista previa, en la pantalla de resultado y en la de error. El Excel trae una fila por cada lugar repetido:

| Columna | Contenido |
|---|---|
| Fila | Número de fila del archivo, o "Inventario" si ya existía |
| Referencia, Bodega, Ubicación | La clave repetida |
| Punto Referencia, Ubicación Detallada, Subcategoría, Método Conteo, Observaciones | Datos de ese lugar |
| Resultado | "Ubicación final", "Descartada" o "Actualizada en el inventario" |
| Elegida por | "Usuario" o "Automático (primera)" / "Automático (tiene conteos)" |

Los textos "omitidas por duplicadas" de la vista previa, del aviso final y del resultado cambian a "N repetidas resueltas".

## Lo que no cambia

- La regla de una referencia una sola vez por bodega física y su control en la base de datos.
- Control PP, permisos, responsables, conteos y validación.
- El panel de errores detallado del cargador.

## Detalles técnicos

- `src/lib/ubicacionesDuplicadas.ts`: nueva función pura `agruparRepetidas(filas, existentes)` que devuelve las filas sin conflicto y los grupos (clave, opciones del archivo, opción existente con `id`, `tieneConteos`, sugerida), y `resolverRepetidas(grupos, elecciones)` que devuelve filas a insertar, ubicaciones existentes a actualizar y las filas de la lista de cambios. `separarDuplicadas` se mantiene como caso por defecto (primera gana).
- `LocationsImport.tsx`: `fetchExistingKeys` pasa a traer también punto, detalle, subcategoría, método, observaciones, `validated_at_round` y si hay filas en `inventory_counts`; nuevo estado `'resolving'`; `downloadOmitted` se reemplaza por `downloadCambios`.
- Nueva RPC `actualizar_ubicacion_desde_importacion(_location_id, _datos jsonb)` (SECURITY DEFINER, solo admin de esa bodega o superadmin, inventario abierto, rechaza si la referencia tiene conteos o validación en esa bodega física). Fija `app.mover_punto` para que `locations_normalize` no devuelva el punto al primero registrado, aplica el punto a todos los registros de la referencia en esa bodega física como hace `mover_punto_referencia`, y registra antes/después en `audit_logs` (`action_type = 'importar_reemplazo_ubicacion'`).
- Orden al importar: primero las actualizaciones de ubicaciones existentes, luego las inserciones por lotes; un fallo en cualquiera se muestra en el panel de errores actual con la fila y la referencia.
- Pruebas (`bun test`) en `ubicacionesDuplicadas.test.ts`: por defecto gana la primera; elegir otra fila del archivo; existente con conteos no se puede cambiar; existente sin conteos elegida la del archivo genera actualización y no inserción; la lista de cambios marca una sola "Ubicación final" por grupo. Caso de la plantilla AL182 (filas 2 y 3).
- Verificación en la vista previa con la plantilla AL182 sin pulsar "Importar", y `AGENTS.md` con la regla de la nueva RPC.
