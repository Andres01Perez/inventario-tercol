# Zona Proveedores: circuito propio para MP y PP en poder de proveedores

## Lo que encontré hoy

- No existe ninguna tabla `prov*` ni `proveedores`, y no hay ningún espacio de archivos creado.
- La maestra ya trae el saldo de proveedores: MP en `cant_prov_d` + `cant_prov_r`, PP en `cant_prov_pp`. En "Semestral 2026-1" hay 23 MP y 51 PP con saldo; en "Prueba", 113 MP.
- "Semestral 2026-1" está **cerrado**; el único inventario abierto es "Prueba".
- La maestra no tiene columna de unidad de medida.
- `crear_referencia_y_ubicacion` exige bodega (Almacén/Planta) y ubicación, así que no sirve tal cual para una referencia que solo está donde un proveedor.
- El listado actual `conteos_proveedor` (hoja PROVEEDORES de "Exportar A Montar") está vacío.

## Decisiones que tomé (dime si alguna cambia)

1. **Carga histórica en inventario cerrado.** La carga histórica (solo superadmin) podrá hacerse también sobre un inventario cerrado, porque solo escribe en las tablas nuevas de proveedores y no toca maestra, ubicaciones ni conteos. En un inventario cerrado no se podrán crear referencias nuevas, solo emparejar con existentes. Todo lo demás (captura, importación normal) exige inventario abierto.
2. **Unidad de medida.** Como la maestra no tiene U.M., la unidad se guarda en la zona de proveedores. La advertencia "U.M. distinta" compara contra la unidad ya registrada para esa referencia en la zona; cuando difiere, se exige el factor de conversión.
3. **Crear referencia desde la importación.** Nueva función hermana `prov_crear_referencia` con las mismas reglas del flujo actual (hasta 5 parecidas, check "Confirmo que es una referencia nueva", nace con ERP 0, sin costo, origen "creada en conteo", MP con candado en Control) pero sin crear ubicación en Almacén/Planta.
4. **Exportar A Montar.** La hoja PROVEEDORES y `conteos_proveedor` quedan como están. Alimentarla desde lo validado en esta zona queda como idea opcional.
5. **Supervisores no ven el ERP** en la captura (regla vigente del app); admins, superadmin y visualizador sí.
6. **Planilla para proveedor.** No tengo el archivo original de la plantilla de la empresa; la armaré con las posiciones que describiste. Si subes el archivo real, la dejo idéntica.

## Etapa 1 — Datos y reglas

Tablas nuevas, todas con fechas de creación/actualización:

- `proveedores`: código ERP (único), nombre, tipo (externo/interno), activo, alias.
- `prov_excluidos`: lista "no son proveedores", sembrada con VENTASS y VENTASMP, editable.
- `prov_inventario`: inventario, proveedor, referencia, familia, U.M., ERP disponible, reservada y total (calculado), fecha de corte, factor U.M. (1 por defecto), estado, ronda (1–3), origen. Única por inventario + proveedor + referencia.
- `prov_sesiones`: inventario, proveedor, fecha de corte, fecha de inventario, hora inicio/fin, tipo de inventario, delegados y archivo de soporte. Una por inventario + proveedor + fecha de corte.
- `prov_conteos`: una fila por referencia-proveedor y ronda (1 Proveedor, 2 TERCOL, 3 TERCOL), cantidad >= 0, quién registró, observación.
- `prov_validado`: una por referencia-proveedor: cantidad ya convertida, ronda, motivo, soporte, quién validó.
- `prov_asignaciones`: proveedor + líder (único).
- Espacio privado de archivos `prov-soportes` para los soportes de sesión y de validación manual.

Accesos:

- Superadmin: todo. Visualizador: solo lectura.
- Supervisor, Admin MP y Admin PP: ven y capturan únicamente en sus proveedores asignados.
- Nadie escribe directo en inventario, conteos ni validado: solo por funciones del servidor que revisan rol, asignación e inventario abierto.

Regla de validación `prov_validar`:

```text
ERP = 0 y sin conteos        -> n/a
Solo C1                      -> pendiente (ronda 2)
C1 y C2:
  C1 = C2                    -> auditado con C2      motivo 'C1=C2'
  C2 x factor = ERP total    -> auditado con C2      motivo 'C2=ERP'
  si no                      -> conflicto (ronda 3)
C3 presente                  -> auditado con C3      motivo 'C3 definitivo'
Cantidad validada = conteo x factor U.M.   (el cero es válido)
```

Acciones de superadmin, todas con registro en el historial: Re-validar, Reabrir (motivo), Validar manualmente (motivo y soporte obligatorios), Cerrar forzado (último conteo C3→C1, motivo).

## Etapa 2 — Importar saldos NAGO

- Excel con id, idproveedor, proveedor, ref, tipo, disponible, reservado; la fecha de corte se elige en pantalla.
- Vista previa obligatoria: referencias fuera de la maestra, proveedores nuevos, filas en 0, excluidos y totales por proveedor.
- Al aplicar (una sola transacción): crea o actualiza proveedores por código ERP y los campos ERP de `prov_inventario`. No toca conteos existentes.
- Tarjeta de control en Inventario Proveedores: por referencia, suma del ERP de la zona contra la maestra (MP: prov D + prov R; PP: prov PP), con la lista de diferencias.

