# Roadmap

## Pendiente
- [ ] Botón "Exportar A Montar" en Auditoría (necesita su propio plan; espera al usuario)
- [ ] Revisar con sesión de superadmin las pantallas nuevas: Ubicaciones duplicadas y creación de referencias (no se pudo iniciar sesión desde aquí)
- [ ] Zona Proveedores: probar con sesión de líder (supervisor) la captura y que no vea el ERP; probar con archivos reales de NAGO y de la plantilla de la empresa
- [ ] Zona Proveedores: dejar la "Planilla para proveedor" idéntica a la plantilla original (espera el archivo de la empresa)
- [ ] Zona Proveedores: revisar con sesión de superadmin las ventanas nuevas (aviso "cambia conteo", avisos de saldos y de fechas, "Vaciar zona de proveedores"); el servidor ya se probó
- [ ] Carga ERP: abrir la pantalla con sesión de superadmin y hacer la carga real del archivo en "Prueba" (el servidor y la lectura del archivo ya se probaron; no hay sesión desde aquí)
- [ ] Carga ERP: conectar las equivalencias de referencia a los importadores de ubicaciones y de costos (si el usuario lo pide)
- [ ] Ubicaciones y pantallas por rol: revisar con sesión de cada rol (superadmin, admin MP, admin PP, líder, visualizador) el menú nuevo, la pestaña Ubicaciones, la vista previa de Importar con la plantilla, Gestión Operativa y la ayuda de líos; tomar las capturas antes/después (no hay sesión desde aquí)
- [ ] "Ver como": revisar con ubicaciones y conteos reales cargados (en "Prueba" no hay ubicaciones, así que transcripción, Responsables e Impresión masiva solo se vieron vacías)
- [ ] Líder Proveedores: cuando exista la cuenta de analista.documental@tercol.com.co con el rol y un proveedor asignado, recorrer con "Ver como" la entrada directa y el conteo (hoy no hay ningún usuario con el rol; los permisos del servidor ya se probaron)

## Simulación aprobada en Prueba
- [x] Ensayo reversible: generación, seguridad del borrado y comparación exacta (29 tablas incluidas fechas).
- [x] Generar el lote solo en Prueba y verificar Dashboard/Valorización y pendientes de A Montar; discrepancias de indicadores documentadas, sin cambiar cálculos.
- [x] Preparar resumen, 10 ejemplos y Excel de verificación; conservar la simulación activa.
- [x] 167 pruebas y comprobación del botón, de 10 ejemplos, Críticos e Ir a pendientes.
- [ ] Publicación: espera al usuario; el nuevo botón aún no está en la versión publicada.

## Regla de ERP por bodega (30 dic 2026)
- [x] Limpiar simulación, aplicar regla (PP con Control reparte como MP; inventario cerrado conserva la suya), regenerar con semilla 2026.
- [x] Pantallas con ERP de la bodega, "sin ubicación" por bodega, aviso de compartida y "Esperando otra ubicación".
- [x] 186 pruebas, ensayos deshechos en la base y recorrido en pantalla; informe y Excel de verificación entregados.
- [ ] Revisar en pantalla la planilla impresa con la marca de compartida, la descarga de Exportar conteos, Carga ERP con archivo real y "Ver como" líder (no se abrieron).
- [ ] Publicar: la base ya usa la regla nueva; la versión publicada sigue con las pantallas anteriores.
