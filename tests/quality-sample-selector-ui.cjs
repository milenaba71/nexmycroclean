const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');const {JSDOM}=require(process.env.JSDOM_PATH);
(async()=>{const dom=new JSDOM('<main id="app"></main><dialog id="modal"></dialog>',{runScripts:'outside-only'}),ctx=dom.getInternalVMContext(),doc=dom.window.document;
dom.window.HTMLElement.prototype.scrollIntoView=function(){};
const rows=[{code:'old',state:'Uscito'},{code:'internal-573',state:'In lavorazione'},{code:'internal-574',state:'In lavorazione'},{code:'internal-575',state:'In lavorazione'}];
const data={enabled:true,revision:1,rows,samples:[{code:'old',outcome:'pass'}],sample_target:2,additional_sample_allowed:true,sample_candidates:rows.slice(1).map(r=>r.code),eligible:rows.slice(1).map(r=>r.code),released:[],checks:[]};
Object.assign(ctx,{$:s=>doc.querySelector(s),current:null,cloudUser:{},db:{lots:[{id:69,client:'John Crane'}],garments:rows.map((r,i)=>({id:r.code,barcode:i?String(115446572+i):'20263798P'}))},esc:s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),detail(){},checkedProcess(){},cloudRequest:async()=>({}),cloudAccept(){},cloudFlush:async()=>{},userCan:()=>true,notify(){},lotno:l=>'L.'+l.id,show:s=>{doc.querySelector('#modal').innerHTML=s;doc.querySelector('#modal').open=true},appSupabase:{rpc:async(name,args)=>{if(args.p_action==='record'){ctx.saved=args.p;return {data:{checks:[{outcome:'pass'}]}}}return {data}}}});
doc.querySelector('#modal').close=function(){this.open=false};
vm.runInContext(fs.readFileSync('lot-quality.js','utf8'),ctx);vm.runInContext(fs.readFileSync('searchable-selects.js','utf8'),ctx);
const tick=()=>new Promise(r=>setTimeout(r,0));
await ctx.LotQuality.open(69);await tick();
let select=doc.querySelector('[name=sample_code]'),input=select.nextElementSibling;assert.equal(select.options.length,4);assert.match(doc.body.textContent,/campione precedente non è più disponibile/);assert.equal(ctx.saved,undefined);
input.value='115446573';input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));assert.equal(input.checkValidity(),true);assert.equal(select.value,'internal-573');assert.equal(ctx.saved,undefined,'scanning only selects, does not invent a quality result');
const form=doc.querySelector('#qualityForm');for(const k of ['clean','dry','integrity','identity','packing','outcome']){const s=form.elements[k];s.value=k==='outcome'?'pass':'ok';s.dispatchEvent(new dom.window.Event('change'));}
assert(form.checkValidity());await form.onsubmit({preventDefault(){},target:form,submitter:form.querySelector('[type=submit]')});assert.equal(ctx.saved.sample_code,'internal-573');assert.equal(ctx.saved.outcome,'pass');assert.equal(ctx.saved.revision,1);
// Existing sampled code must remain directly scannable without a label suffix.
data.samples.push({code:'internal-573',outcome:'pass'});data.additional_sample_allowed=false;data.sample_candidates=['internal-573'];await ctx.LotQuality.open(69);await tick();select=doc.querySelector('[name=sample_code]');input=select.nextElementSibling;input.value='115446573';input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));assert.equal(select.value,'internal-573');assert(input.checkValidity());
input.value='999999';input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));assert.equal(input.checkValidity(),false);
// No impossible empty required selector; distinct messages for workflow holds and sample limit.
data.sample_candidates=[];await ctx.LotQuality.open(69);await tick();assert.equal(doc.querySelector('#qualityForm'),null);assert.match(doc.body.textContent,/responsabile qualità/);
data.eligible=[];await ctx.LotQuality.open(69);await tick();assert.equal(doc.querySelector('#qualityForm'),null);assert.match(doc.body.textContent,/Completa le lavorazioni/);
// A repaired failed sample can be selected explicitly without creating a result.
data.eligible=['internal-573'];data.sample_candidates=['internal-573'];data.samples=[{code:'internal-573',outcome:'fail'}];data.retired_samples=[{code:'old',outcome:'fail'}];ctx.db.garments[0].barcode='__untagged__:old';ctx.saved=undefined;
await ctx.LotQuality.open(69);await tick();assert.match(doc.body.textContent,/Ricontrolla capo sistemato/);assert.match(doc.body.textContent,/Campioni dismessi/);assert(!doc.body.textContent.includes('__untagged__:'));
doc.querySelector('[data-quality-recheck]').click();assert.equal(doc.querySelector('[name=sample_code]').value,'internal-573');assert.equal(ctx.saved,undefined);assert.equal(doc.querySelector('[name=outcome]').value,'','operator must enter a real new outcome');
data.sample_candidates=[];await ctx.LotQuality.open(69);await tick();assert.equal(doc.querySelector('[data-quality-recheck]'),null);assert.match(doc.body.textContent,/Completa le lavorazioni e gli interventi del capo/);
data.eligible=['internal-573'];data.sample_candidates=['internal-573'];ctx.userCan=()=>false;await ctx.LotQuality.open(69);await tick();assert.equal(doc.querySelector('#qualityForm'),null);assert.equal(doc.querySelector('[data-quality-recheck]'),null);
dom.window.close();console.log('PASS selector: exact scanned barcode maps to internal ID, real checklist required, recheck barcode accepted, unknown rejected, no empty form, unauthorized users read only');})().catch(e=>{console.error(e);process.exit(1)});
