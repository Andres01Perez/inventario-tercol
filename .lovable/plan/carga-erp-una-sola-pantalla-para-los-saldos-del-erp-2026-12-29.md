# Carga ERP: una sola pantalla para los saldos del ERP

## Lo que encontré hoy

- Los tres importadores leen solo la primera hoja del Excel.
- "Importar Maestra" en modo reemplazo borra desde el navegador las ubicaciones y la maestra de la familia, paso a paso y sin transacción. "Maestra PT" borra la maestra PT y la vuelve a cargar.
- "Importar Maestra" en modo inventario nuevo cierra el inventario abierto y crea el nuevo; no copia costos.
- No existen todavía las tablas `erp_cargas`, `erp_carga_detalle`, `erp_saldos_excluidos`, `referencia_alias` ni el bucket `erp-cargas`.
- "Prueba" tiene hoy 801 MP, ninguna PP, ninguna PT, sin ubicaciones ni conteos. "Semestral 2026-1" está cerrado.
- "Importar saldos NAGO" empareja proveedores por código; la hoja PROVEEDORES solo trae el nombre.
- El archivo de ejemplo no está en el proyecto: lo necesito para la verificación del punto 8.

## Pantalla

Nueva tarjeta **Carga ERP** en Administración (solo superadmin), ruta `/superadmin/carga-erp`.

```text
1. Archivo + fecha de corte + modo
2. Previsualización por pestañas
   Resumen · Errores · Advertencias · Cambios · Proveedores · Conciliación
3. Aplicar (escribiendo CARGAR)
4. Historial de cargas · Revertir última carga
```

- **Archivo:** un Excel con las hojas MP, PP, PT y PROVEEDORES / PROVEDORES en cualquier combinación, reconocidas por nombre sin mayúsculas ni tildes. Hojas con otro nombre se listan como ignoradas.
- **Fecha de corte del ERP:** obligatoria.
- **Modo:** "Inventario nuevo" (pide nombre y fecha) o "Actualizar ERP del inventario abierto".
- **Ayuda fija "Para qué sirve cada dato"** con la tabla del punto 6, sin cambiar ninguna regla.

## Lectura y reglas de calidad

- **PP sin encabezado en la columna B:** se lee como Control por posición. No vacío = controlada. Si la hoja trae un encabezado "Control", se usa ese. Si no hay ni lo uno ni lo otro, error bloqueante de toda la hoja PP.
- **Totales:** Cant.T de MP contra Alm + PLd + PLr + ZA + ProvD + ProvR, y C.Total de PP contra Alm + PLd + PLr + ZA + Proveedor, con tolerancia 0,05. Solo advierte.
- **Hoja PROVEEDORES:** se ignoran las filas sin referencia y el pie "Fin de la consulta".
- **Proveedor:** se empareja por nombre o alias contra el catálogo global. Los nuevos se crean solo si se marcan en la pestaña Proveedores; también se pueden emparejar con uno existente, y el nombre queda como alias.
- **Referencia fuera de la maestra:** cada fila exige Emparejar (con sugerencias; queda guardada como equivalencia), Crear (familia y descripción) o Excluir (motivo obligatorio).
- **Tipo distinto a la maestra:** manda la familia de la maestra, con advertencia.
- **Proveedores excluidos y filas de Tipo PT:** no entran a la Zona Proveedores; se guardan como saldos fuera de auditoría.
- **Códigos que están en MP/PP y en PT:** solo advertencia.
- **Bloquean:** referencia vacía o repetida en una hoja, número inválido o negativo, Control de PP no encontrado, misma referencia en MP y PP, inventario cerrado, fila de PROVEEDORES sin resolver, y Control de PP que cambia con ubicaciones o conteos (salvo "mantener el Control actual").

## Modos

**Inventario nuevo**
- Cierra el inventario abierto (como hoy) y crea el nuevo, todo en la misma operación.
- Costos: por cada referencia se copian del inventario más reciente que la tenga. Se listan las referencias sin costo, con descarga, para completarlas en "Actualizar costos".

**Actualizar ERP del inventario abierto**
- Solo cambia: Control, Cant.Alm, PLd, PLr, ZA, ProvD, ProvR, Proveedor, Cant.T, C.Total, la cantidad ERP de PT y los saldos de la Zona Proveedores.
- No borra ni cambia maestra, ubicaciones, conteos, validaciones, ajustes de cierre, costos ni referencias creadas en conteo.
- Referencias nuevas se insertan. Las que ya no vienen quedan con ERP 0 y la marca "no viene en ERP". Aplica solo a las hojas que trae el archivo: si no viene la hoja PT, PT no se toca.
- Referencias auditadas o con cierre forzado cuyo ERP cambia: se listan y no se revalidan. Después de aplicar se ofrece "Revalidar pendientes y en conflicto" con las funciones que ya existen.

## Previsualización

- **Resumen:** referencias y suma de cada columna por hoja, contra el inventario abierto. PP controladas y no controladas, contra las actuales. "ZA (no auditado)": referencias y unidades.
- **Errores** y **Advertencias:** con hoja, fila y referencia; descargables.
- **Cambios:** nuevas, que desaparecen, ERP que cambia por bodega, Control que cambia, y auditadas con ERP distinto.
- **Proveedores:** emparejamientos, proveedores nuevos por confirmar y resoluciones pendientes.
- **Conciliación:** por referencia, maestra contra la suma de la hoja PROVEEDORES con el detalle por proveedor; saldos fuera de auditoría (excluidos, PT en proveedor, excluidas a mano).
- **Aplicar** se habilita sin errores, con todo resuelto y escribiendo CARGAR.

