export const baseId = 'appfq4D7MKC9YxUZi';
export const tableId = 'tblb6h1b7LJw0zOQk';
export const fields = {
 number:'fldhfp10CsdW7n7ek',serial:'fldfcC0YNDzoq4Vlh',
 orderLinks:'fldrDwIalMxOfPhfm',orderCodes:'fldXkstLTunRG4TXZ',legacyOrder:'fldJ9mAKP4MYoGwSu',
 clients:'fldWXsn4eQWZ5gCMn',article:'fldJAjgaB5UHGWM5q',description:'fldvFgYJdJaFiXke2',
 stockCode:'fldrNerAg6jkcrLfS',stockName:'fldClXbiAi2j4msUe',
 requested:'fld3SgieQiCCyoAb1',departing:'fld4riC74tbjSFcrU',status:'fld3h6Tpqn7sRuwXC',
 pickDate:'fldookiHP44pbZrvI',fulfilledDate:'fldW3JTr5tU7RsITy'
};
const recordId=/^rec[A-Za-z0-9]{14}$/;
const text=value=>['string','number'].includes(typeof value)?String(value).trim().slice(0,250):'';
const lookup=value=>{
 if(Array.isArray(value))return [...new Set(value.flatMap(lookup))].slice(0,30);
 if(value?.valuesByLinkedRecordId)return lookup(Object.values(value.valuesByLinkedRecordId));
 const label=text(value?.name??value);
 return label?[label]:[];
};
const date=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}/.test(value)?value.slice(0,10):null;
const quantity=value=>typeof value==='number'&&Number.isFinite(value)?value:null;
export function normalizePick(record){
 if(!recordId.test(record?.id||'')||!record.cellValuesByFieldId||Array.isArray(record.cellValuesByFieldId)||typeof record.cellValuesByFieldId!=='object')throw Error('INVALID_PICK');
 const f=record.cellValuesByFieldId;
 const orderIds=[...new Set((Array.isArray(f[fields.orderLinks])?f[fields.orderLinks]:[])
  .map(link=>typeof link==='string'?link:link?.id).filter(id=>recordId.test(id||'')))].slice(0,30);
 return {id:record.id,data:{
  number:text(f[fields.number])||text(f[fields.serial]),
  orderIds,orders:lookup(f[fields.orderCodes]??f[fields.legacyOrder]),
  clients:lookup(f[fields.clients]),
  articles:lookup(f[fields.article]??f[fields.stockCode]),
  descriptions:lookup(f[fields.description]??f[fields.stockName]),
  requested:quantity(f[fields.requested]),departing:quantity(f[fields.departing]),
  status:text(f[fields.status]?.name??f[fields.status]),
  pickDate:date(f[fields.pickDate]),fulfilledDate:date(f[fields.fulfilledDate])
 }};
}
export function normalizePickPayload(payload){
 if(payload?.baseId!==baseId||payload?.tableId!==tableId||!Number.isFinite(Date.parse(payload.readAt))
  ||!Array.isArray(payload.records)||payload.records.length>200)throw Error('INVALID_PAYLOAD');
 const records=payload.records.map(normalizePick);
 if(new Set(records.map(record=>record.id)).size!==records.length)throw Error('DUPLICATE_PICK');
 return {baseId,tableId,readAt:payload.readAt,records};
}
