# Plan: importar ubicaciones con el formato TERCOL y simplificar pantallas por rol

## Lo que encontré al revisar

- La plantilla "Plantilla_Ubicaciones_TERCOL.xlsx" no llegó al proyecto; planeo con la estructura que describiste. Las cifras de A6 (789 / 556 / 386 filas, 16 a crear, 36 POR LIOS) las compruebo cuando la reciba.
- "Prueba" (abierto) tiene 804 MP, 2.123 PP (886 con Control) y 386 PT, sin ninguna ubicación. No existe todavía el catálogo de bodegas y puntos ni el campo de lío.
- El importador actual lee solo la primera hoja y toma "Bodega" como Almacén/Planta.
- La actualización que existe para ubicaciones importadas rechaza todo cambio si hay conteos y borra detalle y observaciones si el archivo no los trae. No sirve tal cual para A3: hace falta una nueva.
- El botón "Importar proveedores" de Auditoría Almacén sí tiene otro uso: alimenta la hoja PROVEEDORES de "Exportar A Montar". No lo cubren la Zona Proveedores ni Carga ERP.
- "Gestionar Ubicaciones" y "Asignar Responsables" son dos pantallas separadas con la misma tabla; igual "Ubicaciones PT" y "Responsables PT".
- El inventario cerrado tiene métodos en texto libre ("MANUAL x 1", "UNIDAD DE EMPAQUE x 50"). No se tocan; se muestran como están.

## Decisiones que tomé (dime si cambio alguna)

1. **Repetidas en el archivo.** Pides "se toma la primera; las demás en el reporte". Antes habíamos acordado una pantalla para elegir la ubicación final. En el formato nuevo aplico la regla nueva (primera gana, sin pantalla de elección); el formato antiguo de una hoja conserva la pantalla de elección.
2. **"Importar proveedores" se queda**, renombrado "Proveedores para A Montar", porque quitarlo dejaría vacía esa hoja del archivo que se monta al ERP.
3. **Rondas deshabilitadas en gris y hojas "No procesada por tu rol".** La regla guardada del proyecto era ocultar, nunca mostrar deshabilitado. Hago la excepción solo en esos dos casos que pides.
4. **PP en la hoja equivocada** es error de la fila (no se mueve sola a la otra bodega).
5. **Bodegas que no están en tu lista** (Bodega 6, Interiores, Despachos…) no se precargan en el catálogo; salen como advertencia con "Agregar al catálogo".
6. **Capturas por rol (B6).** No tengo sesiones de cada rol. Necesito una cuenta de prueba por rol, o me limito a comprobar las pantallas con datos del servidor y las pruebas automáticas, y tú revisas las capturas.
7. **Orden de construcción:** primero la Parte A completa y verificada, luego la Parte B. Son dos entregas; así un problema en una no frena la otra.

## PARTE A — Importar ubicaciones

### A1. Lectura del archivo
- Se leen todas las hojas, reconocidas por nombre sin tildes ni mayúsculas: Almacen → Almacén, Produccion → Planta, Producto terminado / PT → PT. Catalogo_Bodegas e Instrucciones se ignoran.
- Bodega → bodega física; Ubicación → punto; Metodo de conteo → lista cerrada (UNA A UNA, POR LIOS, TARADO, MEDIDO); Lio de conteo → número ("50", "x50", "X 50", "50 und"), mayor que 0; Sub categoria → subcategoría.
- POR LIOS sin lío: advertencia (como pides en A6; la fila sí se carga). Lío con otro método: advertencia y se ignora.
- Tipo es informativo (INSUMO = MP); si no coincide con la maestra, advertencia y manda la maestra.
- Costos, Nota y columnas vacías se ignoran. Nunca se tocan costos.
- Hoja PT: Piso, Ubicación y Unidad de empaque, con la lógica actual de PT sin la opción de eliminar.
- Archivo de una sola hoja con Bodega = Almacén/Planta: se procesa como hoy, con aviso de formato antiguo.

