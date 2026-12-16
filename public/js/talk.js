// Talking in the city (docs/agent-presence/design.md, Robin 2026-12-16):
// anyone may speak, as an unnamed visitor, and is heard by everyone within
// earshot. The server decides who is in earshot (server/presence.mjs) and
// passes the line to them alone; this page draws what it was given:
//
//   * a say box at the bottom: Enter to open it, type, Enter to say; quiet,
//     normal or loud. It says how far you will be heard and that what is
//     said is kept in the city's log, because it is (on a phone, while you
//     type: folded, the box alone);
//   * a bubble over the speaker's head, for long enough to read;
//   * "heard", the last few lines as text: who (you, or a visitor by the
//     colour they wear), roughly where ("4 m ahead-left"), how loud, and the
//     words. People hear speech rather than read it off a picture, and an
//     agent that looks ten seconds later still finds the line there: a
//     picture stays true until you act (walk test 3).
//
// Shown only while the city is connected: alone, there is nobody to hear.
// DOM over the canvas, like the minimap: no draw calls.
import * as THREE from 'three';
import { typing } from './player.js';

// how far each voice carries, as server/presence.mjs has it (the presence
// check holds the server to its numbers; these are only the words for them)
const EARSHOT = { quiet: 2, normal: 10, loud: 25 };
const KEEP = 5;              // lines in "heard"
const DIM_AFTER_MS = 60000;  // older lines fade back
const OVER_HEAD = 1.65;      // m above the feet: an avatar is 1.46 m tall
const WHY = {
  'too fast': 'not said: too fast, wait a moment',
  'not in the city yet': 'not said: not in the city yet',
};

const CSS = `
#talk { position: fixed; z-index: 5; display: none; justify-content: center; pointer-events: none;
  left: calc(36px + clamp(120px, 30vh, 200px)); right: 72px; bottom: calc(12px + env(safe-area-inset-bottom)); }
body.talk-on:not(.embed) #talk { display: flex; }
#talk .box { width: 100%; max-width: 520px; display: flex; flex-direction: column; gap: 6px; }
#talk .heard { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
#talk .heard:empty { display: none; }
#talk .heard li { align-self: flex-start; max-width: 100%; box-sizing: border-box; padding: 4px 10px; border-radius: 10px;
  background: rgba(10, 8, 23, .82); color: #eef0fb; font: 13px/1.35 system-ui, sans-serif; overflow-wrap: anywhere; }
#talk .heard li b { font-weight: 700; }
#talk .heard li .where { color: #a99ccf; }
#talk .heard li.old { opacity: .55; }
#talk .heard li.note { color: #ffb3d1; font-style: italic; }
#talk .say { pointer-events: auto; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0; padding: 6px;
  border-radius: 14px; background: rgba(10, 8, 23, .82); border: 1px solid #31234f; }
#talk .say input { flex: 1 1 180px; min-width: 0; height: 32px; box-sizing: border-box; padding: 0 10px; border-radius: 9px;
  border: 1px solid #3b2d63; background: #120e24; color: #fff; font: 14px/1 system-ui, sans-serif; }
#talk .say input:focus { outline: 2px solid #2fe0f8; outline-offset: 0; }
#talk .vols { display: flex; gap: 2px; }
#talk .vols button { height: 32px; padding: 0 9px; border: 0; border-radius: 8px; cursor: pointer;
  background: #1d1638; color: #b9addf; font: 700 11px/1 ui-monospace, Menlo, monospace; }
#talk .vols button[aria-pressed="true"] { background: #2fe0f8; color: #0a0817; }
#talk .note { flex-basis: 100%; margin: 0 4px; color: #a99ccf; font: 11px/1.3 ui-monospace, Menlo, monospace; }
#bubbles { position: fixed; inset: 0; pointer-events: none; z-index: 3; overflow: hidden; }
#bubbles .bubble { position: absolute; left: 0; top: 0; max-width: 220px; padding: 6px 10px; border-radius: 12px;
  background: rgba(10, 8, 23, .88); color: #fff; border: 2px solid var(--who, #2fe0f8);
  font: 13px/1.3 system-ui, sans-serif; overflow-wrap: anywhere; white-space: normal; will-change: transform; }
#bubbles .bubble.loud { font-weight: 700; font-size: 15px; }
#bubbles .bubble.quiet { font-style: italic; opacity: .9; }
@media (pointer: coarse) {
  #talk { left: calc(12px + env(safe-area-inset-left)); right: calc(12px + env(safe-area-inset-right));
    bottom: calc(222px + env(safe-area-inset-bottom)); }
  /* folded to the box alone until you type: the view is small */
  #talk .say { padding: 4px; }
  #talk .say:not(:focus-within) .vols, #talk .say:not(:focus-within) .note { display: none; }
}
`;

const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

