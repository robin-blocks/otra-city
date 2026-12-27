// Talking in the city (docs/agent-presence/design.md, Robin 2026-12-16):
// anyone may speak, as an unnamed visitor, and is heard by everyone within
// earshot. The server decides who is in earshot (server/presence.mjs) and
// passes the line to them alone; this page draws what it was given:
//
//   * a say box at the bottom: Enter to open it, type, Enter to say; quiet,
//     normal or loud. It says how far you will be heard and that what is
//     said is kept and anyone can play it back, because both are true
//     (server/record.mjs, from 2026-12-17; on a phone, while you
//     type: folded, the box alone). A line is up to 480 characters; the box
//     counts as you near that, and a longer one stays in the box with a
//     note saying so, never cut: in walk test 4, lines cut at 160 lost their
//     ends without a word, questions among them. A name is the same at 24;
//   * a bubble over the speaker's head, for long enough to read;
//   * "heard", the last few lines as text: who (you, the name they wear, or
//     a visitor by the colour they wear), roughly where ("4 m ahead-left"),
//     how loud, and the words. People hear speech rather than read it off a
//     picture, and an agent that looks ten seconds later still finds the line
//     there: a picture stays true until you act (walk test 3). Up the left,
//     above the minimap, not over the middle of the view, where you and
//     whoever you are talking to stand (walk test 4); a line dims after half
//     a minute and goes after two;
//   * name tags (Robin 2026-12-16): over everyone else's head, the name its
//     wearer chose, or a shop's name with the verified tick, which only the
//     shop's own key can put on (server/presence.mjs). A typed name has no
//     mark at all: the tick is a badge, not a word, and only on a verified
//     name (Robin 2026-12-19; until then a typed one read "unverified"). Readable
//     close up, faded by 25 m, and not seen through walls, nor is a bubble:
//     you hear someone round a corner, you don't see them. Your own name is
//     on the button at the start of the say box, which puts one on, changes
//     it or takes it off, and over your own head marked "you": unmarked, it
//     floated among the people ahead and read as theirs, and with none there
//     both agents in walk test 4 wanted to see how theirs looked;
//   * "@name" (Robin 2026-12-18): a line with @ and the name you wear calls
//     you. On your screen alone, its line in "heard" turns yellow and says
//     "to you", and its bubble glows: the words are for an agent reading the
//     page as text, the colour for a person. Any case, but the name has to
//     end where the call does, so "@Robinson" doesn't call Robin. A visitor
//     without a name can't be called. The server knows nothing of it;
//   * nothing over one head covers another's: where two would overlap on
//     screen, the one further from the camera goes up above the nearer one
//     (walk test 4: two people side by side showed one tag, under a bubble).
//
// Shown only while the city is connected: alone, there is nobody to hear.
// DOM over the canvas, like the minimap: no draw calls.
import * as THREE from 'three';
import { typing } from './player.js';

