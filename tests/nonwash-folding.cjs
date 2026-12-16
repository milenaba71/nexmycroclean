const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const operator=fs.readFileSync('operator-view.js','utf8'),workflow=fs.readFileSync('lot-workflow.js','utf8');
const row={code:'PRODUCT-1',state:'Entrato',processingId:'LABEL',processingName:'Etichettare',washRequired:false,washed:false,completed:false,relabel:false};
const g={id:row.code,wash:7};let saves=0;
const ctx={F:{phase:'fold'},current:{id:1,rows:[row]},db:{garments:[g]},cloudUser:{email:'operator@example.invalid'},stage:'Lavorazione',process:()=>{},lotWritable:()=>true,userCan:()=>true,log:()=>saves++,button:(label,action,style,extra)=>({label,extra}),arg:JSON.stringify,attr:String,cloudFlush:async()=>{},warningCheck:async()=>null};
ctx.cloudBase={lots:[ctx.current]};
vm.createContext(ctx);
vm.runInContext(workflow.slice(workflow.indexOf('function lotRequiresFolding'),workflow.indexOf('function lotReady')),ctx);
vm.runInContext(operator.slice(operator.indexOf('const openRows='),operator.indexOf('const office='))+'\nthis.eligible=foldRows;',ctx);
vm.runInContext(operator.slice(operator.indexOf('function foldListedButton('),operator.indexOf('F.drawProducts=function')),ctx);
vm.runInContext(workflow.slice(workflow.indexOf('const processBeforeWorkflow='),workflow.indexOf('function bindAutoScanner')),ctx);
assert.equal(ctx.eligible(ctx.current).length,1,'No-wash garments must be offered for folding');
// Buttons must not demand a wash for the explicitly non-wash route.
ctx.button=(label,action,style,extra)=>extra||'enabled';assert.doesNotMatch(ctx.foldListedButton(row),/Attendi il lavaggio|disabled/);
(async()=>{
 assert.equal(await ctx.checkedProcess(row.code),null);assert.equal(row.completed,true);assert.equal(row.washed,false);assert.equal(g.wash,7);assert.equal(saves,1);assert(row.foldedAt);assert.equal(row.foldedBy,'operator@example.invalid');assert.equal(ctx.eligible(ctx.current).length,0);
 const conditions=[{washRequired:true,washed:false},{washRequired:undefined,washed:false},{washBatchId:'batch',washed:false},{requiresDrying:true,dryState:'running'},{rewashPending:true}];
 for(const c of conditions){const r={...row,completed:false,foldedAt:null,...c};assert.equal(ctx.eligible({rows:[r]}).length,0,JSON.stringify(c));}
 ctx.stage='Uscita';assert.equal(await ctx.checkedProcess(row.code),null);assert.equal(row.state,'Uscito');assert.equal(g.wash,7);assert.equal(saves,2);
 console.log('PASS non-wash folding eligibility/button, saved completion and operator, no wash added, normal wash/dry/rewash guards and exit');
})().catch(e=>{console.error(e);process.exitCode=1});
