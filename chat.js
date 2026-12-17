const model = document.querySelector('#model-select');
const load = document.querySelector('#load');
const statusLine = document.querySelector('#status');
const form = document.querySelector('#chat-form');
const input = document.querySelector('#user-input');
const send = form.querySelector('button');
const conversation = document.querySelector('main');
const intro = document.querySelector('#intro');
const messages = document.querySelector('#chat-messages');
const template = document.querySelector('#message-template');

let worker;
let phase;
let timer;
let pending;
const turns = [];

function usesCpu() {
    return model.selectedOptions[0].dataset.device === 'wasm';
}

function setPhase(next, text) {
    phase = next;
    statusLine.textContent = text;
    statusLine.classList.toggle('error', phase === 'error');
    model.disabled = phase === 'loading' || phase === 'writing';
    load.disabled = phase === 'ready';
    load.textContent = {
        idle: 'Cargar', loading: 'Cancelar', ready: 'Listo',
        writing: 'Detener', error: 'Reintentar',
    }[phase];
    input.disabled = phase !== 'ready';
    send.disabled = input.disabled || !input.value.trim();
}

function reset(text, error = false) {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
    if (pending) {
        input.value = pending.prompt;
        pending.question.remove();
        pending.answer.remove();
        pending = null;
        intro.hidden = messages.childElementCount > 0;
    }
    setPhase(error ? 'error' : 'idle', text);
}

function showSelection() {
    const hint = usesCpu()
        ? 'Sin WebGPU. Ideal para probar el chat; responde mejor en inglés y puede equivocarse.'
        : 'Usa WebGPU. Si tienes poca memoria, elige un modelo más pequeño.';
    reset(hint);
}

function watchProgress() {
    clearTimeout(timer);
    timer = setTimeout(() => reset('No hay progreso. Revisa tu conexión o prueba un modelo más pequeño.', true), 120_000);
}

function addMessage(name, text, isUser = false) {
    const item = template.content.firstElementChild.cloneNode(true);
    item.classList.toggle('user', isUser);
    item.querySelector('span').textContent = name;
    item.querySelector('.content').textContent = text;
    messages.append(item);
    return item;
}

function handleMessage({ data, currentTarget }) {
    if (currentTarget !== worker) return;
    switch (data.type) {
        case 'progress':
            watchProgress();
            statusLine.textContent = data.text;
            break;
        case 'ready':
            clearTimeout(timer);
            setPhase('ready', 'Modelo listo. Ya puedes escribir.');
            input.focus();
            break;
        case 'token': {
            watchProgress();
            const bottom = conversation.scrollHeight - conversation.scrollTop - conversation.clientHeight < 60;
            pending.content.append(data.text);
            if (bottom) conversation.scrollTop = conversation.scrollHeight;
            break;
        }
        case 'done':
            clearTimeout(timer);
            turns.push({ role: 'user', content: pending.prompt },
                         { role: 'assistant', content: pending.content.textContent });
            pending = null;
            setPhase('ready', 'Respuesta completada.');
            input.focus();
            break;
        case 'error':
            reset(data.text, true);
            break;
    }
}

function startModel() {
    if (worker) {
        reset('Proceso detenido. Pulsa «Cargar» para volver a usar el modelo.');
        return;
    }
    setPhase('loading', 'Preparando el modelo…');
    watchProgress();
    try {
        worker = new Worker('./inference.js', { type: 'module' });
        worker.onmessage = handleMessage;
        worker.onerror = event => {
            if (event.currentTarget !== worker) return;
            reset('No se pudo iniciar el motor local. Prueba otro navegador actualizado.', true);
        };
        worker.postMessage({ type: 'load', model: model.value, cpu: usesCpu() });
    } catch {
        reset('El navegador no permite iniciar el motor local. Prueba otro navegador actualizado.', true);
    }
}

form.addEventListener('submit', event => {
    event.preventDefault();
    const prompt = input.value.trim();
    if (phase !== 'ready' || !prompt) return;

    intro.hidden = true;
    const question = addMessage('Tú', prompt, true);
    const answer = addMessage(usesCpu() ? 'SmolLM2' : 'Llama', '');
    pending = { question, answer, prompt, content: answer.querySelector('.content') };
    conversation.scrollTop = conversation.scrollHeight;
    input.value = '';
    setPhase('writing', 'Generando respuesta…');
    watchProgress();
    worker.postMessage({ type: 'chat', messages: [...turns.slice(-6), { role: 'user', content: prompt }] });
});

input.addEventListener('input', () => { send.disabled = phase !== 'ready' || !input.value.trim(); });
model.addEventListener('change', showSelection);
load.addEventListener('click', startModel);

if (location.protocol === 'file:' || !window.isSecureContext) {
    statusLine.textContent = 'Abre esta web por HTTPS o desde localhost. No funciona como archivo suelto.';
} else if (!window.Worker || !window.WebAssembly) {
    statusLine.textContent = 'Este navegador no admite Web Workers o WebAssembly. Usa un navegador actualizado.';
} else {
    model.querySelector('optgroup').disabled = !navigator.gpu;
    showSelection();
}
