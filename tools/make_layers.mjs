// Run after changing images:  node tools/make_layers.mjs   (needs macOS 14+ with Xcode's swift)
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import crypto from 'node:crypto'; import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const win = {}; new Function('window', fs.readFileSync(path.join(root, 'js/content.js'), 'utf8'))(win);
const images = [win.EXHIBIT.site.portrait, ...win.EXHIBIT.timeline.cards.map(c => c.image)];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'layers-'));
const out = path.join(root, 'immersive/layers');
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });

const keys = {};
for (const src of images) {
  const m = /^data:image\/(\w+);base64,(.*)$/.exec(src);
  if (!m && !/\.(jpe?g|png)$/i.test(src)) continue;               // SVG placeholders stay flat
  const bytes = m ? Buffer.from(m[2], 'base64') : fs.readFileSync(path.join(root, src));
  const id = crypto.createHash('sha1').update(bytes).digest('hex').slice(0, 10);
  fs.writeFileSync(path.join(tmp, id + '.' + (m ? m[1] : path.extname(src).slice(1))), bytes);
  keys[src.length + ':' + src.slice(-48)] = id;                    // same fingerprint immersive.js computes
}
execFileSync('swift', [path.join(root, 'tools/layers.swift'), tmp, out], { stdio: 'inherit' });

const report = JSON.parse(fs.readFileSync(path.join(out, 'report.json')));
const layers = {};
for (const [k, id] of Object.entries(keys)) if (report[id]) layers[k] = { id, ...report[id] };
fs.writeFileSync(path.join(out, 'manifest.js'), 'window.LAYERS = ' + JSON.stringify(layers) + ';\n');
fs.rmSync(path.join(out, 'report.json')); fs.rmSync(tmp, { recursive: true });
