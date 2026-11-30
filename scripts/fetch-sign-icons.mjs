// Downloads sign symbols (MIT, github.com/mapillary/mapillary_sprite_source) for the traffic sign
// types Mapillary currently reports in the area, into public/signs/. Run: node scripts/fetch-sign-icons.mjs
import fs from 'node:fs';
const PROXY = 'https://gbg-twin-proxy.kristian-matiqsson.workers.dev';
const SRC = 'https://raw.githubusercontent.com/mapillary/mapillary_sprite_source/master/package_signs/';
const [[w0, s0], [w1, s1]] = JSON.parse(fs.readFileSync('public/data/scene.json', 'utf8')).wgs84;
const BBOX = [w0, s0, w1, s1].join(',');
const OUT = 'public/signs/';
fs.mkdirSync(OUT, { recursive: true });
const j = await (await fetch(`${PROXY}/mp/map_features?bbox=${BBOX}&fields=object_value&limit=2000`)).json();
const vals = [...new Set(j.data.map(d => d.object_value).filter(v => /^(regulatory|warning|information|complementary)--/.test(v)))].sort();
const have = [];
for (const v of vals) {
  const f = OUT + v + '.svg';
  if (fs.existsSync(f)) { have.push(v); continue; }
  const r = await fetch(SRC + v + '.svg');
  if (!r.ok) { console.log('missing', v); continue; }
  fs.writeFileSync(f, await r.text()); have.push(v);
}
fs.writeFileSync(OUT + 'index.json', JSON.stringify(have));
fs.writeFileSync(OUT + 'LICENSE.txt', 'Sign symbols from mapillary_sprite_source, (c) 2015 Mapillary, MIT License.\nhttps://github.com/mapillary/mapillary_sprite_source\n');
console.log(have.length, 'of', vals.length, 'sign symbols');
