# Diagnóstico y detalle de errores al importar ubicaciones

## Diagnóstico confirmado

- La plantilla tiene las diez columnas esperadas y cuatro filas de datos; el archivo se puede leer y las referencias AL182 y AL914 existen como MP en el inventario abierto «Prueba».
- Las filas 2 y 3 repiten AL182 + Planta + BODEGA 3. La segunda debe aparecer como omitida dentro del archivo, no como un error de importación.
- El inventario «Prueba» no tiene ubicaciones registradas: no existen duplicados previos para esas referencias y el intento fallido no dejó una carga parcial.
- El fallo de la captura corresponde a la etapa de guardado. El cargador muestra «Error durante la importación» cuando el objeto recibido no tiene `message`; actualmente desecha otros datos útiles de Supabase/PostgREST como `details`, `hint`, `code` y el estado HTTP.
- Los registros disponibles no conservan la respuesta del servidor de ese intento. Por tanto, la causa exacta del rechazo todavía no está confirmada y no debe atribuirse sin evidencia a la fila repetida, a permisos o a una regla de base de datos.

## Reproducción y corrección de la causa

1. Reproducir el guardado de las filas válidas en una transacción de prueba con reversión, sin dejar ubicaciones nuevas ni modificar maestras, conteos o validaciones.
2. Capturar el código, mensaje, detalle, sugerencia y estado HTTP del fallo, identificando la etapa y el lote que lo produjo.
3. Corregir la causa si está en el cargador. Si el archivo incumple una regla real, conservar la regla y presentar una explicación accionable; no relajar unicidad, permisos, Control PP ni validaciones para hacer pasar la plantilla.

## Detalle de errores visible para el usuario

- Centralizar la interpretación de errores desconocidos para no volver a mostrar únicamente «Error durante la importación».
- Mostrar en el diálogo:
  - Etapa: lectura del Excel, validación de referencias, comprobación de responsables, revisión de duplicados o guardado.
  - Qué ocurrió en lenguaje claro y qué debe corregir el usuario.
  - Fila de Excel, referencia, bodega y ubicación cuando el error permita identificarlas.
  - Lote y rango de filas cuando la base de datos rechace varias filas sin señalar una sola; no atribuir el error a una fila incorrecta.
  - Detalle y sugerencia devueltos por el servidor, con el código técnico en una sección desplegable y una opción para copiar el diagnóstico.
- Añadir traducciones claras para los casos más frecuentes: ubicación duplicada, referencia inexistente, inventario cerrado, falta de permisos, responsable de bodega no configurado, dato inválido y problema de conexión.
- Cuando haya referencias inexistentes, mostrar también sus números de fila, no solamente una lista de nombres.
- Mantener la vista previa: para esta plantilla deben quedar tres ubicaciones candidatas y una omitida por repetición dentro del archivo.
- Conservar «Intentar de nuevo» y no cerrar el diálogo al fallar, para que el diagnóstico permanezca visible.

## Pruebas y verificación

- Añadir pruebas del formato de errores con objetos sin `message`, errores de Supabase con `details`/`hint`/`code`, errores de red y rechazos por duplicado o permisos.
- Ampliar las pruebas de duplicados con la estructura exacta de esta plantilla: tres candidatas y una omitida.
- Comprobar en el navegador la lectura y vista previa de la plantilla, la presentación de errores simulados y el diagnóstico real obtenido en la reproducción con reversión.
- Confirmar que el inventario «Prueba» continúa sin ubicaciones después de las pruebas con reversión y que la compilación y las pruebas automatizadas terminan correctamente.

## Detalles técnicos

- Cambios previstos en `src/components/shared/LocationsImport.tsx` y `src/lib/locationsParser.ts`, con un helper compartido de errores de importación y pruebas junto a las pruebas existentes de ubicaciones.
- No se prevén cambios de tablas, políticas, conteos, valorización ni reglas de validación. Cualquier corrección adicional en un disparador se hará solo si la reproducción demuestra que allí está el defecto.
