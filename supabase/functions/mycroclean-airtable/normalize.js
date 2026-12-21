export const BASE_ID='appfq4D7MKC9YxUZi',TABLE_ID='tblGSZRKEPOHtUlQM';
export const FIELD_IDS=['fldKCNbbVRirKSf0y','fldnTkwzkoazVkpr6','fldwBiPFDEc24rPAT','fldUTrJT2wymfWjU3','fldymGZC0qnmchG8N','fldw06b7swWUzOYFU','fldFKHeonn9ZWTvHW','fldGA1tcgZpfl653F','fldBH13xnXm6y13GM','fld3IVDbNaVTql3i3','fldVvDiAjI9KtD9PH','fldY7cCA1Hd5Pz9Lx','fld2GHt8Hhvx04SLe'];
export function normalizeOrder(record){if(!record||!/^rec[A-Za-z0-9]{14}$/.test(record.id))throw Error('INVALID_RECORD');let f=record.cellValuesByFieldId;if(!f||typeof f!=='object'||Array.isArray(f))throw Error('INVALID_FIELDS');const text=x=>typeof x==='string'?x.slice(0,10000):typeof x==='number'?String(x):x&&typeof x.name==='string'?x.name:'';const number=x=>typeof x==='number'&&Number.isFinite(x)?x:null;const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)?x:null;const clients=Array.isArray(f.fldGA1tcgZpfl653F)?f.fldGA1tcgZpfl653F.filter(c=>c&&/^rec[A-Za-z0-9]{14}$/.test(c.id)).map(c=>({id:c.id,name:text(c)})):[];return {id:record.id,data:{code:text(f.fldwBiPFDEc24rPAT),number:number(f.fldnTkwzkoazVkpr6),customerOrder:text(f.fldUTrJT2wymfWjU3),productionLot:text(f.fldymGZC0qnmchG8N),texoCode:text(f.fldw06b7swWUzOYFU),orderDate:date(f.fldFKHeonn9ZWTvHW),due:date(f.fld3IVDbNaVTql3i3),clients,status:text(f.fldBH13xnXm6y13GM),quantity:number(f.fldY7cCA1Hd5Pz9Lx),remaining:number(f.fldVvDiAjI9KtD9PH),notes:text(f.fld2GHt8Hhvx04SLe)}}}
export function normalizePayload(payload){if(payload?.baseId!==BASE_ID||payload?.tableId!==TABLE_ID||!Array.isArray(payload.records)||payload.records.length>500||!Number.isFinite(Date.parse(payload.readAt)))throw Error('INVALID_PAYLOAD');let ids=new Set();return {baseId:BASE_ID,tableId:TABLE_ID,readAt:payload.readAt,records:payload.records.map(r=>{if(ids.has(r.id))throw Error('DUPLICATE_RECORD');ids.add(r.id);return normalizeOrder(r)})}}

export function normalizeArticlesPayload(payload){
 const validId=id=>typeof id==='string'&&/^rec[A-Za-z0-9]{14}$/.test(id);
 const text=(value,length)=>typeof value==='string'?value.trim().slice(0,length):'';
 if(payload?.mode!=='order_articles'||payload.baseId!==BASE_ID||payload.tableId!==TABLE_ID
  ||!Number.isFinite(Date.parse(payload.readAt))||!Array.isArray(payload.records)||payload.records.length>100)throw Error('INVALID_PAYLOAD');
 const ids=new Set();
 const records=payload.records.map(row=>{
  if(!validId(row?.id)||ids.has(row.id)||!Array.isArray(row.articles)||row.articles.length>80)throw Error('INVALID_ORDER_ARTICLES');
  ids.add(row.id);
  const articles=row.articles.map(article=>({code:text(article?.code,250),description:text(article?.description,1500)}))
   .filter(article=>article.code||article.description);
  return {id:row.id,articles};
 });
 return {baseId:BASE_ID,tableId:TABLE_ID,readAt:payload.readAt,records};
}
