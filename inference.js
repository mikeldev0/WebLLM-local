// A worker owns one model. Terminating it cancels both loading and generation.
let complete;

function progress(text) {
    self.postMessage({ type: 'progress', text });
}

async function loadCpu(model) {
    const { Wllama } = await import('https://cdn.jsdelivr.net/npm/@wllama/wllama@4.1.0/esm/index.js');
    const engine = new Wllama({
        default: 'https://cdn.jsdelivr.net/npm/@wllama/wllama@4.1.0/esm/wasm/wllama.wasm',
    }, { allowOffline: true, suppressNativeLog: true });
    progress('Preparando los archivos del modelo…');
    await engine.loadModelFromUrl(model, {
        n_ctx: 2048,
        n_threads: 1,
        progressCallback: ({ loaded }) => progress(`Cargando modelo: ${Math.round(loaded / 1e6)} MB…`),
    });
    return options => engine.createChatCompletion(options);
}

async function loadGpu(model) {
    const { CreateMLCEngine } = await import('https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/lib/index.js');
    progress('Preparando los archivos del modelo…');
    const engine = await CreateMLCEngine(model, {
        initProgressCallback: ({ progress: ratio }) => {
            progress(`Cargando modelo: ${Math.round(ratio * 100)} %…`);
        },
    });
    return options => engine.chat.completions.create(options);
}

async function loadModel({ model, cpu }) {
    if (!cpu && !await navigator.gpu?.requestAdapter()) {
        self.postMessage({ type: 'error', text: 'WebGPU no está disponible. Selecciona SmolLM2 para usar la CPU.' });
        return;
    }
    progress('Cargando el motor local…');
    complete = await (cpu ? loadCpu(model) : loadGpu(model));
    self.postMessage({ type: 'ready' });
}

async function respond(messages) {
    let hasText = false;
    const stream = await complete({ messages, stream: true, max_tokens: 160, temperature: 0.3 });
    for await (const chunk of stream) {
        const text = chunk.choices[0]?.delta?.content;
        if (!text) continue;
        if (text.trim()) hasText = true;
        self.postMessage({ type: 'token', text });
    }
    if (!hasText) throw new Error('Empty response');
    self.postMessage({ type: 'done' });
}

self.onmessage = async ({ data }) => {
    try {
        if (data.type === 'load') await loadModel(data);
        if (data.type === 'chat') await respond(data.messages);
    } catch {
        const text = data.type === 'load'
            ? 'No se pudo cargar el modelo. Revisa la conexión y la memoria disponible o elige otro modelo.'
            : 'No se pudo generar la respuesta. Prueba con un mensaje más corto o un modelo más pequeño.';
        self.postMessage({ type: 'error', text });
    }
};
