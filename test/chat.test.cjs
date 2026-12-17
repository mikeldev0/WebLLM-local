const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createServer } = require('node:http');
const { chromium } = require('playwright');

let browser;

before(async () => {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
});

after(() => browser?.close());

// Keep the actual page, worker and message protocol. Only the two model SDKs are fixtures.
const cpu = `
    export class Wllama {
        async loadModelFromUrl(url, options) {
            if (!url.endsWith('.gguf')) throw Error('Wrong model');
            options.progressCallback({ loaded: 2e6 });
            if (self.stalled) await new Promise(() => {});
        }
        async *createChatCompletion({ messages }) {
            const prompt = messages.at(-1).content;
            if (prompt === 'empty') return;
            yield { choices: [{ delta: { content: 'Turnos: ' + (messages.length - 1) / 2 + '. ' } }] };
            if (prompt === 'pause') await new Promise(() => {});
            yield { choices: [{ delta: { content: prompt } }] };
        }
    }
`;

const gpu = `
    export async function CreateMLCEngine(id, options) {
        options.initProgressCallback({ progress: 1 });
        async function* create({ messages }) {
            yield { choices: [{ delta: { content: id + ': ' } }] };
            yield { choices: [{ delta: { content: messages.at(-1).content } }] };
        }
        return { chat: { completions: { create } } };
    }
`;

async function openChat(t, { webgpu = false, adapter = false, failFirst = false, stalled = false } = {}) {
    const requests = [];
    const server = createServer((req, res) => {
        const path = req.url === '/' ? 'index.html' : req.url.slice(1);
        requests.push(path);
        const files = { 'index.html': 'text/html', 'style.css': 'text/css', 'chat.js': 'text/javascript' };
        if (Object.hasOwn(files, path)) {
            res.setHeader('content-type', files[path]);
            return res.end(readFileSync(path));
        }
        res.setHeader('content-type', 'text/javascript');
        if (path === 'inference.js') {
            res.setHeader('content-security-policy', "default-src 'self'");
            const worker = readFileSync(path, 'utf8')
                .replace(/https:\/\/cdn\.jsdelivr\.net\/npm\/@wllama\/[^']+/, './cpu.js')
                .replace(/https:\/\/cdn\.jsdelivr\.net\/npm\/@mlc-ai\/[^']+/, './gpu.js');
            return res.end(`Object.defineProperty(navigator, 'gpu', {
                value: { requestAdapter: async () => ${adapter ? '({})' : 'null'} }
            });\n${worker}`);
        }
        if (path === 'cpu.js') {
            if (failFirst) {
                failFirst = false;
                res.statusCode = 503;
            }
            return res.end(`self.stalled = ${stalled};\n${cpu}`);
        }
        if (path === 'gpu.js') return res.end(gpu);
        res.writeHead(404).end();
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const page = await browser.newPage({ viewport: { width: 320, height: 600 } });
    t.after(async () => {
        await page.close();
        server.close();
    });
    page.setDefaultTimeout(5000);
    await page.addInitScript(gpu => {
        Object.defineProperty(navigator, 'gpu', { value: gpu ? {} : undefined });
    }, webgpu);
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    return { page, requests };
}

async function submit(page, text) {
    await page.fill('#user-input', text);
    await page.press('#user-input', 'Enter');
}

test('small screens and CPU-only browsers: explicit load, safe text and multi-turn context', async t => {
    const { page, requests } = await openChat(t);
    assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth), true);
    assert.equal(await page.isDisabled('optgroup'), true);
    assert.equal(await page.isDisabled('#user-input'), true);
    assert.equal(requests.includes('inference.js'), false);
    await page.click('#load');
    await page.waitForSelector('#user-input:enabled');
    assert.equal(requests.includes('gpu.js'), false);
    const markup = '<img src="/tracking">hola';
    await submit(page, markup);
    await page.waitForSelector('#user-input:enabled');
    assert.equal(await page.isVisible('#intro'), false);
    assert.equal(await page.locator('li:last-child .content').textContent(), 'Turnos: 0. ' + markup);
    assert.equal(await page.locator('img').count(), 0);
    await submit(page, '¿Y ahora?');
    await page.waitForSelector('#user-input:enabled');
    assert.equal(await page.locator('li:last-child .content').textContent(), 'Turnos: 1. ¿Y ahora?');
});

test('a failed SDK import can be retried without refreshing the page', async t => {
    const { page, requests } = await openChat(t, { failFirst: true });
    await page.click('#load');
    await page.waitForSelector('#status.error');
    assert.equal(await page.isDisabled('#user-input'), true);
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await page.waitForSelector('#user-input:enabled');
    assert.equal(requests.filter(path => path === 'cpu.js').length, 2);
});

test('a stopped or empty response restores the draft and removes the incomplete exchange', async t => {
    const { page } = await openChat(t);
    await page.click('#load');
    await submit(page, 'pause');
    await page.getByText('Turnos: 0.').waitFor();
    assert.equal(await page.isDisabled('#model-select'), true);
    await page.getByRole('button', { name: 'Detener' }).click();
    assert.equal(await page.inputValue('#user-input'), 'pause');
    assert.equal(await page.locator('li').count(), 0);
    await page.click('#load');
    await submit(page, 'empty');
    await page.waitForSelector('#status.error');
    assert.equal(await page.inputValue('#user-input'), 'empty');
    assert.equal(await page.locator('li').count(), 0);
});

test('missing GPU adapter offers CPU without starting either download', async t => {
    const { page, requests } = await openChat(t, { webgpu: true });
    await page.selectOption('#model-select', { index: 1 });
    await page.click('#load');
    await page.waitForSelector('#status.error');
    assert.match(await page.textContent('#status'), /CPU/);
    assert.equal(requests.some(path => ['gpu.js', 'cpu.js'].includes(path)), false);
    await page.selectOption('#model-select', { index: 0 });
    await page.click('#load');
    await page.waitForSelector('#user-input:enabled');
});

test('switching Llama models disables sending until the selected engine is ready', async t => {
    const { page } = await openChat(t, { webgpu: true, adapter: true });
    for (const index of [1, 2, 3]) {
        await page.selectOption('#model-select', { index });
        assert.equal(await page.isDisabled('#user-input'), true);
        await page.click('#load');
        await submit(page, 'hola');
        await page.waitForSelector('#user-input:enabled');
        const id = await page.inputValue('#model-select');
        assert.equal(await page.locator('li:last-child .content').textContent(), id + ': hola');
    }
});

test('a stalled download can be cancelled or retried after the idle timeout', async t => {
    const { page } = await openChat(t, { stalled: true });
    await page.clock.install();
    await page.click('#load');
    await page.getByText('Cargando modelo: 2 MB…').waitFor();
    await page.getByRole('button', { name: 'Cancelar' }).click();
    assert.equal(await page.isEnabled('#model-select'), true);
    await page.click('#load');
    await page.getByText('Cargando modelo: 2 MB…').waitFor();
    await page.clock.fastForward(121_000);
    await page.waitForSelector('#status.error');
    assert.equal(await page.isDisabled('#user-input'), true);
    assert.equal(await page.isEnabled('#load'), true);
});

test('unsupported browsers explain the requirement instead of starting a download', async t => {
    const { page, requests } = await openChat(t);
    await page.addInitScript(() => { window.Worker = undefined; });
    await page.reload();
    assert.match(await page.textContent('#status'), /Web Workers/);
    assert.equal(await page.isDisabled('#load'), true);
    assert.equal(requests.includes('inference.js'), false);
});
