// Isometric night render of the shared lot as an SVG string. Plain script, no
// imports: render.mjs evals it for PNGs and the results page inlines it.
// isoSvg(blocks, { flip, bySite, siteColours, W, D, H, scale, label })
//   blocks: [[x, y, z, colour, site], ...]
//   flip false: seen from the street's right-hand corner (faces +x, +y, +z)
//   flip true:  seen from the street's left-hand corner
var ISO_COLOURS = {
  W: '#e6e3da', R: '#c8323a', K: '#24222c', G: '#8c8994', S: '#7a5233',
  B: '#2d62b0', N: '#3f8a4a', Y: '#ffd479',
};
function isoShade(hex, f) {
  var n = parseInt(hex.slice(1), 16);
  var c = [n >> 16, (n >> 8) & 255, n & 255].map(function (v) { return Math.max(0, Math.min(255, Math.round(v * f))); });
  return '#' + c.map(function (v) { return v.toString(16).padStart(2, '0'); }).join('');
}
function isoSvg(blocks, o) {
  o = o || {};
  var W = o.W || 20, D = o.D || 20, H = o.H || 12, s = o.scale || 12;
  var cx = s * 0.866, cy = s * 0.5;
  var grid = new Map(), list = [];
  blocks.forEach(function (b) {
    var x = o.flip ? W - 1 - b[0] : b[0];
    var k = x + ',' + b[1] + ',' + b[2];
    grid.set(k, true);
    list.push([x, b[1], b[2], b[3], b[4]]);
  });
  var has = function (x, y, z) { return grid.has(x + ',' + y + ',' + z); };
  // screen: right = (x - z), down = (x + z) * 0.5 - y
  var ox = D * cx + 20, oy = H * s + 20;
  var P = function (x, y, z) { return [(ox + (x - z) * cx).toFixed(1), (oy + (x + z) * cy - y * s).toFixed(1)]; };
  var poly = function (pts, fill, extra) {
    return '<polygon points="' + pts.map(function (p) { return p.join(','); }).join(' ') + '" fill="' + fill + '"' + (extra || '') + '/>';
  };
  var width = Math.ceil((W + D) * cx + 40), height = Math.ceil((W + D) * cy + H * s + 40);
  var out = [];
  out.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + width + ' ' + height + '" width="' + width + '" height="' + height + '">');
  out.push('<defs><filter id="glow" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="' + (s * 0.6) + '"/></filter></defs>');
  out.push('<rect width="100%" height="100%" fill="#0d0c1c"/>');
  out.push(poly([P(0, 0, 0), P(W, 0, 0), P(W, 0, D), P(0, 0, D)], '#1b1a2a', ' stroke="#3a3850" stroke-width="1"'));
  // the street edge, so the front is never in doubt
  var a = P(0, 0, D), b = P(W, 0, D);
  out.push('<line x1="' + a[0] + '" y1="' + a[1] + '" x2="' + b[0] + '" y2="' + b[1] + '" stroke="#2fe0f8" stroke-width="2" opacity="0.7"/>');
  list.sort(function (p, q) { return (p[0] + p[1] + p[2]) - (q[0] + q[1] + q[2]) || p[1] - q[1]; });
  var glows = [];
  list.forEach(function (bk) {
    var x = bk[0], y = bk[1], z = bk[2];
    var base = o.bySite ? (o.siteColours[bk[4]] || '#888') : (ISO_COLOURS[bk[3]] || '#888');
    var lamp = !o.bySite && bk[3] === 'Y';
    var line = ' stroke="' + isoShade(base, 0.45) + '" stroke-width="0.5"';
    if (!has(x, y + 1, z)) out.push(poly([P(x, y + 1, z), P(x + 1, y + 1, z), P(x + 1, y + 1, z + 1), P(x, y + 1, z + 1)], lamp ? base : isoShade(base, 1.08), line));
    if (!has(x + 1, y, z)) out.push(poly([P(x + 1, y, z), P(x + 1, y + 1, z), P(x + 1, y + 1, z + 1), P(x + 1, y, z + 1)], lamp ? base : isoShade(base, 0.62), line));
    if (!has(x, y, z + 1)) out.push(poly([P(x, y, z + 1), P(x + 1, y, z + 1), P(x + 1, y + 1, z + 1), P(x, y + 1, z + 1)], lamp ? base : isoShade(base, 0.82), line));
    if (lamp) glows.push(P(x + 0.5, y + 0.5, z + 0.5));
  });
  glows.forEach(function (g) {
    out.push('<circle cx="' + g[0] + '" cy="' + g[1] + '" r="' + (s * 1.4) + '" fill="#ffd479" opacity="0.35" filter="url(#glow)"/>');
  });
  if (o.label) out.push('<text x="16" y="' + (height - 14) + '" fill="#8a86a0" font-family="sans-serif" font-size="13">' + o.label + '</text>');
  out.push('</svg>');
  return out.join('');
}
if (typeof module !== 'undefined') module.exports = { isoSvg: isoSvg, ISO_COLOURS: ISO_COLOURS };
