// Open in a new tab must always be a cloaked about:blank tab, never a plain one.
// Needs playwright (npm i playwright). node SCRIPTS/cloak-test.mjs <repo folder | https://host> [--live-game]
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { chromium } from 'playwright';
const [target] = process.argv.slice(2); const liveGame = process.argv.includes('--live-game');
const T = { '.svg': 'image/svg+xml', '.js': 'text/javascript', '.html': 'text/html', '.webp': 'image/webp', '.txt': 'text/plain', '.png': 'image/png', '.jpg': 'image/jpeg' };
const HALL = /^\/(algebra|archive|biology|calendar|chemistry|english|handbook|history|notes|planner|practice|reading|resources|review)\.html$/;
let root = target, server = null;
if (!/^https?:/.test(target)) {
  server = http.createServer((q, r) => { const p = decodeURIComponent(new URL(q.url, 'http://x').pathname); fs.readFile(path.join(target, HALL.test(p) ? '/study-hall' + p : p), (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': T[path.extname(p)] || 'application/octet-stream' }); r.end(d); }); });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  root = 'http://127.0.0.1:' + server.address().port;
}
const b = await chromium.launch(); let failed = 0;
const check = (n, ok, x) => { if (!ok) failed++; console.log(ok ? 'PASS' : 'FAIL', n, x === undefined ? '' : JSON.stringify(x)); };
const LOOK = { classroom: ['Home - Classroom', 'classroom'], docs: ['Untitled document - Google Docs', 'data:image/svg'], drive: ['Home - Google Drive', 'drive'], google: ['Google', 'googleg'] };
const base = { setupDone: true, setupVersion: '1.5.5', cloakAsked: true, cloakDefaults: true, gamesSetup: true, shell: 'os', basic: 'mono', wallpaper: 'none', openTwoWays: true, noNewTabs: false, askCloak: false, disguise: 'classroom', cloakMode: 'classroom' };
async function visit(over, { page = '/history.html', block = false, real = false } = {}) {
  const ctx = await b.newContext({ viewport: { width: 1366, height: 768 } });
  if (!real) await ctx.route(/workers\.dev\/LESSONS/, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>game</title><h1 id="game">game</h1>' }));
  await ctx.route(/fonts\.(googleapis|gstatic)|supabase\.co/, (r) => r.abort());
  await ctx.addInitScript(([s, block]) => {
    try { localStorage; } catch (e) { return; }
    if (top !== self) return;
    if (block) window.open = () => null;
    if (!localStorage.getItem('vault-settings')) { localStorage.setItem('vault-settings', JSON.stringify(s)); localStorage.setItem('vault-seen-notes', '1.5.5'); }
  }, [Object.assign({}, base, over), block]);
  const p = await ctx.newPage(); p.errs = []; p.dialogs = [];
  p.on('pageerror', (e) => p.errs.push(e.message));
  p.on('dialog', (d) => { p.dialogs.push(d.message()); d.accept(); });
  await p.goto(root + page); await p.waitForTimeout(2500);
  return { ctx, p };
}
async function cloaked(ctx, p, act, look, name, real) {
  const [tab] = await Promise.all([ctx.waitForEvent('page', { timeout: 8000 }).catch(() => null), act()]);
  if (!tab) { check(name, false, 'no tab opened'); return null; }
  await tab.waitForTimeout(real ? 12000 : 800);
  const s = await tab.evaluate(() => ({ url: location.href, title: document.title, icon: (document.querySelector('link[rel~="icon"]') || {}).href || '', frames: [...document.querySelectorAll('iframe')].map((f) => f.src) }));
  check(name, s.url === 'about:blank' && s.title === LOOK[look][0] && s.icon.includes(LOOK[look][1]) && s.frames.length === 1 && /\/LESSONS\//.test(s.frames[0]), { url: s.url, title: s.title, icon: s.icon.slice(0, 60), frame: s.frames[0] });
  return tab;
}
const card = (p) => async () => { await p.click('#nav-games'); await p.waitForTimeout(500); await p.click('#games .card'); };

for (const [name, over, look] of [
  ['Classroom picked', {}, 'classroom'],
  ['Docs picked', { disguise: 'docs', cloakMode: 'docs' }, 'docs'],
  ['Drive picked', { disguise: 'drive', cloakMode: 'drive' }, 'drive'],
  ['Google picked', { disguise: 'google', cloakMode: 'google' }, 'google'],
  ['cloak off', { disguise: 'off', cloakMode: 'classroom' }, 'classroom'],
  ['cloak off, old save', { disguise: 'off', cloakMode: 'off' }, 'classroom'],
  ['no cloak saved', { disguise: undefined, cloakMode: undefined }, 'classroom'],
  ['old plain tab save', { cloakMode: 'normal' }, 'classroom'],
]) {
  const { ctx, p } = await visit(over);
  await cloaked(ctx, p, card(p), look, 'Games card, ' + name);
  check('  and no page errors', !p.errs.length, p.errs);
  await ctx.close();
}
// every other way in
{
  const { ctx, p } = await visit({ disguise: 'docs', cloakMode: 'docs' });
  await cloaked(ctx, p, async () => { await p.fill('#search', 'a'); await p.waitForTimeout(500); await p.click('.res-item'); }, 'docs', 'search result');
  await p.click('#nav-home'); await p.waitForTimeout(800);
  await cloaked(ctx, p, () => p.click('#panel-home button:text-is("Open") >> nth=0'), 'docs', 'Home: New this week');
  await p.click('#nav-games'); await p.waitForTimeout(500);
  await p.click('#games .card-wrap:nth-child(3) .fav');
  await p.click('#nav-home'); await p.waitForTimeout(600);
  for (const [mode, name] of [['recent', 'Home: Recently opened'], ['favs', 'Home: Favorites']]) {
    await p.selectOption('#panel-home .hn-pick select', mode); await p.waitForTimeout(500);
    await cloaked(ctx, p, () => p.click('#panel-home .hn-rows .hn-row >> nth=0'), 'docs', name);
  }
  // friends' "Play too" and a profile's favorite call the same window.launch
  await cloaked(ctx, p, () => p.evaluate(() => window.launch(Object.values(LIST).flat().find((x) => x.path.startsWith('LESSONS/')))), 'docs', 'window.launch (Play too, profile favorite)');
  await ctx.close();
}
// picking the new tab keeps the cloak, and saved choices are left alone
{
  const { ctx, p } = await visit({ disguise: 'drive', cloakMode: 'classroom', noNewTabs: true });
  await p.click('#gear'); await p.waitForTimeout(300); await p.click('#open-way button:nth-child(2)');
  check('Settings says the tab wears your cloak', (await p.textContent('#open-way-note')).includes('wears your tab cloak'));
  await cloaked(ctx, p, card(p), 'drive', 'new tab just picked in Settings wears the tab cloak');
  await ctx.close();
  const here = await visit({ noNewTabs: true });
  await card(here.p)(); await here.p.waitForTimeout(700);
  check('Open here still opens here, no tab', here.ctx.pages().length === 1 && await here.p.evaluate(() => !document.getElementById('viewer').hidden));
  await here.ctx.close();
  const tab = await visit({});
  const s = await tab.p.evaluate(() => JSON.parse(localStorage.getItem('vault-settings')));
  check('someone on Open in a new tab stays on it', s.noNewTabs === false, s.noNewTabs);
  await tab.ctx.close();
}
// first visit to Games says it too
{
  const { ctx, p } = await visit({ gamesSetup: false });
  await p.click('#nav-games'); await p.waitForTimeout(700);
  check('first Games visit says the tab wears your cloak', (await p.textContent('#games-setup-pick')).includes('wears your tab cloak'));
  await ctx.close();
}
// blocked pop-up: a message, never a plain tab and never a navigation
{
  const { ctx, p } = await visit({}, { block: true }); const at = p.url();
  await card(p)(); await p.waitForTimeout(800);
  check('blocked pop-up: says so, opens nothing else', ctx.pages().length === 1 && p.url() === at && p.dialogs.length === 1 && /pop-ups/.test(p.dialogs[0]), { pages: ctx.pages().length, dialogs: p.dialogs });
  await ctx.close();
}
// other pages, the main page included
for (const page of ['/studyhall.html', '/algebra.html', '/review.html']) {
  const { ctx, p } = await visit({}, { page });
  await cloaked(ctx, p, card(p), 'classroom', page);
  await ctx.close();
}
// a real game from the lessons address
if (liveGame) {
  const { ctx, p } = await visit({}, { real: true });
  const tab = await cloaked(ctx, p, card(p), 'classroom', 'real game: cloaked tab', true);
  if (tab) {
    const f = tab.frames().find((x) => /LESSONS/.test(x.url()));
    const inside = f && await f.evaluate(() => ({ host: location.host, els: document.querySelectorAll('body *').length })).catch((e) => String(e));
    check('real game: loaded inside', !!inside && inside.els > 0, inside);
  }
  await ctx.close();
}
await b.close(); if (server) server.close();
console.log(failed ? failed + ' FAILED' : 'ALL PASSED');
process.exit(failed ? 1 : 0);
