# ERP por bodega para PP con Control, referencias compartidas y pantallas con ERP de la bodega

## Lo que encontré (confirmado en la base y el código)

- "Prueba" está abierto y tiene una simulación activa (semilla 2026). "Semestral 2026-1" está cerrado.
- En "Prueba" hay 22 PP con Control con saldo en Planta: 17 con saldo en ambos lados y 5 solo en Planta. Coincide con tu archivo.
- Hoy `erp_bodega_ctl` manda todo el saldo de una PP (C.Alm + C.PLd + C.PLr) a una sola bodega según el Control, y `locations_pp_bodega` fuerza sus ubicaciones a esa bodega.
- La misma regla está repetida en 8 funciones más (crear referencia y ubicación, buscar ubicación existente, importador TERCOL, ajustes de cierre, fusionar referencia creada, Carga ERP, simulación) y en el código (filtros por bodega del admin, transcripción, libro de Valorización, ajustes de cierre).
- La Valorización del inventario cerrado se calcula en vivo con esa regla: si solo cambio la función, "Semestral 2026-1" cambiaría en 71 PP con Control que tienen saldo en Planta.
- Las PP con Control auditadas en Almacén con saldo en Planta son hoy 4, todas de la simulación; al limpiarla no debería quedar ninguna (lo vuelvo a consultar después de limpiar).

## Dos puntos que cambian algo que no pediste con esas palabras

1. **Saldo sin ubicación.** Hoy, cuando una referencia tiene saldo ERP en una bodega y ninguna ubicación allí, al validar la otra bodega el sistema la cierra sola como "auditada" con cantidad 0 (faltante total). Esto ya le pasa a la MP. Tú pides "Planta pendiente/crítico por saldo sin ubicación". Plan: esa bodega queda **pendiente** con la marca "Saldo sin ubicación", bloquea Exportar A Montar y aparece en la lista de pendientes. Aplica igual a MP y a PP con Control. Si prefieres dejar la MP como está, dímelo al revisar el plan.
2. **Transcripción del admin.** Hoy el Admin Planta lista por "sin Control", así que no vería las PP con Control ubicadas en Planta (ni ve la MP en Planta). Paso el listado a filtrar por la bodega de la ubicación, igual que las tarjetas de ronda.

## Orden de trabajo

1. Comprobar que el inventario se llama "Prueba" y está abierto; guardar la huella de lo protegido (saldos, costos, Zona Proveedores, catálogo, usuarios, ajustes de cierre, otros inventarios).
2. Limpiar la simulación con `simulacion_limpiar`. Si rechaza por cambios posteriores, me detengo y te aviso con el detalle.
3. Aplicar la regla nueva (secciones 1 a 5).
4. Recalcular los datos existentes de "Prueba" (sección 3).
5. Regenerar la simulación con semilla 2026 y los mismos escenarios, sumando PP con Control en ambos lados y solo en Planta.
6. Entregar el resumen de Valorización, el archivo de verificación A Montar y el informe.

## 1. Regla de ERP por bodega

| Familia | Almacén | Planta |
|---|---|---|
| MP | Cant.Alm | Cant.PLd + Cant.PLr |
| PP con Control | C.Alm | C.PLd + C.PLr |
| PP sin Control | 0 | C.Alm + C.PLd + C.PLr |

Proveedor y ZA quedan fuera, como hoy. El total de la referencia no cambia.

**Inventario cerrado:** guardo la regla usada en cada inventario (campo nuevo en el inventario: 1 = regla anterior, 2 = regla nueva). "Semestral 2026-1" queda en 1; "Prueba" y los inventarios futuros en 2. Valorización, auditorías y el libro de Excel leen la regla del inventario que se está viendo. Antes y después del cambio comparo la Valorización completa de "Semestral 2026-1" fila por fila; debe ser idéntica.

## 2. Ubicaciones de PP con Control

- Una PP con Control puede tener ubicaciones en Almacén y en Planta, como la MP. La PP sin Control sigue forzada a Planta.
- Importador TERCOL: PP con Control aceptada en la hoja Almacen y en Produccion; PP sin Control en Almacen sigue siendo error.
- Crear ubicación, Agregar referencia, buscar ubicación existente, fusionar referencia creada y ajustes de cierre aplican la misma regla (un ajuste de cierre de PP con Control en Planta deja de ser error).
- Admin Planta ve las PP con Control que tengan ubicación o saldo en Planta; también en "Ver como".
- Unicidad sin cambios: una ubicación por referencia + bodega de auditoría + bodega física.
- Carga ERP: quitar el Control a una PP con ubicaciones sigue bloqueado; la vista previa muestra el reparto Almacén / Planta con la regla nueva.

## 3. Datos existentes en "Prueba"

- Las PP con Control con saldo en Planta cuyo estado de Planta sea "no aplica" pasan a pendiente, ronda 1, con registro en la auditoría.
- Las que tengan saldo solo en Planta y ninguna ubicación en Almacén dejan de contar como pendientes de Almacén.
- Las ya auditadas o con cierre forzado en Almacén cuyo ERP de Almacén cambie no se reabren: te entrego la lista (referencia, ERP anterior, ERP nuevo de Almacén y Planta, validado). Tú decides.
- "Semestral 2026-1" no se toca.

## 4. Pantallas que pasan a ERP de la bodega (el total queda como dato adicional)

