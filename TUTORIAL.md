# Videydan 1.0: tutorial rápido

**Instalarlo en otro ordenador (p. ej. el de tu profesor):**
1. Pásale el archivo `Videydan-1.0-Windows.exe` (o el enlace de descarga de abajo): por pendrive, o por Google Drive o WeTransfer, porque pesa unos 200 MB y no cabe en un correo.
2. Al abrirlo, Windows puede mostrar "Windows protegió su PC", porque el programa no está firmado. Hay que pulsar **Más información → Ejecutar de todas formas**.
3. Siguiente, Siguiente, Instalar. Se crea el acceso directo **Videydan 1.0** en el escritorio. ffmpeg y el descargador ya van incluidos.

**Descargar siempre la última versión** (enlaces que no cambian nunca):
- Windows: https://github.com/dalirangues/videydan/releases/latest/download/Videydan-1.0-Windows.exe
- Mac: https://github.com/dalirangues/videydan/releases/latest/download/Videydan-1.0-Mac.dmg
El de Mac sirve para Mac Intel y para Mac con chip Apple.

**Instalarlo en un Mac:**
1. Abre el `.dmg` y arrastra **Videydan** a la carpeta **Aplicaciones**.
2. La primera vez, haz **clic derecho sobre Videydan → Abrir → Abrir**. Esto pasa porque el programa no está firmado por Apple.
3. Para descargar vídeos privados de YouTube en Mac:
   - Lo mejor es tener **Chrome, Edge o Brave**: "Iniciar sesión con Google" abre ese navegador.
   - Si solo usas **Safari**: inicia sesión en YouTube con Safari y elige "Otras formas de usar tu sesión" → **"Sesión abierta en Safari"**. La primera vez hay que dar a Videydan **Acceso total al disco** (Ajustes del Sistema → Privacidad y seguridad). El botón "Dar permiso…" te lleva allí.
4. Si dice que la app "está dañada", abre **Terminal** y ejecuta:
   `xattr -cr /Applications/Videydan.app`
   Después ábrela otra vez.

**Actualizaciones:**
- Al abrirse, Videydan comprueba si hay una versión nueva. Si la hay, aparece el botón **⬆ Actualizar** arriba a la derecha.
- En Windows: **Descargar e instalar → Reiniciar ahora**, y listo.
- En Mac: se abre la página de descarga, bajas el `.dmg` nuevo y sustituyes la app.
- También puedes comprobarlo a mano: botón **?** → **⟳ Buscar actualizaciones**.
- Tus análisis, botoneras y la sesión de Google se conservan.

**Publicar una versión nueva (solo tú, en tu ordenador):** haz doble clic en `Publicar nueva version de Videydan.bat` y escribe en una frase qué ha cambiado. GitHub crea los instaladores de Windows y Mac en unos 15-20 minutos, y todos los Videydan instalados avisarán.

**Cómo abrirlo:** con el acceso directo **Videydan 1.0** del escritorio, o con doble clic en `Videydan.bat` (carpeta `C:\David\Videydan`).

Arriba a la derecha están las 4 pestañas: **Análisis · Estadísticas · Montaje · Convertir y descargar**.
Todos los paneles se pueden agrandar o encoger arrastrando las barras separadoras (doble clic en una barra la devuelve a su tamaño original).

---

## 1. Análisis (etiquetar el partido)
1. **Cargar vídeo**: elige el vídeo del partido. Si su formato no es compatible, Videydan ofrece convertirlo.
2. **⚙ Configurar**:
   - *Botonera*: botones, colores, teclas y segundos antes y después de cada acción.
   - *Jugadores*: plantilla de cada equipo. "Pegar lista" acepta una línea por jugador, por ejemplo `7 Unai`.
   - *Partido*: rival, fecha y competición.
3. Reproduce el vídeo y, cuando pase algo, pulsa el **botón o su tecla** (1, 2, 3, Q, W…). **Tab** cambia entre Salburua y Rival.
4. Tras etiquetar aparece una barra azul para elegir **jugadores** y marcar la acción como **✔ / ✖**.
5. **Marcar 2ª parte** cuando empiece la segunda mitad, para separar las estadísticas por partes.
6. En la pestaña **Eventos** se filtra por categoría, equipo o jugador. Clic en un evento = verlo. ✎ = editar, y ahí también puedes marcar en la pista dónde ocurrió.

