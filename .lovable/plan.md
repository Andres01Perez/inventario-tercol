# Crear una referencia nueva durante el conteo

## Qué podrá hacer cada rol

| Rol | MP/PP | PT |
|---|---|---|
| Superadmin | Cualquier bodega | Cualquier piso |
| Admin MP | Solo Almacén | Cualquier piso |
| Admin PP | Solo Planta | Cualquier piso |
| Supervisor | Elige la bodega | Solo los pisos que tiene asignados |
| Visualizador | No ve el botón y el servidor lo rechaza | Igual |

Siempre con el inventario abierto.

## Lo que encontré al revisar y cómo lo resuelvo

- La maestra MP/PP no tiene campo de descripción (la de PT sí). Se agrega para poder guardar la que se pide al crear.
- Las 780 referencias MP actuales tienen Control con candado, y el Admin MP solo ve referencias con Control. Si una MP nueva quedara sin Control, el Admin MP no la vería. Por eso **toda MP nueva se crea con candado**; en PP se aplica lo pedido (candado si se encontró en Almacén, vacío si se encontró en Planta).
- Gestionar Ubicaciones no tiene un selector de referencias, sino un buscador sobre la lista. La opción "Crear referencia nueva 'TEXTO'" aparecerá cuando la búsqueda no dé resultados.
- Maestra PT hoy solo muestra totales, no una lista de referencias. Se agrega una tabla con las creadas en conteo en lugar de un filtro.
- El "Agregar Referencia" actual guarda la ubicación y el conteo en dos pasos, usa la ronda general de la referencia y no valida al final. Se corrige (punto 2).
- Importar Maestra PT borra toda la maestra PT del inventario antes de cargar, y con ella sus ubicaciones. Una referencia creada en conteo se perdería al reimportar. Se protege: los importadores de maestra (PT y MP/PP) conservan las referencias creadas en conteo. En MP/PP confirmaré primero cómo reemplaza hoy antes de tocarlo.

## 1. MP/PP: crear referencia y ubicación en un solo paso

Función de servidor `crear_referencia_y_ubicacion`, todo o nada:

- Rechaza si el rol es visualizador o no hay rol, si el inventario no está abierto, o si el rol no puede crear en esa bodega.
- Normaliza la referencia: mayúsculas, sin espacios al inicio o al final, espacios repetidos reducidos a uno.
- Si la referencia ya existe (sin distinguir mayúsculas) no la crea y sigue con el flujo normal sobre la existente.
- Si no existe, la crea con: familia elegida, descripción, ERP en 0, costo vacío, origen "creada en conteo", quién y cuándo. Queda en ronda 1 / pendiente en su bodega.
- Crea la ubicación respetando "una referencia por bodega física": si ya existe allí, no crea otra y devuelve la existente (mismo aviso de hoy). Se asigna al administrador de la bodega; si quien crea es supervisor, queda como líder.
- Si se digita cantidad: guarda el conteo en la ronda de esa bodega (Almacén o Planta), un solo conteo por ubicación y ronda. Mientras la bodega esté en ronda 1 se respeta si se está capturando conteo 1 o conteo 2, igual que en el registro sobre ubicación existente.
- Ejecuta la validación automática habitual.
- Deja registro en la bitácora y en el historial de la referencia.

## 2. Corregir "Agregar Referencia" para referencias que ya existen

El formulario actual pasa a usar la misma función, sin el paso de crear la referencia. Queda en una sola operación, con la ronda de la bodega y con validación al final.

## 3. PT

- Función `crear_referencia_pt_y_ubicacion`: crea la referencia en la maestra PT (referencia, descripción, ERP 0, origen) si no existe, y la ubicación (piso, PRODC, UBIC, línea, U.E). Si ya existe una ubicación con la misma referencia + piso + PRODC + UBIC + línea, no crea otra. Conteo 1 opcional y luego la validación PT habitual.
- La ubicación queda asignada al supervisor de ese piso.
- Botón "Agregar Referencia" en la captura PT, que hoy no existe.

