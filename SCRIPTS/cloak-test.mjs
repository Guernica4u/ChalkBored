// Open in a new tab (the default) shows a short menu on a card, and every new tab must be a cloaked about:blank tab, never a plain one.
// Needs playwright (npm i playwright). node SCRIPTS/cloak-test.mjs <repo folder | https://host> [--live-activity]
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { chromium } from 'playwright';
const [target] = process.argv.slice(2); const liveGame = process.argv.includes('--live-activity');
const T = { '.svg': 'image/svg+xml', '.js': 'text/javascript', '.html': 'text/html', '.webp': 'image/webp', '.txt': 'text/plain', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon' };
const HALL = /^\/(algebra|notes)\.html$/;
let root = target, server = null;
if (!/^https?:/.test(target)) {
  server = http.createServer((q, r) => { const p = decodeURIComponent(new URL(q.url, 'http://x').pathname); fs.readFile(path.join(target, HALL.test(p) ? '/study-hall' + p : p), (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': T[path.extname(p)] || 'application/octet-stream' }); r.end(d); }); });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  root = 'http://127.0.0.1:' + server.address().port;
}
const b = await chromium.launch(); let failed = 0;
const check = (n, ok, x) => { if (!ok) failed++; console.log(ok ? 'PASS' : 'FAIL', n, x === undefined ? '' : JSON.stringify(x)); };
const LOOK = { classroom: ['Home - Classroom', 'classroom'], docs: ['Untitled document - Google Docs', '/look/tabs/docs.ico'], drive: ['Home - Google Drive', 'drive'], google: ['Google', 'googleg'], schoology: ['Home | Schoology', '/look/tabs/schoology.ico'], canvas: ['Dashboard', 'canvas.instructure.com'], clever: ['Clever | Portal', 'clever.com'], classlink: ['ClassLink LaunchPad', 'classlink.com'] };
const base = { setupDone: true, setupVersion: '1.6', cloakAsked: true, cloakDefaults: true, gamesSetup: true, shell: 'os', basic: 'mono', wallpaper: 'none', openTwoWays: true, noNewTabs: false, askCloak: false, disguise: 'classroom', cloakMode: 'classroom' };
async function visit(over, { page = '/algebra.html', stop = false, real = false } = {}) {
  const ctx = await b.newContext({ viewport: { width: 1366, height: 768 } });
  if (!real) await ctx.route(/(workers\.dev|chalkbored\.win)\/LESSONS/, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>activity</title><h1 id="activity">activity</h1>' }));
  await ctx.route(/fonts\.(googleapis|gstatic)|supabase\.co/, (r) => r.abort());
  await ctx.addInitScript(([s, stop]) => {
    try { localStorage; } catch (e) { return; }
    if (top !== self) return;
    if (stop) window.open = () => null;
    if (s && !localStorage.getItem('vault-settings')) { localStorage.setItem('vault-settings', JSON.stringify(s)); localStorage.setItem('vault-seen-notes', '1.6.2'); }
    localStorage.setItem('cb-intro-seen', '1.6.2');  // the version intro plays once, for a first visit too
  }, [over && Object.assign({}, base, over), stop]);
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
const menu = (p) => p.$$eval('.card-wrap.is-open .open-menu > button', (bs) => bs.map((x) => x.textContent).join('|'));
const viewerHidden = (p) => p.evaluate(() => document.getElementById('viewer').hidden);
const ways = (p) => p.$$eval('#open-way button', (bs) => bs.map((x) => x.textContent + (x.classList.contains('on') ? '*' : '')).join('|'));
async function newPerson(p) { // through setup and the first Activities visit, changing nothing
  for (let i = 0; i < 14; i++) { const done = (await p.textContent('#setup-next')) === 'Done'; await p.click('#setup-next'); await p.waitForTimeout(200); if (done) break; }
  await p.waitForTimeout(500); await p.click('#nav-acts'); await p.waitForTimeout(700);
  await p.click('#acts-setup-done'); await p.waitForTimeout(300);
}
const card = (p) => async () => { await p.click('#nav-acts'); await p.waitForTimeout(500); await p.click('#acts .card'); };
// a card, then "Open in new tab"
const pick = (p) => async () => { await card(p)(); await p.waitForTimeout(400); await p.click('.card-wrap.is-open .open-menu button:text-is("Open in new tab")'); };
const openMore = async (p) => { await card(p)(); await p.waitForTimeout(400); await p.click('.card-wrap.is-open .open-menu summary'); await p.waitForTimeout(300); };
const more = (p, name) => p.click('.card-wrap.is-open .open-menu details button:has-text("' + name + '")');
const search = (p) => async () => { await p.fill('#search', 'a'); await p.waitForTimeout(500); await p.click('.res-item'); };
const MENU = 'Open in new tab|Open here';

// the last cloak (used by search, Home and favorites) is always a real cloak
for (const [name, over, look] of [
  ['Classroom picked', {}, 'classroom'],
  ['Docs picked', { disguise: 'docs', cloakMode: 'docs' }, 'docs'],
  ['Drive picked', { disguise: 'drive', cloakMode: 'drive' }, 'drive'],
  ['Google picked', { disguise: 'google', cloakMode: 'google' }, 'google'],
  ['Schoology picked', { disguise: 'schoology', cloakMode: 'schoology' }, 'schoology'],
  ['Canvas picked', { disguise: 'canvas', cloakMode: 'canvas' }, 'canvas'],
  ['old Canva save', { disguise: 'canva', cloakMode: 'canva' }, 'canvas'],
  ['Clever picked', { disguise: 'clever', cloakMode: 'clever' }, 'clever'],
  ['ClassLink picked', { disguise: 'classlink', cloakMode: 'classlink' }, 'classlink'],
  ['cloak off', { disguise: 'off', cloakMode: 'classroom' }, 'classroom'],
  ['cloak off, old save', { disguise: 'off', cloakMode: 'off' }, 'classroom'],
  ['no cloak saved', { disguise: undefined, cloakMode: undefined }, 'classroom'],
  ['old plain tab save', { cloakMode: 'normal' }, 'classroom'],
]) {
  const { ctx, p } = await visit(over);
  await cloaked(ctx, p, search(p), look, 'search, ' + name);
  check('  and no page errors', !p.errs.length, p.errs);
  await ctx.close();
}
// every other way in
{
  const { ctx, p } = await visit({ disguise: 'docs', cloakMode: 'docs' });
  await p.click('#nav-home'); await p.waitForTimeout(800);
  await cloaked(ctx, p, () => p.click('#panel-home button:text-is("Open") >> nth=0'), 'docs', 'Home: Recently added');
  await p.click('#nav-acts'); await p.waitForTimeout(500);
  await p.click('#acts .card-wrap:nth-child(3) .fav');
  await p.click('#nav-home'); await p.waitForTimeout(600);
  for (const [mode, name] of [['recent', 'Home: Recently opened'], ['favs', 'Home: Favorites']]) {
    await p.selectOption('#panel-home .hn-pick select', mode); await p.waitForTimeout(500);
    await cloaked(ctx, p, () => p.click('#panel-home .hn-rows .hn-row >> nth=0'), 'docs', name);
  }
  // friends' "Play too" and a profile's favorite call the same window.launch
  await cloaked(ctx, p, () => p.evaluate(() => window.launch(Object.values(LIST).flat().find((x) => x.path.startsWith('LESSONS/')))), 'docs', 'window.launch (Play too, profile favorite)');
  await ctx.close();
}
// saves: Ask each time and Open in a new tab both become Open in a new tab (asks); Open here stays
for (const [name, over, way] of [
  ['new save', null, 'tab'],
  ['save on Ask each time', { askCloak: true, askAgain: true }, 'tab'],
  ['save on Open in a new tab (did not ask)', { askCloak: false, askAgain: true }, 'tab'],
  ['save on Open here', { noNewTabs: true, askAgain: true }, 'here'],
  ['save from #125 on Open here, not loaded since #133', { noNewTabs: true }, 'tab'],
]) {
  const { ctx, p } = await visit(over);
  if (!over) await newPerson(p);
  await card(p)(); await p.waitForTimeout(600);
  if (way === 'tab') check(name + ': Open in a new tab, a card shows the menu, nothing opens yet', (await menu(p)) === MENU && ctx.pages().length === 1 && await viewerHidden(p), await menu(p));
  else check(name + ': stays Open here, a card opens beside the sidebar', !(await menu(p)) && ctx.pages().length === 1 && !(await viewerHidden(p)));
  await p.keyboard.press('Escape');
  await p.click('#gear'); await p.waitForTimeout(300);
  const want = way === 'tab' ? 'Open in a new tab*|Open here' : 'Open in a new tab|Open here*';
  check('  and Settings shows it', (await ways(p)) === want, await ways(p));
  check('  and no page errors', !p.errs.length, p.errs);
  await ctx.close();
}
// a choice made now stays, and picking the new tab keeps the tab cloak as the last cloak
for (const [n, name, over] of [[1, 'Open in a new tab', { noNewTabs: true, askAgain: true, disguise: 'drive', cloakMode: 'classroom' }], [2, 'Open here', {}]]) {
  const { ctx, p } = await visit(over);
  await p.click('#gear'); await p.waitForTimeout(300); await p.click('#open-way button:nth-child(' + n + ')');
  if (n === 1) check('Settings: Open in a new tab says it uses your last cloak', (await p.textContent('#open-way-note')).startsWith('Uses your last cloak.'), await p.textContent('#open-way-note'));
  for (let i = 0; i < 2; i++) { await p.reload(); await p.waitForTimeout(2000); }
  await p.click('#gear'); await p.waitForTimeout(300);
  check('picked ' + name + ': still picked after two reloads', (await ways(p)).includes(name + '*'), await ways(p));
  await p.keyboard.press('Escape');
  if (n === 1) await cloaked(ctx, p, search(p), 'drive', 'new tab just picked: search uses the tab cloak');
  await ctx.close();
}
// every cloak has a picture that loads, in Settings order, and the page's own tab wears it
{
  const { ctx, p } = await visit({});
  const bare = await b.newPage(); await bare.goto(root + '/favicon.svg');
  await p.click('#gear'); await p.waitForTimeout(300);
  for (const look of Object.keys(LOOK)) {
    await p.click('#disguise-choice [data-disguise="' + look + '"]');
    const s = await p.evaluate(() => ({ title: document.title, icon: document.querySelector('link[rel~="icon"]').href }));
    // loaded in a page with no request routes: intercepted requests fail on some services' icons
    s.wide = await bare.evaluate(async (icon) => { const i = new Image(); i.src = icon; await i.decode().catch(() => {}); return i.naturalWidth; }, s.icon);
    check('this tab as ' + look + ': title, icon, and the icon loads', s.title === LOOK[look][0] && s.icon.includes(LOOK[look][1]) && s.wide > 0, s);
  }
  await bare.close(); await ctx.close();
}
// every choice in the menu
{
  for (const look of Object.keys(LOOK)) {
    const { ctx, p } = await visit({});
    await cloaked(ctx, p, async () => { await openMore(p); await p.selectOption('.card-wrap.is-open .open-menu select', look); await more(p, 'Blank tab'); }, look, 'More: ' + look);
    await cloaked(ctx, p, pick(p), look, '  and Open in new tab keeps it');
    await ctx.close();
  }
  // File tab: a blob page wearing the cloak, remembered; Other address: switches and keeps it
  {
    const { ctx, p } = await visit({});
    const asFile = async (act, name) => {
      const [tab] = await Promise.all([ctx.waitForEvent('page', { timeout: 8000 }).catch(() => null), act()]);
      if (!tab) return check(name, false, 'no tab opened');
      await tab.waitForTimeout(1500);
      const s = await tab.evaluate(() => ({ url: location.href, title: document.title, icon: (document.querySelector('link[rel~="icon"]') || {}).href || '', frames: [...document.querySelectorAll('iframe')].map((f) => f.src) }));
      check(name, s.url.startsWith('blob:') && s.title === LOOK.classroom[0] && s.icon.includes('classroom') && s.frames.length === 1 && /\/LESSONS\//.test(s.frames[0]) && !!tab.frames().find((f) => /LESSONS/.test(f.url())), s);
      await tab.close();
    };
    await asFile(async () => { await openMore(p); await more(p, 'File tab'); }, 'More: File tab opens a cloaked blob page');
    await asFile(pick(p), '  and Open in new tab uses it from then on');
    const host = () => p.evaluate(() => LESSON_HOST);
    const before = await host();
    await asFile(async () => { await openMore(p); await more(p, 'Other address'); }, 'More: Other address opens');
    const after = await host();
    check('  and it switched addresses and saved the pick', after !== before && (await p.evaluate(() => localStorage.getItem('lesson-host'))) === after, { before, after });
    await ctx.close();
  }
  const { ctx, p } = await visit({ disguise: 'docs', cloakMode: 'docs' });
  await card(p)(); await p.waitForTimeout(400);
  await p.click('.card-wrap.is-open .open-menu button:text-is("Open here")'); await p.waitForTimeout(800);
  const v = await p.evaluate(() => { const r = document.getElementById('viewer').getBoundingClientRect(); const s = JSON.parse(localStorage.getItem('vault-settings')); return { left: Math.round(r.left), frame: !!document.querySelector('#viewer iframe'), cloak: s.cloakMode, here: s.noNewTabs }; });
  check('menu: Open here opens beside the sidebar, no tab, nothing else changed', ctx.pages().length === 1 && !(await viewerHidden(p)) && v.left > 100 && v.frame && v.cloak === 'docs' && v.here === false, v);
  await ctx.close();
}
// first visit to Activities offers the two ways
{
  const { ctx, p } = await visit({ gamesSetup: false });
  await p.click('#nav-acts'); await p.waitForTimeout(700);
  const g = await p.$$eval('#acts-setup-pick .way', (x) => x.map((e) => e.querySelector('b').textContent + (e.getAttribute('aria-pressed') === 'true' ? '*' : '')).join('|'));
  check('first Activities visit: two ways, Open in a new tab picked', g === 'Open in a new tab*|Open here', g);
  check('first Activities visit says it uses your last cloak', (await p.textContent('#acts-setup-pick')).includes('Uses your last cloak.'));
  await ctx.close();
}
// stopped pop-up: a message, never a plain tab and never a navigation
{
  const { ctx, p } = await visit({}, { stop: true }); const at = p.url();
  await pick(p)(); await p.waitForTimeout(800);
  check('stopped pop-up: says so, opens nothing else', ctx.pages().length === 1 && p.url() === at && p.dialogs.length === 1 && /pop-ups/.test(p.dialogs[0]), { pages: ctx.pages().length, dialogs: p.dialogs });
  await ctx.close();
}
// other pages, the main page included
for (const page of ['/studyhall.html', '/algebra.html', '/notes.html']) {
  const { ctx, p } = await visit({}, { page });
  await cloaked(ctx, p, pick(p), 'classroom', page);
  await ctx.close();
}
// a real activity from the lessons address
if (liveGame) {
  const { ctx, p } = await visit({}, { real: true });
  const tab = await cloaked(ctx, p, pick(p), 'classroom', 'real activity: cloaked tab', true);
  if (tab) {
    const f = tab.frames().find((x) => /LESSONS/.test(x.url()));
    const inside = f && await f.evaluate(() => ({ host: location.host, els: document.querySelectorAll('body *').length })).catch((e) => String(e));
    check('real activity: loaded inside', !!inside && inside.els > 0, inside);
  }
  await ctx.close();
}
await b.close(); if (server) server.close();
console.log(failed ? failed + ' FAILED' : 'ALL PASSED');
process.exit(failed ? 1 : 0);