**Teclas:** Espacio (play/pausa) · ← → (3 s) · Shift + ← → (fotograma a fotograma) · ↑ ↓ (velocidad) · D (dibujar) · F (pantalla completa) · Ctrl+Z (deshacer) · Ctrl+S (guardar).

## 1b. Secuencias (columna izquierda)
- Cada vez que pulsas un botón se crea una **secuencia** con un nombre automático y único, por ejemplo "Ataque posicional largo 3".
- **Haz clic en el nombre y escribe tu titular.** Ese será el nombre del archivo cuando la exportes.
- Si repites un nombre, la línea se marca en **naranja** y te aviso.
- Botones de cada secuencia: **▶** para verla y **⬇** para exportarla sola.
- Abajo:
  - **⬇ Exportar**: exporta las secuencias marcadas, o **todas** si no marcas ninguna. Pueden salir en un solo vídeo o en un archivo por secuencia.
  - **→ Montaje**: las lleva al montaje sin titular, con un rótulo encima o con una pantalla de titular antes de cada una.
- Al exportar te aviso si hay nombres repetidos o si en la carpeta ya existen archivos con ese nombre. Puedes **numerarlos** o **sobrescribirlos**.

## 1c. Botoneras (crear tus botones)
- **Clic derecho sobre un botón** para cambiar su nombre, color, tecla y **segundos antes/después**.
  - Ejemplo de tu profesor (ya viene puesto): *Ataque posicional largo* = 12 s antes / 10 s después, y *Ataque posicional corto* = 5 / 5.
- **✎ Editar** activa el modo edición:
  - Clic en un botón para editarlo.
  - ◀ ▶ para moverlo de sitio.
  - **＋ Añadir botón** para crear uno nuevo.
- **Tamaño** y **Columnas** cambian el formato de los botones (grandes para etiquetar en directo, pequeños para tener muchos).
- **💾** guarda la botonera. Se pone azul cuando hay cambios sin guardar.
- El desplegable sirve para **cambiar de botonera** o crear una **nueva** (vacía o copiando la actual).
- **☰ Mis botoneras**:
  - Renombrar, duplicar, eliminar, exportar e importar botoneras (para pasárselas a un compañero).
  - Marcar con **★** la que se carga al empezar un análisis nuevo.

## 2. Dibujar sobre el vídeo
1. Para en el momento que quieras y pulsa **✎ Dibujar** (o la tecla D).
2. Herramientas disponibles: flechas, pases, círculos, zonas, foco (oscurece el resto), jugadores numerados y texto.
3. Indica los segundos de **Pausa** y pulsa **Guardar dibujo**. Al reproducir (y al exportar), el vídeo se parará ahí mostrando el dibujo.
4. **PNG** (o 📷) guarda el fotograma con el dibujo como imagen, útil para la charla o los informes.

## 3. Playlists (cortes para el equipo)
1. En **Eventos**, marca las casillas y pulsa **+ Añadir a playlist** (o usa el ＋ de cada evento).
2. En **Playlists**, ordena los cortes arrastrándolos y pulsa **▶ Reproducir** para verlos seguidos.
3. **Exportar vídeo** crea un MP4 con todos los cortes. **Clips sueltos** crea un archivo por corte.

## 4. Estadísticas
Muestra el recuento por categoría (nosotros y rival), el % de acciones positivas, el mapa de la pista, la actividad cada 5 minutos y la tabla de jugadores.
Botones: **Informe PDF**, **Exportar CSV** (se abre con Excel) y **datos JSON**.

## 5. Montaje (el vídeo final, al estilo de VideoPad)
**⚡ Compilación automática** (botón del Montaje o "⚡ Montaje" en la columna de Secuencias):
1. Elige qué secuencias entran: todas, las marcadas o una playlist.
2. Elige el orden: por minuto, o agrupadas por botón (con una pantalla de titular al empezar cada botón).
3. Opcionalmente, una portada con el partido, la competición y la fecha.
4. Elige el rótulo de cada secuencia: el nombre del botón con tu titular debajo, con el color de ese botón.

Cada rótulo va 🔗 **pegado a su vídeo**: si arrastras el vídeo a otro sitio, el rótulo se va con él.

