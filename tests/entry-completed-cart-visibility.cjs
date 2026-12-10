const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(require('path').join(__dirname,'../operator-view.js'),'utf8');

// Completed carts remain in the lot overview so its visible counts reconcile.
const lotBatches=[
 {id:'206',state:'estimated',quantity:44},
 {id:'208',state:'running',quantity:50},
 {id:'209',state:'ready',quantity:1},
 {id:'210',state:'gathering',quantity:4}
];
const cards=[...lotBatches,{id:'missing'}].map(b=>({
 dataset:{washBatch:b.id},hidden:false,start:{hidden:false},remove:{hidden:false},
 querySelectorAll(selector){return selector.includes('washStartDialog')?[this.start]:[this.remove]}
}));
const lotContext={F:{phase:'entry'},washState:{batches:lotBatches},$:()=>({querySelectorAll:()=>cards})};
vm.createContext(lotContext);
const decorateCarts=source.split('\n').find(line=>line.includes("if(F.phase==='entry'){const carts=$('#washCarts')"));
assert(decorateCarts,'entry cart decoration exists');
vm.runInContext(decorateCarts,lotContext);
assert.equal(cards[0].hidden,false,'completed cart 206 must remain visible');
assert.equal(cards.filter(c=>!c.hidden).reduce((sum,c)=>sum+lotBatches.find(b=>b.id===c.dataset.washBatch).quantity,0),99);
assert.equal(cards[0].start.hidden,true,'completed cart cannot restart from entry');
assert.equal(cards[1].start.hidden,true,'running cart cannot restart from entry');
assert.equal(cards[2].start.hidden,false,'ready cart keeps its start action');
assert.equal(cards[3].start.hidden,false,'partial cart keeps its start action');
assert.equal(cards[4].hidden,true,'unknown carts stay hidden');
assert(cards.every(c=>c.remove.hidden),'entry cannot delete carts');
console.log('PASS: entry shows all 99 lot products including 44 in completed cart 206, with action guards preserved');
