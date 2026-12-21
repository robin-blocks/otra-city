// Pointer lock needs a user gesture. Consume the acquisition click so entering
// mouse look never builds, walks, or opens a board. Touch keeps drag and tap.
export function mouseLook(canvas, player, hands, interact) {
  const hint = document.getElementById('look-hint');
  const locked = () => document.pointerLockElement === canvas;
  let fallback = !canvas.requestPointerLock;
  let pending = false;
  function release() {
    pending = false;
    if (locked()) document.exitPointerLock();
  }
  function prompt() {
    hint.textContent = fallback ? 'Drag to look' : 'Click to look around · Esc to release';
  }
  prompt();
  function failed() {
    if (!pending) return;
    pending = false;
    fallback = true;
    prompt();
  }
  document.addEventListener('pointerlockerror', failed);
  document.addEventListener('pointerlockchange', () => {
    if (locked() && (!pending || !player.firstPerson)) return release();
    pending = false;
    document.body.classList.toggle('mouse-look', locked());
    hands.leave();
    if (locked()) hands.hover(innerWidth / 2, innerHeight / 2);
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (!player.firstPerson || e.pointerType !== 'mouse' || fallback) return;
    // OrbitControls would otherwise take pointer capture and treat a button
    // press as the start of a drag (or a middle-button zoom).
    e.stopImmediatePropagation();
    if (locked()) {
      if (e.button === 0 || e.button === 2) interact(e);
    } else if (e.button === 0 && !pending) {
      pending = true;
      try { canvas.requestPointerLock()?.catch(failed); }
      catch { failed(); }
    }
  }, true);
  document.addEventListener('mousemove', (e) => {
    if (!locked() || !player.firstPerson || !(e.movementX || e.movementY)) return;
    player.mouseLook(e.movementX, e.movementY);
    hands.hover(innerWidth / 2, innerHeight / 2, true);
  });
  addEventListener('resize', () => {
    if (locked()) hands.hover(innerWidth / 2, innerHeight / 2);
  });
  addEventListener('blur', release);
  addEventListener('focusin', (e) => { if (e.target !== canvas) release(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') release(); });
  function leaveFirstPerson() {
    release();
    // A browser can temporarily refuse recapture just after Escape.
    fallback = !canvas.requestPointerLock;
    prompt();
  }
  return { locked, release, leaveFirstPerson };
}
