const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('product-paging.js','utf8');
const section=source.slice(source.indexOf('async function productsLookupForScan'),source.indexOf('// Legacy aggregate'));
(async()=>{
 let saved=0,seen=[],lookupError=null,quality=true;const statuses=[];
 const ctx={current:{id:1,rows:[{code:'internal-1',state:'In lavorazione'}]},stage:'Uscita',db:{garments:[]},productRemote:{pinned:[]},cloudFlush:async()=>{},productsRead:async()=>{if(lookupError)throw Error(lookupError);return {rows:[{id:'internal-1',barcode:'PRINT-1'}]}},productsHydrate:rows=>ctx.db.garments=rows,resolveBarcode:code=>ctx.db.garments.find(g=>g.id===code||g.barcode===code)?.id||code,checkedProcess:async code=>{seen.push(code);if(!quality)return 'Controllo qualità richiesto';const row=ctx.current.rows.find(r=>r.code===code);if(!row)return 'Prodotto non presente nel lotto.';if(row.state==='Uscito')return 'Prodotto già uscito';row.state='Uscito';saved++;return null},window:{floor:{scanStatus:(...args)=>statuses.push(args)}},setTimeout,clearTimeout,AbortController};
 vm.createContext(ctx);vm.runInContext(section,ctx);
 assert.equal(await ctx.checkedProcess('PRINT-1'),null,'A barcode loaded by the lookup must resolve to its internal ID before saving');assert.deepEqual(seen,['internal-1']);assert.equal(saved,1);
 assert.match(await ctx.checkedProcess('PRINT-1'),/già uscito/);assert.equal(saved,1);
 ctx.current.rows[0].state='In lavorazione';quality=false;assert.match(await ctx.checkedProcess('PRINT-1'),/qualità/);assert.equal(saved,1);
 lookupError='Collegamento non disponibile';assert.match(await ctx.checkedProcess('PRINT-1'),/Collegamento/);assert.equal(statuses.at(-1)[0],'error');assert.equal(saved,1);
 lookupError=null;ctx.productsRead=async()=>{ctx.current={id:2,rows:[{code:'internal-1',state:'In lavorazione'}]};return {rows:[{id:'internal-1',barcode:'PRINT-1'}]}};
 assert.match(await ctx.checkedProcess('PRINT-1'),/Schermata cambiata/);assert.equal(saved,1);
 console.log('PASS uncached printed barcode, canonical ID, duplicate guard, quality guard, visible lookup errors and navigation race');
})().catch(e=>{console.error(e);process.exitCode=1});