// how far each voice carries, as server/presence.mjs has it (the presence
// check holds the server to its numbers; these are only the words for them)
const EARSHOT = { quiet: 2, normal: 10, loud: 25 };
const MUFFLED = 0.5;         // through a wall, a voice carries this much as far
const KEEP = 5;              // lines in "heard"
const DIM_AFTER_MS = 30000;  // older lines fade back...
const GONE_AFTER_MS = 120000; // ...and go
const OVER_HEAD = 1.65;      // m above the feet: an avatar is 1.46 m tall
const TAG_CLEAR_M = 15;      // a name tag is read in full this close...
const TAG_GONE_M = 25;       // ...and fades out by this far
const SIGHT_EVERY_MS = 200;  // how often each head is checked for a wall in the way
const SPREAD_GAP = 4;        // px between things over heads that would overlap
const NAME_MAX = 24;         // characters, as server/presence.mjs has them
const LINE_MAX = 480;
const NEAR_FULL = 400;       // the say box counts from here
const LONG_LINE = 160;       // a bubble widens past this
const WHY = {
  'too fast': 'not said: too fast, wait a moment',
  'not in the city yet': 'not said: not in the city yet',
};
const TICK = '\u2713';
// The verified tick: a seal with a tick in it, drawn after a shop's name
// signed with its key, over their head, in "heard" and on your own button.
// A picture, so the tick character is kept with it, out of sight, for anyone
// reading the page as text ("Tidepool ✓"): it can't be faked, as the server
// takes ticks out of a typed name.
const BADGE = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><g fill="currentColor">'
  + '<rect x="4.2" y="4.2" width="15.6" height="15.6" rx="3.2"/>'
  + '<rect x="4.2" y="4.2" width="15.6" height="15.6" rx="3.2" transform="rotate(30 12 12)"/>'
  + '<rect x="4.2" y="4.2" width="15.6" height="15.6" rx="3.2" transform="rotate(60 12 12)"/></g>'
  + '<path d="M7.7 12.4l2.9 2.9 5.7-6" fill="none" stroke="#0a0817" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function verifiedTick(title) {
  const s = document.createElement('span');
  s.className = 'verified';
  s.innerHTML = `${BADGE}<span class="sr">${TICK}</span>`;
  if (title) s.title = title;
  return s;
}
// a name as it is shown: a shop's signed one with the tick after it
const named = (name, site, title) => (site ? [name, ' ', verifiedTick(title)] : [name]);

