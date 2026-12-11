# Documento descriptivo actualizado — Inventario Tercol 2026 (versión 2)

## Objetivo
Entregar de nuevo la descripción completa y detallada del aplicativo, actualizada con todo lo que se agregó después del documento del 26 de noviembre. No se modifica la aplicación ni ningún dato del inventario: solo se genera un documento.

## Entregable
- Archivo Word nuevo: `Descripcion_Inventario_Tercol_2026_v2.docx`, guardado en Archivos.
- El documento anterior (`Descripcion_Inventario_Tercol_2026.docx`) se conserva sin cambios.
- Texto extenso, en español, con índice, títulos por categoría y tablas de columnas, filtros y plantillas.

## Contenido
1. Introducción y propósito del aplicativo.
2. Roles y lo que ve cada uno (Supervisor, Administrador, Superadmin, Visualizador), acceso y aprobación de usuarios.
3. Conceptos base: familias MP, PP y PT; bodegas Almacén y Planta; regla Control para PP; ubicaciones, puntos de referencia y unificación de nombres; rondas de conteo C1 a C4 y turnos.
4. General: tablero principal, indicadores y accesos.
5. Administración: Importar Maestra, Inventario MP, Inventario PP, Usuarios; qué se ve, columnas, cómo se cargan los datos y formato de cada plantilla Excel.
6. Operación: Gestión Operativa, Gestión de Ubicación, Gestión de Responsables, pantallas de Conteo y transcripción, agregar referencia desde conteo, impresión masiva.
7. Producto Terminado: Maestra PT, Ubicaciones PT (incluida la edición de Referencia), Responsables PT, Conteo PT.
8. Auditoría: Dashboard Auditoría, Auditoría Almacén, Planta y PT, Exportar Conteos (Almacén y Planta); estados vigentes, validación automática, editar, reabrir, re-validar, validación manual y cierre forzado; signo y color del descuadre.
9. Reglas de validación y cierres automáticos explicadas paso a paso.
10. Exportaciones y respaldos disponibles.
11. Limitaciones y puntos pendientes conocidos.

## Novedades desde el documento anterior (sección propia y además integradas en cada capítulo)
- Valorización en el Dashboard Auditoría: filtros, cuatro indicadores económicos, matriz por familia y bodega, tabla de detalle y acceso directo a la auditoría.
- Corrección de Valorización: totales calculados en servidor, carga completa del detalle, control «Filas cargadas X de Y» y bloqueo de la exportación cuando no cuadra.
- Botón «Actualizar costos» en Inventario MP y PP: plantilla Referencia | CostoU, previsualización obligatoria, qué actualiza y qué nunca toca, historial de cambios.
- Importador masivo de Ajustes de Cierre: plantilla, validaciones, previsualización, respaldo previo, confirmación escrita, lotes, historial, reversión y cómo se reflejan en Auditoría y Valorización.
- Explicación desplegable «¿Qué es un lote de ajustes?».
- Nuevo Excel de Valorización con ocho hojas (MP Almacén, PP Almacén, MP Planta, PP Planta y cuatro de conteos), fórmulas, formato y cuadro de totales; diferencias frente al archivo de referencia.

## Pasos
1. Releer las pantallas, importadores, exportadores y reglas vigentes en el código, y los planes archivados desde el 26 de noviembre, para que cada descripción corresponda a lo que hoy existe.
2. Consultar (solo lectura) las reglas y funciones vigentes en la base para describir estados y cálculos tal como operan.
3. Redactar el documento reutilizando la estructura de la versión anterior, actualizando cada capítulo y agregando la sección de novedades.
4. Generar el Word, revisar página por página que el texto, las tablas y el índice se vean bien, y entregarlo.

## Detalles técnicos
- Fuentes: `src/pages/**`, `src/components/superadmin/**` (ValorizacionPanel, AjustesCierrePanel, AuditoriaBodegaTable, AuditoriaPtTable), `src/lib/` (valorizacion, valorizacionExport, costUpdate, ajustesCierre, conteosBodega, groupLocations, format), migraciones recientes y `.lovable/plan/`.
- Commits cubiertos: de `27d9601` (Valorización) a `b4daa29` (nuevo Excel de Valorización).
- Generación con la guía de documentos Word del proyecto; conversión a PDF con LibreOffice solo para la revisión visual.
- Sin migraciones, sin cambios de código y sin escritura de datos.
- Lo que no se pudo probar con sesión de superadmin (descargas reales de Valorización, carga de costos y aplicación de ajustes) se indicará como «no verificado en uso real» en el documento.
