// Publish only a complete, inspected encode. A failed render never leaves a
// partial movie in the public directory or makes the API promise an MP4.
import { readFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { reelPath } from '../lib/reel-path.mjs';
import { launchPack } from '../lib/launch-pack.mjs';
const slug = process.argv[2];
const lot = JSON.parse(readFileSync('public/plots/index.json')).lots.find(p=>p.slug===slug);
if (!launchPack(lot) || !/^[a-z0-9-]+$/.test(slug)) throw Error('Expected an active shop');
const source = 'qa-out/opening/'+slug+'-reel.mp4';
const info = JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',source]));
const [v] = info.streams;
if (v.codec_name!=='h264' || v.pix_fmt!=='yuv420p' || v.width!==720 || v.height!==1280 ||
    Number(v.nb_frames)!==192 || Number(v.duration)!==8) throw Error('Unexpected reel format');
mkdirSync('public/openings',{recursive:true});
copyFileSync(source, 'public'+reelPath(lot));
execFileSync(process.execPath,['scripts/build-manifest.mjs'],{stdio:'inherit'});
