# Simulación completa en "Prueba" (Valorización y Exportar A Montar)

## Estado actual comprobado
- "Prueba" está abierto; "Semestral 2026-1" está cerrado y no se toca.
- "Prueba" no tiene ubicaciones, conteos ni validaciones (MP/PP y PT en cero), ni ajustes de cierre ni "Proveedores para A Montar". Todas las referencias están en Pendiente, ronda 1.
- Maestra: 806 MP, 2.125 PP y 386 PT. Con saldo y costo: 154 MP solo en Almacén, 14 MP solo en Planta, 82 MP en ambas, 303 PP con Control, 431 PP sin Control.
- Zona Proveedores tiene 449 conteos y 4 referencias creadas ayer (NEUTRO3T, TIERRA3T, TIERRA24AL, NEUTRO24AL): quedan fuera de la muestra.
- Hay 14 líderes (incluidos Piso 1 a 4 PT), un Admin Almacén y un Admin Planta.

## Tres cosas que hoy no funcionan como las describes
1. **Críticos y "Cerrado forzado" ya no ocurren por el flujo normal.** Si C4 tampoco coincide, la app cierra sola la referencia como Auditada con el conteo más cercano al ERP ("cierre automático C4"). Nada llega a C5 ni a Críticos.
   - Propuesta: del 5 %, la mitad sigue el flujo real y termina como "cierre automático C4". La otra mitad la paso a C5 como única excepción hecha a mano, y la cierro con el paso real de Críticos, para que veas "Cerrado forzado" en pantalla y en el Excel.
2. **Exportar A Montar no excluye pendientes: si hay alguna, no descarga nada** y muestra la lista con el botón "Ir". En "Prueba" hay unas 1.160 referencias con saldo sin contar, así que el botón seguirá bloqueado después de la simulación.
   - Propuesta: no cambio esa regla. Compruebo que el bloqueo liste las pendientes simuladas y lleve a ellas, y genero aparte un archivo de verificación con las mismas filas que usaría el botón, para revisar cantidades y formato.
3. **PT no tiene costos**, por eso Valorización no lo muestra en pesos. El resumen de PT irá en unidades (ERP, validado, faltante, sobrante).

## Qué se construye
1. **Registro de la simulación**: lote, foto previa de cada referencia tocada y lista exacta de lo creado (ubicaciones, conteos, validaciones, referencias nuevas, asignación de pisos, historial).
2. **Generador** (lo ejecuto yo, no queda como botón): revisa que el inventario se llame "Prueba", esté abierto y no tenga otra simulación activa; si no, se detiene sin escribir. Todo o nada, con semilla fija.
3. **`simulacion_limpiar`**: solo superadmin, solo inventario abierto, todo o nada. Borra exactamente lo registrado y devuelve cada referencia a su foto previa. Si alguna referencia tocada tiene después ubicaciones o conteos que no son de la simulación, se detiene y las lista, sin borrar nada.
4. **Botón "Borrar simulación"** en Dashboard Auditoría: solo superadmin, solo si hay simulación activa, con confirmación escrita BORRAR. Deshabilitado en "Ver como".

## Cómo se simula (flujo real)
- **Ubicaciones**: con el importador de la plantilla TERCOL (el mismo de la pantalla), con bodega física, punto del catálogo, método y lío. Luego se marcan con observaciones = "SIMULACIÓN" y se asigna un líder existente de esa bodega.
- **Conteos**: se guardan como en la transcripción y después de cada ronda se llama a la validación automática. Estados, rondas, validaciones e historial los escribe la app, no la simulación.
- **Referencias creadas en conteo**: con la función real de "Agregar Referencia", con nombres `SIM-…`.
- **PT**: importador de la hoja PT, asignación de pisos a los líderes Piso 1 a 4 PT y las rondas propias de PT.
- **Actor**: la cuenta de superadmin de prueba ya guardada.

## Muestras
| Bodega | Referencias | Bodegas físicas |
|---|---|---|
| Almacén | ~120 (60 MP solo en Almacén + 60 PP con Control) | Bodega 1, Bodega 3, Almacén |
| Planta | ~120 (100 PP sin Control + 20 MP) | Bodega 2, Bodega 4, Bodega 7 |
| PT | ~60 | Piso 1, Piso 2, Piso 4 |

- MP en Planta: solo 14 tienen saldo únicamente en Planta. Las otras 6 tienen saldo en ambas bodegas y reciben también una ubicación en Almacén; sin ella, la app las daría por faltante total en Almacén.
- 10 referencias con dos ubicaciones en bodegas físicas distintas (5 en Almacén, 5 en Planta).
- Métodos: POR LIOS con lío 50, UNA A UNA y TARADO, repartidos.

