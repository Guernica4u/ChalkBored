// The new Home: featured activities, recently opened, Chalk Music, the vote, and notes.
// Kept in its own file so each Study Hall page stays small. Runs after the page's own script
// and uses its helpers (settings, LIST, ART, launch, showPanel, namePicture...).
(() => {
  // low-end machines (4 GB or less, or 4 cores or fewer): no blur behind pop-ups
  if ((navigator.deviceMemory || 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4) document.documentElement.classList.add('lowend');
  // who's signed in, from the sign-in saved in this browser (no request; the database still checks every call)
  const signedIn = async (db) => { const { data } = await db.auth.getSession(); return (data.session && data.session.user) || null; };
  // the online numbers, shared by the count beside the title and the activity list (one request per 20 s)
  let statsAt = 0, statsCall = null;
  function onlineStats() {
    if (!statsCall || Date.now() - statsAt > 20000) {
      statsAt = Date.now();
      statsCall = loadOnline().then((db) => db.rpc('online_stats')).then(({ data, error }) => { if (error) throw error; return data && data[0]; });
      statsCall.catch(() => { statsAt = 0; });
    }
    return statsCall;
  }
  // one short fade when something different fills in (not when the same thing repaints)
  const shownKeys = new WeakMap();
  function fadeIf(box, key, target = box) {
    if (shownKeys.get(box) === key) return;
    shownKeys.set(box, key);
    target.classList.remove('hn-in');
    void target.offsetWidth;
    target.classList.add('hn-in');
  }
  const TV_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="12" rx="1.5"/><path d="M8 20h8"/></svg>';
  const NOTE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 17.5V6l10-2v11.5"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/></svg>';
  const icon = (svg, cls) => { const t = el('span', cls); t.innerHTML = svg; return t; };
  function ago(when) {
    const m = Math.max(1, Math.round((Date.now() - new Date(when)) / 60000));
    const say = (n, unit) => n + ' ' + unit + (n === 1 ? '' : 's') + ' ago';
    return m < 60 ? say(m, 'minute') : m < 60 * 24 ? say(Math.round(m / 60), 'hour') : m < 60 * 24 * 45 ? say(Math.round(m / 1440), 'day') : 'over a month ago';
  }
  const fast = () => document.documentElement.classList.contains('fast');
  const halved = () => { let flip = false; return () => !fast() || (flip = !flip); };   // in fast mode, true every other call
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const read = (key, fallback) => { try { const v = JSON.parse(localStorage.getItem(key) || 'null'); return v === null ? fallback : v; } catch (e) { return fallback; } };
  const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} };
  const byPath = (p) => LIST.lessons.find((x) => x.path === p);
  // names are drawn as pictures, like everywhere else on the page
  const nameOf = (item, size) => {
    const name = coded(item) ? namePicture(shown(item), size) : document.createTextNode(item.name);
    if (!item.ours) return name;
    const both = document.createDocumentFragment();
    both.append(ourMark(), name);   // the C logo goes in front of the name
    return both;
  };
  const words = (text, size) => (text ? namePicture(text, size) : document.createTextNode(''));
  const artOf = (item) => (item.img ? { src: item.img } : ART[item.path]);
  function cover(item, cls) {
    const box = el('span', cls);
    const art = artOf(item);
    if (!art) { box.append(el('span', 'hn-initials', initials(shown(item)))); return box; }
    const img = new Image();
    img.alt = '';
    img.decoding = 'async';
    img.loading = 'lazy';
    img.src = art.src;
    if (art.pos) img.style.objectPosition = art.pos;
    if (art.bg) box.style.background = art.bg;
    img.addEventListener('error', () => { img.remove(); box.append(el('span', 'hn-initials', initials(shown(item)))); });
    box.append(img);
    return box;
  }

  // ---- settings: new people get the new Home; anyone can switch in Settings or setup ----
  const SECTIONS = { featured: 'Recently added', recent: 'Activity list', music: 'Chalk Music', vote: 'Vote', announce: 'Announcement', friends: 'Friends', notes: 'Notes and to do' };
  if (settings.homeLook !== 'new' && settings.homeLook !== 'classic') settings.homeLook = 'new';
  if (!Array.isArray(settings.homeOrder)) settings.homeOrder = ['featured', 'recent', 'vote', 'announce', 'friends', 'music'];
  // people who set up Home before these existed get them once (they can remove them)
  if (!settings.homeFriendsBack) { settings.homeFriendsBack = true; if (!settings.homeOrder.includes('friends')) settings.homeOrder.splice(Math.max(0, settings.homeOrder.indexOf('announce')), 0, 'friends'); }
  if (!settings.homeAnnounceAdded) { settings.homeAnnounceAdded = true; if (!settings.homeOrder.includes('announce')) settings.homeOrder.push('announce'); }
  settings.homeOrder = settings.homeOrder.filter((k, i, a) => SECTIONS[k] && a.indexOf(k) === i);
  // 1.6: Chalk Music moves to the end of the old default order (a changed order stays as it is)
  if (!settings.homeMusicLast) {
    settings.homeMusicLast = true;
    if (settings.homeOrder.join() === 'featured,recent,music,vote,friends,announce') settings.homeOrder = ['featured', 'recent', 'vote', 'announce', 'friends', 'music'];
  }
  saveSettings();

  const css = document.createElement('style');
  css.textContent = `
  body.home-new.on-home .brand { opacity: 0; transform: translateY(-6px); pointer-events: none; }
  .brand { transition: opacity .6s ease, transform .6s cubic-bezier(.22,1,.36,1); }
  .rail-top, .rail-search { transition: padding .6s cubic-bezier(.22,1,.36,1); }
  body.home-new.on-home .rail-top { padding-bottom: .25rem; }
  body.home-new.on-home .rail-search { padding-bottom: 0; }
  .hn, .hn-edit-bar, .hn-tray { display: none; }
  body.home-new #panel-home.active { display: flex; flex-direction: column; justify-content: center; width: 100%; max-width: 1120px; min-height: calc(100vh - 6.4rem); margin: 0 auto; }
  body.home-new .hn { display: grid; }
  body.home-new .hn-edit-bar:not([hidden]), body.home-new .hn-tray:not([hidden]) { display: flex; }
  body.home-new .home-hero { flex-direction: row; flex-wrap: wrap; align-items: center; justify-content: flex-start; gap: .5rem 1.3rem; padding: 0 0 1rem; text-align: left; }
  body.home-new .home-title { font-size: clamp(2.2rem, 4vw, 2.9rem); }
  body.home-new #hero-search-slot { flex: 1 1 340px; max-width: 460px; margin-left: auto; order: 3; }
  body.home-new .hello-meta { order: 2; justify-content: flex-start; font-size: .95rem; }
  body.home-new .home-hero .search-wrap { width: 100%; }
  body.home-new .home-hero .search, body.home-new .home-hero .search:focus { padding: 1rem 1.1rem 1rem 2.8rem; font-size: 1.08rem; }
  /* name | what's happening (wraps in its own column) | search, all on one row */
  @media (min-width: 901px) {
    body.home-new .home-hero { display: grid; grid-template-columns: auto minmax(0, 1fr) minmax(250px, 400px); }
    body.home-new #hero-search-slot { max-width: none; margin-left: 0; }
  }
  .hn { grid-template-columns: repeat(6, minmax(0, 1fr)); grid-auto-flow: dense; gap: .9rem; font-size: 1.04rem; }
  .hn-sec { display: flex; flex-direction: column; min-width: 0; }
  .hn-sec > .hn-panel { flex: 1; }
  .hn-sec[data-key="featured"] { grid-column: span 4; }
  .hn-sec[data-key="recent"] { grid-column: span 2; }
  .hn-sec[data-key="music"], .hn-sec[data-key="vote"], .hn-sec[data-key="announce"], .hn-sec[data-key="friends"] { grid-column: span 3; }
  .hn-sec.hn-wide[data-key] { grid-column: 1 / -1; }   /* a half-width widget left alone on its row takes the whole row */
  .hn-sec[data-key="music"] { align-self: start; }
  .hn-sec[data-key="notes"] { grid-column: 1 / -1; }
  .hn-panel { min-width: 0; padding: 1.05rem 1.15rem; background: var(--card); border: 1px solid var(--edge); border-radius: var(--r); }
  .hn-label { display: flex; align-items: center; justify-content: space-between; gap: .6rem; margin: 0 0 .7rem; font-size: .86rem; font-weight: 700; color: var(--pencil); }
  .hn-muted { color: var(--pencil); font-size: .92rem; }
  .hn-btn { padding: .55rem 1.05rem; background: transparent; border: 1px solid var(--edge); border-radius: var(--r); color: var(--ink); font: inherit; cursor: pointer; white-space: nowrap; }
  .hn-btn:hover { border-color: var(--ink); }
  .hn-btn.primary { background: var(--ink); border-color: var(--ink); color: var(--paper); font-weight: 700; }
  .hn-initials { display: grid; place-items: center; width: 100%; height: 100%; font-weight: 700; color: var(--pencil); }
  .hn-feature { display: grid; grid-template-columns: minmax(0, 1.45fr) minmax(0, 1fr); padding: 0; overflow: hidden; }
  .hn-feature-art { display: block; aspect-ratio: 16 / 10; background: var(--paper-2); border-right: 1px solid var(--edge); overflow: hidden; }
  .hn-cover { display: block; width: 100%; height: 100%; }
  .hn-feature-art img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .hn-feature-text { display: flex; flex-direction: column; gap: .5rem; min-width: 0; padding: 1.1rem; }
  .hn-feature-name { min-height: 1.6em; font-size: 1.45rem; font-weight: 700; line-height: 1.2; overflow-wrap: anywhere; }
  .hn-feature-actions { display: flex; align-items: center; gap: .45rem; margin-top: auto; }
  .hn-pager { display: flex; align-items: center; gap: .3rem; margin-left: auto; }
  .hn-pager button { width: 32px; height: 30px; padding: 0; background: var(--paper-2); border: 1px solid var(--edge); border-radius: var(--r); color: var(--ink); cursor: pointer; }
  .hn-pager button:hover { border-color: var(--ink); }
  .hn-rows { display: flex; flex-direction: column; gap: .15rem; }
  .hn-row { display: grid; grid-template-columns: 50px minmax(0, 1fr) auto; align-items: center; gap: .65rem; width: 100%; padding: .25rem; background: none; border: 1px solid transparent; border-radius: var(--r); color: var(--ink); font: inherit; text-align: left; cursor: pointer; }
  .hn-row:hover { background: var(--paper-2); border-color: var(--edge); }
  .hn-row-art { display: block; width: 50px; height: 31px; background: var(--paper-2); overflow: hidden; }
  .hn-row-art img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .hn-row-name { min-width: 0; font-weight: 700; overflow: hidden; white-space: nowrap; }
  .hn-row-n { color: var(--pencil); font-size: .8rem; }
  .hn-track { display: flex; align-items: center; gap: .8rem; min-width: 0; }
  .hn-disc { flex: none; display: grid; place-items: center; width: 58px; height: 58px; background: var(--paper-2) center / cover no-repeat; border: 1px solid var(--edge); border-radius: var(--r); color: var(--pencil); }
  .hn-disc svg { width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  .hn-disc.has-art svg { display: none; }
  .hn-song { min-width: 0; overflow: hidden; }
  .hn-song-title { font-weight: 700; white-space: nowrap; }
  .hn-song-sub { color: var(--pencil); font-size: .9rem; white-space: nowrap; }
  .hn-controls { display: flex; align-items: center; gap: .45rem; margin-top: .7rem; }
  .hn-btn.hn-icon { display: grid; place-items: center; width: 38px; height: 34px; padding: 0; }
  .hn-btn.hn-icon svg { width: 15px; height: 15px; fill: currentColor; }
  .hn-music .hn-queue { display: none; }
  .hn-ann { display: flex; flex-direction: column; gap: .7rem; margin: 0; padding: 0; list-style: none; }
  .hn-ann li { padding-bottom: .7rem; border-bottom: 1px solid var(--edge); }
  .hn-ann li:last-child { padding-bottom: 0; border-bottom: 0; }
  .hn-ann p { margin: 0; color: var(--ink); white-space: pre-wrap; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
  .hn-ann small { display: block; margin-top: .25rem; color: var(--pencil); font-size: .8rem; }
  .hn-bar { flex: 1; height: 4px; margin-left: .4rem; background: var(--paper-2); overflow: hidden; }
  .hn-bar i { display: block; height: 100%; width: 0; background: var(--ink); transition: width .4s linear; }
  .hn-vote { position: relative; display: flex; align-items: center; justify-content: space-between; gap: .6rem; width: 100%; margin-bottom: .4rem; padding: .55rem .7rem; background: var(--paper-2); border: 1px solid transparent; border-radius: var(--r); color: var(--ink); font: inherit; text-align: left; cursor: pointer; overflow: hidden; }
  .hn-vote:hover { border-color: var(--pencil); }
  .hn-av { position: relative; width: 32px; height: 32px; flex: none; display: grid; place-items: center; border-radius: 50%; color: #fff; }
  .hn-av svg { width: 55%; height: 55%; }
  .hn-av i { position: absolute; right: -2px; bottom: -2px; width: 11px; height: 11px; border-radius: 50%; background: #6b6b6b; border: 2px solid #0b0b0b; }
  .hn-friend.on .hn-av i { background: #4cc57e; }
  .hn-friend-main { display: flex; align-items: center; gap: .6rem; flex: 1; min-width: 0; margin: -.2rem; padding: .2rem; background: none; border: 0; border-radius: var(--r); color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .hn-friend-main:hover, .hn-friend-main:focus-visible { background: var(--paper-2); outline: none; }
  .hn-veil { position: fixed; inset: 0; z-index: 9500; display: grid; place-items: center; padding: 24px; background: rgba(0, 0, 0, .55); }
  .hn-prof { position: relative; width: min(640px, 100%); max-height: calc(100vh - 48px); overflow-y: auto; background: var(--solid, var(--card)); color: var(--ink); border: 1px solid var(--edge); border-radius: var(--r); box-shadow: var(--shadow); -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px); }
  .hn-prof.editing { width: min(820px, 100%); }
  html.lowend .hn-prof, html.fast .hn-prof { -webkit-backdrop-filter: none; backdrop-filter: none; }
  html.fast [class^="hn-"], html.fast [class*=" hn-"], html.fast [class^="hn-"] * { animation: none !important; transition: none !important; }
  @media (prefers-reduced-motion: no-preference) {
    @keyframes hn-in { from { opacity: 0; transform: translateY(4px); } }
    @keyframes hn-fade { from { opacity: 0; } }
    .hn-in { animation: hn-in .2s ease-out; }
    .hn-veil { animation: hn-fade .15s ease-out; }
    .hn-prof { animation: hn-in .2s ease-out; }
    .hn-queue button { animation: hn-fade .2s ease-out; }
    .hn-row, .hn-friend-main, .hn-prof-act { transition: background-color .12s ease, border-color .12s ease; }
  }
  .hn-prof-banner { height: 110px; }
  .hn-prof-x { position: absolute; top: 10px; right: 10px; width: 32px; height: 32px; background: rgba(0, 0, 0, .45); border: 0; border-radius: var(--r); color: #fff; font: inherit; font-size: 1.2rem; line-height: 1; cursor: pointer; }
  .hn-prof-x:hover, .hn-prof-x:focus-visible { background: rgba(0, 0, 0, .7); outline: none; }
  .hn-prof.editing .hn-prof-x { background: none; color: var(--pencil); }
  .hn-prof.editing .hn-prof-x:hover, .hn-prof.editing .hn-prof-x:focus-visible { background: var(--paper-2); color: var(--ink); }
  .hn-prof-wait { padding: 24px; }
  .hn-prof-head { display: flex; align-items: flex-end; gap: 1rem; padding: 0 24px; }
  .hn-prof .hn-av.big { width: 88px; height: 88px; margin-top: -44px; border: 4px solid #0b0b0b; box-sizing: content-box; flex: none; }
  .hn-prof .hn-av.big i { width: 16px; height: 16px; right: 2px; bottom: 2px; }
  .hn-prof.on .hn-av i { background: #4cc57e; }
  .hn-prof-who { flex: 1; min-width: 0; padding-top: .7rem; }
  .hn-roles { display: flex; flex-wrap: wrap; gap: .3rem; margin-top: .45rem; }
  .hn-role { display: inline-flex; align-items: center; gap: .35rem; padding: .12rem .5rem; border: 1px solid var(--edge); border-radius: var(--r); font-size: .75rem; color: var(--ink); }
  .hn-role i { width: 8px; height: 8px; border-radius: 50%; flex: none; }
  .hn-prof-name { margin: 0 0 .2rem; font-size: 1.35rem; overflow-wrap: anywhere; }
  .hn-prof-line { display: flex; flex-wrap: wrap; align-items: center; gap: .35rem; margin: 0; font-size: .9rem; color: var(--pencil); }
  .hn-prof-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .6rem; }
  .hn-prof-main { display: grid; grid-template-columns: minmax(0, 1fr) 220px; gap: 1.5rem; padding: 1.25rem 24px 24px; margin-top: 1.25rem; border-top: 1px solid var(--edge); }
  .hn-prof-sec { margin: 0 0 .35rem; font-size: .78rem; font-weight: 700; color: var(--pencil); }
  .hn-prof-about .hn-prof-sec:not(:first-child) { margin-top: 1.1rem; }
  .hn-prof-about .hn-muted, .hn-prof-side .hn-muted { margin: 0; font-size: .9rem; }
  .hn-prof-status { margin: 0; font-size: 1rem; }
  .hn-prof-bio { margin: 0; font-size: .95rem; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
  .hn-prof-act { display: grid; gap: .5rem; width: 100%; padding: .5rem; background: none; border: 1px solid var(--edge); border-radius: var(--r); color: var(--ink); font: inherit; text-align: left; cursor: pointer; }
  .hn-prof-act:hover, .hn-prof-act:focus-visible { background: var(--paper-2); border-color: var(--pencil); outline: none; }
  .hn-prof-act-art { display: block; width: 100%; aspect-ratio: 16 / 10; background: var(--paper-2); overflow: hidden; }
  .hn-prof-act-art img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .hn-prof-edit { padding: 24px; }
  .hn-prof-edit .hn-prof-name { margin-bottom: 1rem; }
  .hn-prof-cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 2rem; }
  .hn-prof-col > :first-child { margin-top: 0; }
  .hn-prof .hn-field { position: relative; display: grid; gap: .4rem; margin-top: 1.1rem; font-size: .85rem; font-weight: 700; color: var(--pencil); }
  .hn-prof input[type="text"], .hn-prof input[type="search"], .hn-prof textarea { width: 100%; padding: .5rem .6rem; background: var(--paper-2); border: 1px solid var(--edge); border-radius: var(--r); color: var(--ink); font: inherit; font-size: .95rem; font-weight: 400; box-sizing: border-box; }
  .hn-prof textarea { resize: vertical; min-height: 4.5rem; line-height: 1.45; }
  .hn-prof input:focus-visible, .hn-prof textarea:focus-visible { outline: 1px solid var(--accent); outline-offset: 0; }
  .hn-count { justify-self: end; font-size: .75rem; font-weight: 400; }
  .hn-pick-now { display: flex; align-items: center; gap: .6rem; min-height: 36px; font-weight: 400; color: var(--ink); }
  .hn-pick-now .hn-tiny { margin-left: auto; }
  .hn-acts { display: grid; gap: .1rem; max-height: 320px; overflow-y: auto; padding: .25rem; border: 1px solid var(--edge); border-radius: var(--r); font-weight: 400; }
  .hn-prof fieldset { margin: 1.1rem 0 0; padding: 0; border: 0; }
  .hn-prof legend { padding: 0; font-size: .85rem; font-weight: 700; color: var(--pencil); }
  .hn-sws { display: flex; flex-wrap: wrap; gap: .45rem; }
  .hn-sws legend { width: 100%; margin-bottom: .45rem; }
  .hn-sw { position: relative; }
  .hn-sw input { position: absolute; inset: 0; margin: 0; opacity: 0; cursor: pointer; }
  .hn-sw span { display: block; width: 26px; height: 26px; border: 2px solid transparent; border-radius: var(--r); }
  .hn-sw span.none { border: 2px dashed var(--edge); }
  .hn-sw input:checked + span { border-color: var(--ink); }
  .hn-sw input:focus-visible + span { outline: 2px solid var(--accent); outline-offset: 2px; }
  .hn-check { display: flex; align-items: center; gap: .55rem; margin-top: .5rem; font-size: .95rem; cursor: pointer; }
  .hn-prof-note { margin: 1.1rem 0 0; font-size: .82rem; }
  .hn-prof-edit .hn-prof-actions { justify-content: flex-end; margin-top: 1.25rem; padding-top: 1rem; border-top: 1px solid var(--edge); }
  .hn-prof-err { flex: 1; margin: 0; font-size: .9rem; }
  .hn-prof .hn-btn.ghost { background: transparent; color: var(--ink); border-color: var(--edge); }
  .hn-prof .hn-btn.ghost:hover, .hn-prof .hn-btn.ghost:focus-visible { border-color: var(--pencil); }
  .hn-prof-go { margin: 0 24px 24px; }
  .hn-prof-people { padding: 0 24px 24px; }
  .hn-prof.with-people { width: min(900px, 100%); }
  .hn-prof-body { display: grid; grid-template-columns: minmax(0, 1fr) 250px; }
  .hn-prof-body .hn-prof-people { padding: 1rem 18px 24px; border-left: 1px solid var(--edge); }
  .hn-prof-body .hn-prof-plist { grid-template-columns: 1fr; max-height: 420px; }
  @media (max-width: 760px) { .hn-prof-body { grid-template-columns: 1fr; } .hn-prof-body .hn-prof-people { border-left: 0; border-top: 1px solid var(--edge); } }
  .hn-pick-open { justify-self: start; }
  .hn-pics { display: grid; gap: .45rem; }
  /* Edit profile: sections on the left, a live preview on the right */
  .hn-prof.editing { width: min(1040px, 100%); overflow: hidden; }
  .hn-ed { display: grid; grid-template-rows: auto minmax(0, 1fr); max-height: calc(100vh - 48px); }
  .hn-ed-bar { display: flex; align-items: center; gap: .6rem; padding: 14px 20px; border-bottom: 1px solid var(--edge); }
  .hn-ed-bar h2 { margin: 0; margin-right: auto; font-size: 1.15rem; }
  .hn-ed-bar .hn-prof-err { margin: 0; }
  .hn-ed-body { display: grid; grid-template-columns: minmax(0, 1fr) 340px; min-height: 0; }
  .hn-ed-form { min-height: 0; overflow-y: auto; padding: 4px 20px 24px; }
  .hn-ed-side { min-height: 0; overflow-y: auto; padding: 16px 20px 24px; border-left: 1px solid var(--edge); }
  .hn-ed-sec { padding: 16px 0; border-bottom: 1px solid var(--edge); }
  .hn-ed-sec:last-child { border-bottom: 0; }
  .hn-ed-sec > h3 { margin: 0 0 .7rem; font-size: .95rem; }
  .hn-ed-sec .hn-field:first-of-type { margin-top: 0; }
  .hn-ed-sub { margin: .8rem 0 .4rem; font-size: .8rem; font-weight: 700; color: var(--pencil); }
  .hn-ed .hn-pic { border-radius: 50%; }
  .hn-ed .hn-pic.on { border-color: var(--ink); box-shadow: 0 0 0 1px var(--card); }
  .hn-banner-tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: .4rem; }
  .hn-banner-tiles button { display: grid; gap: .3rem; padding: .3rem; background: var(--paper-2); border: 1px solid var(--edge); border-radius: var(--r); color: var(--ink); font: inherit; font-size: .8rem; text-align: left; cursor: pointer; }
  .hn-banner-tiles button.on { border-color: var(--ink); }
  .hn-banner-tiles .hn-tile-art { position: relative; display: block; height: 34px; overflow: hidden; border-radius: 2px; }
  .hn-prev-label { margin: 0 0 .5rem; font-size: .78rem; font-weight: 700; color: var(--pencil); }
  .hn-prev { overflow: hidden; border: 1px solid var(--edge); border-radius: var(--r); background: var(--solid, var(--card)); }
  .hn-prev .hn-prof-banner { height: 72px; }
  .hn-prev .hn-prof-head { padding: 0 14px; gap: .7rem; }
  .hn-prev .hn-av.big { width: 64px; height: 64px; margin-top: -32px; border-width: 3px; }
  .hn-prev .hn-prof-name { font-size: 1.1rem; }
  .hn-prev-body { display: grid; gap: .25rem; padding: 12px 14px 14px; margin-top: .8rem; border-top: 1px solid var(--edge); }
  .hn-prev-body .hn-prof-sec:not(:first-child) { margin-top: .6rem; }
  .hn-prev-body p { margin: 0; }
  .hn-ed .hn-cp-grid { grid-template-columns: repeat(8, 18px); }
  .hn-ed .hn-cp-grid button, .hn-ed .hn-cp-ready button { width: 18px; height: 18px; }
  .hn-as-others .hn-prof-x { position: static; flex: none; }
  .hn-prev-hint { margin: .6rem 0 0; font-size: .8rem; color: var(--pencil); }
  .hn-as-others { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 10px 24px; background: var(--paper-2); border-bottom: 1px solid var(--edge); font-size: .88rem; color: var(--pencil); }
  @media (max-width: 760px) { .hn-ed-body { grid-template-columns: 1fr; } .hn-ed-side { border-left: 0; border-top: 1px solid var(--edge); } .hn-ed { max-height: none; } }
  .hn-pic-row { display: flex; flex-wrap: wrap; gap: .3rem; }
  .hn-pic { display: grid; place-items: center; width: 34px; height: 34px; padding: 0; border: 2px solid transparent; border-radius: var(--r); color: #fff; cursor: pointer; }
  .hn-pic svg { width: 20px; height: 20px; }
  .hn-pic-color { width: 24px; height: 24px; padding: 0; border: 2px solid transparent; border-radius: var(--r); cursor: pointer; }
  .hn-pic.on, .hn-pic-color.on { border-color: var(--ink); }
  /* colour picker: hue, a grid of shades for that hue, and ready colours */
  .hn-cp { display: grid; gap: .4rem; }
  .hn-cp-hue { width: 100%; max-width: 260px; height: 14px; margin: 0; -webkit-appearance: none; appearance: none; border-radius: var(--r); background: linear-gradient(90deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00); cursor: pointer; }
  .hn-cp-hue::-webkit-slider-thumb { -webkit-appearance: none; width: 8px; height: 18px; border: 2px solid #fff; border-radius: 2px; background: transparent; box-shadow: 0 0 0 1px #000; }
  .hn-cp-hue::-moz-range-thumb { width: 6px; height: 16px; border: 2px solid #fff; border-radius: 2px; background: transparent; }
  .hn-cp-grid { display: grid; grid-template-columns: repeat(8, 22px); gap: 2px; }
  .hn-cp-grid button, .hn-cp-ready button { width: 22px; height: 22px; padding: 0; border: 2px solid transparent; border-radius: 2px; cursor: pointer; }
  .hn-cp-ready { display: flex; flex-wrap: wrap; gap: 2px; }
  .hn-cp button.on { border-color: var(--ink); box-shadow: inset 0 0 0 1px #000; }
  .hn-cp-now { display: flex; align-items: center; gap: .45rem; color: var(--pencil); font-size: .8rem; font-family: ui-monospace, Consolas, monospace; }
  .hn-cp-now i { width: 16px; height: 16px; border: 1px solid var(--edge); border-radius: 2px; }
  .hn-choice { display: flex; flex-wrap: wrap; gap: .3rem; }
  .hn-choice button { padding: .3rem .6rem; background: var(--paper-2); border: 1px solid var(--edge); border-radius: var(--r); color: var(--ink); font: inherit; font-size: .82rem; cursor: pointer; }
  .hn-choice button.on { background: var(--highlight); border-color: var(--highlight); color: var(--highlight-ink); font-weight: 700; }
  .hn-choice-art { display: block; width: 56px; height: 22px; margin: 0 auto .2rem; overflow: hidden; }
  /* animated banners: light, and still in Fast mode (Fast mode stops every animation) */
  .hn-banner-a { position: relative; overflow: hidden; background: #0b0b0b; }
  .hn-banner-a canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
  .hn-banner-a > svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  .hn-prof-plist { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .25rem .75rem; max-height: 260px; overflow-y: auto; }
  .hn-prof-person { display: flex; align-items: center; gap: .6rem; min-width: 0; padding: .35rem; background: none; border: 0; border-radius: var(--r); color: var(--ink); font: inherit; font-size: .88rem; text-align: left; cursor: pointer; }
  .hn-prof-person:hover, .hn-prof-person:focus-visible { background: var(--paper-2); outline: none; }
  .hn-prof-person .hn-av i { background: #6b6b6b; }
  .hn-prof-person.on .hn-av i { background: #4cc57e; }
  .hn-prof-person .hn-prof-line { font-size: .8rem; }
  .hn-row-icon { display: grid; place-items: center; color: var(--pencil); }
  .hn-row-icon svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  .hn-tv-row .hn-row-name { display: grid; gap: .15rem; }
  .hn-tv-item { display: flex; align-items: center; gap: .25rem; }
  .hn-tv-item .hn-row { flex: 1; min-width: 0; grid-template-columns: 40px minmax(0, 1fr) auto; }
  .hn-tv-poster { display: grid; place-items: center; width: 40px; height: 60px; background: var(--paper-2); border: 1px solid var(--edge); border-radius: var(--r); color: var(--pencil); overflow: hidden; }
  .hn-tv-poster svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  .hn-tv-poster img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .hn-tv-x { flex: none; width: 28px; height: 28px; padding: 0; background: none; border: 1px solid transparent; border-radius: var(--r); color: var(--pencil); font: inherit; font-size: 1.05rem; line-height: 1; cursor: pointer; }
  .hn-tv-x:hover, .hn-tv-x:focus-visible { border-color: var(--edge); color: var(--ink); outline: none; }
  .hn-sec[data-key="tv"] .hn-tiny { align-self: flex-start; margin-top: .7rem; }
  .hn-tv-row small { color: var(--pencil); font-size: .78rem; font-weight: 400; }
  .hn-tv-bar { width: 64px; height: 4px; background: var(--paper-2); border-radius: 2px; overflow: hidden; }
  .hn-tv-bar i { display: block; height: 100%; background: var(--pencil); }
  @media (max-width: 700px) { .hn-prof-plist { grid-template-columns: 1fr; } }
  @media (max-width: 700px) { .hn-prof-main, .hn-prof-cols { grid-template-columns: 1fr; } }
  .me-btn .hn-av.me-pic { width: 24px; height: 24px; }
  .me-btn .hn-av.me-pic svg { width: 60%; height: 60%; }
  .hn-pick { position: relative; display: inline-flex; align-items: center; }
  .hn-pick select { appearance: none; -webkit-appearance: none; padding: 0 1.2rem 0 0; background: none; border: 0; color: var(--pencil); font: inherit; font-size: .86rem; font-weight: 700; cursor: pointer; }
  .hn-pick select:focus-visible { outline: 1px solid var(--accent); outline-offset: 2px; }
  .hn-pick::after { content: ''; position: absolute; right: .2rem; top: 50%; width: 6px; height: 6px; border-right: 2px solid var(--pencil); border-bottom: 2px solid var(--pencil); transform: translateY(-70%) rotate(45deg); pointer-events: none; }
  .hn-pick select option { background: var(--solid, var(--card)); color: var(--ink); }
  .hn-sec[data-key="music"] > .hn-panel { display: flex; flex-direction: column; min-height: 0; }
  .hn-queue { flex: 1 1 0; min-height: 0; overflow: hidden; display: flex; flex-direction: column; gap: .1rem; margin-top: .8rem; }
  .hn-queue:empty { display: none; }
  .hn-queue p { margin: 0 0 .25rem; font-size: .8rem; font-weight: 700; color: var(--pencil); }
  .hn-queue button { display: flex; align-items: baseline; gap: .5rem; width: 100%; padding: .3rem .25rem; background: none; border: 0; border-radius: var(--r); color: var(--ink); font: inherit; font-size: .86rem; text-align: left; cursor: pointer; }
  .hn-queue button:hover, .hn-queue button:focus-visible { background: var(--paper-2); outline: none; }
  .hn-queue small { color: var(--pencil); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .hn-friends { display: flex; flex-direction: column; gap: .15rem; margin-bottom: .6rem; }
  .hn-friend { display: flex; align-items: center; gap: .6rem; padding: .3rem 0; font-size: .88rem; }
  .hn-friend .hn-friend-txt { flex: 1; }
  .hn-friend-txt { display: flex; flex-direction: column; min-width: 0; }
  .hn-friend-name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hn-friend-what { display: flex; align-items: center; gap: .35rem; min-width: 0; font-size: .8rem; color: var(--pencil); overflow: hidden; white-space: nowrap; }
  .hn-friend:not(.on) .hn-friend-name { color: var(--pencil); font-weight: 400; }
  .hn-online { display: none; }
  body.home-new .hn-online { display: inline-flex; flex-wrap: wrap; align-items: center; gap: .3rem 1rem; }
  .hn-online-nums:empty { display: none; }
  .hn-ask { display: inline-flex; flex-wrap: wrap; align-items: center; gap: .35rem; }
  .hn-online > *, .hn-ask > * { white-space: nowrap; }
  .hn-tiny { padding: .12rem .5rem; background: var(--ink); border: 1px solid var(--ink); border-radius: var(--r); color: var(--paper); font: inherit; font-size: .8rem; cursor: pointer; }
  .hn-tiny.ghost { background: none; color: var(--ink); border-color: var(--edge); }
  .hn-btn { padding: .4rem .8rem; background: var(--ink); border: 1px solid var(--ink); border-radius: var(--r); color: var(--paper); font: inherit; cursor: pointer; }
  .hn-btn.ghost { background: none; color: var(--ink); border-color: var(--edge); }
  .hn-btn:hover, .hn-btn:focus-visible { border-color: var(--pencil); outline: none; }
  .hn-link { padding: 0; background: none; border: 0; color: var(--pencil); font: inherit; font-size: .8rem; text-decoration: underline; cursor: pointer; }
  .hn-chat-pick { position: relative; min-width: 0; font-size: .78rem; font-weight: 400; }
  .hn-chat-pick summary { max-width: 22ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
  .hn-chat-pick summary:hover { color: var(--ink); }
  .hn-chat-pick-row { position: absolute; right: 0; top: calc(100% + .3rem); z-index: 5; display: flex; gap: .3rem; padding: .35rem; background: var(--solid, var(--card)); border: 1px solid var(--edge); border-radius: var(--r); }
  .hn-chat-pick select { width: 9.5rem; min-width: 0; padding: .2rem .35rem; font-size: .8rem; background: var(--paper-2); border: 1px solid var(--edge); border-radius: var(--r); color: var(--ink); font: inherit; }
  .hn-chat { display: flex; flex-direction: column; gap: .3rem; margin-bottom: .6rem; }
  .hn-chat-row { margin: 0; font-size: .85rem; line-height: 1.4; overflow-wrap: anywhere; }
  .hn-chat-row b { font-weight: 600; }
  .hn-vote.mine { border-color: var(--ink); }
  .hn-vote i { position: absolute; inset: 0 auto 0 0; background: var(--highlight); opacity: .6; transition: width .35s ease; }
  .hn-vote span { position: relative; min-width: 0; overflow: hidden; white-space: nowrap; }
  .hn-vote b { position: relative; flex: none; font-variant-numeric: tabular-nums; }
  .hn-pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .9rem; }
  .hn-pair textarea { display: block; width: 100%; min-height: 130px; padding: .6rem .7rem; background: var(--paper-2); border: 1px solid var(--edge); border-radius: var(--r); color: var(--ink); font: inherit; resize: vertical; }
  .hn-todo li { display: flex; align-items: center; gap: .55rem; padding: .2rem 0; }
  .hn-todo input { width: 16px; height: 16px; margin: 0; }
  .hn-todo .done { color: var(--pencil); text-decoration: line-through; }
  .hn-todo { margin: 0; padding: 0; list-style: none; }
  .hn-todo-add { display: flex; gap: .4rem; margin-top: .6rem; }
  .hn-todo-add input { flex: 1; min-width: 0; padding: .45rem .6rem; background: var(--paper-2); border: 1px solid var(--edge); border-radius: var(--r); color: var(--ink); font: inherit; }
  .hn-sec-bar { display: none; align-items: center; justify-content: space-between; gap: .6rem; margin-bottom: .4rem; padding: .3rem .55rem; border: 1px dashed var(--pencil); border-radius: var(--r); font-size: .86rem; font-weight: 700; }
  .hn.editing .hn-sec-bar { display: flex; }
  .hn-sec-bar span:last-child { display: flex; gap: .2rem; }
  .hn-sec-bar button { width: 30px; height: 26px; padding: 0; background: var(--paper-2); border: 1px solid var(--edge); border-radius: var(--r); color: var(--ink); cursor: pointer; }
  .hn-sec-bar button:disabled { opacity: .35; cursor: default; }
  .hn-edit-bar { align-items: center; justify-content: space-between; gap: 1rem; margin-bottom: .9rem; padding: .7rem 1rem; background: var(--card); border: 1px solid var(--ink); border-radius: var(--r); }
  .hn-tray { flex-direction: column; gap: .6rem; margin-top: .9rem; padding: .9rem 1rem; background: var(--card); border: 1px dashed var(--pencil); border-radius: var(--r); }
  .hn-tray-row { display: flex; flex-wrap: wrap; gap: .5rem; }
  .home-look-pick { display: flex; flex-direction: column; gap: .5rem; }
  @media (max-width: 1100px) {
    .hn-sec[data-key] { grid-column: 1 / -1; }
  }
  @media (max-width: 760px) {
    body.home-new .ver-corner { padding: .15rem .45rem; background: var(--card); border-radius: var(--r); }
    body.home-new #panel-home.active { min-height: 0; padding-bottom: 2rem; }
    body.home-new #hero-search-slot { flex-basis: 100%; max-width: none; margin-left: 0; }
    .hn-feature { grid-template-columns: minmax(0, 1fr); }
    .hn-feature-art { border-right: 0; border-bottom: 1px solid var(--edge); }
    .hn-pair { grid-template-columns: minmax(0, 1fr); }
  }`;
  document.head.append(css);

  // ---- the page parts ----
  const homePanel = $('panel-home');
  const editBar = el('div', 'hn-edit-bar');
  editBar.hidden = true;
  const editText = el('div');
  editText.append(el('b', '', 'Editing Home'), el('p', 'hn-muted', 'Move, remove or add sections.'));
  editText.lastChild.style.margin = '0';
  const editDone = el('button', 'hn-btn primary', 'Done');
  editDone.type = 'button';
  editBar.append(editText, editDone);
  const grid = el('div', 'hn');
  const tray = el('div', 'hn-tray');
  tray.hidden = true;
  const trayRow = el('div', 'hn-tray-row');
  tray.append(el('p', 'hn-label', 'Add to Home'), trayRow);
  homePanel.prepend(editBar);
  homePanel.append(grid, tray);

  const secs = {};
  function section(key, panel) {
    const sec = el('section', 'hn-sec');
    sec.dataset.key = key;
    const bar = el('div', 'hn-sec-bar');
    const tools = el('span');
    [['↑', 'earlier', -1], ['↓', 'later', 1], ['×', '', 0]].forEach(([s, word, dir]) => {
      const b = el('button', '', s);
      b.type = 'button';
      b.dataset.dir = dir;
      b.setAttribute('aria-label', dir ? 'Move ' + SECTIONS[key] + ' ' + word : 'Remove ' + SECTIONS[key]);
      b.addEventListener('click', () => arrange(key, dir));
      tools.append(b);
    });
    bar.append(el('span', '', SECTIONS[key]), tools);
    sec.append(bar, panel);
    secs[key] = sec;
  }

  // ---- recently added: the hand-picked list in subjects.js ----
  const FEATURED = RECENTLY_ADDED.map(byPath).filter(Boolean);
  {
    const panel = el('article', 'hn-panel hn-feature');
    const art = el('span', 'hn-feature-art');
    const text = el('div', 'hn-feature-text');
    const name = el('div', 'hn-feature-name');
    const play = el('button', 'hn-btn primary', 'Open');
    play.type = 'button';
    play.id = 'hn-play';
    const pager = el('span', 'hn-pager');
    const prev = el('button', '', '←');
    const next = el('button', '', '→');
    prev.type = next.type = 'button';
    prev.setAttribute('aria-label', 'Previous new activity');
    next.setAttribute('aria-label', 'Next new activity');
    const count = el('span', 'hn-muted');
    pager.append(prev, next);
    const actions = el('div', 'hn-feature-actions');
    actions.append(play, pager);
    text.append(el('p', 'hn-label', 'Recently added'), name, count, actions);
    panel.append(art, text);
    let at = 0;
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const paint = (dir) => {
      const item = FEATURED[at];
      if (!item) return;
      art.replaceChildren(cover(item, 'hn-cover'));
      name.replaceChildren(nameOf(item, 1.25));
      count.textContent = (at + 1) + ' of ' + FEATURED.length;
      if (!dir || still.matches || !name.animate || document.documentElement.classList.contains('fast')) return;
      const fade = [{ opacity: 0 }, { opacity: 1 }];
      art.animate(fade, { duration: 140, easing: 'ease-out' });
      name.animate(fade, { duration: 140, easing: 'ease-out' });
    };
    prev.addEventListener('click', () => { at = (at + FEATURED.length - 1) % FEATURED.length; paint(-1); });
    next.addEventListener('click', () => { at = (at + 1) % FEATURED.length; paint(1); });
    play.addEventListener('click', () => { if (FEATURED[at]) launch(FEATURED[at]); });
    paint();
    section('featured', panel);
  }

  let lastLaunch = null;   // what this page last opened, for the online stats

  // ---- the opened list: what's played most right now, by friends, your favorites, or what you opened ----
  const RECENT = 'cb-recent';
  const LIST_MODE = 'cb-list-mode';   // most | friends | favs | recent
  const MODES = [['most', 'Most played'], ['watched', 'Most watched'], ['listened', 'Most listened to'], ['friends', 'Most played by friends'], ['favs', 'Favorites'], ['recent', 'Recently opened']];
  const recentPanel = el('section', 'hn-panel');
  let mostPlayed = null, friendsPlayed = null, mostWatched = null, mostListened = null;   // from the online numbers and the friends list
  function paintRecent() {
    const mode = MODES.some(([k]) => k === read(LIST_MODE, 'most')) ? read(LIST_MODE, 'most') : 'most';
    const pick = el('span', 'hn-pick');
    const sel = el('select');
    sel.setAttribute('aria-label', 'Show');
    MODES.forEach(([k, label]) => { const o = el('option', '', label); o.value = k; sel.append(o); });
    sel.value = mode;
    sel.addEventListener('change', () => { write(LIST_MODE, sel.value); paintRecent(); refreshLists(); });
    pick.append(sel);
    const head = el('p', 'hn-label');
    head.append(pick);
    // shows and songs: their title drawn as a picture, and a click opens Chalk TV or Chalk Music
    if (mode === 'watched' || mode === 'listened') {
      const tops = mode === 'watched' ? mostWatched : mostListened;
      const box = el('div', 'hn-rows');
      (tops || []).slice(0, 5).forEach((t) => {
        const b = el('button', 'hn-row');
        b.type = 'button';
        const n = el('span', 'hn-row-name');
        n.append(words(t.title, 1.1));
        b.append(icon(mode === 'watched' ? TV_ICON : NOTE_ICON, 'hn-row-art hn-row-icon'), n, el('span', 'hn-row-n', String(t.n)));
        b.title = t.n + (mode === 'watched' ? ' watching now' : ' listening now');
        b.setAttribute('aria-label', t.title + ', ' + b.title);
        b.addEventListener('click', () => showPanel(mode === 'watched' ? 'tv' : 'music'));
        box.append(b);
      });
      const none = tops === null ? 'Loading…' : mode === 'watched' ? 'Nobody is watching anything right now.' : 'Nobody is listening to anything right now.';
      recentPanel.replaceChildren(head, box.children.length ? box : el('p', 'hn-muted', none));
      fadeIf(recentPanel, mode + '|' + (tops || []).map((t) => t.item).join(','), box);
      return;
    }
    const counted = mode === 'most' ? mostPlayed : mode === 'friends' ? friendsPlayed : null;
    const list = (mode === 'recent' ? read(RECENT, []) : mode === 'favs' ? favs : (counted || []).map(([path]) => path)).map(byPath).filter(Boolean);
    const rows = el('div', 'hn-rows');
    list.slice(0, 5).forEach((item) => {
      const b = el('button', 'hn-row');
      b.type = 'button';
      const n = el('span', 'hn-row-name');
      n.append(nameOf(item, 1.1));
      b.append(cover(item, 'hn-row-art'), n);
      const c = counted && counted.find(([path]) => path === item.path);
      if (c) { b.append(el('span', 'hn-row-n', String(c[1]))); b.title = c[1] + ' playing now'; }
      b.addEventListener('click', () => launch(item));
      rows.append(b);
    });
    const empty = {
      most: mostPlayed === null ? 'Loading…' : 'Nobody is sharing what they play right now.',
      friends: friendsPlayed === null ? 'Sign in to Chalk Chat to see what friends play.' : 'None of your friends are playing anything right now.',
      favs: 'Star an activity to keep it here.',
      recent: 'What you open shows up here.',
    }[mode];
    const body = [head];
    if (list.length) body.push(rows);
    else {
      body.push(el('p', 'hn-muted', empty));
      if (mode === 'recent' || mode === 'favs') {
        const go = el('button', 'hn-btn', 'Browse activities');
        go.type = 'button';
        go.addEventListener('click', () => showPanel('acts'));
        body.push(go);
      }
    }
    recentPanel.replaceChildren(...body);
    fadeIf(recentPanel, mode + '|' + list.map((x) => x.path).join(','), rows);
  }
  async function refreshLists() {
    const mode = read(LIST_MODE, 'most');
    try {
      const db = await loadOnline();
      if (mode === 'most' || mode === 'watched' || mode === 'listened') {
        const st = await onlineStats();
        mostPlayed = ((st && st.top) || []).map((t) => [t.item, t.n]);
        mostWatched = (st && st.top_watch) || [];
        mostListened = (st && st.top_listen) || [];
      } else if (mode === 'friends') {
        const user = await signedIn(db);
        if (!user) { friendsPlayed = null; paintRecent(); return; }
        const { data } = await db.rpc('friends_now');
        const tally = new Map();
        (data || []).forEach((f) => { if (f.doing === 'play' && f.item) tally.set(f.item, (tally.get(f.item) || 0) + 1); });
        friendsPlayed = [...tally].sort((a, b) => b[1] - a[1]);
      } else return;
    } catch (e) {
      if (mode === 'most') mostPlayed = [];
      if (mode === 'watched') mostWatched = [];
      if (mode === 'listened') mostListened = [];
    }
    paintRecent();
  }
  window.addEventListener('chalk-home', (e) => { if (e.detail) refreshLists(); });
  const listsDue = halved();
  setInterval(() => { if (!document.hidden && document.body.classList.contains('on-home') && listsDue()) refreshLists(); }, 30000);
  // every way of opening an activity goes through launch()
  const openActivity = launch;
  window.launch = function (item, mode) {
    if (item && item.path) write(RECENT, [item.path, ...read(RECENT, []).filter((p) => p !== item.path)].slice(0, 12));
    if (item && item.path) lastLaunch = { path: item.path, at: Date.now() };
    paintRecent();
    return openActivity(item, mode);
  };
  paintRecent();
  refreshLists();
  section('recent', recentPanel);

  // ---- Chalk Music: works the player that lives in the Music tab ----
  {
    const panel = el('section', 'hn-panel hn-music');
    const disc = el('span', 'hn-disc');
    disc.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 17.5V6l10-2v11.5"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/></svg>';   // drawn, so it sits in the exact middle (the ♫ character didn't)
    const song = el('div', 'hn-song');
    const title = el('div', 'hn-song-title');
    const sub = el('div', 'hn-song-sub');
    song.append(title, sub);
    const track = el('div', 'hn-track');
    track.append(disc, song);
    const ICON_PLAY = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.2v9.6L12.8 8z"/></svg>';
    const ICON_PAUSE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 3h2.4v10H4.5zM9.1 3h2.4v10H9.1z"/></svg>';
    const play = el('button', 'hn-btn primary hn-icon');
    const next = el('button', 'hn-btn hn-icon');
    play.innerHTML = ICON_PLAY;
    next.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.2v9.6L10 8zM10.8 3.2h2v9.6h-2z"/></svg>';
    play.setAttribute('aria-label', 'Play');
    next.setAttribute('aria-label', 'Next song');
    play.title = 'Play';
    next.title = 'Next song';
    play.type = next.type = 'button';
    play.id = 'hn-music-play';
    next.id = 'hn-music-next';
    const bar = el('div', 'hn-bar');
    const fill = el('i');
    bar.append(fill);
    const controls = el('div', 'hn-controls');
    controls.append(play, next, bar);
    const queue = el('div', 'hn-queue');
    panel.append(el('p', 'hn-label', 'Chalk Music'), track, controls, queue);

    const playerDoc = () => { try { const d = musicFrame && musicFrame.contentDocument; return d && d.getElementById('play') ? d : null; } catch (e) { return null; } };
    function ensurePlayer() {
      if (!musicFrame) {
        musicFrame = document.createElement('iframe');
        musicFrame.className = 'frame blend';
        musicFrame.title = 'Chalk Music';
        musicFrame.src = 'listening.html';
        musicFrame.setAttribute('allow', 'autoplay; encrypted-media; display-capture; fullscreen');
        $('panel-music').appendChild(musicFrame);
      }
      return new Promise((resolve) => {
        let tries = 0;
        const wait = () => { const d = playerDoc(); if (d || ++tries > 50) resolve(d); else setTimeout(wait, 200); };
        wait();
      });
    }
    let shownTitle = null;
    function paint() {
      const d = playerDoc();
      let t = '', s = '', playing = false, pos = 0, pic = '';
      if (d) {
        t = d.getElementById('title').textContent;
        s = d.getElementById('sub').textContent;
        playing = d.body.classList.contains('playing');
        const seek = d.getElementById('seek');
        pos = seek ? Number(seek.value) / 10 : 0;
        if (t === 'Nothing playing') t = '';
        const art = d.getElementById('art');
        pic = (art && art.style.backgroundImage) || '';
      } else {
        // not loaded yet: show the last song from Chalk Music's own save
        const saved = read('listening.v1', {});
        const now = saved && saved.now && saved.songs && saved.songs[saved.now.id];
        if (now) { t = now.title || ''; s = now.author || ''; }
      }
      if (t !== shownTitle) {
        shownTitle = t;
        title.replaceChildren(t ? words(t, 1.15) : document.createTextNode('Nothing playing yet'));
        sub.replaceChildren(t ? words(s, 1) : document.createTextNode('Pick songs in Chalk Music'));
      }
      if (disc.style.backgroundImage !== pic) { disc.style.backgroundImage = pic; disc.classList.toggle('has-art', !!pic); }
      if (play.dataset.state !== String(playing)) {
        play.dataset.state = String(playing);
        play.innerHTML = playing ? ICON_PAUSE : ICON_PLAY;
        play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
        play.title = playing ? 'Pause' : 'Play';
      }
      fill.style.width = pos + '%';
      paintQueue(d);
    }
    // what's next, read from Chalk Music's own Up next list; only as many rows as the room allows show
    let shownQueue = '';
    function paintQueue(d) {
      const rows = d ? [...d.querySelectorAll('#qlist .row')] : [];
      const at = rows.findIndex((r) => r.classList.contains('on'));
      const next = rows.slice(at + 1, at + 13).map((r) => {
        const n = r.querySelector('.n');
        const small = n && n.querySelector('small');
        return { row: r, title: n ? n.firstChild && n.firstChild.textContent || '' : '', by: small ? small.textContent : '' };
      });
      const key = next.map((x) => x.title + '|' + x.by).join('/');
      if (key === shownQueue) return;
      shownQueue = key;
      if (!next.length) { queue.replaceChildren(); return; }
      queue.replaceChildren(el('p', '', 'Up next'), ...next.map((x) => {
        const b = el('button');
        b.type = 'button';
        b.append(words(x.title, 1), el('small', '', x.by));
        b.addEventListener('click', () => { const pick = x.row.querySelector('.pick'); if (pick) pick.click(); setTimeout(paint, 300); });
        return b;
      }));
    }
    play.addEventListener('click', async () => { const d = await ensurePlayer(); if (d) d.getElementById('play').click(); setTimeout(paint, 300); });
    next.addEventListener('click', async () => { const d = await ensurePlayer(); if (d) d.getElementById('next').click(); setTimeout(paint, 300); });
    let tick = 0;
    setInterval(() => { if (document.body.classList.contains('on-home') && document.body.classList.contains('home-new') && !document.hidden && (!fast() || ++tick % 3 === 0)) paint(); }, 1000);
    paint();
    section('music', panel);
  }

  // ---- the vote: the newest poll in Chalk Chat's Global polls channel ----
  {
    const panel = el('section', 'hn-panel');
    const head = el('p', 'hn-label');
    const total = el('span');
    const title = el('span', '', 'Vote');
    head.append(title, total);
    const question = el('p', 'hn-muted');
    question.style.margin = '0 0 .4rem';
    const box = el('div');
    const note = el('p', 'hn-muted');
    note.style.margin = '.2rem 0 0';
    panel.append(head, question, box, note);
    let busy = false;
    async function load() {
      try {
        const db = await loadOnline();
        const [{ data, error }, { data: who }] = await Promise.all([db.rpc('latest_poll'), db.auth.getUser()]);
        if (error) throw error;
        draw(data && data[0], !!(who && who.user));
      } catch (e) {
        box.replaceChildren();
        total.textContent = '';
        note.textContent = 'Voting isn’t available right now.';
      }
    }
    function draw(poll, signedIn) {
      question.replaceChildren();
      if (!poll) { box.replaceChildren(); total.textContent = ''; note.textContent = 'Nothing to vote on right now.'; return; }
      question.append(words(poll.question, 1.05));
      const sum = poll.counts.reduce((n, c) => n + c, 0);
      total.textContent = sum ? sum + (sum === 1 ? ' vote' : ' votes') : '';
      note.textContent = !signedIn ? 'Sign in to Chalk Chat to vote.' : poll.mine !== null ? 'Tap your pick again to take your vote back.' : 'One vote per account.';
      box.replaceChildren(...poll.options.map((option, i) => {
        const b = el('button', 'hn-vote' + (poll.mine === i ? ' mine' : ''));
        b.type = 'button';
        b.disabled = !signedIn;
        b.setAttribute('aria-pressed', String(poll.mine === i));
        const fill = el('i');
        fill.style.width = (sum ? Math.round(poll.counts[i] / sum * 100) : 0) + '%';
        const label = el('span');
        label.append(words(option, 1.05));
        b.append(fill, label, el('b', '', String(poll.counts[i])));
        b.addEventListener('click', async () => {
          if (busy) return;
          busy = true;
          try {
            const db = await loadOnline();
            const { data, error } = await db.rpc('vote_poll', { p_message: poll.message_id, p_choice: i });
            if (error || data) note.textContent = data || 'That didn’t work. Try again.';
            else await load();
          } catch (e) { note.textContent = 'That didn’t work. Try again.'; }
          busy = false;
        });
        return b;
      }));
    }
    let loaded = false;
    window.addEventListener('chalk-home', (e) => { if (e.detail && settings.homeLook === 'new' && !loaded) { loaded = true; load(); } });
    section('vote', panel);
    secs.vote.load = () => { if (!loaded) { loaded = true; load(); } };
  }

  // ---- online now: counts, the most played, and asking before sharing ----
  // Nothing about what you play or hear leaves this browser until you press Sure.
  const SHARE = 'cb-share-activity';   // 'no' turns it off; 'yes' or missing (never chose) is on
  const PROFILE_COLS = 'id, username, avatar, bio, banner, status, fav_game, accent';
  const me = { user: null, profile: null };   // profile also has the three share_ switches
  let meLoading = null;
  function loadMe(force) {
    if (meLoading && !force) return meLoading;
    meLoading = (async () => {
      try {
        const db = await loadOnline();
        const user = await signedIn(db);
        me.user = user || null;
        me.profile = null;
        if (!user) return me;
        const { data } = await db.from('profiles').select(PROFILE_COLS + ', share_online, share_play, share_listen').eq('id', user.id).maybeSingle();
        me.profile = data || null;
        // a Sure / No answered before profiles had switches carries over once
        const local = read(SHARE, '');
        if (me.profile && me.profile.share_play === null && me.profile.share_listen === null && (local === 'yes' || local === 'no')) {
          await db.rpc('save_sharing', { p_play: local === 'yes', p_listen: local === 'yes' });
          me.profile.share_play = me.profile.share_listen = local === 'yes';
        }
      } catch (e) {}
      paintMeButton();
      return me;
    })();
    return meLoading;
  }
  // the top bar's profile button: your picture when signed in, a plain person icon when not
  const PERSON_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5a7 7 0 0 1 14 0"/></svg>';
  function paintMeButton() {
    const b = document.querySelector('.me-btn');
    if (!b) return;
    if (me.profile) {
      const pic = friendPic(me.profile.id, me.profile.avatar);
      pic.classList.add('me-pic');
      pic.querySelector('i').remove();
      b.replaceChildren(pic);
      b.title = 'Your profile';
    } else {
      if (!b.querySelector(':scope > svg')) b.innerHTML = PERSON_ICON;
      b.title = me.user ? 'Your profile' : 'Make an account';
    }
    b.setAttribute('aria-label', b.title);
  }
  window.addEventListener('chalk-me-btn', paintMeButton);
  // on unless turned off. Signed in, the profile's switches decide (null = never chose = on);
  // signed out, this browser's answer
  const sharing = (kind) => (me.profile ? me.profile['share_' + kind] !== false : read(SHARE, '') !== 'no');
  const shareChoice = () => (sharing('play') || sharing('listen') ? 'yes' : 'no');
  async function setSharing(play, listen, online) {
    write(SHARE, play || listen ? 'yes' : 'no');
    if (me.profile) {
      me.profile.share_play = play;
      me.profile.share_listen = listen;
      if (online !== undefined) me.profile.share_online = online;
      try { const db = await loadOnline(); await db.rpc('save_sharing', { p_online: online === undefined ? null : online, p_play: play, p_listen: listen }); } catch (e) {}
    }
    window.dispatchEvent(new Event('chalk-share'));
  }
  let device = '';
  try { device = localStorage.getItem('chalk-device') || ''; if (!device) { device = crypto.randomUUID(); localStorage.setItem('chalk-device', device); } } catch (e) {}
  function doingNow() {
    const viewer = document.getElementById('viewer');
    // shortcut: an activity opened in its own tab counts as played for 20 minutes, since this page can't see that tab
    if (sharing('play') && lastLaunch && ((viewer && !viewer.hidden) || Date.now() - lastLaunch.at < 20 * 60 * 1000)) return ['play', lastLaunch.path];
    // watching follows the "What I'm playing" switch; the show is the newest spot Chalk TV saved
    if (sharing('play')) try {
      const tv = document.querySelector('#panel-tv iframe');
      if (tv && tv.contentDocument && tv.contentDocument.body.classList.contains('playing')) {
        const spot = read('chalk-tv.continue', [])[0];
        return ['watch', spot && spot.key ? String(spot.key) : null, spot && spot.title ? String(spot.title) : null];
      }
    } catch (e) {}
    if (sharing('listen')) try {
      const music = document.querySelector('#panel-music iframe');
      if (music && music.contentDocument && music.contentDocument.body.classList.contains('playing')) {
        const saved = read('listening.v1', {});
        const id = saved && saved.now && saved.now.id;
        const song = id && saved.songs && saved.songs[id];
        return ['listen', id ? 'song:' + id : null, song && song.title ? String(song.title) : null];
      }
    } catch (e) {}
    return [null, null, null];
  }
  let onlineDb = null;   // kept so closing the page can say goodbye without waiting
  async function checkIn() {
    if (!device) return;
    // a background tab stops checking in (and drops off the count) unless it's playing or listening
    if (document.hidden && !doingNow()[0]) return;
    try {
      const db = await loadOnline();
      onlineDb = db;
      await loadMe();
      const [doing, item, title] = doingNow();
      await db.rpc('here_now', { p_device: device, p_doing: doing, p_item: item, p_title: title });
    } catch (e) {}
  }
  checkIn();
  setInterval(checkIn, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkIn(); });
  // closing the page: stop counting this browser now instead of after 90 seconds
  // shortcut: tabs in one browser share an id, so closing one drops the rest until their next check-in (30 s)
  window.addEventListener('pagehide', (e) => {
    if (e.persisted || !device || !onlineDb) return;
    const key = onlineDb.supabaseKey;
    fetch(String(onlineDb.supabaseUrl).replace(/\/$/, '') + '/rest/v1/rpc/leave_now', {
      method: 'POST', keepalive: true,
      headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_device: device }),
    }).catch(() => {});
  });

  // the numbers sit next to the ChalkBored title, after "online now"
  let startOnline = () => {};
  {
    const strip = el('span', 'hn-online');
    const nums = el('span', 'hn-online-nums');
    strip.append(nums);   // most played has its own widget, not here; sharing is in Settings > Profile
    const meta = document.querySelector('#panel-home .hello-meta');
    if (meta) meta.append(strip);
    async function load() {
      try {
        const st = await onlineStats();
        const text = st.playing + ' playing · ' + (st.watching || 0) + ' watching · ' + st.listening + ' listening';
        if (nums.textContent !== text) { nums.textContent = text; fadeIf(nums, text); }
      } catch (e) {
        nums.textContent = '';
      }
    }
    window.addEventListener('chalk-share', () => checkIn());
    window.addEventListener('chalk-home', (e) => { if (e.detail) loadMe(true).then(paintShare); });
    let timer = null;
    startOnline = () => { if (timer) return; load(); const due = halved(); timer = setInterval(() => { if (!document.hidden && document.body.classList.contains('on-home') && due()) load(); }, 30000); };
    window.addEventListener('chalk-home', (e) => { if (e.detail && settings.homeLook === 'new') startOnline(); });
  }

  // ---- friends: who's online, and what they play or listen to if they chose to share ----
  // 14 pictures, drawn white on the picked color (Chalk Chat draws the same ones)
  const PFP = ["<g fill=\"currentColor\"><circle cx=\"12\" cy=\"12\" r=\"7\"/></g>","<g fill=\"currentColor\"><rect x=\"5.5\" y=\"5.5\" width=\"13\" height=\"13\" rx=\"2.2\"/></g>","<g fill=\"currentColor\"><path d=\"M12 4.8c.5 0 .9.25 1.15.7l6.9 12.1c.5.9-.15 1.9-1.15 1.9H5.1c-1 0-1.65-1-1.15-1.9l6.9-12.1c.25-.45.65-.7 1.15-.7z\"/></g>","<g fill=\"currentColor\"><rect x=\"6.3\" y=\"6.3\" width=\"11.4\" height=\"11.4\" rx=\"1.8\" transform=\"rotate(45 12 12)\"/></g>","<g fill=\"currentColor\"><path d=\"M12 4.2l6.8 3.9v7.8L12 19.8l-6.8-3.9V8.1z\"/></g>","<g fill=\"currentColor\"><path stroke=\"currentColor\" stroke-width=\"1.2\" stroke-linejoin=\"round\" d=\"M12.00 4.20 L14.17 9.81 L20.18 10.14 L15.52 13.94 L17.05 19.76 L12.00 16.50 L6.95 19.76 L8.48 13.94 L3.82 10.14 L9.83 9.81 Z\"/></g>","<g fill=\"currentColor\"><path d=\"M12 19.6c-.3 0-.6-.1-.8-.3C7.6 16.3 4.6 13.7 4.6 10.2A3.9 3.9 0 0 1 12 8.3a3.9 3.9 0 0 1 7.4 1.9c0 3.5-3 6.1-6.6 9.1-.2.2-.5.3-.8.3z\"/></g>","<g fill=\"currentColor\"><path d=\"M14.6 4.4a7.9 7.9 0 1 0 5 12.9A6.4 6.4 0 0 1 14.6 4.4z\"/></g>","<g fill=\"currentColor\"><circle cx=\"12\" cy=\"12\" r=\"3.8\"/><path fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\" d=\"M12 3.4v1.8M12 18.8v1.8M3.4 12h1.8M18.8 12h1.8M5.9 5.9l1.3 1.3M16.8 16.8l1.3 1.3M5.9 18.1l1.3-1.3M16.8 7.2l1.3-1.3\"/></g>","<g fill=\"currentColor\"><path d=\"M18.8 5.2C10.6 4.9 5.4 8.6 5.4 14.6c0 1.5.4 2.8 1 3.8 1.3-3.6 4-6.4 7.9-8.2-3.1 2.2-5.2 5-6.1 8.7 1 .6 2.2.9 3.5.9 5.4 0 8.4-4.6 7.1-14.6z\"/></g>","<g fill=\"currentColor\"><path d=\"M13.4 3.6 6 13.1c-.4.5 0 1.2.6 1.2h4.3l-1.3 6c-.1.6.6.9 1 .4L18 11.2c.4-.5 0-1.2-.6-1.2h-4.3l1.3-6c.1-.6-.6-.9-1-.4z\"/></g>","<g fill=\"currentColor\"><path d=\"M12 3.8c.3 0 .5.1.7.3 1.6 1.9 5.9 7.2 5.9 10.4a6.6 6.6 0 0 1-13.2 0c0-3.2 4.3-8.5 5.9-10.4.2-.2.4-.3.7-.3z\"/></g>","<g fill=\"currentColor\"><path d=\"M18.3 4.3v10.4a2.7 2.7 0 1 1-1.8-2.55V8.5l-6 1.4v7.3a2.7 2.7 0 1 1-1.8-2.55V7.1c0-.45.3-.85.75-.95l7.75-1.8c.6-.15 1.1.3 1.1.95z\"/></g>","<g fill=\"currentColor\"><path d=\"M7.6 18.6a3.9 3.9 0 0 1-.5-7.75 5.3 5.3 0 0 1 10.1-1 4.4 4.4 0 0 1 .3 8.75z\"/></g>"];
  const PFP_COLORS = ['#4a5568', '#44614f', '#6b5a3c', '#6a4644', '#57496b', '#3f5a6b', '#3f625f', '#654558', '#505a70', '#4d5f47'];
  // a saved colour: an old number from a list, or six hex digits
  const colorOf = (v, list) => (/^[0-9a-f]{6}$/i.test(String(v)) ? '#' + String(v).toLowerCase() : /^[0-9]$/.test(String(v)) ? list[Number(v)] || list[0] : null);
  function friendPic(id, spec) {
    const m = /^([0-9]|1[0-3])\.([0-9]|[0-9a-f]{6})$/i.exec(String(spec || ''));
    let h = 0;
    for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const sym = m ? Number(m[1]) : h % PFP.length;
    const box = el('span', 'hn-av');
    box.style.background = m ? colorOf(m[2], PFP_COLORS) : PFP_COLORS[(h >>> 4) % PFP_COLORS.length];
    box.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + PFP[sym] + '</svg>';
    box.append(el('i'));
    return box;
  }
  const BANNERS = ['#2f4a3c', '#2f3f58', '#583332', '#3e3558', '#57482c', '#28494d', '#4c3250', '#3a3d42'];   // same as Chalk Chat
  // animated banners: a1 ones and zeros (like the 1.6 intro), a2 stripes, a3 dots, a4 scan line
  // picture banners: a1 ones and zeros (moving), a2 hills, a3 lines, a4 night sky (still)
  const MOVING = [['a1', 'Ones and zeros'], ['a2', 'Hills'], ['a3', 'Lines'], ['a4', 'Night']];
  const BANNER_ART = {"a2":"<svg viewBox=\"0 0 600 110\" preserveAspectRatio=\"xMidYMid slice\"><rect width=\"600\" height=\"110\" fill=\"#1c2430\"/><path fill=\"#283241\" d=\"M0 62C60 40 110 44 170 58S290 30 360 44 490 60 600 40V110H0Z\"/><path fill=\"#202937\" d=\"M0 82C80 62 150 70 230 80S380 60 460 70 560 84 600 74V110H0Z\"/><path fill=\"#161d27\" d=\"M0 98C90 86 170 92 260 98S430 86 520 94 580 100 600 96V110H0Z\"/></svg>","a3":"<svg viewBox=\"0 0 600 110\" preserveAspectRatio=\"xMidYMid slice\"><rect width=\"600\" height=\"110\" fill=\"#17191d\"/><g fill=\"none\" stroke=\"#2b2f36\" stroke-width=\"1.4\"><path d=\"M-10 8C90 -4 170 22 300 8S500 -6 610 10\"/><path d=\"M-10 22C90 10 170 36 300 22S500 8 610 24\"/><path d=\"M-10 36C90 24 170 50 300 36S500 22 610 38\"/><path d=\"M-10 50C90 38 170 64 300 50S500 36 610 52\"/><path d=\"M-10 64C90 52 170 78 300 64S500 50 610 66\"/><path d=\"M-10 78C90 66 170 92 300 78S500 64 610 80\"/><path d=\"M-10 92C90 80 170 106 300 92S500 78 610 94\"/><path d=\"M-10 106C90 94 170 120 300 106S500 92 610 108\"/></g></svg>","a4":"<svg viewBox=\"0 0 600 110\" preserveAspectRatio=\"xMidYMid slice\"><rect width=\"600\" height=\"110\" fill=\"#0f141e\"/><g fill=\"#cfd6e2\"><circle cx=\"40\" cy=\"22\" r=\"1.1\" opacity=\"0.45\"/><circle cx=\"92\" cy=\"58\" r=\"0.8\" opacity=\"0.65\"/><circle cx=\"130\" cy=\"16\" r=\"0.9\" opacity=\"0.85\"/><circle cx=\"171\" cy=\"40\" r=\"1.3\" opacity=\"0.45\"/><circle cx=\"214\" cy=\"74\" r=\"0.7\" opacity=\"0.65\"/><circle cx=\"248\" cy=\"26\" r=\"1\" opacity=\"0.85\"/><circle cx=\"300\" cy=\"52\" r=\"0.8\" opacity=\"0.45\"/><circle cx=\"333\" cy=\"14\" r=\"1.2\" opacity=\"0.65\"/><circle cx=\"376\" cy=\"64\" r=\"0.9\" opacity=\"0.85\"/><circle cx=\"402\" cy=\"32\" r=\"0.7\" opacity=\"0.45\"/><circle cx=\"455\" cy=\"20\" r=\"1.1\" opacity=\"0.65\"/><circle cx=\"489\" cy=\"57\" r=\"0.8\" opacity=\"0.85\"/><circle cx=\"523\" cy=\"36\" r=\"1\" opacity=\"0.45\"/><circle cx=\"566\" cy=\"18\" r=\"0.7\" opacity=\"0.65\"/><circle cx=\"585\" cy=\"70\" r=\"1.2\" opacity=\"0.85\"/><circle cx=\"70\" cy=\"84\" r=\"0.7\" opacity=\"0.45\"/><circle cx=\"262\" cy=\"92\" r=\"0.9\" opacity=\"0.65\"/><circle cx=\"440\" cy=\"88\" r=\"0.7\" opacity=\"0.85\"/></g><path fill=\"#d9dee8\" d=\"M520 22a14 14 0 1 0 12 22 11 11 0 0 1-12-22z\"/></svg>"};
  const stillNow = () => document.documentElement.classList.contains('fast') || matchMedia('(prefers-reduced-motion: reduce)').matches;
  function paintBanner(box, v, id) {
    box.replaceChildren();
    box.className = box.className.replace(/\s*hn-banner-a\b|\s*\ba[1-4]\b/g, '');
    box.style.background = '';
    const anim = /^a[1-4]$/.test(String(v)) ? String(v) : null;
    if (!anim) { box.style.background = colorOf(v, BANNERS) || BANNERS[hashOf(id) % BANNERS.length]; return; }
    box.classList.add('hn-banner-a', anim);
    if (anim === 'a1') bitsCanvas(box);
    else box.innerHTML = BANNER_ART[anim];
  }
  // ones and zeros drifting up, about 15 frames a second; one still frame in Fast mode
  function bitsCanvas(box) {
    const c = document.createElement('canvas');
    box.append(c);
    const ctx = c.getContext('2d');
    let bits = null, last = 0;
    const size = () => {
      const r = box.getBoundingClientRect();
      c.width = Math.max(1, Math.round(r.width)); c.height = Math.max(1, Math.round(r.height));
      bits = Array.from({ length: Math.round(c.width / 9) }, () => ({ x: Math.random() * c.width, y: Math.random() * c.height, v: Math.random() < .5 ? '0' : '1', s: 4 + Math.random() * 10, a: .15 + Math.random() * .6 }));
    };
    const draw = (dt) => {
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.font = '600 11px ui-monospace, Consolas, monospace';
      for (const b of bits) {
        b.y -= b.s * dt;
        if (b.y < -10) { b.y = c.height + 10; b.x = Math.random() * c.width; }
        if (Math.random() < .02) b.v = b.v === '0' ? '1' : '0';
        ctx.fillStyle = 'rgba(255,255,255,' + b.a.toFixed(2) + ')';
        ctx.fillText(b.v, b.x, b.y);
      }
    };
    const frame = (now) => {
      if (!c.isConnected) return;
      requestAnimationFrame(frame);
      if (document.hidden || stillNow() || now - last < 66) return;
      const dt = last ? Math.min(.2, (now - last) / 1000) : 0;
      last = now;
      draw(dt);
    };
    requestAnimationFrame(() => { size(); draw(0); requestAnimationFrame(frame); });
  }
  // rings around the profile picture: '' none, or style.colour (an old accent number means a plain ring)
  const RINGS = [['1', 'Solid'], ['2', 'Double'], ['3', 'Dashed'], ['4', 'Gap']];
  function parseRing(v) {
    v = String(v || '');
    if (/^[0-9]$/.test(v)) return { style: '1', color: PFP_COLORS[Number(v)] };
    const m = /^([1-4])\.([0-9]|[0-9a-f]{6})$/i.exec(v);
    return m ? { style: m[1], color: colorOf(m[2], PFP_COLORS) } : null;
  }
  function paintRing(pic, v) {
    const r = parseRing(v);
    pic.style.outline = '';
    pic.style.outlineOffset = '';
    pic.style.boxShadow = '';
    if (!r) return;
    if (r.style === '1') pic.style.outline = '3px solid ' + r.color;
    if (r.style === '2') pic.style.outline = '6px double ' + r.color;
    if (r.style === '3') pic.style.outline = '3px dashed ' + r.color;
    if (r.style === '4') { pic.style.outline = '2px solid ' + r.color; pic.style.outlineOffset = '4px'; }
  }
  // colour picker: a hue slider, a grid of shades of that hue, and a short row of ready colours
  const READY = ['#f2f2f2', '#9a9a9a', '#3a3d42', '#111111', '#4a5568', '#44614f', '#6b5a3c', '#6a4644', '#57496b', '#3f5a6b', '#3f625f', '#654558', '#b0413e', '#c98a2c', '#3f8f5a', '#3c6fb0'];
  function hexToHsl(hex) {
    const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    if (!d) return [0, 0, l * 100];
    const sat = d / (1 - Math.abs(2 * l - 1));
    const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [Math.round((h * 60 + 360) % 360), sat * 100, l * 100];
  }
  function hslToHex(h, sat, l) {
    sat /= 100; l /= 100;
    const k = (n) => (n + h / 30) % 12, a = sat * Math.min(l, 1 - l);
    const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))).toString(16).padStart(2, '0');
    return '#' + f(0) + f(8) + f(4);
  }
  const SATS = [12, 25, 38, 50, 62, 75, 88, 100], LIGHTS = [80, 66, 52, 40, 30, 20];
  function colorPicker(label, start, onPick) {
    const box = el('div', 'hn-cp');
    let now = start || '#4a5568';
    let hue = hexToHsl(now)[0];
    const range = el('input', 'hn-cp-hue');
    range.type = 'range'; range.min = '0'; range.max = '359'; range.value = String(hue);
    range.setAttribute('aria-label', label + ': hue');
    const grid = el('div', 'hn-cp-grid');
    const ready = el('div', 'hn-cp-ready');
    const show = el('span', 'hn-cp-now');
    const dot = el('i');
    const code = el('span');
    show.append(dot, code);
    const swatch = (c, title) => {
      const b = el('button');
      b.type = 'button';
      b.style.background = c;
      b.title = title || c;
      b.setAttribute('aria-label', label + ' ' + (title || c));
      b.dataset.c = c;
      b.addEventListener('click', () => pick(c));
      return b;
    };
    function paint() {
      grid.replaceChildren(...LIGHTS.flatMap((l) => SATS.map((sat) => swatch(hslToHex(hue, sat, l)))));
      box.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.c === now));
      dot.style.background = now;
      code.textContent = now;
    }
    function pick(c) { now = c; paint(); onPick(c); }
    range.addEventListener('input', () => { hue = Number(range.value); paint(); });
    ready.append(...READY.map((c) => swatch(c)));
    box.append(range, grid, ready, show);
    paint();
    return box;
  }
  const hex6 = (c) => String(c).replace('#', '').toLowerCase();
  const hashOf = (text) => { let h = 0; for (const ch of String(text)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
  let profVeil = null, profBack = null;
  function closeProfile() {
    if (!profVeil) return;
    profVeil.remove();
    profVeil = null;
    if (profBack && profBack.isConnected) profBack.focus();
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && profVeil) closeProfile(); });
  function friendLine(f) {
    const line = el('p', 'hn-prof-line');
    const item = f.doing === 'play' && f.item ? byPath(f.item) : null;
    if (item) { line.append('Playing '); line.append(nameOf(item, 0.95)); }
    else line.textContent = f.doing === 'play' ? 'Playing an activity' : f.doing === 'watch' ? 'Watching Chalk TV' : f.doing === 'listen' ? 'Listening to Chalk Music'
      : f.online ? 'Online' : f.last_active ? 'Last active ' + ago(f.last_active) : 'Offline';
    return line;
  }
  // id: someone else's profile (live: their friends_now row); no id: yours
  async function openProfileCard(id, live) {
    const back = document.activeElement;
    closeProfile();
    profBack = back;
    const veil = el('div', 'hn-veil');
    const card = el('div', 'hn-prof');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', 'Profile');
    card.append(el('p', 'hn-muted hn-prof-wait', 'Loading…'));
    veil.append(card);
    veil.addEventListener('click', (e) => { if (e.target === veil) closeProfile(); });
    document.body.append(veil);
    profVeil = veil;
    let p = null, own = false;
    try {
      await loadMe(true);
      own = !id || (me.user && id === me.user.id);
      const db = await loadOnline();
      if (own) p = me.profile;
      else ({ data: p } = await db.from('profiles').select(PROFILE_COLS).eq('id', id).maybeSingle());
      // what they're doing is public (unless they turned it off), so it shows for anyone
      if (p) {
        const { data } = await db.rpc('person_now', { p_user: p.id });
        const now = data && data[0];
        live = live ? { ...live, last_active: now && now.last_active } : now;
      }
    } catch (e) {}
    if (veil !== profVeil) return;
    if (!p) {
      card.replaceChildren(closeButton(), el('p', 'hn-muted hn-prof-wait', own ? 'Sign in to Chalk Chat to make a profile.' : 'That profile isn’t available.'));
      if (own && typeof showPanel === 'function') {
        const go = el('button', 'hn-btn hn-prof-go', 'Open Chalk Chat');
        go.type = 'button';
        go.addEventListener('click', () => { closeProfile(); showPanel('chat'); });
        card.append(go);
      }
      card.querySelector('button').focus();
      return;
    }
    paintProfile(card, p, own, live);
  }
  window.openProfileCard = openProfileCard;
  // Chalk Chat roles: one tag per role, the class name as its tooltip (you only see roles from your own classes)
  const ROLE_COLORS = ['#8a8f98', '#5e9b73', '#c0a04a', '#c0605c', '#8a74b5', '#5c8fc0', '#52a39b', '#bd6f93', '#6f82a8', '#8f9c5a'];
  async function paintRoles(who, id) {
    try {
      const db = await loadOnline();
      const { data } = await db.from('user_chat_roles').select('role_id, chat_roles(name, color, room_id, rooms(name))').eq('user_id', id);
      const roles = (Array.isArray(data) ? data : []).map((r) => r.chat_roles).filter((r) => r && r.name);
      if (!roles.length || !who.isConnected) return;
      const box = el('div', 'hn-roles');
      box.setAttribute('aria-label', 'Roles');
      box.append(...roles.map((r) => {
        const tag = el('span', 'hn-role');
        const dot = el('i');
        dot.style.background = ROLE_COLORS[Number(r.color)] || ROLE_COLORS[0];
        tag.append(dot, r.name);
        if (r.rooms && r.rooms.name) tag.title = r.rooms.name;
        return tag;
      }));
      who.append(box);
    } catch (e) {}
  }
  function closeButton() {
    const x = el('button', 'hn-prof-x', '×');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', closeProfile);
    return x;
  }
  // the profile: banner, then name and what they're doing beside the picture,
  // then about on the left and the favorite activity on the right
  function paintProfile(card, p, own, live, asOthers) {
    card.classList.remove('editing');
    const banner = el('div', 'hn-prof-banner');
    paintBanner(banner, p.banner, p.id);
    const pic = friendPic(p.id, p.avatar);
    pic.classList.add('big');
    if (!live || own) pic.querySelector('i').remove();
    paintRing(pic, p.accent);
    const name = el('h2', 'hn-prof-name', p.username);
    name.id = 'hn-prof-name';
    card.setAttribute('aria-labelledby', name.id);
    card.classList.toggle('on', !!(live && live.online && !own));
    const who = el('div', 'hn-prof-who');
    who.append(name);
    if (live && !(own && !live.doing)) who.append(friendLine(live));
    else if (own) who.append(el('p', 'hn-prof-line', 'Your profile'));
    paintRoles(who, p.id);
    const actions = el('div', 'hn-prof-actions');
    if (own) {
      const view = el('button', 'hn-btn ghost', 'View as others');
      view.type = 'button';
      view.addEventListener('click', () => paintProfile(card, p, false, null, true));
      const edit = el('button', 'hn-btn', 'Edit profile');
      edit.type = 'button';
      edit.addEventListener('click', () => paintEdit(card, p));
      actions.append(view, edit);
    }
    if (!own && live && live.doing === 'play' && byPath(live.item)) {
      const go = el('button', 'hn-btn', 'Play too');
      go.type = 'button';
      go.addEventListener('click', () => { closeProfile(); launch(byPath(live.item)); });
      actions.append(go);
    }
    const head = el('div', 'hn-prof-head');
    head.append(pic, who, actions);
    const main = el('div', 'hn-prof-main');
    const about = el('div', 'hn-prof-about');
    about.append(el('p', 'hn-prof-sec', 'Status'), el('p', p.status ? 'hn-prof-status' : 'hn-muted', p.status || 'No status yet.'));
    about.append(el('p', 'hn-prof-sec', 'About'), el('p', p.bio ? 'hn-prof-bio' : 'hn-muted', p.bio || 'Nothing here yet.'));
    const side = el('div', 'hn-prof-side');
    side.append(el('p', 'hn-prof-sec', 'Favorite game'));
    const activity = p.fav_game && byPath(p.fav_game);
    if (activity) {
      const b = el('button', 'hn-prof-act');
      b.type = 'button';
      const n = el('span', 'hn-row-name');
      n.append(nameOf(activity, 1.05));
      b.append(cover(activity, 'hn-prof-act-art'), n);
      b.setAttribute('aria-label', 'Open ' + shown(activity));
      b.addEventListener('click', () => { closeProfile(); launch(activity); });
      side.append(b);
    } else side.append(el('p', 'hn-muted', 'None picked.'));
    main.append(about, side);
    card.classList.toggle('with-people', own);
    if (own) {
      const body = el('div', 'hn-prof-body');
      const col = el('div', 'hn-prof-maincol');
      col.append(head, main);
      body.append(col, peopleList());
      card.replaceChildren(banner, closeButton(), body);
    } else if (asOthers) {
      const bar = el('div', 'hn-as-others');
      const back = el('button', 'hn-btn ghost', 'Back to my profile');
      back.type = 'button';
      back.addEventListener('click', () => paintProfile(card, me.profile || p, true));
      const acts = el('div', 'hn-prof-actions');
      acts.append(back, closeButton());
      bar.append(el('span', '', 'This is how other people see your profile.'), acts);
      card.replaceChildren(bar, banner, head, main);
    } else card.replaceChildren(banner, closeButton(), head, main);
    card.querySelector('.hn-prof-x').focus();
  }
  // on your own profile: everyone on your list, who's around first; a click opens theirs
  function peopleList() {
    const wrap = el('div', 'hn-prof-people');
    const title = el('p', 'hn-prof-sec', 'Friends');
    const list = el('div', 'hn-prof-plist');
    list.append(el('p', 'hn-muted', 'Loading…'));
    wrap.append(title, list);
    loadOnline().then((db) => db.rpc('friends_now')).then(({ data }) => {
      const all = (data || []).slice().sort((a, b) => (b.online - a.online) || a.username.localeCompare(b.username));
      title.textContent = all.length ? 'Friends (' + all.length + ')' : 'Friends';
      if (!all.length) { list.replaceChildren(el('p', 'hn-muted', 'Nobody yet. Add people in Chalk Chat.')); return; }
      list.replaceChildren(...all.map((f) => {
        const b = el('button', 'hn-prof-person' + (f.online ? ' on' : ''));
        b.type = 'button';
        const pic = friendPic(f.user_id, f.avatar);
        const txt = el('span', 'hn-friend-txt');
        txt.append(el('span', 'hn-friend-name', f.username), friendLine(f));
        b.append(pic, txt);
        b.addEventListener('click', () => openProfileCard(f.user_id, f));
        return b;
      }));
    }).catch(() => list.replaceChildren(el('p', 'hn-muted', 'Couldn’t load the list.')));
    return wrap;
  }
  // Edit profile: About you, Favorite game, Picture, Banner and Ring on the left; on the right, a live
  // preview of how other people see it. Every field is optional: Save works with nothing filled in.
  function paintEdit(card, p) {
    card.classList.add('editing');
    card.classList.remove('with-people');
    const form = el('form', 'hn-ed');
    const field = (labelText, input) => { const l = el('label', 'hn-field', labelText); l.append(input); return l; };
    const section = (name) => { const sec = el('section', 'hn-ed-sec'); sec.append(el('h3', '', name)); return sec; };

    // ---- about you ----
    const status = el('input');
    status.type = 'text';
    status.maxLength = 60;
    status.value = p.status || '';
    status.placeholder = 'Studying for the quiz';
    const bio = el('textarea');
    bio.maxLength = 140;
    bio.rows = 3;
    bio.value = p.bio || '';
    bio.placeholder = 'A line about you';
    const bioCount = el('span', 'hn-count');
    const bioField = field('About', bio);
    bioField.append(bioCount);
    const aboutSec = section('About you');
    aboutSec.append(field('Status', status), bioField);

    // ---- favorite game ----
    let chosen = p.fav_game && byPath(p.fav_game) ? p.fav_game : null;
    const pickedRow = el('div', 'hn-pick-now');
    const search = el('input');
    search.type = 'search';
    search.placeholder = 'Search games';
    search.setAttribute('aria-label', 'Search for your favorite game');
    const results = el('div', 'hn-acts');
    const pickBtn = el('button', 'hn-btn ghost hn-pick-open', 'Pick a favorite game');
    pickBtn.type = 'button';
    search.hidden = true;
    results.hidden = true;
    function paintChosen() {
      const item = chosen && byPath(chosen);
      pickedRow.replaceChildren();
      if (!item) pickedRow.append(el('span', 'hn-muted', 'None picked'));
      else {
        const n = el('span', 'hn-row-name');
        n.append(nameOf(item, 1));
        const clear = el('button', 'hn-tiny ghost', 'Clear');
        clear.type = 'button';
        clear.addEventListener('click', () => { chosen = null; paintChosen(); });
        pickedRow.append(cover(item, 'hn-row-art'), n, clear);
      }
      preview();
    }
    function paintResults() {
      const q = search.value.trim().toLowerCase();
      const hits = LIST.lessons.filter((x) => !q || shown(x).toLowerCase().includes(q)).slice(0, 30);
      results.replaceChildren(...hits.map((item) => {
        const b = el('button', 'hn-row');
        b.type = 'button';
        b.setAttribute('aria-label', 'Pick ' + shown(item));
        const n = el('span', 'hn-row-name');
        n.append(nameOf(item, 1));
        b.append(cover(item, 'hn-row-art'), n);
        b.addEventListener('click', () => { chosen = item.path; paintChosen(); });
        return b;
      }));
      if (!hits.length) results.append(el('p', 'hn-muted', 'Nothing matches.'));
    }
    search.addEventListener('input', paintResults);
    pickBtn.addEventListener('click', () => {
      const show = search.hidden;
      search.hidden = results.hidden = !show;
      pickBtn.textContent = show ? 'Hide the list' : 'Pick a favorite game';
      if (show) { paintResults(); search.focus(); }
    });
    const gameSec = section('Favorite game');
    gameSec.append(pickedRow, pickBtn, search, results);

    // ---- picture ----
    const nowPic = /^([0-9]|1[0-3])\.([0-9]|[0-9a-f]{6})$/i.exec(String(p.avatar || ''));
    let picShape = nowPic ? Number(nowPic[1]) : null, picColor = nowPic ? colorOf(nowPic[2], PFP_COLORS) : null;
    const shapes = el('div', 'hn-pic-row');
    function paintPics() {
      const color = picColor || PFP_COLORS[0];
      shapes.replaceChildren(...PFP.map((svg, i) => {
        const b = el('button', 'hn-pic' + (i === picShape ? ' on' : ''));
        b.type = 'button';
        b.style.background = color;
        b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + svg + '</svg>';
        b.setAttribute('aria-label', 'Picture ' + (i + 1));
        b.setAttribute('aria-pressed', String(i === picShape));
        b.addEventListener('click', () => { picShape = i; if (!picColor) picColor = PFP_COLORS[0]; paintPics(); preview(); });
        return b;
      }));
    }
    paintPics();
    const picSec = section('Picture');
    picSec.append(shapes, el('p', 'hn-ed-sub', 'Color'), colorPicker('Picture color', picColor || PFP_COLORS[0], (c) => { picColor = c; if (picShape == null) picShape = 0; paintPics(); preview(); }));

    // ---- banner ----
    let bannerPick = p.banner != null && p.banner !== '' ? String(p.banner) : null;
    const isArt = () => /^a[1-4]$/.test(String(bannerPick));
    const plainColor = () => colorOf(bannerPick, BANNERS) || BANNERS[hashOf(p.id) % BANNERS.length];
    let lastColor = plainColor();
    const tiles = el('div', 'hn-banner-tiles');
    const bannerColorBox = el('div');
    function paintTiles() {
      tiles.replaceChildren(...[['color', 'Plain color'], ...MOVING].map(([v, name]) => {
        const on = v === 'color' ? !isArt() : bannerPick === v;
        const b = el('button', on ? 'on' : '');
        b.type = 'button';
        const art = el('span', 'hn-tile-art');
        if (v === 'color') art.style.background = lastColor; else paintBanner(art, v, '');
        b.append(art, el('span', '', name));
        b.setAttribute('aria-pressed', String(on));
        b.addEventListener('click', () => { bannerPick = v === 'color' ? hex6(lastColor) : v; paintTiles(); preview(); });
        return b;
      }));
      bannerColorBox.hidden = isArt();
    }
    bannerColorBox.append(el('p', 'hn-ed-sub', 'Color'), colorPicker('Banner color', lastColor, (c) => { lastColor = c; bannerPick = hex6(c); paintTiles(); preview(); }));
    paintTiles();
    const bannerSec = section('Banner');
    bannerSec.append(tiles, bannerColorBox);

    // ---- ring ----
    const ringNow = parseRing(p.accent);
    let ringStyle = ringNow ? ringNow.style : '', ringColor = ringNow ? ringNow.color : '#f2f2f2';
    const ringKinds = el('div', 'hn-choice');
    const ringColorBox = el('div');
    function paintRings() {
      ringKinds.replaceChildren(...[['', 'None'], ...RINGS].map(([v, name]) => {
        const b = el('button', v === ringStyle ? 'on' : '', name);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(v === ringStyle));
        b.addEventListener('click', () => { ringStyle = v; paintRings(); preview(); });
        return b;
      }));
      ringColorBox.hidden = !ringStyle;
    }
    ringColorBox.append(el('p', 'hn-ed-sub', 'Color'), colorPicker('Ring color', ringColor, (c) => { ringColor = c; preview(); }));
    paintRings();
    const ringSec = section('Ring');
    ringSec.append(ringKinds, ringColorBox);

    // ---- live preview: what other people see ----
    const prev = el('div', 'hn-prev');
    const avatarNow = () => (picShape != null ? picShape + '.' + hex6(picColor || PFP_COLORS[0]) : (p.avatar || null));
    const ringNowVal = () => (ringStyle ? ringStyle + '.' + hex6(ringColor) : '');
    function preview() {
      const banner = el('div', 'hn-prof-banner');
      paintBanner(banner, bannerPick, p.id);
      const pic = friendPic(p.id, avatarNow());
      pic.classList.add('big');
      pic.querySelector('i').remove();
      paintRing(pic, ringNowVal());
      const who = el('div', 'hn-prof-who');
      who.append(el('p', 'hn-prof-name', p.username));
      const head = el('div', 'hn-prof-head');
      head.append(pic, who);
      const body = el('div', 'hn-prev-body');
      body.append(el('p', 'hn-prof-sec', 'Status'), el('p', status.value.trim() ? 'hn-prof-status' : 'hn-muted', status.value.trim() || 'No status yet.'));
      body.append(el('p', 'hn-prof-sec', 'About'), el('p', bio.value.trim() ? 'hn-prof-bio' : 'hn-muted', bio.value.trim() || 'Nothing here yet.'));
      body.append(el('p', 'hn-prof-sec', 'Favorite game'));
      const item = chosen && byPath(chosen);
      if (item) { const n = el('p', 'hn-row-name'); n.append(nameOf(item, 1)); body.append(n); } else body.append(el('p', 'hn-muted', 'None picked.'));
      prev.replaceChildren(banner, head, body);
    }
    status.addEventListener('input', preview);
    bio.addEventListener('input', () => { bioCount.textContent = bio.value.length + ' / 140'; preview(); });
    bioCount.textContent = bio.value.length + ' / 140';
    paintChosen();
    const side = el('aside', 'hn-ed-side');
    side.append(el('p', 'hn-prev-label', 'Preview'), prev, el('p', 'hn-prev-hint', 'Who can see you online and what you play is in Settings > Profile.'));

    // ---- top bar: title, View my profile, Cancel, Save ----
    const bar = el('div', 'hn-ed-bar');
    const title = el('h2', '', 'Edit profile');
    title.id = 'hn-prof-name';
    const err = el('p', 'hn-prof-err');
    err.setAttribute('role', 'status');
    const viewBtn = el('button', 'hn-btn ghost', 'View my profile');
    viewBtn.type = 'button';
    viewBtn.title = 'Your saved profile, the way other people see it';
    viewBtn.addEventListener('click', () => paintProfile(card, me.profile || p, false, null, true));
    const cancel = el('button', 'hn-btn ghost', 'Cancel');
    cancel.type = 'button';
    cancel.addEventListener('click', () => paintProfile(card, me.profile || p, true));
    const save = el('button', 'hn-btn', 'Save');
    save.type = 'submit';
    const x = closeButton();
    x.style.position = 'static';
    bar.append(title, err, viewBtn, cancel, save, x);
    const formCol = el('div', 'hn-ed-form');
    formCol.append(aboutSec, gameSec, picSec, bannerSec, ringSec);
    const body = el('div', 'hn-ed-body');
    body.append(formCol, side);
    form.append(bar, body);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      save.disabled = true;
      err.textContent = '';
      try {
        const db = await loadOnline();
        const { data: why, error } = await db.rpc('save_profile_more', { p_status: status.value, p_fav_game: chosen || '', p_accent: ringNowVal() });
        if (error || why) { err.textContent = error ? 'Couldn’t save. Try again.' : why; save.disabled = false; return; }
        // the about line, picture and banner are saved together
        const avatar = avatarNow();
        const bannerVal = bannerPick != null ? String(bannerPick) : (p.banner || null);
        if (bio.value.trim() !== (p.bio || '') || avatar !== (p.avatar || null) || bannerVal !== (p.banner || null)) {
          const { data: bioWhy, error: bioErr } = await db.rpc('save_profile', { p_avatar: avatar, p_bio: bio.value, p_banner: bannerVal });
          if (bioErr || bioWhy) { err.textContent = bioErr ? 'Couldn’t save your about line, picture or banner. Try again.' : bioWhy; save.disabled = false; return; }
        }
        await loadMe(true);
        paintMeButton();
        paintProfile(card, me.profile, true);
      } catch (x2) {
        err.textContent = 'Couldn’t save. Try again.';
        save.disabled = false;
      }
    });
    card.setAttribute('aria-labelledby', title.id);
    card.replaceChildren(form);
    status.focus();
  }
  {
    const panel = el('section', 'hn-panel');
    const list = el('div', 'hn-friends');
    panel.append(el('p', 'hn-label', 'Friends'), list);
    async function load() {
      try {
        const db = await loadOnline();
        const user = await signedIn(db);
        if (!user) { list.replaceChildren(el('p', 'hn-muted', 'Sign in to Chalk Chat to see your friends here.')); return; }
        const { data, error } = await db.rpc('friends_now');
        if (error) throw error;
        if (!(data || []).length) { list.replaceChildren(el('p', 'hn-muted', 'No friends yet. Add some in Chalk Chat.')); return; }
        const first = data.slice().sort((a, b) => (b.online - a.online) || a.username.localeCompare(b.username)).slice(0, 5);
        fadeIf(list, first.map((f) => f.user_id + (f.online ? '+' : '-') + (f.doing || '') + (f.item || '')).join(','));
        list.replaceChildren(...first.map((f) => {
          const row = el('div', 'hn-friend' + (f.online ? ' on' : ''));
          const item = f.doing === 'play' && f.item ? byPath(f.item) : null;
          const what = el('span', 'hn-friend-what');
          if (item) { what.append('Playing '); what.append(nameOf(item, 0.95)); }
          else what.textContent = f.doing === 'play' ? 'Playing an activity' : f.doing === 'listen' ? 'Listening to Chalk Music' : f.online ? 'Online' : 'Offline';
          const name = el('span', 'hn-friend-name', f.username);
          const txt = el('span', 'hn-friend-txt');
          txt.append(name, what);
          const main = el('button', 'hn-friend-main');
          main.type = 'button';
          main.title = 'See ' + f.username + '’s profile';
          main.append(friendPic(f.user_id, f.avatar), txt);
          main.addEventListener('click', () => openProfileCard(f.user_id, f));
          row.append(main);
          if (item) {
            const go = el('button', 'hn-tiny ghost', 'Play too');
            go.type = 'button';
            go.setAttribute('aria-label', 'Open what ' + f.username + ' is playing');
            go.addEventListener('click', () => launch(item));
            row.append(go);
          }
          return row;
        }));
      } catch (e) {
        list.replaceChildren(el('p', 'hn-muted', 'Friends aren’t available right now.'));
      }
    }
    let timer = null;
    const start = () => { if (timer) return; load(); const due = halved(); timer = setInterval(() => { if (!document.hidden && document.body.classList.contains('on-home') && due()) load(); }, 30000); };
    section('friends', panel);
    secs.friends.load = start;
  }

  // ---- announcement: the one current /important from Chalk Chat (a new one replaces it) ----
  {
    const panel = el('section', 'hn-panel');
    const list = el('ul', 'hn-ann');
    panel.append(el('p', 'hn-label', 'Announcement'), list);
    let items = [], loaded = false;
    function draw() {
      if (!items.length) { list.replaceChildren(el('li', 'hn-muted', loaded ? 'No announcement right now.' : 'Loading…')); return; }
      list.replaceChildren(...items.slice(0, 1).map((a) => {
        const li = el('li');
        const when = a.created_at ? new Date(a.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
        li.append(el('p', '', a.body || ''), el('small', '', [a.author ? 'From ' + a.author : '', when].filter(Boolean).join(' · ')));
        return li;
      }));
    }
    async function load(again) {
      if (loaded && !again) return;
      try {
        const db = await loadOnline();
        const { data, error } = await db.from('announcements').select('id, body, author, created_at').eq('important', true).order('id', { ascending: false }).limit(1);
        if (!error) items = data || [];
      } catch (e) {}
      loaded = true;
      draw();
    }
    window.addEventListener('chalk-announce', (e) => {
      const a = e.detail;
      if (!a || !a.important) return;
      items = [Object.assign({ created_at: new Date().toISOString() }, a)];
      draw();
    });
    window.addEventListener('chalk-announce-gone', (e) => {
      const a = e.detail || {};
      if (!items.length || (a.id != null && a.id !== items[0].id)) return;
      items = [];
      draw();
      load(true);   // look again: there may be a newer one, or none
    });
    draw();
    section('announce', panel);
    secs.announce.load = load;
  }

  // ---- notes and to do: stay in this browser ----
  {
    const pair = el('div', 'hn-pair');
    const notes = el('section', 'hn-panel');
    const area = el('textarea');
    area.setAttribute('aria-label', 'Notes');
    area.placeholder = 'Homework, ideas, anything';
    area.value = read('cb-home-notes', '');
    area.addEventListener('input', () => write('cb-home-notes', area.value));
    notes.append(el('p', 'hn-label', 'Notes'), area);
    const todo = el('section', 'hn-panel');
    const list = el('ul', 'hn-todo');
    const form = el('form', 'hn-todo-add');
    const input = el('input');
    input.placeholder = 'Add a task';
    input.setAttribute('aria-label', 'New task');
    const add = el('button', 'hn-btn', 'Add');
    form.append(input, add);
    let items = read('cb-home-todo', []);
    const drawTodo = () => {
      write('cb-home-todo', items);
      list.replaceChildren(...items.map((it, i) => {
        const li = el('li');
        const box = el('input');
        box.type = 'checkbox';
        box.checked = !!it[1];
        box.setAttribute('aria-label', it[0]);
        box.addEventListener('change', () => { items[i][1] = box.checked; drawTodo(); });
        li.append(box, el('span', it[1] ? 'done' : '', it[0]));
        return li;
      }));
    };
    form.addEventListener('submit', (e) => { e.preventDefault(); const t = input.value.trim(); if (!t) return; items.push([t, false]); input.value = ''; drawTodo(); });
    drawTodo();
    todo.append(el('p', 'hn-label', 'To do'), list, form);
    pair.append(notes, todo);
    section('notes', pair);
  }

  // ---- arranging Home (from Settings) ----
  function arrange(key, dir) {
    const order = settings.homeOrder;
    const i = order.indexOf(key);
    if (!dir) order.splice(i, 1);
    else { const j = i + dir; if (j < 0 || j >= order.length) return; [order[i], order[j]] = [order[j], order[i]]; }
    saveSettings();
    layout();
  }
  function layout() {
    const order = settings.homeOrder;
    grid.replaceChildren(...order.map((k) => secs[k]));
    fillRows(order);
    drawHomeList();
    order.forEach((k, i) => {
      secs[k].querySelector('[data-dir="-1"]').disabled = i === 0;
      secs[k].querySelector('[data-dir="1"]').disabled = i === order.length - 1;
    });
    const spare = Object.keys(SECTIONS).filter((k) => !order.includes(k));
    trayRow.replaceChildren(...(spare.length ? spare.map((k) => {
      const b = el('button', 'hn-btn', '+ ' + SECTIONS[k]);
      b.type = 'button';
      b.addEventListener('click', () => { settings.homeOrder.push(k); saveSettings(); layout(); });
      return b;
    }) : [el('p', 'hn-muted', 'Everything is already on Home.')]));
    if (order.includes('vote') && homePanel.classList.contains('active') && settings.homeLook === 'new') secs.vote.load();
    if (order.includes('announce') && homePanel.classList.contains('active') && settings.homeLook === 'new') secs.announce.load();
    if (order.includes('friends') && homePanel.classList.contains('active') && settings.homeLook === 'new') secs.friends.load();
  }
  // the grid is 6 wide: featured 4, the list 2, the rest 3. Walk the rows; a widget that would sit alone on its row gets all of it
  function fillRows(order) {
    const SPAN = { featured: 4, recent: 2, notes: 6 };
    let used = 0;
    order.forEach((k, i) => {
      secs[k].classList.remove('hn-wide');
      const w = SPAN[k] || 3;
      if (used + w > 6) used = 0;
      const next = order[i + 1];
      const nextW = next ? (SPAN[next] || 3) : 7;
      if (used === 0 && w < 6 && w + nextW > 6) { secs[k].classList.add('hn-wide'); used = 0; return; }
      used = (used + w) % 6;
    });
  }
  function editing(on) { grid.classList.toggle('editing', on); editBar.hidden = !on; tray.hidden = !on; }
  editDone.addEventListener('click', () => editing(false));

  // ---- choosing old or new: Settings, and a step in setup ----
  function setLook(look) {
    settings.homeLook = look;
    saveSettings();
    paintLook();
  }
  function paintLook() {
    const isNew = settings.homeLook === 'new';
    document.body.classList.toggle('home-new', isNew);
    if (!isNew) editing(false);
    lookChoice.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.look === settings.homeLook));
    editRow.hidden = !isNew;
    if (isNew && homePanel.classList.contains('active') && settings.homeOrder.includes('vote')) secs.vote.load();
    if (isNew && homePanel.classList.contains('active') && settings.homeOrder.includes('announce')) secs.announce.load();
    if (isNew && homePanel.classList.contains('active') && settings.homeOrder.includes('friends')) secs.friends.load();
    if (isNew && homePanel.classList.contains('active')) { startOnline(); }
  }
  const group = $('ui-group');
  const lookRow = el('div', 'setting');
  const lookText = el('div');
  lookText.append(el('h3', '', 'Home style'), el('p', '', 'The new Home, or the classic one with just the title and search.'));
  const lookChoice = el('div', 'choice');
  [['new', 'New'], ['classic', 'Classic']].forEach(([look, label]) => {
    const b = el('button', '', label);
    b.type = 'button';
    b.dataset.look = look;
    b.addEventListener('click', () => setLook(look));
    lookChoice.append(b);
  });
  lookRow.append(lookText, lookChoice);
  const editRow = el('div', 'setting');
  const editTextRow = el('div');
  editTextRow.append(el('h3', '', 'Edit Home screen'), el('p', '', 'Choose which sections show and put them in order.'));
  const editOpen = el('button', 'btn', 'Edit Home screen');
  editOpen.type = 'button';
  editOpen.id = 'home-edit';
  editOpen.addEventListener('click', () => { showPanel('home'); editing(true); editDone.focus(); });
  editRow.append(editTextRow, editOpen);
  // folded shut until opened
  const listRow = el('details', 'setting ui-fold');
  const listSum = el('summary');
  const listText = el('div');
  listText.append(el('h3', '', 'Home widgets'), el('p', '', 'Tick the ones to show. The arrows change the order.'));
  listSum.append(listText, el('span', 'ui-fold-mark'));
  const homeList = el('div', 'ui-home');
  listRow.append(listSum, homeList);
  group.append(lookRow, listRow, editRow);
  function drawHomeList() {
    const order = settings.homeOrder;
    const keys = [...order, ...Object.keys(SECTIONS).filter((k) => !order.includes(k))];
    homeList.replaceChildren(...keys.map((k) => {
      const on = order.includes(k);
      const row = el('div', 'ui-home-row');
      const label = el('label');
      const box = el('input');
      box.type = 'checkbox';
      box.checked = on;
      box.addEventListener('change', () => {
        if (box.checked) settings.homeOrder.push(k); else settings.homeOrder.splice(settings.homeOrder.indexOf(k), 1);
        saveSettings(); layout();
      });
      label.append(box, SECTIONS[k]);
      row.append(label);
      [[-1, 'earlier'], [1, 'later']].forEach(([dir, word]) => {
        const b = el('button');
        b.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + (dir < 0 ? 'M4 10l4-4 4 4' : 'M4 6l4 4 4-4') + '"/></svg>';
        b.type = 'button';
        b.setAttribute('aria-label', 'Move ' + SECTIONS[k] + ' ' + word);
        const i = order.indexOf(k);
        b.disabled = !on || (dir < 0 ? i === 0 : i === order.length - 1);
        b.addEventListener('click', () => { arrange(k, dir); homeList.querySelector('[aria-label="' + b.getAttribute('aria-label') + '"]')?.focus(); });
        row.append(b);
      });
      return row;
    }));
  }

  // setup: pick old or new, just before the last step
  function lookPicker() {
    const box = el('div', 'home-look-pick');
    [['new', 'New Home', 'Featured activities, what you opened last, Chalk Music and the vote.'], ['classic', 'Classic Home', 'Just the title and search, like before.']].forEach(([look, title, about]) => {
      const b = el('button', 'way');
      b.type = 'button';
      b.setAttribute('aria-pressed', String(settings.homeLook === look));
      b.append(el('b', '', title), el('span', '', about));
      b.addEventListener('click', () => { setLook(look); box.querySelectorAll('.way').forEach((w) => w.setAttribute('aria-pressed', String(w === b))); });
      box.append(b);
    });
    return box;
  }
  function accountPicker() {
    const box = el('div', 'home-look-pick');
    let signedIn = false;
    try { signedIn = !!localStorage.getItem('sb-thrwgeuljtqjfcohzfdt-auth-token'); } catch (e) {}
    if (signedIn) { box.append(el('p', 'hn-muted', 'You already have one and you\u2019re signed in.')); return box; }
    const b = el('button', 'way');
    b.type = 'button';
    b.append(el('b', '', 'Make an account'), el('span', '', 'Opens Chalk Chat. Pick a name and a password.'));
    b.addEventListener('click', () => { closeSetup(); showPanel('chat'); });
    box.append(b, el('p', 'hn-muted', 'Or press Next to skip. You can make one later in Chalk Chat.'));
    return box;
  }
  SETUP_STEPS.splice(SETUP_STEPS.length - 1, 0,
    { step: 'Home', title: 'Pick your Home', text: 'You can switch any time in Settings.', body: lookPicker },
    { step: 'Account', title: 'Make an account?', text: 'An account lets you chat, vote and add friends. It needs no email, phone number or anything else, just a name and a password.', body: accountPicker });
  if (!$('setup').hidden) renderSetup();

  // ---- Settings > Profile: what everyone can see (on unless turned off) ----
  const shareGroup = el('div', 'group');
  shareGroup.id = 'profile-group';
  shareGroup.append(el('h2', '', 'Profile'), el('p', '', 'What other people can see on your profile and on Home.'));
  const shareRow = el('div', 'setting');
  const shareText = el('div');
  shareText.append(el('h3', '', 'Share activity'), el('p', '', 'Shows when you’re online and what you play, watch and listen to. Off: you look offline and aren’t counted on Home.'));
  const shareSw = el('button', 'switch');
  shareSw.type = 'button';
  shareSw.setAttribute('role', 'switch');
  shareSw.setAttribute('aria-label', 'Share activity');
  const sharingAll = () => sharing('play') || sharing('listen') || (!!me.profile && me.profile.share_online !== false);
  shareSw.addEventListener('click', async () => {
    const on = !sharingAll();
    shareSw.setAttribute('aria-checked', String(on));
    await setSharing(on, on, me.profile ? on : undefined);
    paintShare();
  });
  shareRow.append(shareText, shareSw);
  const shareNote = el('p', 'hn-muted');
  shareNote.style.cssText = 'margin: 0; padding: 0 0 0.9rem; font-size: 0.85rem;';
  shareGroup.append(shareRow, shareNote);
  function paintShare() {
    shareSw.setAttribute('aria-checked', String(sharingAll()));
    shareNote.textContent = me.profile ? '' : 'Signed out, this is kept in this browser.';
  }
  $('ui-group').after(shareGroup);
  paintShare();
  loadMe().then(paintShare);
  window.addEventListener('chalk-share', paintShare);

  // keep the look right when settings change in another tab
  const applyBefore = applySettings;
  window.applySettings = function () { applyBefore(); paintLook(); };

  layout();
  paintLook();
})();
