// Airtable scheduled script. The dedicated Pick credential is supplied by the automation.
const config = input.config();
const baseId = 'appfq4D7MKC9YxUZi';
const tableId = 'tblb6h1b7LJw0zOQk';
const fields = config.fields.split(',');
const readAt = new Date().toISOString();
const { records } = await base.getTable(tableId).selectRecordsAsync({ fields });
let upserted = 0;
for (let offset = 0; offset < records.length; offset += 200) {
 const page = records.slice(offset, offset + 200).map(record => ({
  id: record.id,
  cellValuesByFieldId: Object.fromEntries(fields.map(id => [id, record.getCellValue(id)]))
 }));
 const response = await fetch(config.endpoint, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Mycroclean-Sync': config.syncKey },
  body: JSON.stringify({ baseId, tableId, readAt, records: page })
 });
 if (!response.ok) throw Error('Sincronizzazione Pick non riuscita (HTTP '+response.status+').');
 upserted += Number((await response.json()).upserted) || 0;
}
output.set('read',records.length);
output.set('upserted',upserted);