## 4. Formularios

En Agregar Referencia (captura MP/PP y PT) y en Gestionar Ubicaciones:

- Cuando la búsqueda no encuentra la referencia, aparece "Crear referencia nueva 'TEXTO'".
- Pide Familia (MP/PP; no aplica en PT), Descripción y los mismos campos de ubicación y cantidad. La bodega disponible depende del rol.
- Antes de guardar muestra hasta 5 referencias parecidas de la maestra ("¿Quisiste decir…?"), cada una seleccionable para usarla en lugar de crear.
- Exige marcar "Confirmo que es una referencia nueva".

## 5. Control del superadmin

- Inventario MP e Inventario PP: filtro "Creadas en conteo" y badge en cada fila creada, con quién y cuándo. Costo, Control y descripción se completan con la edición que ya existe.
- Maestra PT: tabla de referencias creadas en conteo.
- Fusionar con una referencia existente (misma familia):
  - Las ubicaciones, conteos y cantidades validadas pasan a la referencia existente; la nueva se elimina; queda registro en el historial y la bitácora, con la foto anterior.
  - En PP las ubicaciones quedan en la bodega que indique el Control de la referencia existente.
  - Si la referencia existente ya tiene ubicación en la misma bodega física, la fusión de ese caso se rechaza con explicación, para no sobrescribir conteos; el superadmin lo resuelve a mano.
  - Si la referencia existente está pendiente o en conflicto, se revalida. Si ya está auditada no se revalida sola: se avisa que su cantidad a montar aumentó.
  - Confirmación escrita antes de ejecutar.
- Auditoría (Almacén y Planta, y PT) y Valorización: badge "Nueva · sin costo" en las creadas en conteo; pasa a "Nueva" cuando se le carga costo.

## Lo que no se toca

Las reglas de validación (`validate_bucket`, `auto_close_c4`, `erp_bodega_ctl`), los conteos existentes y la regla de ubicación única recién creada.

## Detalles técnicos

- Migración:
  - `inventory_master`: columnas `descripcion text`, `origen text`, `creada_por uuid`, `creada_at timestamptz`. `pt_master`: `origen`, `creada_por`, `creada_at`.
  - RPC `crear_referencia_y_ubicacion(_inventory_id, _referencia, _familia, _bodega, _ubicacion, _punto, _descripcion, _cantidad, _round default null)` y `crear_referencia_pt_y_ubicacion(...)`, `SECURITY DEFINER`, `search_path` fijo, ejecución solo para usuarios autenticados y rol verificado dentro. Bloqueo por referencia (`pg_advisory_xact_lock`) para que dos personas no la creen a la vez.
  - RPC `referencias_parecidas(_inventory_id, _texto, _tipo)` con `pg_trgm` (ya instalado), máximo 5.
  - RPC `fusionar_referencia_creada(_inventory_id, _referencia_nueva, _referencia_destino)` y su equivalente PT, solo superadmin.
- Los RPC reutilizan `get_bodega_admin`, `validate_and_close_round` y `pt_validate_and_close_round` sin modificarlos; el trigger de ubicación única sigue siendo la última barrera.
- Frontend: lógica de normalización y permisos por rol en `src/lib/referenciaNueva.ts` con pruebas (normalización, bodegas permitidas por rol, Control según familia y bodega); formulario compartido para MP/PP; `AddLocationDialog`, `PtTranscriptionTab`, `GestionUbicacion`, `InventarioMP`, `InventarioPP`, `MaestraPT`, `AuditoriaBodegaTable`, `AuditoriaPtTable`, `ValorizacionPanel`; importadores de maestra.
- El badge en Auditoría y Valorización se arma con la lista de referencias creadas (consulta ligera), sin cambiar las funciones de valorización.
- Verificación: prueba en la base real dentro de una operación que se cancela (crear MP, PP en cada bodega y PT; referencia ya existente; ubicación repetida; fusión), como se hizo con la depuración.
