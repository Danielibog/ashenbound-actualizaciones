# Ashenbound · actualizaciones de contenido

Este repositorio aloja las actualizaciones descargables de *Ashenbound: Corona de Cenizas*.
La app lee `manifest.json` (firmado en `manifest.json.sig`) y descarga los paquetes de `packs/`.

No edites estos archivos a mano: los genera `tools/updates/publish_update.py` del
proyecto del juego, y una lista modificada sin volver a firmarla es rechazada por la app.