## Escenarios por bodega
| # | Parte | Qué se cuenta | Resultado esperado |
|---|---|---|---|
| 1 | 45 % | C1 = C2 = ERP | Auditada sin descuadre |
| 2 | 15 % | C1 = C2 menor que ERP (mitad 1–5 %, mitad 20–60 %) | Auditada con faltante |
| 3 | 10 % | C1 = C2 mayor que ERP (5–40 %) | Auditada con sobrante |
| 4 | 10 % | C1 ≠ C2, C3 define (faltante, sobrante y correcto) | Auditada en C3 |
| 5 | 5 % | Ningún conteo coincide hasta C4 | Mitad cierre automático C4, mitad Críticos → Cerrado forzado |
| 6 | 5 % | Mitad solo C1; mitad C1 ≠ C2 sin C3 | Pendiente / Conflicto; bloquean A Montar |
| 7 | 3 por bodega | Referencia creada en conteo, sin ERP | Sobrante total |
| 8 | 3 por bodega | Contada en 0 con ERP mayor que 0 | Faltante total |

El resto hasta el total va al escenario 1. PT usa la misma lógica con C1–C4.

## Orden de trabajo
1. Crear el registro, el generador, `simulacion_limpiar` y el botón.
2. **Ensayo que se deshace**: generar, medir el resumen, limpiar y comparar "Prueba" con su estado previo (referencias, ubicaciones, conteos, validaciones, historial, proveedores). Nada queda guardado. Aquí se prueba el punto 5.
3. Si el ensayo cuadra, **ejecutar la simulación de verdad**.
4. Verificar y entregar resultados.

## Qué entrego
1. Resumen por bodega y familia: referencias, TOTAL INV INICIAL, TOTAL INV A MONTAR, COSTO DIF NEGATIVA, COSTO DIF POSITIVA, auditadas, cerradas forzado, pendientes. Incluye una línea aparte solo con lo simulado, porque los totales de Valorización cuentan toda la maestra.
2. Comparación con lo que muestra Dashboard Auditoría (Almacén, Planta, PT, Valorización), entrando con la cuenta de prueba.
3. Exportar A Montar: prueba del bloqueo con la lista de pendientes, y archivo de verificación (MP, PP, PROVEEDORES y PT) con cantidades comparadas contra lo validado, incluidas las de dos ubicaciones. La hoja PROVEEDORES saldrá vacía: "Prueba" no tiene ese listado y no lo cargo.
4. Lista de 10 referencias, una por escenario, con ERP, C1–C5, validado y diferencia en unidades y en pesos.
5. Resultado del ensayo de `simulacion_limpiar`.
6. Las 163 pruebas automáticas, más las nuevas del botón.

## Lo que no se toca
Otros inventarios, saldos ERP y costos de la maestra, Zona Proveedores, catálogo de bodegas y puntos, usuarios y roles, ajustes de cierre, reglas de validación, Valorización y Exportar A Montar.

## Detalles técnicos
- Tablas nuevas `simulacion_lotes` y `simulacion_items` (tipo, id, foto previa en jsonb): lectura solo superadmin, sin escritura directa, con `trg_aa_bloquear_ver_como`, `block_closed_inventory` y la política "Lider proveedores no entra".
- `simulacion_generar(_inventory_id, _semilla, _actor)`: SECURITY DEFINER, sin permiso de ejecución para `anon` ni `authenticated`. Fija el actor en `request.jwt.claims` dentro de la transacción y llama a `ubicaciones_importar`, inserta en `inventory_counts` / `pt_counts`, y llama a `validate_and_close_round`, `pt_validate_and_close_round`, `crear_referencia_y_ubicacion` y `crear_referencia_pt_y_ubicacion`. Selección con `setseed`.
- Excepción del escenario 5: la mitad indicada pasa a ronda 5 con un UPDATE directo, registrado en el lote; el cierre usa el camino real (conteo C5 + `validate_and_close_round`).
- Foto previa por referencia: `status_slug`, `status_alm`, `status_pl`, `audit_round`, `audit_round_alm`, `audit_round_pl`, `count_history` (y sus equivalentes en `pt_master`).
- `simulacion_limpiar` borra por id registrado: `validated_counts`, `pt_validated_counts`, conteos, ubicaciones, `pt_floor_assignments` creadas, filas `SIM-…` de la maestra y las entradas de `audit_logs` de la simulación; deja dos entradas, inicio y borrado.
- `simulacion_activa(_inventory_id)` alimenta el botón y entra en `RPC_LECTURA`; `simulacion_limpiar` empieza con el control de rol.
- Los conteos usan el ERP exacto (con decimales) donde deben coincidir; el resto se redondea a 2 decimales.
- A confirmar en el ensayo: en PT, un conteo total de 0 no cierra por total y debe cerrar por ubicación (C1 = C2).
- La descarga real de A Montar deja una entrada en `audit_logs`; el archivo de verificación no.
- AGENTS.md: una regla para el circuito de simulación.
