const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

async function main() {
    const { window } = new JSDOM('<dialog id="modal" open></dialog>', { runScripts: 'outside-only' });
    const today = '2026-12-23';
    const line = { id: 'LINE', typeId: 'CAMICE', typeName: 'CAMICE', sizeId: 'M', sizeName: 'M', quantity: 3 };
    const scheduled = { id: 'FUTURE', number: '4 bis rev', status: 'active', start: '2026-12-30', end: '2029-12-30', lines: [line] };
    const expired = { ...scheduled, id: 'EXPIRED', start: '2025-01-01', end: '2026-12-22' };
    const otherStates = ['draft', 'suspended', 'closed'].map(status => ({ ...scheduled, id: status, status }));
    const customer = { id: 'CNR', name: 'CNR test', rentalContracts: [scheduled, expired, ...otherStates] };
    const otherCustomer = { id: 'OTHER', name: 'Altro cliente', rentalContracts: [{ ...scheduled, id: 'OTHER-FUTURE' }] };
    try {
        Object.assign(window, {
            $: selector => window.document.querySelector(selector),
            db: { clientRecords: [customer, otherCustomer], garments: [] },
            cloudUser: { name: 'Operatore test', email: 'test@example.invalid' },
            catalogRows: () => [],
            userCan: () => true,
            productIsDiscard: () => false,
            yes: () => false,
            esc: value => String(value),
            lotDate: value => value.split('-').reverse().join('/'),
            clientByName: name => window.db.clientRecords.find(c => c.name === name),
            mapped() {},
            garmentTable() {},
            labelRow() {},
            render() {},
            async productCard() {
                window.$('#modal').innerHTML = `<form id="productForm">
                    <input name="client" value="${customer.name}">
                    <label>Proprietà<select name="rental"><option value="yes">Noleggio</option></select></label>
                    <input name="type" value="CAMICE"><input name="size"><input name="name">
                    <input name="dept"><input name="color"><input name="wash" value="0"><input name="max" value="80">
                </form>`;
            },
        });
        const rentals = fs.readFileSync('rentals.js', 'utf8');
        window.eval(rentals.slice(0, rentals.indexOf('function rentalChooseFilter')));
        window.rentalToday = () => today;
        window.eval(fs.readFileSync('rental-products.js', 'utf8'));
        window.eval(fs.readFileSync('searchable-selects.js', 'utf8'));
        await window.productCard(null);
        const form = window.$('#productForm');
        const select = form.elements.namedItem('rentalContractId');
        assert.deepEqual(Array.from(select.options, option => option.value), ['', '__stock__', 'FUTURE']);
        assert.equal(select.value, '', 'Future contracts require an explicit choice');
        const product = { id: 'NEW', client: customer.name, type: 'CAMICE', size: 'M', rental: true, raw: {} };
        assert.throws(() => window.prepareProductRental({ ...product }, form, null), /Scegli un contratto/);

        const search = window.$('input[aria-label="Contratto di noleggio"]');
        search.value = '4 bis rev';
        search.dispatchEvent(new window.Event('input', { bubbles: true }));
        const option = window.$('[role="listbox"][aria-label="Contratto di noleggio"] [role="option"]');
        assert.match(option.textContent, /4 bis rev.*30\/12\/2026/);
        option.click();
        assert.equal(select.value, scheduled.id);
        assert.equal(form.elements.namedItem('size').value, 'M');
        assert.match(form.querySelector('#productRentalPreview').textContent, /riepiloghi attivi dal 30\/12\/2026/);
        assert.throws(() => window.prepareProductRental({ ...product, size: 'XL' }, form, null), /una sola dotazione/);
        window.prepareProductRental(product, form, null);
        assert.deepEqual({ ...product.rentalContract }, { clientId: 'CNR', contractId: 'FUTURE' });
        assert.equal(product.raw['CONTRATTO NOLEGGIO'], '4 bis rev');
        window.db.garments.push(product);
        assert.equal(window.rentalClientTotals(customer).assigned, 0);
        window.rentalToday = () => '2026-12-30';
        assert.equal(window.rentalClientTotals(customer).assigned, 1);
        window.rentalToday = () => today;

        scheduled.lines[0].quantity = 4;
        assert.throws(() => window.prepareProductRental({ ...product }, form, null), /Il contratto è cambiato/);
        form.elements.namedItem('client').value = otherCustomer.name;
        form.elements.namedItem('client').dispatchEvent(new window.Event('change'));
        assert.deepEqual(Array.from(select.options, option => option.value), ['', '__stock__', 'OTHER-FUTURE']);
        select.value = '__stock__';
        const stock = { ...product, client: otherCustomer.name };
        window.prepareProductRental(stock, form, null);
        assert.equal(stock.rentalContract, null);

        console.log('PASS future contracts in the searchable product selector, explicit assignment, line matching, totals at start date, stock, other clients and stale contract guard');
    } finally {
        window.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
