// Entry handling notice: acknowledge before continuing the existing registration.
// This does not retire a tag, record sewing work, or bypass other product checks.
(function(){
 const previousWarning=warningCheck;
 function showEntryWashLimit(g,code){return new Promise(resolve=>{
  const modal=$('#modal');
  show(`<section role="alertdialog" aria-labelledby="entryWashLimitTitle" style="border:3px solid #b92335;border-radius:16px;padding:24px;background:#fff5f5;color:#6d1925"><h2 id="entryWashLimitTitle" tabindex="-1" style="color:#ae162a">N. lavaggi superato</h2><p style="font-size:24px;font-weight:700">Mettilo di scarto e portalo al cucito.</p><p>Prodotto: <strong>${esc(productBarcode(g)||code)}</strong><br>Lavaggi eseguiti: <strong>${esc(g.wash)}</strong></p><p>Conferma di aver letto l’avviso per continuare la registrazione in entrata.</p><button type="button" class="btn" id="entryWashLimitConfirm">Ho capito · continua entrata</button></section>`);
  const prevent=e=>e.preventDefault();
  const preventScan=e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation()}};
  modal.addEventListener('cancel',prevent);modal.addEventListener('keydown',preventScan,true);
  const scan=$('#scan'),wasDisabled=!!scan?.disabled;if(scan)scan.disabled=true;
  $('#entryWashLimitTitle')?.focus();
  $('#entryWashLimitConfirm').onclick=()=>{
   modal.removeEventListener('cancel',prevent);modal.removeEventListener('keydown',preventScan,true);
   modal.close();if(scan)scan.disabled=wasDisabled;resolve();
  };
 });}
 warningCheck=async function(code){
  const g=db.garments.find(g=>g.id===resolveBarcode(code));
  if(stage==='Entrata'&&g&&Number.isFinite(Number(g.wash))&&Number(g.wash)>=80)await showEntryWashLimit(g,code);
  return previousWarning(code);
 };
})();
