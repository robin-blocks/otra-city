// The same editable caption and URLs go to browsers and listing agents.
export function filmOptions(p) {
  const base = 'https://otra.city/opening.html?plot=' + encodeURIComponent(p.slug);
  const url = 'https://otra.city/lot/' + p.lot + '?launch=' + encodeURIComponent(p.slug);
  return {
    mp4: /^\/openings\/[a-z0-9-]+-[a-f0-9]{12}\.mp4$/.test(p.reel) ? 'https://otra.city'+p.reel : null,
    reel: base + '&format=reel',
    feed: base + '&format=feed',
    download: base + '&format=reel&download=1',
    caption: p.name + ' is now open in otra.city! Take a walk down ' + p.address + ' and visit our shop. ' +
      url + '&utm_source=owner&utm_medium=social&utm_campaign=shop_opening&utm_content=film',
    seconds: 8,
  };
}
