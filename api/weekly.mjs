import {introductions,contacts} from '../lib/introductions.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {cityStore} from '../lib/city-store.mjs';
import {register,change,sweep} from '../lib/weekly.mjs';
import {getVercelOidcToken} from '@vercel/oidc';
import {fromWebToken} from '@aws-sdk/credential-providers';
import {SESv2Client,SendEmailCommand} from '@aws-sdk/client-sesv2';

const region='eu-west-2';
function sender(roleArn) {
  let client;
  return async (to,subject,text)=>{
    client??=new SESv2Client({region,maxAttempts:1,credentials:fromWebToken({
      roleArn,roleSessionName:'otra-weekly',webIdentityToken:await getVercelOidcToken(),clientConfig:{region},
    })});
    await client.send(new SendEmailCommand({
      FromEmailAddress:'otra.city <stats@updates.otra.city>',Destination:{ToAddresses:[to]},
      Content:{Simple:{Subject:{Data:subject,Charset:'UTF-8'},Body:{Text:{Data:text,Charset:'UTF-8'}}}},
    }));
  };
}

export default async function handler(req,res) {
  res.setHeader('Content-Type','application/json');
  res.setHeader('Cache-Control','no-store');
  const reply=(status,message)=>{res.statusCode=status;res.end(JSON.stringify({message}))};
  if(req.method!=='POST')return reply(405,'POST required.');
  const job=new URL(req.url,'https://otra.city').searchParams.get('job')==='weekly';
  if(!job&&(req.headers.origin!=='https://otra.city'||
     !/^application\/json\b/.test(req.headers['content-type']||'')))return reply(403,'Use the form at otra.city.');
  try{
    if(process.env.VERCEL_ENV!=='production')return reply(503,'Email is available on the live site only.');
    const store=cityStore();
    const config=JSON.parse(await store.read('reports/config.json'));
    if(!config?.key||!config.role)throw Error('MissingConfig');
    const ctx={store,key:config.key,send:sender(config.role),now:Date.now(),
      shops:JSON.parse(readFileSync(new URL('../public/plots/index.json',import.meta.url))).lots,
      ip:String(req.headers['x-vercel-forwarded-for']||req.headers['x-forwarded-for']||'unknown').split(',')[0]};
    if(job){
      const hash=createHash('sha256').update(String(req.headers.authorization||'').replace(/^Bearer /,'')).digest('hex');
      if(hash!==config.cronHash)return reply(403,'Forbidden');
      const result=await sweep(ctx);
      await contacts(ctx,'cleanup');
      res.statusCode=result.failed?502:200;
      return res.end(JSON.stringify(result));
    }
    const input=req.body;
    const intro=input?.flow==='introductions';
    if(!input||typeof input!=='object'||JSON.stringify(input).length>(intro?3072:1024))return reply(400,'Invalid request.');
    const handle=intro ? introductions : input.action==='subscribe' ? register : change;
    const result=await handle(ctx,input);
    return reply(result.status,result.message);
  }catch(e){
    console.error('Email service unavailable',e.name,e.$metadata?.httpStatusCode);
    return reply(503,'Email services are temporarily unavailable. Please try again later.');
  }
}
