// Airtable scheduled script. Supply the existing orders webhook key in syncKey.
const {syncKey}=input.config();
const baseId='appfq4D7MKC9YxUZi',tableId='tblGSZRKEPOHtUlQM';
const readAt=new Date().toISOString();
const sources=[
 {link:'fld1dDSyxAxZjiz5l',table:'tblDFEC3oUqfPGfWA',code:'fldfeAWgkmDqb6xjo',description:'fldI6dZ3K7kDbfKYG'},
 {link:'fldWajDLDaNIiimFz',table:'tblqaU7wupAAkxvNF',code:'fldjlBu5ud9UXSC0D',description:'fldR5gFPKLRUKC6G4',fallback:'fldzkeKFmisjmBDWe'}
];
const labels=value=>{
 const values=Array.isArray(value)?value:[value];
 return [...new Set(values.map(v=>typeof v==='string'?v.trim():v?.name?.trim()).filter(Boolean))].join(' · ');
};
const {records:orders}=await base.getTable(tableId).selectRecordsAsync({fields:sources.map(source=>source.link)});
const sourcesWithRows=[];
for(const source of sources){
 const ids=[...new Set(orders.flatMap(order=>(order.getCellValue(source.link)||[]).map(row=>row.id)))];
 const rows=new Map();
 for(let offset=0;offset<ids.length;offset+=100){
  const {records}=await base.getTable(source.table).selectRecordsAsync({
   recordIds:ids.slice(offset,offset+100),fields:[source.code,source.description,source.fallback].filter(Boolean)
  });
  for(const row of records)rows.set(row.id,{
   code:(labels(row.getCellValue(source.code))||(source.fallback?labels(row.getCellValue(source.fallback)):'' )).slice(0,250),
   description:labels(row.getCellValue(source.description)).slice(0,1500)
  });
 }
 sourcesWithRows.push({link:source.link,rows});
}
const payload=orders.map(order=>{
 const items=sourcesWithRows.flatMap(({link,rows})=>(order.getCellValue(link)||[]).map(row=>rows.get(row.id)));
 const distinct=new Map(items.filter(article=>article&&(article.code||article.description)).map(article=>[JSON.stringify(article),article]));
 return {id:order.id,articles:[...distinct.values()].slice(0,80)};
});
let updated=0;
for(let offset=0;offset<payload.length;offset+=10){
 const response=await fetch('https://ofvbgaweemjkzugdseua.supabase.co/functions/v1/mycroclean-airtable',{
  method:'POST',headers:{'Content-Type':'application/json','X-Mycroclean-Sync':syncKey},
  body:JSON.stringify({mode:'order_articles',baseId,tableId,readAt,records:payload.slice(offset,offset+10)})
 });
 if(!response.ok)throw Error('Sincronizzazione articoli CO non riuscita (HTTP '+response.status+').');
 updated+=Number((await response.json()).upserted)||0;
}
output.set('updated',updated);
