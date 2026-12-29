# Plan: "Ver como" para el superadmin y correcciones de la revisión visual

Orden: primero la Parte 1 completa y probada; luego la Parte 2, revisando cada punto con "Ver como".

## Parte 1 — "Ver como"

### Qué verá el superadmin
- Botón "Ver como…" en el encabezado, solo para superadmin. Abre un selector con Rol (Admin Almacén, Admin Planta, Líder de conteo, Visualizador) y Usuario (lista de usuarios de ese rol; opcional, obligatorio para Líder).
- Al activarlo, barra fija arriba en color ámbar: "Viendo como Andrés Cuartas · Admin Planta · solo lectura" y botón "Salir". Sin usuario elegido: "Viendo como Admin Planta · solo lectura".
- Toda la app se comporta como ese rol/usuario: menú, rutas permitidas (una ruta no permitida redirige al menú, igual que al rol real), filtro por bodega de auditoría, subtítulos, tarjetas, indicadores y transcripción con las ubicaciones, pisos y proveedores de ese usuario.
- Al recargar la página, cerrar sesión o pulsar "Salir" se vuelve a superadmin.

### Solo lectura (tres capas)
1. Botones: todo botón que escribe (guardar conteo, validar, reabrir, importar, crear, editar celda, mover de punto, asignar líder, Exportar A Montar, ajustes de cierre, depurar, Carga ERP, usuarios, catálogo) se ve deshabilitado con el motivo "Modo Ver como". Las descargas que no escriben (Exportar, reportes, plantillas) siguen funcionando.
2. Candado general en el navegador: mientras el modo está activo, cualquier petición de escritura se cancela antes de salir, aunque algún botón se haya escapado. Solo pasan las lecturas y una lista cerrada de funciones de consulta. Cada intento cancelado se cuenta, para poder comprobar que ninguna escritura llega al servidor.
3. Servidor: las peticiones hechas en este modo llevan una marca, y la base de datos rechaza con "Modo Ver como: solo lectura" cualquier inserción, cambio o borrado que la traiga, también dentro de las funciones (conteos, validación, importaciones, ajustes, proveedores, Carga ERP).

No se crean tokens ni se inicia sesión como el otro usuario: los datos se leen con los permisos del superadmin y la app los filtra como lo haría el rol.

### Registro
`audit_logs` guarda inicio y fin: quién, como qué rol y usuario, y cuándo. Si se sale recargando, el fin se registra al volver a cargar la app, con la nota "por recarga".

### Decisiones que tomo (puedes cambiarlas)
- Marca por petición en lugar de la tabla `ver_como_sesiones`: con la tabla, una recarga dejaría el modo abierto en el servidor y bloquearía al superadmin en sus otras pestañas; con la marca, el modo vive solo en la pestaña que lo activó y recargar siempre lo termina. Comprobé que el servidor acepta esa marca desde el dominio publicado.
- La marca protege contra escrituras hechas desde la app en ese modo, que es el objetivo. No es una barrera contra el propio superadmin, que conserva sus permisos fuera del modo.
- Las consultas del servidor que responden según el usuario de la sesión (por ejemplo, proveedores a cargo o ubicaciones que un líder puede mover) recibirán un parámetro opcional "como usuario" que solo se respeta si quien llama es superadmin. Primer paso de la construcción: listar cuáles son.
- Elegir "Ver como" no cambia el inventario seleccionado.

## Parte 2 — Correcciones

### Menú
1. Tarjeta "Ubicaciones y responsables": el aviso "N referencias sin ubicación" pasa debajo de la descripción, a ancho completo; título en una línea. Igual para cualquier tarjeta con aviso.
2. Admin Almacén / Admin Planta: vuelven los indicadores Referencias, Líderes asignados, Ubicaciones y Diferencias, más "Referencias sin ubicación", calculados sobre su bodega de auditoría. Se muestra el inventario en solo lectura (nombre y estado).
3. Nombres visibles "Admin Almacén" y "Admin Planta" en encabezado, saludo ("Gestiona el inventario de Almacén"), Gestión Operativa, Usuarios y "Ver como". Los roles internos no cambian.
4. Líder: entra siempre directo a su ronda activa con pendientes y, si no tiene, a Gestión Operativa (hoy ocurre solo una vez por sesión y solo si hay pendientes). El saludo usa el nombre completo cuando no parece nombre de persona (tiene números, "Piso", "Bodega" o varios nombres con guion): "Hola, Piso 4 PT".

### Gestión Operativa
5. Sección PT visible para superadmin siempre y para el líder con pisos asignados o ubicaciones PT a su nombre; sin ubicaciones muestra "Aún no hay ubicaciones PT asignadas". Hoy solo aparece si existen pisos asignados en el inventario.
6. Título de la primera sección según quién mira: "Almacén" (Admin Almacén), "Planta" (Admin Planta), "Almacén / Planta" (superadmin y líder).
7. Ronda sin ubicaciones: solo el motivo, sin "0 pendientes / 0 transcritas".