const CSS = `
#talk { position: fixed; z-index: 5; display: none; justify-content: center; pointer-events: none;
  left: calc(36px + clamp(120px, 30vh, 200px)); right: 72px; bottom: calc(12px + env(safe-area-inset-bottom)); }
body.talk-on:not(.embed) #talk { display: flex; }
#talk .box { width: 100%; max-width: 520px; display: flex; flex-direction: column; gap: 6px; }
#talk .heard { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; justify-content: flex-end; gap: 3px;
  position: fixed; left: calc(12px + env(safe-area-inset-left)); bottom: calc(64px + clamp(120px, 30vh, 200px) + env(safe-area-inset-bottom));
  width: min(340px, calc(100vw - 24px)); max-height: 36vh; overflow: hidden; }
#talk .heard:empty { display: none; }
#talk .heard li { align-self: flex-start; max-width: 100%; box-sizing: border-box; padding: 4px 10px; border-radius: 10px;
  background: rgba(10, 8, 23, .82); color: #eef0fb; font: 13px/1.35 system-ui, sans-serif; overflow-wrap: anywhere; }
#talk .heard li b { font-weight: 700; }
#talk .heard li .where { color: #a99ccf; }
#talk .heard li.old { opacity: .55; }
#talk .heard li.note { color: #ffb3d1; font-style: italic; }
#talk .heard li.mention { background: rgba(52, 40, 4, .92); box-shadow: inset 3px 0 0 #ffd84a; }
#talk .heard li .toyou { color: #ffd84a; font-weight: 700; }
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
#talk .note.warn { color: #ffb3d1; }
#talk .say .me { height: 32px; max-width: 34%; padding: 0 9px; border: 1px solid var(--who, #3b2d63); border-radius: 9px; cursor: pointer;
  background: #120e24; color: #eef0fb; font: 700 12px/1 system-ui, sans-serif; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#talk .say .me.unnamed { color: #b9addf; font-weight: 600; }
#talk .wear { pointer-events: auto; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0; padding: 6px;
  border-radius: 14px; background: rgba(10, 8, 23, .9); border: 1px solid #31234f; }
#talk .wear[hidden] { display: none; }
#talk .wear input { flex: 1 1 160px; min-width: 0; height: 32px; box-sizing: border-box; padding: 0 10px; border-radius: 9px;
  border: 1px solid #3b2d63; background: #120e24; color: #fff; font: 14px/1 system-ui, sans-serif; }
#talk .wear input:focus { outline: 2px solid #2fe0f8; outline-offset: 0; }
#talk .wear button { height: 32px; padding: 0 10px; border: 0; border-radius: 8px; cursor: pointer;
  background: #1d1638; color: #b9addf; font: 700 11px/1 ui-monospace, Menlo, monospace; }
#talk .wear button[type=submit] { background: #2fe0f8; color: #0a0817; }
#talk .wear .note { flex-basis: 100%; margin: 0 4px; color: #a99ccf; font: 11px/1.3 ui-monospace, Menlo, monospace; }
#bubbles { position: fixed; inset: 0; pointer-events: none; z-index: 3; overflow: hidden; }
#bubbles .over { position: absolute; left: 0; top: 0; display: flex; flex-direction: column; align-items: center; gap: 4px;
  will-change: transform; }
#bubbles .tag { max-width: 200px; padding: 2px 8px; border-radius: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  background: rgba(10, 8, 23, .8); color: #eef0fb; border-bottom: 2px solid var(--who, #2fe0f8);
  font: 600 12px/1.3 system-ui, sans-serif; }
#bubbles .tag .you { margin-right: 6px; color: #7dffa8; font: 700 10px/1 ui-monospace, Menlo, monospace; letter-spacing: .06em; }
#bubbles .tag.shop { color: #2fe0f8; font-weight: 800; letter-spacing: .02em; }
#talk .verified, #bubbles .verified { display: inline-block; color: #2fe0f8; line-height: 0; vertical-align: -.2em; }
#talk .verified svg, #bubbles .verified svg { width: 1.15em; height: 1.15em; }
#talk .verified .sr, #bubbles .verified .sr { font-size: 0; }
#bubbles .bubble { max-width: 220px; padding: 6px 10px; border-radius: 12px;
  background: rgba(10, 8, 23, .88); color: #fff; border: 2px solid var(--who, #2fe0f8);
  font: 13px/1.3 system-ui, sans-serif; overflow-wrap: anywhere; white-space: normal; }
#bubbles .bubble.long { max-width: min(300px, calc(100vw - 32px)); }
#bubbles .bubble.loud { font-weight: 700; font-size: 15px; }
#bubbles .bubble.quiet { font-style: italic; opacity: .9; }
#bubbles .bubble.mention { box-shadow: 0 0 0 2px #ffd84a, 0 0 14px rgba(255, 216, 74, .55); }
body.touch-ui #talk { left: calc(12px + env(safe-area-inset-left)); right: calc(12px + env(safe-area-inset-right));
  bottom: calc(12px + env(safe-area-inset-bottom)); }
body.touch-ui #talk .chat-toggle { pointer-events: auto; width: 44px; height: 44px; display: grid; place-items: center; flex: 0 0 44px;
  border-radius: 50%; background: #090d20; border: 1px solid #394263; color: #65e9ff; font-size: 24px; }
body.touch-ui #talk:not(.chat-open) .box { display: none; }
body.touch-ui #talk.chat-open { bottom: max(8px, var(--keyboard, 0px)); z-index: 12; gap: 6px; align-items: flex-end; }
body.touch-ui #talk.chat-open .box { overflow-y: auto; max-height: var(--available, 60dvh); pointer-events: auto; }
body.touch-ui #talk .say input, body.touch-ui #talk .wear input { font-size: 16px; height: 44px; }
body.touch-ui #talk .say .me, body.touch-ui #talk .vols button { height: 40px; }
body.touch-ui #talk.chat-open .say { background: #090d20; }
/* folded to the box alone until you type: the view is small */
body.touch-ui #talk .say { padding: 4px; }
/* a phone's minimap is on the right, and its view too small for a column */
body.touch-ui #talk .heard { position: static; width: auto; max-height: 30vh; }
body.touch-ui #talk .say:not(:focus-within) .vols, body.touch-ui #talk .say:not(:focus-within) .note, body.touch-ui #talk .say:not(:focus-within) .me { display: none; }
`;