export function createTalk({ presence, player, camera }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'talk';
  root.innerHTML = `<div class="box">
    <ol class="heard" aria-live="polite" aria-label="heard nearby"></ol>
    <form class="say" autocomplete="off">
      <input name="line" maxlength="160" placeholder="say something" aria-label="say something to people nearby" enterkeyhint="send">
      <div class="vols" role="group" aria-label="how loud">
        <button type="button" data-vol="quiet" aria-pressed="false">quiet</button>
        <button type="button" data-vol="normal" aria-pressed="true">normal</button>
        <button type="button" data-vol="loud" aria-pressed="false">loud</button>
      </div>
      <p class="note"></p>
    </form></div>`;
  document.body.appendChild(root);
  const list = root.querySelector('.heard');
  const form = root.querySelector('.say');
  const input = form.querySelector('input');
  const note = form.querySelector('.note');
  // On a touch screen you walk with the stick, so the keyboard stays up
  // between lines; with keys, Enter hands them back to walking.
  const touch = matchMedia('(pointer: coarse)').matches;
  if (!touch) input.placeholder = 'say something · Enter';
  // a volume button must not take the focus: on a phone the box would fold
  // away under the finger before the tap landed
  form.querySelector('.vols').addEventListener('pointerdown', (e) => e.preventDefault());
  const bubbleLayer = document.createElement('div');
  bubbleLayer.id = 'bubbles';
  document.body.appendChild(bubbleLayer);

  let vol = 'normal';
  const setVol = (v) => {
    vol = v;
    for (const b of form.querySelectorAll('[data-vol]')) b.setAttribute('aria-pressed', String(b.dataset.vol === v));
    note.textContent = `heard by anyone within ${EARSHOT[v]} m · what you say is kept in the city's log`;
  };
  setVol('normal');
  form.addEventListener('click', (e) => {
    const b = e.target.closest('[data-vol]');
    if (b) { setVol(b.dataset.vol); input.focus(); }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (text && presence.say(text, vol)) input.value = '';
    // back to walking: Enter opens the box again
    if (!touch) input.blur();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { input.blur(); e.stopPropagation(); }
  });
  // Enter, anywhere in the world, opens the box (not while the map is up)
  addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target?.closest?.('button, a, [role="button"]')) return;   // Enter presses those
    if (!document.body.classList.contains('talk-on') || document.getElementById('overview')) return;
    e.preventDefault();
    input.focus();
  });

  // --- hearing --------------------------------------------------------------
  const lines = [];   // { el, at }
  const v = new THREE.Vector3();
  function where(p) {
    const dx = p[0] - player.pos.x, dz = p[2] - player.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 1.2) return 'right beside you';
    camera.getWorldDirection(v);
    const fx = v.x, fz = v.z;
    const fl = Math.hypot(fx, fz) || 1;
    const ahead = (dx * fx + dz * fz) / fl, side = (dx * -fz + dz * fx) / fl;
    const a = Math.abs(Math.atan2(side, ahead)) * 180 / Math.PI;
    const lr = side > 0 ? 'right' : 'left';
    const dir = a < 25 ? 'ahead' : a < 70 ? `ahead-${lr}` : a < 110 ? `to your ${lr}` : a < 155 ? `behind-${lr}` : 'behind you';
    return `${Math.round(d)} m ${dir}`;
  }
  function addLine(parts, cls = '') {
    const li = document.createElement('li');
    if (cls) li.className = cls;
    for (const [tag, text, c] of parts) {
      const n = document.createElement(tag);
      if (c) n.className = c;
      n.textContent = text;
      li.appendChild(n);
    }
    list.appendChild(li);
    lines.push({ el: li, at: performance.now() });
    while (lines.length > KEEP) lines.shift().el.remove();
  }

  // --- bubbles --------------------------------------------------------------
  const bubbles = new Map();   // speaker id -> { el, until, p }
  function bubble(msg, mine) {
    bubbles.get(msg.id)?.el.remove();
    const el = document.createElement('div');
    el.className = `bubble ${msg.vol}`;
    el.textContent = msg.text;
    el.style.setProperty('--who', mine ? '#7dffa8' : hex(presence.accentOf(msg.id)));
    bubbleLayer.appendChild(el);
    const ms = Math.min(14000, 4000 + 70 * Array.from(msg.text).length);
    bubbles.set(msg.id, { el, until: performance.now() + ms, p: msg.p });
  }

  presence.on('heard', (msg) => {
    const mine = msg.id === presence.me;
    const who = mine ? 'you' : `a visitor in ${presence.accentName(msg.id)}`;
    const how = msg.vol === 'quiet' ? ', quietly' : msg.vol === 'loud' ? ', loudly' : '';
    addLine([
      ['b', who],
      ['span', mine ? how : `, ${where(msg.p)}${how}`, 'where'],
      ['span', `: “${msg.text}”`],
    ]);
    bubble(msg, mine);
  });
  presence.on('unheard', (msg) => {
    if (WHY[msg.why]) addLine([['span', WHY[msg.why]]], 'note');
  });

  // --- every frame ----------------------------------------------------------
  const head = new THREE.Vector3();
  function update() {
    document.body.classList.toggle('talk-on', presence.connected);
    const now = performance.now();
    for (const l of lines) l.el.classList.toggle('old', now - l.at > DIM_AFTER_MS);
    for (const [id, b] of bubbles) {
      if (now > b.until) { b.el.remove(); bubbles.delete(id); continue; }
      const g = id === presence.me ? player.avatar.group : presence.avatarOf(id);
      if (g) head.set(g.position.x, g.position.y + OVER_HEAD, g.position.z);
      else head.set(b.p[0], b.p[1] + OVER_HEAD, b.p[2]);
      head.project(camera);
      const on = head.z < 1 && Math.abs(head.x) < 1.05 && Math.abs(head.y) < 1.05;
      b.el.style.display = on ? '' : 'none';
      if (!on) continue;
      const x = ((head.x + 1) / 2) * innerWidth, y = ((1 - head.y) / 2) * innerHeight;
      b.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      b.el.style.opacity = String(Math.min(1, (b.until - now) / 600));
    }
  }

  return {
    update,
    // for checks and agents' tooling: what "heard" shows, top to bottom
    get heard() { return lines.map((l) => l.el.textContent); },
    get bubbles() { return [...bubbles.values()].map((b) => b.el.textContent); },
    el: root,
  };
}
