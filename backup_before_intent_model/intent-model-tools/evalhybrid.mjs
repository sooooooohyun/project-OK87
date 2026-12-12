import { localAnswer, ctx } from './harness.mjs';
import { classifyWith, labelOfAnswer, decide } from '../ext/background/intent-model/intent-model.js';
import fs from 'fs';
const buf = fs.readFileSync('../ext/background/intent-model/intents.bin');
// parse is not exported -> load through loadIntentModel with a fetch stub
globalThis.chrome.runtime.getURL = (p) => p;
const realFetch = globalThis.fetch;
globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) });
const { loadIntentModel } = await import('../ext/background/intent-model/intent-model.js');
const m = await loadIntentModel(); globalThis.fetch = realFetch;
const files = process.argv.slice(2);
for (const f of files) {
  const rows = fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => l.split('\t'));
  const S = { rules: { ok: 0, wrong: 0, punt: 0 }, model: { ok: 0 }, hyb: { ok: 0, wrong: 0, toAI: 0 }, vetoGood: 0, vetoBad: 0 };
  const bad = [];
  for (const [q, g] of rows) {
    let r = null; try { r = await localAnswer(q, ctx()); } catch {}
    const rl = labelOfAnswer(r);
    if (r == null) { if (g === 'chat') S.rules.ok++; else S.rules.punt++; } else if (rl === g) S.rules.ok++; else { S.rules.wrong++; }
    const pred = classifyWith(m, q); if (pred[0].label === g) S.model.ok++;
    const d = decide({ local: r, pred });
    if (d.route === 'rules') { if (rl === g || (r == null && g === 'chat')) S.hyb.ok++; else { S.hyb.wrong++; bad.push(`HYB-WRONG ${q} [${g}] rules=${rl} model=${pred[0].label} ${pred[0].p.toFixed(2)}`); } }
    else { S.hyb.toAI++; if (d.vetoed) { if (rl === g) { S.vetoBad++; bad.push(`VETO-BAD ${q} [${g}] rules=${rl} model=${pred[0].label} ${pred[0].p.toFixed(2)}`); } else S.vetoGood++; } }
  }
  console.log(f, 'n', rows.length, JSON.stringify(S));
  if (process.env.V) console.log(bad.join('\n'));
}