- **Críticos:** ERP de la bodega en conflicto; "ERP total" en pequeño.
- **Exportar conteos:** la columna ERP pasa a ser la de la bodega de cada fila; columna nueva "ERP total".
- **Gestión de Ubicaciones:** contador, filtro y descarga "con saldo ERP sin ubicación" por bodega. Una MP o PP con Control con saldo en Planta y sin ubicación en Planta cuenta como "sin ubicación en Planta" aunque tenga ubicación en Almacén. La descarga trae bodega, ERP de la bodega y ERP total.
- **Menú:** "Referencias sin ubicación" con el mismo cálculo; el admin ve las de su bodega.
- Reviso el resto de usos del ERP total. Los que encontré fuera de estos son solo la carga de la maestra, que no compara.

## 5. Aviso de referencia compartida

- **Transcripción y Auditoría:** en cada ubicación de una referencia que tenga otra ubicación activa en otra bodega física de la misma bodega de auditoría: "Compartida con Bodega 4 · punto AJ · líder X · C1 ✓ C2 pendiente". Solo estado de las rondas; ninguna cantidad ni ERP llega al líder.
- **Auditoría y Gestión Operativa:** filtro e indicador "Esperando otra ubicación" para las referencias que ya tienen los conteos de la ronda en una ubicación y les falta otra. Usa la misma condición con la que la validación decide esperar.
- **Planilla impresa** (individual y masiva): marca "Compartida (n ubicaciones)".
- La validación no cambia, salvo el punto de saldo sin ubicación.

## 6. Verificación

- Pruebas automáticas nuevas: la regla (MP, PP con Control en ambos lados, solo Almacén, solo Planta, PP sin Control, y regla anterior para inventario cerrado), "sin ubicación por bodega", y el texto y la condición del aviso. Las 167 actuales deben seguir pasando.
- En una operación que se deshace, sobre "Prueba":
  - AESTRIADAT con ubicaciones en Almacén y Planta, conteos 13.903 y 723: ambas bodegas auditadas sin descuadre.
  - AESTRIADAT solo con la ubicación de Almacén: Almacén auditada, Planta pendiente por saldo sin ubicación, A Montar bloqueado por ella.
  - AL372 (MP): Almacén 796,15 y Planta 2,66, sin cambio.
  - PP sin Control en la hoja Almacen: sigue rechazada.
  - Líder: el aviso de compartida no trae cantidades ni ERP.
- Valorización de "Semestral 2026-1" idéntica antes y después.
- En pantalla, con la cuenta de prueba: Valorización, A Montar (CANTIDAD ALMACEN / CANTIDAD PLANTA), Carga ERP, Críticos, Gestión de Ubicaciones, menú, transcripción, Auditoría y planilla; y "Ver como" Admin Planta y líder.
- Huella de lo protegido igual antes y después de limpiar y regenerar.

## Entrega

- Resumen de Valorización por bodega y familia con la regla nueva, comparado con el anterior.
- Archivo de verificación A Montar (marcado como no apto para subir al ERP).
- Lista de las 22 PP con Control con su ERP anterior y nuevo por bodega, y la lista de auditadas con ERP anterior si queda alguna.
- Regla actualizada en AGENTS.md y en la memoria (Carga ERP, ubicaciones únicas, simulación).

## Detalles técnicos

- Migración 1: `inventories.regla_erp smallint not null default 2`; los inventarios cerrados quedan en 1. `erp_bodega_ctl` gana una versión con `_regla`; la de 7 argumentos queda como regla nueva. `valorizacion_bodega_base` y `locations_bodega_view` (se mantiene `security_invoker`) pasan la regla del inventario.
- Migración 2: `locations_pp_bodega` fuerza solo PP sin Control; `crear_referencia_y_ubicacion`, `buscar_ubicacion_existente`, `fusionar_referencia_creada`, `previsualizar_ajustes_cierre`, `ubicaciones_importar` y la vista previa de Carga ERP dejan de derivar la bodega del Control para PP con Control.
- `validate_bucket`: la rama "sin ubicaciones y ERP > 0" deja la bodega en `pendiente` en vez de `auditado`. Nada más cambia en la validación; no se toca la suma de ubicaciones inactivas.
- RPC nuevas de solo lectura, con `rechazar_lider_proveedores()` y registradas en `RPC_LECTURA`: `referencias_sin_ubicacion(_inventory_id, _bodega)` (sin costos) y `ubicaciones_compartidas(_inventory_id)` (bodega física, punto, líder, rondas contadas, validada, bandera `esperando`; sin cantidades). El supervisor recibe solo las referencias donde tiene ubicaciones.
- Cliente: `src/lib/bodegaAuditoria.ts` (PP con Control permitida en ambas bodegas; propia de Planta si tiene saldo o ubicación allí), `valorizacionExport.ts` (`erpBodegaCtl` con la regla del inventario, celdas base y fórmulas), `ajustesCierre.ts`, `referenciaNueva.ts`, `ConteoRound` / `GroupedTranscriptionTab` (filtro por bodega de la ubicación), `Criticos`, `CriticalReferenceCard`, `useExportToExcel`, `GestionUbicacion`, `UnifiedDashboard`, `AuditoriaBodegaTable`, `GestionOperativa`, `PrintableSheet`, `BulkPrintableSheets`; lógica pura nueva en `src/lib/compartidas.ts` con sus pruebas.
- `simulacion_generar`: muestra de Planta con PP con Control (ambos lados y solo Planta), un caso con ubicación solo en Almacén, y cálculo del ERP con la regla del inventario.

## Ideas opcionales (no incluidas)

- Que el libro de Valorización tome sus cantidades base directamente del cálculo oficial por bodega, para que no exista una segunda copia de la regla en el Excel.
- Que los indicadores de Auditoría Almacén / Planta cuenten las validadas en cero, como ya hace PT.
