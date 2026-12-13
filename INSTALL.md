# Instalar JKAnime Control

Necesitas un móvil Android 8 o posterior, Chrome o Brave en el ordenador y ambos dispositivos en la misma red Wi-Fi. El ordenador necesita Python 3 para el primer emparejamiento.

## Descargar

1. Abre la [última versión](https://github.com/KitotsuMolina/jkanime-control/releases/latest).
2. Descarga `jkanime-control-android.apk` y `jkanime-control-extension.zip`.
3. En el móvil, abre el APK y acepta la instalación. Android puede pedir permiso para instalar apps desde la aplicación con la que abriste el archivo.
4. En el ordenador, descomprime el ZIP en una carpeta que conservarás. Dentro encontrarás `extension/`, `run-pairing.sh` y `pairing_helper.py`.

Si ya instalaste una versión de prueba anterior a la primera publicación en GitHub, Android puede rechazar la actualización porque tiene una firma distinta. En ese caso desinstala esa versión de prueba y después instala el APK publicado. Tendrás que emparejar de nuevo. Los APK publicados en GitHub usan la misma firma entre versiones posteriores.

## Cargar la extensión

1. Abre `brave://extensions` o `chrome://extensions` en el ordenador.
2. Activa **Modo desarrollador**.
3. Pulsa **Cargar descomprimida** y selecciona la carpeta `extension` que salió del ZIP. Debes elegir la carpeta que contiene `manifest.json`.
4. Abre un episodio en `https://jkanime.net/`.

Para actualizar la extensión, descomprime el ZIP nuevo sobre la carpeta anterior, pulsa **Recargar** en su tarjeta de extensiones y recarga también la pestaña del episodio. Mantén la misma carpeta para conservar la configuración de Brave o Chrome.

## Emparejar el móvil

1. En el ordenador, desde la carpeta descomprimida ejecuta `./run-pairing.sh`. En Windows puedes ejecutar `python pairing_helper.py` desde esa carpeta.
2. Pulsa el icono de la extensión y **Mostrar QR**.
3. En la app abre **Emparejar** y pulsa **Escanear QR del portátil**. Apunta la cámara al QR de la extensión.
4. Espera a que la extensión indique **Móvil detectado** y pulsa **Conectar**. Acepta el permiso de acceso al móvil que muestre el navegador.
5. La app debe mostrar **Conectado**. Entonces puedes detener `run-pairing.sh` con `Ctrl+C`.

El portátil no necesita cámara. Si la app muestra **Sin conexión**, toca ese botón para abrir **Emparejar**. La app debe seguir abierta mientras utilizas el control. Las redes de invitados que aíslan los dispositivos pueden impedir la conexión.

La barra de tiempo, los servidores, las opciones de Navegador y la selección de capítulos vienen bloqueados para evitar toques accidentales. Cada sección tiene su propio botón **Desbloquear**.

## Controlar servidores externos

Los reproductores de JKAnime se detectan automáticamente. Si eliges un servidor externo y no aparecen los controles de vídeo, pulsa **Activar controles del servidor actual** en la extensión y acepta el permiso para el dominio indicado. Algunos servidores no exponen un vídeo HTML que el navegador permita controlar.

## Iniciar un capítulo desde el móvil

Algunos servidores exigen un primer gesto dentro de su reproductor. Para poder iniciar ese primer Play desde el móvil, acepta el permiso de depuración de pestañas al cargar o actualizar la extensión en Brave o Chrome. La extensión lo usa solo cuando el Play normal falla, sobre la pestaña de JKAnime, y se desconecta al terminar el intento. El navegador mostrará un aviso temporal durante ese intento.

Si el servidor no permite iniciarlo, la app mostrará el error. El permiso de inicio remoto no sustituye al permiso del servidor externo descrito arriba.

Si aparece el aviso de publicidad con **Aceptar y Continuar** sobre el reproductor, pulsa el botón del mismo nombre en la sección **Aviso del reproductor** de la app. La extensión solo pulsa ese botón cuando encuentra también el texto del aviso mostrado por JKAnime.

## Comprobar descargas

Cada release incluye `SHA256SUMS`. En Linux o macOS, guarda los tres archivos en la misma carpeta y ejecuta `sha256sum -c SHA256SUMS` para comprobar los dos paquetes.
