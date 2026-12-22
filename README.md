# TERRAZA MUSIC — versión inicial

Aplicación web inicial para solicitudes de canciones desde mesas y control de fila desde la cabina.

## Requisitos
- Node.js instalado
- Conexión a internet

## Instalación en Windows
1. Extrae el ZIP en una carpeta fácil de encontrar, por ejemplo `Documentos\terraza-music`.
2. Abre esa carpeta en el Explorador de archivos.
3. Haz clic en la barra de dirección, escribe `cmd` y pulsa Enter.
4. Ejecuta: `npm run install:all`
5. Cuando termine, ejecuta: `npm run dev`
6. Abre en el navegador: `http://localhost:5173`

La API local usa `http://localhost:3001`.

## Búsqueda en YouTube
Para activar la búsqueda integrada se necesita una clave de YouTube Data API v3. Copia `server/.env.example` como `server/.env` y pega la clave en `YOUTUBE_API_KEY`.
Sin esa clave, la app permite enviar enlaces de YouTube pegados manualmente.

## Importante para esta versión
- La fila se guarda en memoria del servidor: al reiniciarlo se borra.
- El control de reproducción es básico. El navegador puede exigir pulsar reproducir en el reproductor de YouTube.
- La pantalla de cliente y la de cabina funcionan inicialmente en el mismo computador/red local; para que los celulares accedan desde el QR se debe configurar el acceso por red y publicar la app de forma segura.
- Antes de usar en el negocio hay que completar persistencia, autenticación del administrador, generación de QR por mesa y despliegue HTTPS.
- El reproductor utiliza el reproductor oficial incrustado de YouTube; no descarga ni almacena videos.
