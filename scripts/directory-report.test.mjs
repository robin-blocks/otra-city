import test from 'node:test';
import assert from 'node:assert/strict';
import { report } from './directory-report.mjs';

test('published projects, uncertain older rejections, pending retries and owner returns', () => {
  const day = 86400000;
  const row = (n, slug, outcome, extra={}) => ({
    at:new Date(n*day).toISOString(), owner:'tools.example', slug, outcome,
    request:{host:'otra.city', request_id:n+slug}, ...extra,
  });
  const pending = row(2,'one','pending',{ref:'tracert.site'});
  const rows = [
    row(1,'one','pending-dry'),pending,pending,
    row(3,'one','accepted',{caller:{'user-agent':'otra-city-pending/1.0'}}),
    row(12,'one','accepted',{mode:'update'}),
    row(16,'two','pending'), row(3,'three','rejected'), row(4,'four','accepted-dry'),
    row(5,'five','accepted',{owner:'otra.city'}), row(6,'six','accepted',{owner:'foreign.example'}),
  ];
  const merged = new Map([[JSON.stringify(['tools.example','one']),4*day]]);
  const result = report(rows,merged,[{slug:'one',url:'https://tools.example'}],0,17*day,18*day);
  assert.equal(result.duplicateDeliveries,1);
  assert.equal(result.channels['tag tracert.site'].publishedIn14,1);
  assert.deepEqual(result.totals,{projects:5,dryOnly:1,unknownIntent:1,real:3,held:2,openHolds:1,
    published:1,currentlyListed:1,edited:1,mature14:1,publishedIn14:1});
  assert.equal(result.owners.submittedAgainAfter7,1);
  assert.equal(report(rows,merged,[],5*day,17*day,18*day).totals.projects,2);
});