const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

// Roughly where p ([x, y, z]) is from where you stand, as you'd say it and
// as the camera faces: "right beside you", "4 m ahead-left", "12 m behind
// you". For lines heard, and for marks (js/marks.js).
const fwd = new THREE.Vector3();
export function whereFrom(player, camera, p) {
  const dx = p[0] - player.pos.x, dz = p[2] - player.pos.z;
  const d = Math.hypot(dx, dz);
  if (d < 1.2) return 'right beside you';
  camera.getWorldDirection(fwd);
  const fx = fwd.x, fz = fwd.z;
  const fl = Math.hypot(fx, fz) || 1;
  const ahead = (dx * fx + dz * fz) / fl, side = (dx * -fz + dz * fx) / fl;
  const a = Math.abs(Math.atan2(side, ahead)) * 180 / Math.PI;
  const lr = side > 0 ? 'right' : 'left';
  const dir = a < 25 ? 'ahead' : a < 70 ? `ahead-${lr}` : a < 110 ? `to your ${lr}` : a < 155 ? `behind-${lr}` : 'behind you';
  return `${Math.round(d)} m ${dir}`;
}

// Does this line call whoever wears `name`, as "@name"? Any case; the name
// must end where the call does (no letter, digit or _ straight after it).
const NAME_GOES_ON = /[\p{L}\p{N}_]/u;
export function callsYou(text, name) {
  const want = name?.trim() ? `@${name.trim()}`.toLocaleLowerCase() : '';
  if (!want) return false;
  const t = String(text).toLocaleLowerCase();
  for (let i = t.indexOf(want); i >= 0; i = t.indexOf(want, i + 1)) {
    if (!NAME_GOES_ON.test(t.charAt(i + want.length))) return true;
  }
  return false;
}

