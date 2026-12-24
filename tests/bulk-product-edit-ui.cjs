const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const context={updateProductSelection(){},FormData:class{constructor(form){this.form=form}getAll(k){return this.form[k]||[]}get(k){return this.form[k]??null}},console};vm.createContext(context);vm.runInContext(fs.readFileSync('product-bulk-edit.js','utf8'),context);
let p=context.productEditPatch({apply:['size'],size:'U',client:'DO NOT CHANGE',NOTE:''});assert.equal(JSON.stringify(p),'{"size":"U"}');
p=context.productEditPatch({apply:['estimatedBirthDate','NOTE'],estimatedBirthDate:'2020-02-29',NOTE:''});assert.equal(p.estimatedBirthDate,'2020-02-29');assert.equal(p.NOTE,'');
assert.throws(()=>context.productEditPatch({apply:[]}),/Spunta/);assert.throws(()=>context.productEditPatch({apply:['size'],size:''}),/Seleziona/);
assert.equal(JSON.stringify(context.productEditPatch({apply:['LOTTO'],LOTTO:' 0007-A '})), '{"LOTTO":"0007-A"}');
assert.equal(JSON.stringify(context.productEditPatch({apply:['LOTTO'],LOTTO:''})), '{"LOTTO":""}');
assert.equal(JSON.stringify(context.productEditPatch({apply:['NOTE'],LOTTO:'0007-A',NOTE:'Nota'})), '{"NOTE":"Nota"}');
assert.match(context.productEditControl('LOTTO','Lotto identificativo del prodotto'),/<input name="LOTTO" type="text"/);
const rentalRef={clientId:'client-a',contractId:'contract-a'};
p=context.productEditPatch({apply:['airtableOrderId','rentalContract'],airtableOrderId:'recA',rentalContract:JSON.stringify(rentalRef),name:'DO NOT CHANGE'});
assert.deepEqual(JSON.parse(JSON.stringify(p)),{airtableOrderId:'recA',rentalContract:rentalRef});
p=context.productEditPatch({apply:['airtableOrderId','rentalContract'],airtableOrderId:'__remove__',rentalContract:'__remove__'});
assert.deepEqual(JSON.parse(JSON.stringify(p)),{airtableOrderId:'',rentalContract:null});
assert.throws(()=>context.productEditPatch({apply:['airtableOrderId'],airtableOrderId:''}),/Scegli un valore.*Airtable/);
assert.throws(()=>context.productEditPatch({apply:['rentalContract'],rentalContract:''}),/Scegli un valore.*noleggio/);
const client={id:'client-a',name:'Cliente A',rentalContracts:[
 {id:'contract-a',number:'N-01',status:'active',start:'2099-01-01'},
 {id:'old',number:'CHIUSO',status:'closed'}
]};
Object.assign(context,{
 db:{clientRecords:[client,{id:'inactive',name:'Disattivato',active:false}]},
 airtableOrders:[{id:'recA',clientId:'client-a',code:'OC-1',customerOrder:'Rif-1'},
  {id:'unmapped',code:'Non abbinato'},{id:'recInactive',clientId:'inactive',code:'Non disponibile'}],
 airtableOrderClientId:order=>order.clientId,
 rentalContracts:record=>record.rentalContracts||[],
 rentalAssignableContract:contract=>contract.status==='active',
 rentalScheduledContract:contract=>contract.start==='2099-01-01',
 lotDate:()=> '01/01/2099',
 esc:value=>value.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')
});
let options=context.productEditLinkControl('airtableOrderId',true);
assert.match(options,/Cliente A · OC-1 · Rif-1/);
assert.match(options,/Rimuovi il collegamento al CO/);
assert.doesNotMatch(options,/unmapped|recInactive/);
options=context.productEditLinkControl('airtableOrderId',false);
assert.match(options,/Elenco CO non disponibile/);
assert.doesNotMatch(options,/OC-1/);
options=context.productEditLinkControl('rentalContract',false);
assert.match(options,/Cliente A · N-01 · Decorrenza 01\/01\/2099/);
assert.match(options,/&quot;contractId&quot;:&quot;contract-a&quot;/);
assert.match(options,/Scorta · senza contratto/);
assert.doesNotMatch(options,/CHIUSO/);
const source=fs.readFileSync('product-card.js','utf8');assert(source.includes("productInput('Data presunta nascita indumento (facoltativa)','estimatedBirthDate',toDateInput(r['DATA PRESUNTA NASCITA INDUMENTO']),'date')"));
const save=fs.readFileSync('product-barcodes.js','utf8');assert(save.includes("'DATA PRESUNTA NASCITA INDUMENTO':dateLabel(f.get('estimatedBirthDate'))"));
console.log('PASS only checked fields submitted, dates, CO and rental selectors, explicit clearing and unavailable choices');
