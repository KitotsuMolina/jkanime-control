# JKAnime Control

Extensión para Chrome/Brave y app Android que permiten controlar una pestaña de `jkanime.net` desde el móvil en la misma red Wi-Fi.

**[Descargar la última versión](https://github.com/KitotsuMolina/jkanime-control/releases/latest) · [Guía de instalación](INSTALL.md)**

El proyecto incluye un icono original en [`assets/app-logo.png`](assets/app-logo.png).

## Funciones

- Ver anime y episodio actuales, servidores y capítulos disponibles.
- Cambiar servidor, episodio y página de capítulos.
- Buscar otro anime y abrirlo en el navegador.
- Consultar el horario por días y abrir un anime desde él.
- Leer en la app los comentarios de JKAnime para la página actual.
- Ir a Inicio, Directorio u Horario web; volver, recargar y desplazar la página.
- Reproducir, pausar, mover la barra de progreso, saltar 10 segundos o 1 minuto y buscar un minuto y segundo exactos.
- Iniciar el primer Play de un capítulo desde el móvil cuando el navegador exige un gesto en el reproductor.
- Aceptar desde el móvil el aviso «Aceptar y Continuar» del reproductor cuando aparezca.
- Bloquear por defecto la barra y los saltos de tiempo; desbloquearlos desde el móvil cuando quieras usarlos.
- Bloquear por defecto los cambios de servidor y las opciones de Navegador; cada sección se desbloquea por separado.
- Bloquear por defecto la selección y la paginación de capítulos.
- Ajustar volumen, silenciar y cambiar velocidad cuando el servidor expone un vídeo HTML.
- Poner el reproductor en pantalla completa en el portátil y volver a la vista normal desde el móvil.
- Ver las miniaturas del anime, los capítulos, la búsqueda y el horario cuando JKAnime las proporciona.

Los reproductores de JKAnime se controlan desde su propio marco. Para un servidor externo, abre su reproductor en la pestaña, pulsa **Activar controles del servidor actual** en la extensión y acepta el permiso para el dominio indicado. Algunos servidores no exponen un vídeo HTML o bloquean el control externo; en ellos siguen disponibles el cambio de servidor y de episodio.

## Instalación desde GitHub Releases

Descarga el APK y el ZIP de la extensión desde la [última versión](https://github.com/KitotsuMolina/jkanime-control/releases/latest), y sigue [INSTALL.md](INSTALL.md). El ZIP incluye la extensión y el asistente de emparejamiento. No necesitas compilar el proyecto para usarlo.

## Instalación desde el código

1. Compila el APK con `cd android && ./gradlew :app:assembleDebug`, instala `android/app/build/outputs/apk/debug/app-debug.apk` en el móvil Android (Android 8 o posterior) y abre la app.
2. En Chrome o Brave del ordenador abre `chrome://extensions` o `brave://extensions`, activa **Modo desarrollador**, pulsa **Cargar descomprimida** y elige la carpeta [`extension`](extension). Si ya estaba cargada, pulsa **Recargar** en su tarjeta.
3. En una terminal del portátil, ejecuta `./run-pairing.sh` desde esta carpeta. Este servicio solo hace falta durante el emparejamiento.
4. Pulsa el icono de la extensión y **Mostrar QR**. En el móvil abre **Emparejar**, pulsa **Escanear QR del portátil** y apunta la cámara al código de la extensión. Si aparece **Sin conexión**, el botón superior también abre **Emparejar**.
5. Espera a que la extensión indique **Móvil detectado** y pulsa **Conectar**. Acepta el permiso de acceso a la dirección del móvil y, si Chrome lo solicita, el de red local.
6. Abre `https://jkanime.net/` en el navegador. El indicador de la app debe pasar a **Conectado**. Ya puedes cerrar el servicio de emparejamiento con `Ctrl+C`.

Después de actualizar una extensión ya cargada, pulsa **Recargar** en `brave://extensions` o `chrome://extensions` y recarga también la pestaña del episodio.

La dirección y el código siguen visibles en la app para emparejar manualmente si lo prefieres. El portátil no necesita cámara.

El móvil y el ordenador deben compartir una red Wi-Fi que permita conexiones entre dispositivos. Algunas redes de invitados aíslan los dispositivos y bloquean este emparejamiento.

## Desarrollo

La app aloja un servidor HTTP local en el puerto `8765`. La extensión le envía el estado de la pestaña cada 1,5 segundos y recibe las acciones pendientes. La app solo expone sus pantallas y el envío de acciones a `127.0.0.1`; la ruta de sincronización exige el código de emparejamiento.

El servicio de QR escucha únicamente en `127.0.0.1:8766` del portátil. El QR contiene una clave temporal; al escanearlo, la app activa esa clave durante dos minutos. El servicio busca la app en la subred local y entrega la dirección y el código a la extensión. No necesita abrir un puerto entrante en el portátil. Por defecto busca en la subred `/24` del portátil; si tu red es más amplia, usa `./run-pairing.sh --subnet 192.168.1.0/23` con tu subred real.

La conexión local usa HTTP sin cifrado, por lo que conviene usar una red de confianza.

## Publicación automática

Cada push a `main` ejecuta [el flujo de publicación](.github/workflows/release.yml). Si las pruebas y la compilación terminan bien, GitHub Releases recibe un APK firmado, un ZIP con la extensión y `SHA256SUMS`. Cada compilación publicada aumenta el `versionCode` de Android. La clave de firma está en los secretos del repositorio y no se incluye en el código público.

Para recompilar el APK:

```bash
cd android
./gradlew :app:assembleDebug
```

El proyecto usa Android Gradle Plugin 9.4.1, Gradle 9.6 y `compileSdk` 37. Ajusta `android/local.properties` a tu ruta del SDK si es distinta.

JKAnime no ofrece aquí una API oficial para este control. Los selectores y las rutas se verificaron con las páginas de JKAnime del 12 de diciembre de 2026; pueden requerir cambios si el sitio se actualiza. Este proyecto no aloja ni descarga contenido de vídeo.

La generación del QR en la extensión usa `qrcode-generator` bajo licencia MIT (copia en `extension/vendor/`). El escáner Android usa ZXing Android Embedded bajo licencia Apache 2.0.
