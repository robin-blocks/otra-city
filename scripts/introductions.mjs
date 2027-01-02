import {readFileSync} from 'node:fs';
import {cityStore} from '../lib/city-store.mjs';
import {contacts,reviewContact} from '../lib/introductions.mjs';

const [mode,id,review]=process.argv.slice(2);
if(!process.stdout.isTTY)throw Error('Private contacts require an interactive terminal');
const store=cityStore();
if(!store)throw Error('Configure the private city store');
const {key}=JSON.parse(await store.read('reports/config.json'));
if(!key)throw Error('Missing email configuration');
const shops=JSON.parse(readFileSync(new URL('../public/plots/index.json',import.meta.url))).lots;
const ctx={store,key,shops,now:Date.now()};
if(['review','ready'].includes(mode)){
  for(const row of await contacts(ctx,mode))console.log(JSON.stringify(row,null,2));
}else if(['approve','reject'].includes(mode)){
  await reviewContact(ctx,id,review,mode);
  console.log('Review recorded');
}else throw Error('Use review, ready, approve <id> <review> or reject <id> <review>');
