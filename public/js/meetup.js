(() => {
  const local = document.querySelector('#local');
  const start = new Date(local.dataset.start);
  const end = new Date(local.dataset.end);
  const join = document.querySelector('#join');
  function update() {
    const now = Date.now();
    if (now >= end) {
      local.textContent = 'This event has ended.';
      join.textContent = 'Explore the city ↗';
      return;
    }
    const live = now >= start;
    local.textContent = live ? 'On now, until ' + end.toISOString().slice(11,16) + ' UTC'
      : 'Your time · ' + start.toLocaleString(undefined, { weekday:'short', day:'numeric', month:'short', hour:'numeric', minute:'2-digit', timeZoneName:'short' });
    if (live) join.textContent = 'Walk in now ↗';
    setTimeout(update, Math.min(60000, (live ? end : start) - now));
  }
  update();

  const brief = document.querySelector('#brief');
  const goal = document.querySelector('#goal');
  const status = document.querySelector('[role=status]');
  const copy = document.querySelector('#copy');
  const original = '[who I want to meet and why]';
  let previous = original;
  goal.onchange = () => {
    if (!brief.value.includes(previous)) {
      status.textContent = 'Your custom goal is unchanged.';
      return;
    }
    const next = goal.value || original;
    brief.value = brief.value.replace(previous, next);
    previous = next;
    status.textContent = 'Goal updated.';
  };
  copy.hidden = false;
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(brief.value);
      status.textContent = 'Prompt copied.';
    } catch {
      brief.focus();
      brief.select();
      status.textContent = 'Selected. Use your device’s Copy command.';
    }
  };
})();