## Etapa 3 — Importar conteos

- Detecta el formato: plantilla "REGISTRO DE INVENTARIO A PROVEEDORES" (hojas Conteo Proveedor y Control TERCOL, con las posiciones que indicaste) o archivo plano consolidado.
- De Control TERCOL toma disponible/reservada/total solo cuando la referencia coincide fila por fila; si no, la ignora y lo advierte.
- Bloquean: referencia fuera de la maestra (Emparejar con sugerencias o Crear), proveedor desconocido (emparejar por alias, y se guarda el alias), proveedor + referencia repetidos, cantidad negativa o no numérica.
- Advierten: U.M. distinta (exige factor), tipo distinto a la familia, C3 igual al C2 de la fila siguiente, conteo 0 con ERP > 0.
- Al aplicar, en una transacción: sesión, inventario, conteos y validación.
- "Carga histórica" (solo superadmin): cierra con C3, si no C2, si no C1, motivo 'IMPORTADO: último conteo de la plantilla', origen "importado".
- Los errores usan el mismo panel detallado del cargador de ubicaciones (etapa, fila, detalle, copiar).

## Etapa 4 — Pantallas

- **Administración → Proveedores**: catálogo, alias, activo, lista de excluidos y asignación de líderes.
- **Inventario Proveedores**: proveedor, referencia, familia, U.M., ERP disponible/reservada/total, fecha de corte, costo, valor ERP; botones Importar saldos NAGO, Importar conteos y Planilla para proveedor.
- **Gestión Operativa → bloque Proveedores**: visible solo si el usuario tiene proveedores asignados (o es superadmin). Elige proveedor y sesión (o crea una), digita C1, C2 y C3, guarda fila por fila y valida al guardar. Buscador y orden A–Z. "Agregar Referencia" agrega una referencia de la maestra al proveedor o crea una nueva.
- **Auditoría Proveedores**: una fila por referencia × proveedor con ERP, C1, C2, C3, Validado, Desc. (und), Desc. ($), Estado y Ronda; signos y colores como en las otras auditorías; filtros por proveedor, estado, familia y descuadre; acciones de superadmin, historial y Exportar. N/A oculto como en las demás.
- **Planilla para proveedor**: un Excel por proveedor con las referencias que tienen saldo ERP, hojas Conteo Proveedor y Control TERCOL, que el mismo importador vuelve a leer.

## Etapa 5 — Verificación

- Pruebas automáticas: regla de validación (cada caso de la tabla de arriba y el cierre histórico), lectura de la plantilla y del archivo plano, cada bloqueo y advertencia, exclusión de VENTASS/VENTASMP, y que la planilla generada se pueda volver a importar.
- Prueba en la vista previa con el inventario "Prueba": importar saldos, importar conteos, capturar y validar, sin tocar "Semestral 2026-1".
- Comprobación de que los circuitos MP/PP/PT dan los mismos totales antes y después.

## Lo que no se toca

`validate_bucket`, `erp_bodega_ctl`, Valorización, Exportar A Montar, `conteos_proveedor` ni los circuitos MP/PP/PT. La zona no suma nada a Almacén ni a Planta.

## Detalles técnicos

- Migración: tablas con GRANT + RLS, funciones `is_superadmin` / `is_viewer` / `get_user_role` reutilizadas, y helper `prov_puede_capturar(_proveedor_id)`.
- RPC SECURITY DEFINER: `prov_guardar_conteo` (upsert + valida), `prov_validar`, `prov_revalidar`, `prov_reabrir`, `prov_validar_manual`, `prov_cerrar_forzado`, `prov_previsualizar_saldos` / `prov_importar_saldos`, `prov_previsualizar_conteos` / `prov_importar_conteos` (`_historica boolean`), `prov_crear_referencia`, `prov_agregar_referencia`, `prov_control_maestra`, `prov_captura` (sin columnas ERP para supervisor), `prov_auditoria` (paginable, ordenada).
- `erp_total` como columna generada; referencia validada contra `inventory_master` del mismo inventario dentro de las RPC.
- `audit_logs`: `master_reference` = referencia, `action_type` con prefijo `prov_`, proveedor y valores antes/después en `old_data` / `new_data`.
- Cliente: `src/lib/provParser.ts` (plantilla y plano), `src/lib/provValidacion.ts` (misma regla que el servidor, para la vista previa y las pruebas), `src/lib/provPlanilla.ts` (modelo de hoja + `exceljs` con carga diferida), `src/hooks/useProveedores.ts`; lecturas paginadas de 1.000 en 1.000.
- Rutas: `/superadmin/proveedores`, `/superadmin/inventario-proveedores`, `/superadmin/auditoria/proveedores`, `/gestion-operativa/proveedores`.
- Regla nueva en `AGENTS.md` y memoria del proyecto con la regla de validación y los permisos de la zona.

## Ideas opcionales

- Que la hoja PROVEEDORES de "Exportar A Montar" salga de lo validado en esta zona en lugar del listado importado.
- Agregar unidad de medida a la maestra para comparar contra ella.
- Incluir la zona en Valorización como una tercera bodega.
