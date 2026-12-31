// Race two real manifest builds in an isolated Git repository. The fixture
// skips GLB validation so the test only needs the plat and small JSON files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'lot-retry-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { ...process.env, OTRA_PUBLIC_DIR: join(cwd, 'public') };
  for (const key of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE']) delete env[key];
  const run = (cmd,...args) => execFileSync(cmd, args, {cwd,env,encoding:'utf8',stdio:'pipe'}).trim();
  const git = (...args) => run('git', ...args);
  const write = (file,data) => writeFileSync(join(cwd,file),data);
  const read = file => JSON.parse(readFileSync(join(cwd,file)));
  const commit = message => { git('add','.'); git('commit','-qm',message); };
  const refresh = slug => run('bash',resolve('scripts/refresh-plot.sh'),slug,'main');
  const registry = 'public/plots/lots.json';
  const build = () => run(process.execPath,resolve('scripts/build-manifest.mjs'));
  const shop = slug => {
    const dir = 'public/plots/'+slug;
    mkdirSync(join(cwd,dir),{recursive:true});
    write(dir+'/plot.json',JSON.stringify({slug,name:slug,url:'https://example.org',category:'other'}));
    write(dir+'/plot.glb','fixture');
    build();
    commit(slug);
  };
  git('init','-q','-b','main');
  git('config','user.name','Test');
  git('config','user.email','test@example.org');
  git('config','commit.gpgsign','false');
  for (const dir of ['scripts','public/city','public/plots']) mkdirSync(join(cwd,dir),{recursive:true});
  copyFileSync('public/city/lots.json',join(cwd,'public/city/lots.json'));
  write(registry,'{"lots":{}}');
  write('scripts/validate-all.mjs', 'import '+JSON.stringify(resolve('scripts/build-manifest.mjs'))+';');
  shop('resident');
  git('switch','-qc','submission');
  shop('incoming');
  git('switch','-q','main');
  return { git,read,write,shop,refresh,registry,commit };
}

test('stale PR reassigns twice, preserves other shops, and refresh is idempotent', t => {
  const {git,read,shop,refresh,registry} = fixture(t);
  for (const slug of ['winner','next-winner']) {
    shop(slug);
    const live = read(registry);
    git('switch','-q','submission');
    assert.equal(read(registry).lots.incoming, live.lots[slug]);
    // A late change after the preflight check must block an ordinary merge.
    assert.throws(() => git('merge-tree','--write-tree','main','HEAD'));
    refresh('incoming');
    const after = read(registry);
    for (const [owner,id] of Object.entries(live.lots)) {
      assert.equal(after.lots[owner],id);
      assert.deepEqual(after.placed[id],live.placed[id]);
      assert.equal(after.listedAt[owner],live.listedAt[owner]);
    }
    assert.ok(after.lots.incoming && !Object.values(live.lots).includes(after.lots.incoming));
    assert.equal(read('public/plots/index.json').lots.find(p=>p.slug==='incoming').lot,after.lots.incoming);
    assert.notEqual(after.allocationRevision,live.allocationRevision);
    const head = git('rev-parse','HEAD');
    refresh('incoming');
    assert.equal(git('rev-parse','HEAD'),head);
    assert.equal(git('status','--porcelain'),'');
    git('switch','-q','main');
  }
});

test('simultaneous publication of the same slug requires review', t => {
  const {git,shop,refresh} = fixture(t);
  shop('incoming');
  git('switch','-q','submission');
  assert.throws(()=>refresh('incoming'),/Concurrent edit/);
});

test('a validation failure leaves the PR commit unchanged', t => {
  const {git,shop,refresh,write,commit} = fixture(t);
  shop('winner');
  write('scripts/validate-all.mjs','throw Error("fixture validation failed");');
  commit('reject');
  git('switch','-q','submission');
  const head = git('rev-parse','HEAD');
  assert.throws(()=>refresh('incoming'),/fixture validation failed/);
  assert.equal(git('rev-parse','HEAD'),head);
});
