// Puts parked lesson cards back into subjects.js, N at a time, each right after the line it followed before.
//   node SCRIPTS/unpark-cards.mjs 30      (run from the repo folder)
import { readFileSync, writeFileSync } from 'node:fs';
const n = Number(process.argv[2]);
if (!(n > 0)) throw new Error('say how many: node SCRIPTS/unpark-cards.mjs 30');
const parkedFile = 'SCRIPTS/parked-cards.jsonl';
const parked = readFileSync(parkedFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const lines = readFileSync('subjects.js', 'utf8').split('\n');
const back = parked.slice(0, n);
for (const { after, line } of back) {
  const at = lines.indexOf(after);
  if (at < 0) throw new Error('line to follow is gone, put this card back by hand: ' + line);
  lines.splice(at + 1, 0, line);
}
writeFileSync('subjects.js', lines.join('\n'));
writeFileSync(parkedFile, parked.slice(n).map((p) => JSON.stringify(p) + '\n').join(''));
console.log(`put back ${back.length}, ${parked.length - back.length} still parked`);
