# Exportar Valorización con la estructura de «Inventario Organizado»

Cambiar el botón **Exportar Excel** de Dashboard Auditoría → Valorización para que entregue un libro con la misma estructura del archivo anexo. Solo cambia el archivo exportado; la pantalla, los cálculos de valorización, las validaciones y los conteos no se tocan.

## Lo que encontré en el archivo anexo

El libro tiene 8 hojas:

```text
MP (ALMACEN)   PP (ALMACEN)   MP (PLANTA)   PP (PLANTA)      <- valorización, una fila por referencia
CONTEOS ALMACEN MP   CONTEOS ALMACEN PP   CONTEOS PLANTA MP   CONTEOS PLANTA PP   <- datos que alimentan las fórmulas
```

- Cada hoja de valorización lista TODAS las referencias de la maestra de esa familia (780 MP, 1.771 PP), con los datos del ERP y fórmulas que buscan los conteos en su hoja CONTEOS.
- A la derecha lleva un cuadro con los cuatro totales: TOTAL INV INIC, TOTAL INV A MONT, COSTO DIF NEGATIVA y COSTO DIF POSITIVA.
- Encabezados con color (rosado para datos ERP y DIF, verde para CONTEO1–4 y el cuadro de totales), primera fila fija, filtro activo y DIF VALOR en rojo cuando es negativo.
- Las hojas CONTEOS tienen las mismas 15 columnas que ya exporta la pantalla Exportar Conteos.

## Hojas y columnas que se generarán

**MP (ALMACEN)**: Referencia, Control, CostoU, Cant.Alm, Cant.PLd, Cant.PLr, Cant.ZA, Cant.ProvD, Cant.ProvR, Cant.T, Costo.T, CONTEO1–4, DIF1–4, RESULTADO C1, A MONTAR, CANT A MONTAR, VALOR INV A MONTAR, DIF CANT, DIF VALOR + cuadro de totales.

**MP (PLANTA)**: igual, con la columna CANT (= Cant.PLd + Cant.PLr) después de Cant.PLr; las diferencias se calculan contra CANT.

**PP (ALMACEN)**: Referencia, Control, MP, MO, Servicio, Costo.U, Can.Alm, Aux. Alm, Cant.PLd, Cant.PLr, Cant.ZA, Cant.Prov, Cant.Total, Costo.T, CONTEO1–4, DIF1–4, RESULTADO C1, A MONTAR, CANT A MONTAR, VALOR INV A MONTAR, DIF CANT, DIF VALOR + cuadro de totales.

**PP (PLANTA)**: igual, con la columna CANT en lugar de Aux. Alm.

**CONTEOS ALMACEN MP / PP y CONTEOS PLANTA MP / PP**: REFERENCIA, TIPO, BODEGA, ERP, CONTEO1–4, DIF1–4, RESULTADO, A MONTAR, CANT A MONTAR.

Se conservan las fórmulas del archivo (búsqueda de conteos, DIF, VALOR INV A MONTAR, DIF CANT, DIF VALOR y totales), los colores de encabezado, anchos de columna, formatos de número y moneda, fila fija y filtro.

## Regla del ERP en las hojas PP (según tu respuesta)

Las hojas PP usan la regla Control del aplicativo, para que los totales coincidan con el Dashboard:

- Referencia controlada (candado): todo su ERP (Almacén + PLd + PLr) va en PP (ALMACEN) y 0 en PP (PLANTA).
- Referencia no controlada: todo su ERP va en PP (PLANTA) y 0 en PP (ALMACEN).

Ese valor se escribe en la columna auxiliar que ya trae tu archivo («Aux. Alm» en Almacén y «CANT» en Planta), y DIF1–4, DIF CANT, DIF VALOR y TOTAL INV INIC se calculan contra esa columna. Las cantidades originales del ERP (Can.Alm, Cant.PLd, Cant.PLr) se muestran sin alterar.

## Diferencias respecto al archivo anexo

1. **CANT A MONTAR** será la cantidad a montar oficial del aplicativo (lo validado, incluidos ajustes de cierre). Así los cuatro totales de cada hoja cuadran con las tarjetas del Dashboard.
2. **A MONTAR** (CONTEO1…CONTEO4) se escribe como valor tomado del aplicativo, no con la fórmula de tu archivo: esa fórmula compara contra columnas distintas en cada hoja (por ejemplo, en PP Almacén contra Cant.PLd) y daría resultados distintos a lo que el sistema validó.
3. El archivo se descarga como **.xlsx**. Tu anexo es .xlsm porque trae macros; las macros no se pueden generar desde el aplicativo.
4. Las hojas actuales «Resumen» y «Detalle» dejan de exportarse. Si las quieres conservar como hojas adicionales, dímelo.
5. El control de integridad que hoy bloquea el botón cuando faltan filas se mantiene.

## Detalles técnicos

- `src/lib/valorizacionExport.ts` (nuevo): construye el libro con `exceljs` (se agrega la dependencia; la librería `xlsx` actual no escribe colores ni formato condicional). Funciones puras para armar filas y fórmulas por hoja, más la escritura del archivo.
- Datos, todos paginados con `.range` y orden estable:
  - `inventory_master` del inventario seleccionado: columnas de cantidad y costo (`cant_alm_mp/pp`, `cant_pld`, `cant_plr`, `cant_za`, `cant_prov_d/r/pp`, `cant_t_mp`, `cant_total_pp`, `costo_u_mp/pp`, `mp_costo`, `mo_costo`, `servicio`, `costo_t`, `control`).
  - Filas de `valorizacion_bodega` ya cargadas (ERP por bodega con `erp_bodega_ctl`, `cant_a_montar`, origen).
  - Conteos por referencia y bodega: extraer a `src/lib` la lógica que hoy arma las pestañas Almacén/Planta en `ExportarConteos.tsx` y reutilizarla, sin cambiar su resultado.
- Fórmulas: `XLOOKUP` hacia las hojas CONTEOS, `SUMPRODUCT` para los totales (equivalente a la fórmula matricial del anexo, sin necesidad de Ctrl+Shift+Enter) y `SUMIF` para diferencias negativa y positiva. Cada celda con fórmula lleva también su valor calculado para que se vea aun sin recalcular.
- `ValorizacionPanel.tsx`: el botón llama al nuevo exportador, con estado «Generando…» mientras carga los datos.
- Pruebas (`bun:test`): columnas y orden por hoja, regla Control en PP, y que la suma de cada hoja coincida con `valorizacion_resumen`.
- Sin migraciones ni cambios en la base de datos.

## Verificación

Generar el archivo con datos reales del inventario abierto, abrirlo y comparar los cuatro totales de cada hoja contra las tarjetas del Dashboard y contra el número de referencias de la maestra.
