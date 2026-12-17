# WebLLM · Chat con IA local

![Portada de WebLLM con una captura de la interfaz](media/screenshot.png)

Un chat en español que ejecuta modelos de lenguaje en tu navegador, sin clave de API ni servidor de inferencia.

## Cómo usarlo

1. Abre la web en un navegador actualizado por **HTTPS** o usa `localhost`. No abras `index.html` como archivo.
2. Elige un modelo y pulsa **Cargar**. La descarga solo empieza al pulsar el botón.
3. Cuando veas **Modelo listo**, escribe un mensaje y pulsa Intro o **Enviar**.

| Modelo | Motor | Pesos aprox. |
| --- | --- | ---: |
| [SmolLM2 135M Instruct](https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF) | CPU · WebAssembly | 92 MB |
| [Llama 3.2 1B Instruct](https://huggingface.co/mlc-ai/Llama-3.2-1B-Instruct-q4f32_1-MLC) | WebGPU | 695 MB |
| [Llama 3.2 3B Instruct](https://huggingface.co/mlc-ai/Llama-3.2-3B-Instruct-q4f32_1-MLC) | WebGPU | 1,81 GB |
| [Llama 3.1 8B Instruct](https://huggingface.co/mlc-ai/Llama-3.1-8B-Instruct-q4f32_1-MLC) | WebGPU | 4,52 GB |

Son tamaños de los pesos, no requisitos de RAM. El motor y los archivos auxiliares también se descargan. La memoria necesaria para ejecutar el modelo es mayor.

SmolLM2 es la opción ligera, incluso sin WebGPU. Sirve para probar el chat, funciona mejor en inglés y puede cometer errores básicos. Si tienes WebGPU y suficiente memoria, prueba Llama para conversaciones en español. Las respuestas de cualquier modelo pueden ser incorrectas.

- **La descarga falla o se queda parada:** revisa la red y el espacio disponible. Puedes cancelar o reintentar sin recargar la página. Después de dos minutos sin progreso, la aplicación libera el motor y ofrece reintentar.
- **No aparece WebGPU o no funciona:** usa SmolLM2. La disponibilidad de WebGPU depende también del navegador, el controlador y el dispositivo.
- **El navegador cierra la pestaña:** prueba un modelo más pequeño y libera memoria. Se necesitan Web Workers de módulo y WebAssembly; no todos los dispositivos son compatibles.
- **Detener** cancela la generación y devuelve la pregunta al campo de texto. Vuelve a pulsar **Cargar** para iniciar el motor.

## Privacidad y almacenamiento

[Wllama](https://github.com/ngxson/wllama) y [WebLLM](https://github.com/mlc-ai/web-llm) se cargan desde jsDelivr con versiones fijas. El navegador pide los archivos de los modelos a Hugging Face y, para WebGPU, también a GitHub. Esos servicios reciben las peticiones de descarga. La aplicación no envía los mensajes a una API de chat ni interpreta sus contenidos como HTML.

La conversación queda en memoria hasta recargar la página. El modelo recibe la pregunta y, como máximo, los tres últimos intercambios completados. Para conversaciones largas, usa preguntas cortas o recarga para empezar de cero. El navegador puede conservar los modelos en el almacenamiento del sitio. No se garantiza el funcionamiento sin conexión.

## Desarrollo

No hay compilación. Sirve `index.html`, `style.css`, `chat.js` e `inference.js` desde el mismo directorio, con los tipos MIME correctos. Por ejemplo:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Abre <http://127.0.0.1:8000/>. La interfaz y el ciclo de vida del worker están en `chat.js`; la carga y la generación, en `inference.js`.

### Pruebas

Con Node.js 20 o posterior:

```sh
npm ci
npx playwright install chromium
npm test
```

Si ya tienes Chromium, puedes indicar su ejecutable con `CHROMIUM_PATH`. Las pruebas ejecutan la página y el worker reales con simulaciones de ambos motores: no descargan pesos ni necesitan una GPU. Para comprobar un cambio de modelo o versión, prueba también una descarga limpia y dos turnos en un navegador real, y repite en un equipo WebGPU para las opciones Llama.

## Licencia y créditos

Código bajo [licencia MIT](LICENSE). Cada modelo se distribuye con su propia licencia. Gracias a [@midudev](https://x.com/midudev) por la inspiración.