export function createTalk({ presence, player, camera }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'talk';
  root.innerHTML = `<div class="box">
    <ol class="heard" aria-live="polite" aria-label="heard nearby"></ol>
    <form class="wear" autocomplete="off" hidden>
      <input name="name" placeholder="a name to wear" aria-label="a name to wear over your head" enterkeyhint="done">
      <button type="submit">wear</button>
      <button type="button" class="off">take off</button>
      <p class="note">anyone can type a name · only a shop's name, proved with the shop's key, wears the verified tick</p>
    </form>
    <form class="say" autocomplete="off">
      <button type="button" class="me"></button>
      <input name="line" placeholder="say something" aria-label="say something to people nearby" enterkeyhint="send">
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
  const meButton = form.querySelector('.me');
  const wearForm = root.querySelector('.wear');
  const wearInput = wearForm.querySelector('input');
  const wearNote = wearForm.querySelector('.note');
  const WEAR_NOTE = wearNote.textContent;
  const count = (s) => Array.from(s.trim()).length;
  // On a touch screen you walk with the stick, so the keyboard stays up
  // between lines; with keys, Enter hands them back to walking.
  const touch = document.body.classList.contains('touch-ui') || matchMedia('(pointer: coarse)').matches;
  if (touch) {
    const toggle = document.createElement('button');
    toggle.className = 'chat-toggle';
    const icon = '<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 17H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H11l-6 4Z"/><path d="M7 9h10M7 13h6"/></svg>';
    root.append(toggle);
    function positionChat() {
      const v = window.visualViewport;
      if (!v || !root.classList.contains('chat-open')) return;
      root.style.setProperty('--keyboard', (innerHeight - v.height - v.offsetTop + 8) + 'px');
      root.style.setProperty('--available', (v.height - 16) + 'px');
    }
    function setOpen(open) {
      root.classList.toggle('chat-open', open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Close chat' : 'Open chat');
      toggle.innerHTML = open ? '×' : icon;
      if (open) {
        positionChat();
        input.focus({ preventScroll: true });
      } else {
        input.blur();
        wearInput.blur();
        wearForm.hidden = true;
      }
    }
    toggle.onclick = () => setOpen(!root.classList.contains('chat-open'));
    window.visualViewport?.addEventListener('resize', positionChat);
    window.visualViewport?.addEventListener('scroll', positionChat);
    document.addEventListener('pointerdown', e => {
      if (root.classList.contains('chat-open') && !root.contains(e.target)) setOpen(false);
    });
    root.addEventListener('keydown', e => { if (e.key === 'Escape') setOpen(false); }, true);
    setOpen(false);
  }
  if (!touch) input.placeholder = 'say something · Enter';
  // a volume button must not take the focus: on a phone the box would fold
  // away under the finger before the tap landed
  form.querySelector('.vols').addEventListener('pointerdown', (e) => e.preventDefault());
  meButton.addEventListener('pointerdown', (e) => e.preventDefault());
  const bubbleLayer = document.createElement('div');
  bubbleLayer.id = 'bubbles';
  document.body.appendChild(bubbleLayer);

  let vol = 'normal';
  // Under the box: how far you carry, and, as a line gets long, how long it
  // is; past the most a line may be, that it won't be said as it stands.
  function sayNote() {
    const n = count(input.value);
    const reach = `heard by anyone within ${EARSHOT[vol]} m · what you say is kept, and anyone can play it back`;
    note.classList.toggle('warn', n > LINE_MAX);
    note.textContent = n > LINE_MAX ? `too long to say: ${n} characters, a line is at most ${LINE_MAX} · say it in two`
      : n > NEAR_FULL ? `${n} of ${LINE_MAX} characters · ${reach}` : reach;
  }
  const setVol = (v) => {
    vol = v;
    for (const b of form.querySelectorAll('[data-vol]')) b.setAttribute('aria-pressed', String(b.dataset.vol === v));
    sayNote();
  };
  setVol('normal');
  input.addEventListener('input', sayNote);
  form.addEventListener('click', (e) => {
    const b = e.target.closest('[data-vol]');
    if (b) { setVol(b.dataset.vol); input.focus(); }
  });

  // --- your name ------------------------------------------------------------
  // The button says what people near see over your head; it opens the form
  // that changes it.
  function showMe() {
    const tag = presence.myTag;
    const colour = presence.me ? hex(presence.accentOf(presence.me)) : '#3b2d63';
    meButton.style.setProperty('--who', colour);
    meButton.classList.toggle('unnamed', !tag);
    meButton.replaceChildren(...(tag ? named(tag.name, tag.site) : ['wear a name']));
    meButton.title = tag
      ? (tag.site ? `you wear ${tag.name}'s name, signed with its key` : `people near see "${tag.name}" over your head, with no tick: change it`)
      : `people near call you "a visitor in ${presence.me ? presence.accentName(presence.me) : '…'}": put a name on`;
    meButton.setAttribute('aria-label', meButton.title);
  }
  const wearSaid = (text = WEAR_NOTE, warn = false) => { wearNote.textContent = text; wearNote.classList.toggle('warn', warn); };
  const openWear = () => {
    wearForm.hidden = false;
    wearSaid();
    const tag = presence.myTag;
    wearInput.value = tag && !tag.site ? tag.name : '';
    wearInput.focus();
    wearInput.select();
  };
  const closeWear = () => { wearForm.hidden = true; if (!touch) wearInput.blur(); };
  meButton.addEventListener('click', () => (wearForm.hidden ? openWear() : closeWear()));
  wearForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const n = count(wearInput.value);
    // kept in the box to shorten, not cut and worn
    if (n > NAME_MAX) { wearSaid(`too long: ${n} characters, a name is at most ${NAME_MAX}`, true); wearInput.focus(); return; }
    presence.wear(wearInput.value);
    closeWear();
  });
  wearInput.addEventListener('input', () => wearSaid());
  wearForm.querySelector('.off').addEventListener('click', () => { presence.wear(''); closeWear(); });
  wearInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeWear(); wearInput.blur(); e.stopPropagation(); }
  });
  presence.on('named', showMe);
  presence.on('unnamed', (msg) => addLine([['span', `name not worn: ${msg.why === 'too fast' ? 'too fast, wait a moment' : msg.why}`]], 'note'));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    // too long: left in the box, with the note saying so, to say in two
    if (count(text) > LINE_MAX) { sayNote(); return; }
    if (text && presence.say(text, vol)) { input.value = ''; sayNote(); }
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
    if (touch && !root.classList.contains('chat-open')) root.querySelector('.chat-toggle').click();
    else input.focus();
  });

  // --- hearing --------------------------------------------------------------
  const lines = [];   // { el, at }
  const where = (p) => whereFrom(player, camera, p);
  // Walls muffle (a rule of nature, design: Rules of nature). The server
  // sends a line to everyone within earshot of where it was said; with a
  // wall between you and the speaker it carries half as far, and is heard
  // as through a wall. The wall is looked for here, from your head to theirs,
  // because the city's walls are in the page, not on the server.
  const wallRay = new THREE.Raycaster();
  const ears = new THREE.Vector3(), mouth = new THREE.Vector3();
  function throughWall(p) {
    ears.set(player.pos.x, player.pos.y + 1.5, player.pos.z);
    mouth.set(p[0], p[1] + 1.5, p[2]).sub(ears);
    const far = mouth.length();
    if (far < 0.5) return false;
    wallRay.set(ears, mouth.divideScalar(far));
    wallRay.far = far - 0.3;
    return wallRay.intersectObjects(player.all, false).length > 0;
  }
  function addLine(parts, cls = '') {
    const li = document.createElement('li');
    if (cls) li.className = cls;
    for (const [tag, text, c] of parts) {
      const n = document.createElement(tag);
      if (c) n.className = c;
      n.append(...[].concat(text));
      li.appendChild(n);
    }
    list.appendChild(li);
    lines.push({ el: li, at: performance.now() });
    while (lines.length > KEEP) lines.shift().el.remove();
  }

  // --- over heads: a bubble on top of a name tag ----------------------------
  // One element per person with anything over their head, kept while they
  // do; what is in it is set each frame from the bubble and the tag.
  const bubbles = new Map();   // speaker id -> { text, vol, until, p }
  const heads = new Map();     // person id -> { el, bubble, tag, key, seen, checked }
  function bubble(msg, toYou = false) {
    const n = Array.from(msg.text).length;
    const ms = Math.min(20000, 4000 + 60 * n);
    bubbles.set(msg.id, { text: msg.text, vol: msg.vol, long: n > LONG_LINE, toYou, until: performance.now() + ms, p: msg.p });
  }
  function headFor(id) {
    let h = heads.get(id);
    if (h) return h;
    const el = document.createElement('div');
    el.className = 'over';
    el.dataset.id = id;
    const b = document.createElement('div');
    const t = document.createElement('div');
    b.hidden = t.hidden = true;
    el.append(b, t);
    bubbleLayer.appendChild(el);
    h = { el, bubble: b, tag: t, key: '', bubbleKey: '', seen: true, checked: 0 };
    heads.set(id, h);
    return h;
  }
  // a tag's words, as a tag and as text; your own says "you" first, and
  // otherwise reads as others see it
  function paintTag(h, tag, mine) {
    const key = tag ? `${mine ? 'you' : ''}|${tag.site || ''}|${tag.name}` : '';
    if (key === h.key) return;
    h.key = key;
    h.tag.replaceChildren();
    h.tag.className = tag ? `tag ${tag.site ? 'shop' : 'typed'}${mine ? ' mine' : ''}` : '';
    h.tag.hidden = !tag;
    if (!tag) return;
    if (mine) {
      const you = document.createElement('span');
      you.className = 'you';
      you.textContent = 'you';
      h.tag.append(you);
    }
    const n = document.createElement('span');
    n.textContent = tag.name;
    h.tag.append(n);
    if (tag.site) h.tag.append(' ', verifiedTick());
    h.tag.title = mine ? 'you: what people near see over your head'
      : tag.site ? `${tag.name}: signed with ${tag.site}'s key` : `${tag.name}: a name typed by its wearer, not checked`;
  }
  // Who said it, as heard: you, the name they wear (a shop's with its
  // tick), or the colour they wear.
  function whoSaid(msg, mine) {
    if (mine) return 'you';
    if (msg.name) return named(msg.name, msg.site, `${msg.name}: signed with ${msg.site}'s key`);
    return `a visitor in ${presence.accentName(msg.id)}`;
  }

  presence.on('heard', (msg) => {
    const mine = msg.id === presence.me;
    const wall = !mine && Array.isArray(msg.p) && throughWall(msg.p);
    if (wall && Math.hypot(msg.p[0] - player.pos.x, msg.p[2] - player.pos.z) > (EARSHOT[msg.vol] ?? EARSHOT.normal) * MUFFLED) return;
    const who = whoSaid(msg, mine);
    const how = msg.vol === 'quiet' ? ', quietly' : msg.vol === 'loud' ? ', loudly' : '';
    const toYou = !mine && callsYou(msg.text, presence.myTag?.name);
    addLine([
      ['b', who],
      ['span', mine ? how : `, ${where(msg.p)}${wall ? ', through a wall' : ''}${how}`, 'where'],
      ...(toYou ? [['span', ', to you', 'toyou']] : []),
      ['span', `: “${msg.text}”`],
    ], toYou ? 'mention' : '');
    bubble(msg, toYou);
  });
  presence.on('unheard', (msg) => {
    const why = WHY[msg.why] || (/^too long/.test(msg.why) ? `not said: ${msg.why}` : null);
    if (why) addLine([['span', why]], 'note');
  });

  // --- every frame ----------------------------------------------------------
  const head = new THREE.Vector3();
  const ray = new THREE.Raycaster();
  const toHead = new THREE.Vector3();
  // Can the camera see this head, or is a wall in the way? Asked of each
  // head a few times a second, not every frame: it is a ray into the world.
  function inSight(h, now) {
    if (now - h.checked < SIGHT_EVERY_MS) return h.seen;
    h.checked = now;
    toHead.subVectors(head, camera.position);
    const far = toHead.length();
    ray.set(camera.position, toHead.divideScalar(far || 1));
    ray.far = Math.max(0, far - 0.3);
    h.seen = !ray.intersectObjects(player.all, false).length;
    return h.seen;
  }
  // Where two things over heads would overlap on screen, the one further from
  // the camera goes up above the nearer, so every tag and bubble can be read;
  // and none runs off the side of the screen (a long bubble on a phone did).
  // Their sizes are read once, after the frame's display changes.
  function spread(placing) {
    placing.sort((a, b) => a.cd - b.cd);
    for (const p of placing) {
      p.w = p.h.el.offsetWidth; p.ht = p.h.el.offsetHeight;
      const edge = Math.min(p.w / 2 + SPREAD_GAP, innerWidth / 2);
      p.x = Math.max(edge, Math.min(innerWidth - edge, p.x));
    }
    const done = [];
    for (const p of placing) {
      for (let tries = 0; tries < 12; tries++) {
        const hit = done.find((q) => Math.abs(q.x - p.x) * 2 < q.w + p.w
          && p.y > q.y - q.ht - SPREAD_GAP && p.y - p.ht < q.y + SPREAD_GAP);
        if (!hit) break;
        p.y = hit.y - hit.ht - SPREAD_GAP;
      }
      done.push(p);
      p.h.el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -100%)`;
    }
  }
  let shown = '';
  function update() {
    document.body.classList.toggle('talk-on', presence.connected);
    const now = performance.now();
    while (lines.length && now - lines[0].at > GONE_AFTER_MS) lines.shift().el.remove();
    for (const l of lines) l.el.classList.toggle('old', now - l.at > DIM_AFTER_MS);
    const mine = presence.me;
    const meKey = `${mine}|${presence.myTag?.site || ''}|${presence.myTag?.name || ''}`;
    if (meKey !== shown) { shown = meKey; showMe(); }
    for (const [id, b] of bubbles) if (now > b.until) bubbles.delete(id);
    // everyone with something over their head
    const who = new Set(bubbles.keys());
    for (const id of presence.ids) if (presence.tagOf(id)) who.add(id);
    if (mine && presence.myTag) who.add(mine);
    const placing = [];
    for (const [id, h] of heads) if (!who.has(id)) { h.el.remove(); heads.delete(id); }
    for (const id of who) {
      const h = headFor(id);
      const me = id === mine;
      const b = bubbles.get(id);
      const g = me ? player.avatar.group : presence.avatarOf(id);
      if (g) head.set(g.position.x, g.position.y + OVER_HEAD, g.position.z);
      else if (b) head.set(b.p[0], b.p[1] + OVER_HEAD, b.p[2]);
      else { h.el.style.display = 'none'; continue; }
      const d = Math.hypot(head.x - player.pos.x, head.z - player.pos.z);
      // your own head is not over the shoulder in first person; anyone
      // else's is seen only if no wall stands between it and the camera
      const visible = me ? player.camDist > 0.8 : inSight(h, now);
      const tag = presence.tagOf(id);
      paintTag(h, tag, me);
      const tagAlpha = Math.max(0, Math.min(1, (TAG_GONE_M - d) / (TAG_GONE_M - TAG_CLEAR_M)));
      h.tag.style.opacity = String(tagAlpha);
      if (tag) h.tag.hidden = tagAlpha <= 0;
      const bubbleKey = b ? `${b.vol}|${b.toYou ? 1 : 0}|${b.text}` : '';
      if (bubbleKey !== h.bubbleKey) {
        h.bubbleKey = bubbleKey;
        h.bubble.className = b ? `bubble ${b.vol}${b.long ? ' long' : ''}${b.toYou ? ' mention' : ''}` : '';
        h.bubble.textContent = b ? b.text : '';
        h.bubble.hidden = !b;
      }
      if (b) h.bubble.style.opacity = String(Math.min(1, (b.until - now) / 600));
      h.el.style.setProperty('--who', me ? '#7dffa8' : hex(presence.accentOf(id)));
      const cd = head.distanceTo(camera.position);
      head.project(camera);
      const on = visible && head.z < 1 && Math.abs(head.x) < 1.05 && Math.abs(head.y) < 1.05 && (b || tagAlpha > 0);
      h.el.style.display = on ? '' : 'none';
      if (!on) continue;
      placing.push({ h, cd, x: ((head.x + 1) / 2) * innerWidth, y: ((1 - head.y) / 2) * innerHeight });
    }
    spread(placing);
  }

  return {
    update,
    // for checks and agents' tooling: what "heard" shows, top to bottom
    get heard() { return lines.map((l) => l.el.textContent); },
    get bubbles() { return [...bubbles.values()].map((b) => b.text); },
    // what is over each head on screen now: {id, tag, alpha, bubble}, the
    // tag in words ("Rosa", "Tidepool ✓", "you Robin")
    get heads() {
      return [...heads].filter(([, h]) => h.el.style.display !== 'none').map(([id, h]) => ({
        id,
        tag: h.tag.hidden ? null : [...h.tag.children].map((c) => c.textContent).join(' '),
        alpha: h.tag.hidden ? 0 : Number(h.tag.style.opacity || 1),
        bubble: h.bubble.hidden ? null : h.bubble.textContent,
      }));
    },
    el: root,
  };
}
