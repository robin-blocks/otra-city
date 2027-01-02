import {createHmac,randomBytes} from 'node:crypto';
export const mac=(key,text)=>createHmac('sha256',key).update(text).digest('hex');
export const random=()=>randomBytes(24).toString('hex');
export const record=async(store,path)=>{
  const v=await store.readVersioned(path);
  return v ? {data:JSON.parse(v.text),tag:v.etag} : {data:null,tag:null};
};
export const save=(store,path,data,tag)=>store.writeIfMatch(path,JSON.stringify(data),tag);
// One small private ledger. A concurrent writer has to recheck the limit.
// Only dated, keyed digests go into the counters. No IP or email in paths.
export async function reserve(store,key,scope,date,limit,ip,email) {
  const path='reports/'+scope+'.json';
  for(let tries=0;tries<6;tries++){
    const {data,tag}=await record(store,path);
    const row=data?.date===date?data:{date,total:0,counts:{}};
    const keys=ip ? [[mac(key,date+'ip'+ip),10],[mac(key,date+'to'+email),3]] : [];
    if(row.total>=limit || keys.some(([k,max])=>row.counts[k]>=max))return false;
    for(const [k] of keys)row.counts[k]=(row.counts[k]||0)+1;
    row.total++;
    try {await save(store,path,row,tag);return true}
    catch(e){if(!e.conflict)throw e}
  }
  return false;
}

export const validEmail=email=>!(email.length>254||
     !/^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}$/.test(email)||
     email.split('@')[0].length>64);
