// Use published project facts, never invented results or a maker endorsement.
export function projectCopy(p) {
  const line = [p.description, p.tagline].filter(v => typeof v === 'string')
    .map(v => v.replace(/\s+/g, ' ').trim())
    .find(v => v && !/(?:…|\.\.\.)$/.test(v) && !/https?:\/\/|www\.|@|\[what /i.test(v));
  if (!line) return '';
  const sentence = /[.!?。！？]$/.test(line) ? line : line + '.';
  return sentence;
}

export function shopCaption(p) {
  const detail = projectCopy(p);
  return [detail, 'Visit ' + p.name + ' at ' + p.address + ' in otra.city.'].filter(Boolean).join(' ');
}
