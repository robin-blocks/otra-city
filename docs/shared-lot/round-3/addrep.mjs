#!/usr/bin/env node
// Keep each agent's end-of-run report: node addrep.mjs <day> <site> <model> < report.txt
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { here } from './lib.mjs';

const [day, site, model] = process.argv.slice(2);
const text = readFileSync(0, 'utf8').trim();
const path = process.env.REPORTS || join(here, 'reports', 'reports.json'); // while agents run, set REPORTS to a path outside their folder
const all = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : [];
const i = all.findIndex((r) => r.day === Number(day) && r.site === site);
const row = { day: Number(day), site, model, text };
if (i === -1) all.push(row); else all[i] = row;
writeFileSync(path, JSON.stringify(all, null, 1));
console.log(`${all.length} reports kept`);
