const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const { prepareZXingModule, readBarcodes } = require('zxing-wasm/reader');

prepareZXingModule({
    overrides: { wasmBinary: fs.readFileSync(require.resolve('zxing-wasm/reader/zxing_reader.wasm')) }
});

async function decode(png) {
    const results = await readBarcodes(png, { formats: ['DataMatrix'] });
    assert.equal(results.length, 1, 'Expected one readable Data Matrix');
    return results[0].text;
}

async function main() {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('dialog', dialog => dialog.accept('Data Matrix test'));
        const csvCode = '000184-TEST';
        const epc = '300ED89F3350001401E5CA9B';
        const enteredCode = '0Caffè^TEST';
        const root = path.resolve(__dirname, '..');
        const cdnFiles = {
            'JsBarcode.all.min.js': require.resolve('jsbarcode/dist/JsBarcode.all.min.js'),
            'qrcode.js': require.resolve('qrcode-generator')
        };
        await page.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.hostname !== 'labels.test') {
                const asset = cdnFiles[path.basename(url.pathname)];
                return asset ? route.fulfill({ path: asset }) : route.abort();
            }
            if (url.pathname === '/') {
                return route.fulfill({
                    contentType: 'text/html',
                    body: `<!doctype html><script>
                        let saved = {revision: 0, payload: {presets: {}, current: null}};
                        window.labelLayoutsRequest = async (action, data) => {
                            if (action === 'save') saved = {revision: saved.revision + 1, payload: data.payload};
                            return saved;
                        };
                        sessionStorage.setItem('mycro-label-transfer', ${JSON.stringify(JSON.stringify([
                            { CODICE: 'INTERNAL-ID', barcode: csvCode }, { CODICE: epc }
                        ]))});
                    </script><iframe src="/etichette.html" style="border:0;width:100%;height:95vh"></iframe>`
                });
            }
            const file = path.join(root, url.pathname.slice(1));
            return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
        });
        await page.goto('https://labels.test/');
        const editor = page.frameLocator('iframe');
        const frame = page.frames().find(frame => frame.url().endsWith('/etichette.html'));
        await editor.getByText('Layout sul server', { exact: false }).waitFor();
        const toggle = editor.getByLabel('Data Matrix', { exact: true });
        const symbols = editor.locator('#out [data-key="datamatrix"] svg');
        assert.equal(await toggle.isChecked(), false);
        assert.equal(await editor.locator('#out [data-key="qr"] svg').count(), 2);
        assert.equal(await editor.locator('#out [data-key="bc"] svg').count(), 2);
        await toggle.check();
        assert.equal(await symbols.count(), 2);

        assert.equal(await decode(await symbols.nth(0).screenshot()), csvCode);
        assert.equal(await decode(await symbols.nth(1).screenshot()), epc);
        await editor.getByRole('button', { name: 'Sposta/ridimensiona', exact: true }).click();
        const handle = editor.locator('#out .editable [data-key="datamatrix"] .rzh');
        const box = await handle.boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width / 2 + 9, box.y + box.height / 2);
        await page.mouse.up();
        assert.equal(await frame.evaluate(() => LAYOUT.datamatrix.s), 1.1);
        await editor.getByRole('button', { name: 'Salva layout condiviso' }).click();
        await editor.getByText('Salvato sul server', { exact: false }).waitFor();
        assert.equal(await page.evaluate(() => saved.payload.current.fields.datamatrix), true);
        await frame.evaluate(() => applyPreset({ layout: { qr: { x: 2, y: 4 } }, fields: { qr: true } }));
        assert.equal(await toggle.isChecked(), false);
        assert.equal(await symbols.count(), 0);
        await editor.getByRole('button', { name: 'Aggiorna dal server' }).click();
        await toggle.waitFor();
        await frame.waitForFunction(() => document.getElementById('f_datamatrix').checked);
        assert.equal(await frame.evaluate(() => LAYOUT.datamatrix.s), 1.1);

        await editor.getByRole('button', { name: 'Dati', exact: true }).click();
        const code = editor.locator('#gridWrap input[data-ri="0"][data-ck="codice"]');
        await code.fill(enteredCode);
        assert.equal(await decode(await symbols.nth(0).screenshot()), enteredCode);
        await code.fill('');
        assert.equal(await editor.getByRole('button', { name: 'Stampa', exact: true }).isEnabled(), false);
        assert.match(await editor.locator('#dataMatrixStatus').textContent(), /verifica il campo Codice/i);
        await code.fill(csvCode);

        // Print the editor in its own tab so Chromium honors the editor's @page sizes.
        await page.evaluate(code => sessionStorage.setItem('mycro-label-transfer', JSON.stringify([{ CODICE: code }])), epc);
        await page.goto('https://labels.test/etichette.html');
        await page.evaluate(() => {
            document.querySelectorAll('body > div').forEach(element => {
                if (element.textContent.includes('Apri l’editor dal gestionale') && !element.id) element.remove();
            });
            FIELDS.forEach(field => { document.getElementById('f_' + field.key).checked = field.key === 'datamatrix'; });
            render();
        });
        for (const [format, dpi] of [['a4', 300], ['rotolo', 203]]) {
            await page.getByLabel('Formato', { exact: true }).selectOption(format);
            const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: false });
            const raster = spawnSync('pdftoppm', ['-r', String(dpi), '-png', '-singlefile'], { input: pdf });
            assert.equal(raster.status, 0, String(raster.stderr));
            assert.equal(await decode(raster.stdout), epc, `Readable on ${format} at ${dpi} dpi`);
        }
        assert.deepEqual(errors, []);
        console.log('PASS Data Matrix: previews, existing barcodes, exact decoded values, resize/presets, missing-code guard and readable A4/thermal PDFs');
    } finally {
        await browser.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