## Aplicar, historial y reversión

- Una sola operación, todo o nada. El archivo original se sube antes al bucket privado y su ruta queda en la carga.
- Queda registrado: la carga (modo, archivo, fecha de corte, usuario, totales por hoja, conciliación), el detalle campo por campo con valor anterior y nuevo, los saldos fuera de auditoría y una entrada en el historial general.
- **Historial de cargas** del inventario, con descarga del archivo original y del detalle de cambios.
- **Revertir última carga:** restaura solo los campos ERP y los saldos de proveedores. Se rechaza si hay una carga posterior o si algún campo fue editado después. Las referencias que la carga insertó no se borran: quedan con ERP 0 y "no viene en ERP".

## Pantallas anteriores

- Importar Maestra, Maestra PT e Importar saldos NAGO muestran un aviso con enlace a Carga ERP.
- En Importar Maestra, "Reemplazar familia" queda deshabilitado cuando el inventario ya tiene ubicaciones o conteos.
- "Actualizar costos" no cambia.

## Decisiones que tomé y puedes cambiar

1. **Código de proveedores nuevos:** la hoja no trae código y el catálogo lo exige. Uso el nombre como código provisional, editable en Administración → Proveedores.
2. **Reversión de "Inventario nuevo":** no se ofrece, porque no hay valores anteriores que restaurar. La reversión aplica a las cargas de "Actualizar ERP".
3. **Equivalencias de referencia:** las usan Carga ERP e Importar conteos de la Zona Proveedores. Los importadores de ubicaciones y de costos quedan como están; los conecto si lo pides.
4. **Fórmula de los totales:** la de arriba. La confirmo contra el archivo de ejemplo (deben salir 7 MP y 1 PP descuadradas).
5. **Bloqueo de "Reemplazar familia":** lo hago en la pantalla. El borrado sigue existiendo solo para inventarios sin ubicaciones ni conteos.

## Detalles técnicos

**Base de datos (una migración)**
- `referencia_alias` (alias normalizado único, referencia, familia, creado_por): global, sin inventario.
- `erp_cargas` (inventory_id, modo, archivo, fecha_corte, creado_por, totales jsonb, conciliacion jsonb, estado, revertido_por, revertido_at).
- `erp_carga_detalle` (carga_id, tabla, referencia, proveedor_id, familia, campo, valor_anterior, valor_nuevo, insertada); solo campos que cambian.
- `erp_saldos_excluidos` (inventory_id, carga_id, proveedor, referencia, tipo, disponible, reservada, total, motivo).
- Columna `erp_ausente boolean` en `inventory_master`, `pt_master` y `prov_inventario`.
- Lectura para superadmin y visualizador; escritura solo por funciones. Permisos explícitos por tabla.
- Bucket privado `erp-cargas` con políticas de subida y lectura para superadmin.
- Funciones SECURITY DEFINER, solo superadmin:
  - `resolver_referencia(_inventory_id, _texto)`: maestra y luego `referencia_alias`.
  - `erp_carga_previsualizar(_inventory_id, _modo, _datos)`: comparación con el inventario, cambios, conciliación y pendientes; no escribe.
  - `erp_carga_aplicar(_modo, _inventory_id, _nuevo, _fecha_corte, _archivo, _datos, _resoluciones, _confirmacion)`: repite las validaciones bloqueantes, crea el inventario si corresponde, copia costos, aplica, guarda detalle y registra en `audit_logs`.
  - `erp_carga_revertir(_carga_id, _motivo)`.
- `prov_previsualizar_conteos` y `prov_importar_conteos` pasan a resolver referencias con `resolver_referencia`.
- No se tocan `validate_bucket`, `erp_bodega_ctl`, `valorizacion_bodega` ni `prov__validar`. Las referencias nuevas de la hoja PROVEEDORES se crean con `prov__crear_referencia`.

**Código**
- `src/lib/erpCarga.ts`: lectura de las 4 hojas y reglas internas del archivo (Control por posición, totales, duplicados, pie, cruces MP/PP/PT); modelo puro.
- `src/lib/erpCarga.test.ts`: una prueba por regla del punto 2.
- `src/hooks/useErpCarga.ts`, `src/pages/superadmin/CargaErp.tsx` y componentes en `src/components/erp/`.
- Ruta en `App.tsx`, tarjeta en `UnifiedDashboard.tsx`, avisos en las tres pantallas anteriores.
- Regla nueva en `AGENTS.md` y memoria del proyecto.

## Verificación en "Prueba"

Con el archivo de ejemplo (MP 802, PP 2.123, PT 386, PROVEDORES 386 filas):
- 886 PP controladas conservan su Control.
- Suma por columna igual a la del archivo.
- 7 MP y 1 PP con total descuadrado, 3 referencias de proveedor fuera de la maestra, CTUBONPALET con tipo distinto, 38 diferencias en la conciliación.
- VENTASS y las filas PT de proveedores en `erp_saldos_excluidos`.
- Segunda carga del mismo archivo: cero cambios.
- Con ubicaciones, conteos y costos de ejemplo creados antes: quedan idénticos después de actualizar el ERP. Los datos de ejemplo se borran al final.

**Necesito el archivo de ejemplo** para esta verificación; sin él construyo todo y lo pruebo con un archivo armado con los mismos casos.
