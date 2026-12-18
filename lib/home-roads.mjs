// The road list on the home page — the part of public/index.html a reader
// without JavaScript gets: a crawler, an answer engine, a text browser. One
// line per road the plat affords, linked to its page at /road/<id>, with the
// categories it takes by their labels.
//
// Generated, not typed. scripts/build-map.mjs writes it whenever it writes
// the plat, and `--check` fails when the page has fallen behind, so a road
// the city grows is on the home page in the commit that puts it on the map.
//
// It holds only what the MAP says: road names and categories, the city's own
// words. A listing arriving or leaving never changes index.html, and nothing
// a submitter wrote is ever written into it — the listings themselves are one
// link away on /directory, which is rendered per request and escapes them.
import { categoryOf } from '../public/js/categories.mjs';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// the comment pair in index.html the list is written between
const BLOCK = /(<!-- roads:begin[^>]*-->)[\s\S]*?(<!-- roads:end -->)/g;

export function roadListHtml(roads) {
  const rows = roads.map((r) => {
    const labels = (r.categories || []).map((c) => (categoryOf(c) || {}).label || c);
    // a `first` road (Central Plaza) takes every category, and opens first
    const what = labels.length ? esc(labels.join(', ')) : r.first ? 'every category: new listings open here first' : 'placed by the city, by hand';
    return `    <li><a href="/road/${esc(r.id)}">${esc(r.name)}</a> <span>${what}</span></li>`;
  });
  return `<ul>\n${rows.join('\n')}\n  </ul>`;
}

/** `html` with its road list brought up to date, or null when the page does
 *  not have exactly one roads:begin / roads:end pair to write it between. */
export function withRoadList(html, roads) {
  if ((html.match(BLOCK) || []).length !== 1) return null;
  return html.replace(BLOCK, (_, begin, end) => `${begin}\n  ${roadListHtml(roads)}\n  ${end}`);
}
