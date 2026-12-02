(function () {
  const title = 'Magazzino sacchetti';
  const officeVisible = () => cloudUser && !window.floor?.active &&
    (cloudUser.role === 'admin' || userCan('production_manage'));
  let version = 0;
  const rpc = async (action, p = {}) => {
    if (!officeVisible()) throw new Error('Magazzino disponibile nella vista ufficio.');
    const {data,error} = await appSupabase.rpc('laundry_bag_stock',{action,p});
    if (error) throw new Error(error.message);
    return data;
  };
  const text = value => esc(String(value ?? '')).replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  async function view() {
    const token = ++version, app = $('#app');
    app.innerHTML = heading(title,'Giacenze e consumi alla conferma di uscita dei capi.')+'<div class="panel" id="bagView" style="padding:16px">Caricamento…</div>';
    const panel = $('#bagView');
    try {
      const data = await rpc('read');
      if (!officeVisible() || token !== version || !panel.isConnected) return;
      const {bags,rules,history} = data;
      const names = new Map(bags.map(b=>[b.id,b.name]));
      const choices = bags.map(b=>'<option value="'+text(b.id)+'">'+text(b.name)+'</option>').join('');
      const clients=ensureClients();
      const clientNames=new Map(clients.map(c=>[String(c.id),c.name]));
      const clientField='<label>Cliente<select name="client_id"><option value="">Tutti i clienti</option>'+clients.filter(c=>c.active!==false && !c.mergedInto).map(c=>'<option value="'+text(c.id)+'">'+text(c.name)+'</option>').join('')+'</select></label>';
      const typeChoices = catalogRows('type').filter(t=>t.active).map(t=>'<option value="'+text(t.id)+'">'+text(t.name)+'</option>').join('');
      const manage = userCan('products_manage');
      const form = (id,fields,caption) => '<form id="'+id+'" style="display:flex;align-items:end;gap:8px;flex-wrap:wrap;margin:12px 0">'+fields+'<button class="btn">'+caption+'</button></form>';
      const bagField = '<label>Sacchetto<select required name="bag">'+choices+'</select></label>';
      const table = (heads,rows,empty) => rows.length?'<div class="scroll"><table><thead><tr>'+heads.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(c=>'<tr>'+c.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'<p>'+empty+'</p>';
      panel.innerHTML = '<button id="bagRefresh" class="btn secondary">Aggiorna giacenza</button><h2>Giacenza in pezzi</h2>'+
        table(['Sacchetto','Disponibili'],bags.map(b=>[text(b.name),'<b>'+text(b.stock)+'</b>'+(b.stock<0?' · Verifica i carichi':'')]),'Inserisci il primo tipo di sacchetto.')+
        (manage?form('bagCreate','<label>Nuovo tipo di sacchetto<input required maxlength="120" name="name"></label>','Aggiungi sacchetto'):'')+
        (manage&&bags.length?form('bagMove',bagField+'<label>Movimento<select name="sign"><option value="1">Carico</option><option value="-1">Rettifica in diminuzione</option></select></label><label>Pezzi<input required type="number" min="1" max="2147483647" step="1" name="quantity"></label><label>Causale<input name="note" required maxlength="250" placeholder="Es. inventario iniziale"></label>','Registra movimento'):'')+
        '<h2>Distinta base</h2><p>Il capo usa il sacchetto della sua tipologia. Per ogni cliente puoi indicare quanti capi contiene una confezione. Il conteggio riparte per ogni lotto. Una regola sul singolo codice ha precedenza.</p>'+
        table(['Associazione','Capo','Cliente','Sacchetto','Sacchetti per confezione','Capi per confezione',...(manage?['']:[])],rules.map((r,i)=>[r.scope==='type'?'Tipologia':'Prodotto',text(r.label),text(r.client_id?(clientNames.get(r.client_id)||r.client_id):'Tutti'),text(names.get(r.bag)),text(r.quantity),text(r.capacity),...(manage?['<button type="button" class="btn secondary" data-rule-edit="'+i+'">Modifica</button> <button type="button" class="link" data-rule="'+i+'">Rimuovi</button>']:[])]),'Nessuna associazione configurata.')+
        (manage&&bags.length?form('bagRule','<label>Applica a<select name="scope"><option value="type">Tipologia</option><option value="product">Singolo prodotto</option></select></label><label id="bagType">Tipo capo<select name="type" required>'+typeChoices+'</select></label><label id="bagProduct" hidden>Barcode / tag<input name="product" disabled></label>'+clientField+bagField+'<label>Capi per confezione<input required name="capacity" type="number" min="1" max="10000" value="1"></label><label>Sacchetti per confezione<input name="quantity" type="number" min="1" max="1000" required value="1"></label>','Salva associazione'):'')+
        '<h2>Ultimi 100 movimenti</h2>'+table(['Data','Sacchetto','Pezzi','Causale','Lotto','Codice capo'],history.map(m=>[text(new Date(m.at).toLocaleString('it-IT')),text(names.get(m.bag)),text(m.delta),text(m.note||'Uscita capo'),m.lot?text(lotno({id:m.lot})):'',text(m.product)]),'Nessun movimento registrato.')+'<p role="alert" id="bagError"></p>';
      $('#bagRefresh').onclick = view;
      async function write(button,action,p) {
        button.disabled=true;
        try {await rpc(action,p); if(panel.isConnected) await view();}
        catch(e){if(panel.isConnected){$('#bagError').textContent=e.message;notify(e.message);button.disabled=false;}}
      }
      function bind(id, action, payload) {
        const f=document.getElementById(id);
        if(f) f.onsubmit=e=>{e.preventDefault();write(f.querySelector('button'),action,payload(Object.fromEntries(new FormData(f))));};
      }
      bind('bagCreate','create',p=>p);
      let request=crypto.randomUUID();
      if($('#bagMove')) $('#bagMove').oninput=()=>{request=crypto.randomUUID();};
      bind('bagMove','move',p=>({...p,quantity:Number(p.quantity)*Number(p.sign),request}));
      let editingRule=null;
      bind('bagRule','rule',p=>editingRule?{
        ...p,scope:editingRule.scope,target:editingRule.target,
        client_id:editingRule.client_id||'',department_id:editingRule.department_id||''
      }:{...p,target:p[p.scope]});
      const ruleForm=$('#bagRule');
      const scope=panel.querySelector('[name=scope]');
      if(scope)scope.onchange=()=>{
        const product=scope.value==='product';
        $('#bagType').hidden=product;$('#bagProduct').hidden=!product;
        $('#bagType select').disabled=product;$('#bagProduct input').disabled=!product;$('#bagProduct input').required=product;
      };
      if(ruleForm){
        const save=ruleForm.querySelector('button');
        const context=document.createElement('p');context.hidden=true;context.setAttribute('role','status');context.style.cssText='flex-basis:100%;margin:0';
        const cancel=document.createElement('button');cancel.type='button';cancel.className='btn secondary';cancel.textContent='Annulla';cancel.hidden=true;
        ruleForm.prepend(context);ruleForm.append(cancel);
        const sync=select=>select.dispatchEvent(new Event('change',{bubbles:true}));
        function selectValue(name,value,label){
          const select=ruleForm.elements.namedItem(name),id=String(value??'');
          if(!Array.from(select.options).some(o=>o.value===id)){
            const option=document.createElement('option');option.value=id;option.textContent=label||id;option.dataset.editPlaceholder='true';select.append(option);
          }
          select.value=id;sync(select);
        }
        cancel.onclick=()=>{
          editingRule=null;ruleForm.reset();
          ruleForm.querySelectorAll('[data-edit-placeholder]').forEach(o=>o.remove());
          scope.disabled=false;ruleForm.elements.client_id.disabled=false;scope.onchange();
          ruleForm.querySelectorAll('select').forEach(sync);
          context.hidden=true;cancel.hidden=true;save.textContent='Salva associazione';
        };
        panel.querySelectorAll('[data-rule-edit]').forEach(button=>button.onclick=()=>{
          editingRule=rules[Number(button.dataset.ruleEdit)];const r=editingRule;
          selectValue('scope',r.scope);
          if(r.scope==='type')selectValue('type',r.target,r.label);
          else ruleForm.elements.product.value=r.target;
          selectValue('client_id',r.client_id||'',clientNames.get(String(r.client_id))||r.client_id);
          selectValue('bag',r.bag,names.get(r.bag));
          ruleForm.elements.capacity.value=r.capacity||1;ruleForm.elements.quantity.value=r.quantity;
          for(const name of ['scope','type','product','client_id'])ruleForm.elements.namedItem(name).disabled=true;
          ruleForm.querySelectorAll('select').forEach(select=>{if(select!==scope)sync(select)});
          context.textContent='Modifica associazione: '+r.label+' · '+(r.client_id?(clientNames.get(String(r.client_id))||r.client_id):'Tutti i clienti')+'. Aggiorna il sacchetto o le quantità per questa associazione.';
          context.hidden=false;cancel.hidden=false;save.textContent='Salva modifiche';$('#bagError').textContent='';
          ruleForm.scrollIntoView({block:'center',behavior:'smooth'});ruleForm.elements.capacity.focus({preventScroll:true});
        });
      }
      panel.querySelectorAll('[data-rule]').forEach(b=>b.onclick=()=>{
        const r=rules[Number(b.dataset.rule)];
        if(confirm('Rimuovere l’associazione per '+r.label+'?'))write(b,'remove',{scope:r.scope,target:r.target,client_id:r.client_id,department_id:r.department_id});
      });
    } catch(e){if(panel.isConnected)panel.textContent=e.message;}
  }
  const before=render;
  render=function(...args){
    const result=before.apply(this,args);
    const nav=$('#nav');
    if(!officeVisible()){
      $('#bagStockNav')?.remove();
      return result;
    }
    if(nav && !$('#bagStockNav')){
      const b=document.createElement('button');b.id='bagStockNav';b.textContent=title;b.onclick=()=>{if(officeVisible())go(title);};
      nav.appendChild(b);
    }
    if(page===title && !current)view();
    return result;
  };
})();
