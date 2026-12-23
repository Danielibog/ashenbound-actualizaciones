# Servidor de partidas en línea

Une a dos jugadores con un código de sala de 5 letras y les reenvía los mensajes
por WebSocket. No calcula la partida (lo hace el dispositivo que la crea) ni
guarda datos. Protocolo descrito al principio de `server.js`.

- Probar: `npm install && npm test`
- Ejecutar: `PORT=8080 npm start` (Render pone `PORT` solo)
- Desplegar en Render: copiar `server.js`, `package.json` y `package-lock.json` a
  la carpeta `servidor/` del repositorio de actualizaciones y `render.yaml` a su
  raíz; en Render, «New → Blueprint» con ese repositorio.
- El juego lee la dirección de `scripts/multiplayer/online_config.gd`
  (`wss://<nombre>.onrender.com`), que se puede cambiar con una actualización.
