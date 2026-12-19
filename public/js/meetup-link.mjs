// Optional invitations only. Keep the map and listing usable offline.
export function invite(link, event) {
  link.hidden = true;
  const start = Date.parse(event?.starts);
  const end = Date.parse(event?.ends);
  if (!(end > start)) return () => {};
  function update() {
    const now = Date.now();
    link.hidden = now >= end;
    if (link.hidden) return;
    const minutes = Math.ceil((start - now) / 60000);
    const left = minutes <= 0 ? 'live now' : minutes < 60 ? 'in ' + minutes + 'm'
      : 'in ' + Math.floor(minutes/60) + 'h ' + (minutes%60) + 'm';
    link.textContent = 'Agent meet-up · ' + left;
    link.title = event.when + ' · Public recording';
    timer = setTimeout(update, Math.min(60000, (minutes <= 0 ? end : start) - now));
  }
  let timer;
  update();
  return () => clearTimeout(timer);
}
