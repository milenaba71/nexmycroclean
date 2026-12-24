const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

const dom = new JSDOM('<div id="app"><button id="entryNewProduct">Nuovo prodotto</button></div><dialog id="modal"></dialog>',
  { runScripts: 'outside-only', url: 'https://test.invalid' });
const w = dom.window;
const modal = w.document.querySelector('#modal');
Object.assign(w, {
  cloudUser: { email: 'operator@test.invalid' },
  current: { id: 212, client: 'Cliente test' },
  stage: 'Entrata',
  lotWritable: () => true,
  userCan: permission => permission === 'lots_work',
  lotBusy: () => false,
  washBusy: false,
  cloudStopped: false,
  catalogRows: () => [{ id: 'TYPE', name: 'Pantalone', active: true }],
  notify: () => {},
  lotno: lot => String(lot.id),
  esc: String,
  show: html => { modal.innerHTML = html; modal.open = true; },
});
w.eval(fs.readFileSync('entry-barcode-batch.js', 'utf8'));
w.document.querySelector('#entryBarcodeBatch').click();
const input = w.document.querySelector('#entryBatchInput');
const list = w.document.querySelector('#entryBatchList');
const count = w.document.querySelector('#entryBatchCount');
function scan(code, key = 'Enter') {
  input.value = code;
  input.dispatchEvent(new w.KeyboardEvent('keydown', { key, bubbles: true }));
}
scan('FIRST');
const firstRow = list.firstElementChild;
for (let n = 1; n < 100; n++) scan('TEST-' + n, n % 2 ? 'Enter' : 'Tab');
assert.equal(list.childElementCount, 100);
assert.equal(list.firstElementChild, firstRow);
assert.equal(w.document.activeElement, input);
scan('first');
scan('OVERFLOW');
assert.match(count.textContent, /100 codici distinti · 1 duplicati ignorati · 1 oltre il limite/);
firstRow.querySelector('button').click();
assert.equal(list.childElementCount, 99);
scan('<TEXT>');
assert.equal(list.childElementCount, 100);
assert.equal(list.lastElementChild.firstChild.textContent.trim(), '<TEXT>');
assert.equal(input.value, '');
dom.window.close();
console.log('PASS 100 consecutive scans, unchanged prior rows, retained focus, duplicates, limit and safe text');