### A2. Catálogo de bodegas y puntos
- Catálogo global precargado: Bodega 1 (S,T,U,V), Bodega 2 (W,X,Y), Bodega 3 (AA,AB,AD,AE,AF,AG,AH,N), Bodega 4 (AJ,AK,AL,AM,AN,AQ,O), Bodega 5 (AW), Bodega 7 (AR,AS,AU,AV), Almacén (sin puntos).
- Pestaña "Bodegas y puntos": superadmin edita, admins consultan.
- En la carga: bodega o punto fuera del catálogo → advertencia con "Agregar al catálogo" (superadmin); punto de otra bodega → error de la fila; punto sin bodega que existe en una sola → se infiere con advertencia.
- Listas desplegables desde el catálogo en Crear ubicación, Agregar Referencia y filtros.

### A3. Reglas de la carga
- Solo inventario abierto; nunca elimina ubicaciones ni conteos.
- Fila sin Bodega o sin Ubicación: "Pendiente de ubicar", no se inserta y no es error.
- Referencia fuera de la maestra (o de la maestra PT): error de la fila con sugerencia por mayúsculas o espacios.
- PP con Control en Produccion, o sin Control en Almacen: error de la fila con la explicación. MP va en cualquiera.
- Ya existe sin conteos: actualiza punto, método, lío y subcategoría → "Actualizada".
- Ya existe con conteos: actualiza solo método, lío y subcategoría; el punto no cambia y se sugiere "Mover de punto".
- Detalle, observaciones, activo y terminado de una ubicación existente no se modifican.
- Mismo archivo otra vez: 0 cambios.
- admin_mp solo Almacen, admin_pp solo Produccion, superadmin las tres.
- Ubicación nueva hereda el líder si en esa bodega física + punto (misma bodega de auditoría, este inventario) hay un solo líder; con varios, queda sin líder.

### A4. Vista previa y resultado
- Resumen por hoja: a crear, a actualizar, sin cambios, pendientes de ubicar, advertencias, errores. Un error bloquea solo su fila.
- Tabla con filtro por estado y "Descargar reporte" (hoja, fila, referencia, estado, motivo).
- "Descargar plantilla": el formato nuevo de 5 hojas con listas desplegables y el catálogo actual.

### A5. Dónde se ve el método y el lío
- "POR LIOS ×50" en planillas impresas, transcripción, Gestión de Ubicaciones, auditoría (columna Info) y Críticos.
- En transcripción, para POR LIOS con lío: ayuda opcional "N.º de líos + sueltas" que llena la cantidad. Se sigue guardando en unidades.
- Exportaciones con método de conteo: se agrega "Lío".

### A6. Pruebas
- Automáticas del lector: nombres de hoja, lío ("x50" → 50), POR LIOS sin lío, método normalizado, pendientes de ubicar, primera gana, formato antiguo.
- Con tu plantilla contra "Prueba", en una operación que se deshace: los conteos de A6 y reimportación con 0 cambios.

## PARTE B — Pantallas por rol

No cambia reglas de negocio ni permisos del servidor.

### B1. General
- "Inventario TERCOL" en encabezado e inicio de sesión.
- Subtítulo con el inventario abierto ("Prueba · Abierto") en lugar de "Todas las referencias".
- Textos: "Saldos y costos de MP/PP", "Doble clic en una celda para editar", "Conteo 1/2" sin turno en el título.
- Panel de Diagnóstico fuera; solo superadmin dentro de un menú "⋯".
- Indicadores vacíos: "—" y "Aún no hay ubicaciones cargadas" en lugar de 100% con 0/0.
- Tablas anchas (Auditoría, Gestión de Ubicaciones, Saldos MP/PP): Referencia fija, selector "Columnas", y ocultas por defecto las columnas vacías en todo el inventario.

