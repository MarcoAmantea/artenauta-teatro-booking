export function priceToCents(value) {
 const raw=String(value).trim();
 if(!/^\d+(?:[.,]\d{1,2})?$/.test(raw))throw new Error('Inserisci un prezzo valido, ad esempio 12,50.');
 const [euros,decimals='']=raw.replace(',','.').split('.');
 const cents=Number(euros)*100+Number(decimals.padEnd(2,'0'));
 if(!Number.isSafeInteger(cents)||cents<=0)throw new Error('Il prezzo deve essere maggiore di zero.');
 return cents;
}