### Ubicaciones y responsables
8. Pestaña Responsables: lista solo ubicaciones cargadas; columnas y filtros "Bodega física" y "Punto" desde el catálogo; se quitan "Ubicación detallada" y el filtro Almacén/Planta para los admins (el superadmin conserva "Bodega de auditoría"). Misma regla de bodega que la pestaña Ubicaciones: Almacén = MP + PP con Control; Planta = PP sin Control + MP ubicada en planta. Hoy Admin Planta se filtra solo por "tipo PP". La asignación masiva no cambia.
9. Filtro "Subcategoría" como lista con las subcategorías existentes en el inventario.
10. Pestaña PT: sin selector de inventario propio ni botón "Importar ubicaciones" propio (queda el Importar general, que ya procesa la hoja PT); columnas "Producción" y "Ubicación".

### Auditoría y datos
11. Auditoría Almacén, Planta y PT: la celda fija "Referencia" del encabezado usa el mismo fondo gris del encabezado; el contador "0 referencias (0 de 0 ubicaciones cargadas)" en una línea.
12. Filtro "Todas las ubicaciones" → "Todas las bodegas físicas".
13. "Exportar A Montar": deshabilitado, sin color principal, con el motivo "No hay referencias para exportar" cuando la pantalla tiene 0 referencias.
14. Saldos MP / PP: búsqueda con ancho mínimo; números en formato colombiano (costos sin decimales: 4.627.588; cantidades con hasta 2 decimales); columna Control con el texto del control o "—". Solo cambia cómo se muestran: al editar una celda se sigue viendo y guardando el valor completo, y las exportaciones no cambian.
15. Dashboard Auditoría: "Sin ubicaciones" en lugar de "Aún no hay ubicaciones cargadas" en los indicadores.
16. Carga ERP, historial: nombre de archivo en una línea, recortado y completo al pasar el cursor; columna de acciones con ancho fijo y botón "Revertir".
17. Transcripción: se quita el título interno "Transcripción de Conteos" (también en PT) y el botón "⋯" queda en la misma fila de los demás botones.

## Verificación
- Pruebas automáticas nuevas: qué permite cada rol efectivo (rutas y menú), regla de bodega de auditoría por rol, clasificación lectura/escritura del candado, formato de números, saludo. Las 132 actuales deben seguir pasando.
- Servidor: en una operación que se deshace, intento de guardar conteo, validar, importar ubicaciones y aplicar un ajuste con la marca puesta → todos rechazados; sin la marca → funcionan.
- Capturas antes/después y revisión de cada rol en pantalla: necesitan una sesión de superadmin, y este proyecto no me deja iniciar sesión. Si me das una cuenta de superadmin de prueba (correo y contraseña guardados en Project Settings → Secrets, no en el chat), hago el recorrido completo con "Ver como", las capturas y la comprobación de que el contador de escrituras queda en 0. Sin esa cuenta, entrego el resto verificado y esa parte queda para tu revisión.

## Detalle técnico
- `AuthContext`: nuevos `realRole`, `effectiveRole`, `effectiveUserId`, `effectiveProfile`, `verComo`, `iniciarVerComo`, `salirVerComo`, `soloLectura`. `role`, `profile` y un nuevo `actorId` devuelven los valores efectivos, de modo que `ProtectedRoute`, el menú y las 34 pantallas que usan `useAuth()` siguen el rol efectivo sin duplicar lógica; los usos de `user.id` para filtrar (Gestión Operativa, transcripción MP/PP y PT, tarjetas de ronda, auditorías, `ConteoRound`) pasan a `actorId`. Estado solo en memoria. Al cambiar de modo se limpia la caché de consultas.
- `src/lib/verComo.ts` (puro, con pruebas): rutas y menú por rol, etiquetas de rol, `esEscritura(método, url)` con la lista de funciones de consulta.
- `src/lib/verComoFetch.ts`: envuelve `fetch` solo para la URL del backend; en modo activo añade el encabezado `x-ver-como: 1`, cancela escrituras a tablas, funciones y almacenamiento, y lleva el contador. No se toca el cliente generado.
- Migración: función `en_modo_ver_como()` (lee `request.headers`); trigger `bloquear_ver_como` BEFORE INSERT/UPDATE/DELETE por sentencia en todas las tablas de `public` salvo `audit_logs`; RPC `ver_como_registrar(_evento, _rol, _usuario)` (solo superadmin) que escribe en `audit_logs`; parámetro opcional `_como_usuario` en las RPC de lectura que dependen de `auth.uid()`. No se cambian `validate_bucket`, `erp_bodega_ctl` ni las reglas de permisos existentes.
- `VerComoBanner` y selector en `AppLayout`; componente/hook `useSoloLectura()` para deshabilitar con motivo; `ReadOnlyBanner` existente se reutiliza donde ya hay modo histórico.
- Parte 2: `UnifiedDashboard`, `GestionOperativa`, `RoundSelectorCards`, `GestionResponsables`, `GestionUbicacion`, `UbicacionesPT`, `ResponsablesPT`, `AuditoriaBodegaTable`, `AuditoriaPtTable`, `ExportarAMontarButton`, `InventarioMP/PP` + `EditableCell`, `AuditoriaKpiPanel`, `AuditoriaPtKpiPanel`, `ErpHistorial`, `ConteoRound`, `ConteoRoundPT`, `GroupedTranscriptionTab`. La regla de bodega de auditoría por rol se saca a una función compartida para Ubicaciones, Responsables e indicadores.
- `AGENTS.md`: una regla para el rol efectivo y el candado de solo lectura.