**Editar un rótulo:** haz clic (o doble clic) en él, en la pista Rótulos. En **Propiedades** cambias:
- texto y segunda línea;
- estilo (banda, caja, píldora o solo texto);
- tamaño de letra;
- posición y colores.

**"Aplicar este estilo a todos los rótulos"** copia el estilo a todos, y cada uno conserva el color de su botón.

**Plantillas de portada** (en la ventana de compilación o en Propiedades de cada titular):
- Salburua: verdes con el escudo difuminado.
- Estadio: foto de la pista con el escudo.
- Cósmico: el escudo galáctico.
- Básica: sin imágenes.

Cada titular tiene título, subtítulo y un **campo adicional** opcional, que sale debajo separado por una línea. También puedes elegir el tamaño de letra, poner o quitar el escudo pequeño y poner a Txuri.

En la compilación también puedes activar:
- **Titulares de bloque**: ATAQUE, DEFENSA, BALÓN PARADO, ACCIONES VARIAS… Salen al empezar cada grupo de la botonera y el texto se puede cambiar.
- **Carátula final «FIN»**, con Txuri celebrando.

**Textos explicativos**: el botón **+ Texto explicativo** pone un cuadro de nota (varias líneas) sobre el vídeo, en el punto del cabezal. Por ejemplo: «Fíjate en cómo el pívot fija al central».

**Montaje a mano:**
1. **+ Importar** los cortes exportados, o arrastra los archivos desde el Explorador.
2. Arrastra los clips a la pista **Vídeo** (o haz doble clic en ellos). Para reordenar, arrástralos dentro de la pista.
3. Para recortar, arrastra los **bordes** del clip. Para dividirlo, coloca el cabezal y pulsa **✂ Cortar** (tecla S).
4. **+ Titular** añade una pantalla de título a pantalla completa: texto, subtítulo, colores y duración.
5. **+ Rótulo** añade un texto sobre el vídeo en la pista **Rótulos**. Muévelo y estíralo para elegir cuándo y cuánto dura.
6. En **Propiedades** (a la derecha) puedes cambiar textos, colores, fundidos y silenciar el audio.
7. **⬇ Exportar vídeo** crea el MP4 final.

## 6. Convertir y descargar (como aTubeCatcher)
**Convertir formato**
1. Arrastra los vídeos o pulsa *elige archivos*.
2. Elige el **formato**: MP4 es el recomendado y funciona en todo. MOV, MKV, WebM y AVI también están disponibles, o **MP3** si solo quieres el audio.
3. Elige la **calidad** ("Baja" sirve para WhatsApp) y la **resolución**, y pulsa **Convertir**.
4. Con **→ Análisis** abres el vídeo convertido directamente para analizarlo.

**Descargar de internet**
1. Si usas el instalador (Videydan-Setup), el descargador ya viene incluido.
2. Pega el **enlace**, elige *Vídeo MP4* o *Solo audio MP3* y la carpeta, y pulsa **Descargar**.
   - **Vídeos privados de YouTube**: pulsa **«Iniciar sesión con Google»** (recuadro de arriba) y entra con tu cuenta en la ventana de Google. Desde entonces Videydan descarga los vídeos que tu cuenta puede ver. Para cambiar de cuenta o salir, usa los botones del mismo recuadro.
   - **Vídeos de Vimeo con contraseña**: escríbela en «Contraseña del vídeo» antes de pulsar Descargar. No se guarda en ningún sitio.
   - Si algo falla, el aviso explica en español qué pasa y cómo solucionarlo.
   - Si el enlace es una **lista de reproducción**, te pregunto si quieres solo ese vídeo o la lista entera. La barra muestra "Vídeo 3 de 8 · nombre · %" y con **Cancelar** se para sin perder lo ya descargado.
3. Al terminar puedes mandarlo **→ Análisis** o **→ Montaje**.

*Descarga solo vídeos propios o que tengas permiso para usar.*

---

**Guardar:** con **Guardar** se crea un archivo `.sfa` que contiene el análisis, los dibujos, las playlists y el montaje. El vídeo no se copia dentro: no lo muevas de carpeta. Si el programa se cierra de golpe, al volver a abrirlo te ofrece recuperar el trabajo.