### B2. Menú del superadmin
```text
Preparar        Carga ERP · Ubicaciones y responsables · Impresión masiva
Contar          Gestión Operativa · Críticos (C5)
Auditar         Dashboard · Almacén · Planta · PT · Proveedores · Ubicaciones duplicadas · Exportar conteos por corte
Datos maestros  Saldos MP · Saldos PP · Producto Terminado · Proveedores
Administración  Usuarios
```
- "Importar Maestra" y "Maestra PT" salen del menú; quedan en Carga ERP como "Importadores anteriores" (colapsado).
- "Ubicaciones y responsables": pestañas Ubicaciones · Responsables · Bodegas y puntos · PT (PT solo superadmin, con ubicaciones y responsables por piso).
- "Proveedores": pestañas Catálogo · Inventario.
- Las direcciones anteriores redirigen a su pestaña.

### B3. Gestión de Ubicaciones
- Por defecto solo ubicaciones cargadas; indicador "N referencias con saldo ERP sin ubicación" que filtra y permite descargarlas.
- Filtros de bodega física y punto con listas del catálogo.
- Columnas por defecto: Tipo, Referencia, Bodega física, Punto, Método (con lío), Líder, Acciones. El resto en el selector.
- Botones: Importar · Crear ubicación · Descargar plantilla.

### B4. Gestión Operativa
- Cada tarjeta de conteo muestra pendientes / transcritas y si la ronda está activa; en gris con motivo las que aún no aplican.
- Títulos separados para Almacén/Planta, PT y Proveedores.

### B5. Por rol
- **Líder:** entra directo a su ronda activa con pendientes; encabezado con su bodega física y puntos; botones grandes; método y lío en cada fila; sin administración.
- **Admin MP / PP:** indicador "Referencias sin ubicación"; tarjetas Ubicaciones y responsables, Impresión masiva, Gestión Operativa; ubicaciones ya filtradas a su bodega.
- **Visualizador:** solo Dashboard y auditorías en lectura; ocultos Exportar A Montar, Importar, Validar, Ajustes de cierre, Mover de punto y toda acción que escriba.
- **Superadmin:** menú B2.

### B6. Verificación
- Todas las direcciones anteriores abren o redirigen; pruebas existentes (118) siguen pasando.
- Capturas antes/después según la decisión 6.

## Detalles técnicos

- Migración: `locations.lio_conteo numeric NULL` (trigger de validación > 0); tabla global `puntos_conteo` (bodega_fisica, punto, activo; única por `lower(normalize_location_name(bodega_fisica))` + punto) con GRANT, RLS (lectura: usuarios con rol; escritura: superadmin) y datos iniciales.
- RPCs nuevas SECURITY DEFINER: `ubicaciones_importar_previsualizar(_inventory_id, _filas)` (estado por fila con `buscar_ubicacion_existente`, catálogo, Control de PP, líder heredable) y `ubicaciones_importar_aplicar` (transaccional, rol por hoja, inventario abierto, fija `app.mover_punto` solo cuando cambia el punto sin conteos, registra en `audit_logs`). No se modifican `validate_bucket`, `erp_bodega_ctl`, `locations_unicidad` ni `locations_pp_bodega`. `actualizar_ubicacion_desde_importacion` queda para el formato antiguo.
- PT: se reutiliza el flujo de `PtLocationsImport` / `ptLocationsParser` sin borrado.
- Cliente: `src/lib/ubicacionesTercol.ts` (lector puro de varias hojas, método, lío, estados) + pruebas; plantilla con `exceljs` (validaciones de lista) cargado bajo demanda; `src/lib/metodoConteo.ts` para el texto "POR LIOS ×50".
- `LocationsImport.tsx` detecta el formato y delega; el antiguo queda intacto.
- Parte B: `UnifiedDashboard.tsx` (grupos), pantalla con pestañas que envuelve `GestionUbicacion`, `GestionResponsables`, `UbicacionesPT`, `ResponsablesPT`; `Navigate` en las rutas viejas; componente común de selector de columnas y columna fija; `RoundSelectorCards` con conteos por ronda; redirección inicial del supervisor.
- `AGENTS.md`: regla del importador de ubicaciones por RPC y del catálogo `puntos_conteo`.

## Ideas opcionales (no incluidas)
- Homologar los métodos en texto libre del inventario cerrado a la lista cerrada.
- Catálogo de puntos por inventario en vez de global.
