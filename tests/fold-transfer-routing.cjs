const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync(f+'.js','utf8');
const garment={id:'AC1',type:'VESTAGLIA AC',client:'Nuovo',raw:{}};
const row={code:garment.id,state:'In lavorazione',washBatchId:'water'};
const F={active:true,screen:'lot',phase:'fold',foldDepartment:'clean'};
let writes=0,revision=2;
const c={F,window:{floor:F},stage:'Lavorazione',current:{id:42,client:'Nuovo',rows:[row]},
 db:{lots:[],garments:[{...garment,client:'Vecchio',type:'TUTA'}]},washState:{batches:[{id:'water',machine_kind:'water'}]},
 cloudRevision:1,cloudFlush:async()=>{},cloudRequest:async()=>({revision}),
 cloudAccept:s=>{c.cloudRevision=s.revision;c.db.garments=[garment]},
 resolveBarcode:x=>x.toUpperCase(),newEntryLookupIsCurrent:()=>false,
 checkedProcess:async()=>{writes++;return null}};
vm.createContext(c);
const operator=read('operator-view'),alert=read('lot-mismatch-alert');
for(const src of [read('product-barcodes').split('function addProductProcessingFields')[0],read('floor-routing'),
 operator.slice(operator.indexOf('F.foldScanError='),operator.indexOf('function entryRegisteredMessage')),
 alert.split('function showLotMismatch')[0],alert.slice(alert.indexOf('const checkedBeforeLotMismatch'),alert.indexOf('const lotMismatchStyle'))])vm.runInContext(src,c);
(async()=>{
 assert.match(await c.checkedProcess('ac1'),/Nuovo.*Acqua/);
 assert.equal(writes,0);
 F.foldDepartment='water';
 assert.equal(await c.checkedProcess('AC1'),null);
 assert.equal(writes,1);
 row.state='Uscito';F.foldDepartment='clean';
 assert.match(await c.checkedProcess('AC1'),/già uscito/);
 assert.equal(writes,1);
 c.showLotMismatch=async()=>{};
 garment.client='Altro';
 assert.match(await c.checkedProcess('AC1'),/azienda/);
 assert.equal(writes,1);
 console.log('Transferred garment, wrong department, correct scan, duplicate and wrong customer passed');
})().catch(e=>{console.error(e);process.exitCode=1});

{
 const rows=[{code:'AC2',state:'Uscito',foldedAt:'now'},{code:'C1',state:'Entrato'}];
 const garments=[{id:'AC2',type:'VESTAGLIA AC'},{id:'C1',type:'CAMICE'}];
 const lot={id:1,client:'Unico',rows};
 const scope={db:{garments},washState:{},F:{phase:'fold',foldDepartment:'clean'},lotRequiresFolding:()=>true,
  productBarcode:g=>g?.id,lotno:l=>l.id,esc:String};
 vm.createContext(scope);
 for(const src of [read('product-barcodes').split('function addProductProcessingFields')[0],read('floor-routing'),
 operator.slice(operator.indexOf('function foldScope('),operator.indexOf('F.selectFoldDepartment=')),
 operator.slice(operator.indexOf('function phaseProgressMarkup('),operator.indexOf('function updatePhaseProgress('))])vm.runInContext(src,scope);
 const markup=()=>scope.phaseProgressMarkup(lot,'fold',garments,'AC2');
 assert.doesNotMatch(markup(),/AC2|VESTAGLIA|Ultimo capo/);
 assert.match(markup(),/C1/);
 scope.F.foldDepartment='water';
 assert.match(markup(),/AC2/);
 assert.match(markup(),/1 uscite registrate/);
 assert.doesNotMatch(markup(),/C1|CAMICE/);
 assert.equal(lot.rows.length,2);
}
