# Listado CSV de referencias y ubicaciones

## Entrega
Preparar un archivo CSV descargable del inventario **Semestral 2026-1**, sin cambiar el aplicativo ni los datos.

La consulta actual confirma **780 referencias MP, 1.771 PP y 408 PT**: 2.959 referencias de maestra. Hay 3.285 ubicaciones activas MP/PP y 408 PT. Hay 102 referencias MP/PP sin ubicación activa.

## Contenido
- Columnas principales: **Tipo, Referencia, Ubicación, Detalle, Subcategoría, Punto de Referencia**.
- Una fila por ubicación activa. Una referencia con varias ubicaciones aparecerá en varias filas para conservar todo el detalle.
- Incluir también las referencias sin ubicación activa, con los campos de ubicación vacíos, para no omitir ninguna referencia de la maestra.
- Excluir las 100 ubicaciones MP/PP inactivas del listado operativo.
- MP/PP: usar los campos registrados de ubicación, detalle, subcategoría y punto de referencia, sin inventar ni modificar valores.
- PT: conservar sus campos propios en columnas adicionales **Piso, PRODC, UBIC y Línea**. Sus tablas no contienen los cuatro campos de ubicación MP/PP; estos quedarán vacíos en PT para no presentar equivalencias falsas.
- Ordenar por Tipo, Referencia y ubicación; preservar las referencias como texto, sin alterar su escritura.

## Preparación y verificación
1. Volver a consultar los datos completos al generar el archivo, sin el límite de 1.000 filas.
2. Unir la maestra MP/PP con sus ubicaciones activas y la maestra PT con sus ubicaciones activas, siempre dentro del inventario seleccionado.
3. Generar CSV compatible con Excel en español: separador punto y coma, codificación UTF-8 con BOM y campos correctamente entrecomillados.
4. Verificar que estén las 2.959 referencias únicas actualmente registradas, ajustar el control si los datos cambian y comprobar que no falten ubicaciones activas. Con los datos actuales se esperan 3.795 filas de contenido.
5. Entregar el archivo descargable con los totales comprobados y una explicación breve de las columnas PT.

## Detalles técnicos
Consulta de solo lectura sobre `inventory_master`, `locations`, `pt_master` y `pt_locations`, mediante unión externa por inventario y referencia. Generación de un archivo puntual en Files; no se añadirán botones, pantallas ni funciones al aplicativo, ni se modificarán conteos, validaciones o asignaciones.
