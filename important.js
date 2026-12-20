// The current announcement (/important in Chalk Chat; only one exists at a time): shown in the center of
// the screen in Study Hall, and the button only works after 5 seconds. Each person sees
// one once: signed in, the database remembers; signed out, this browser does.
// Uses the page's loadOnline() and box styles. New ones arrive through notify.js.
(() => {
  const SEEN = 'chalk-important-seen';
  const WAIT = 5;
  const DAYS = 7;   // older ones are not shown to people who come back late
  const read = () => { try { return JSON.parse(localStorage.getItem(SEEN)) || []; } catch (e) { return []; } };
  const queue = [];
  let open = false, db = null, user = null;

  const css = document.createElement('style');
  css.textContent = `
  .imp-veil { position: fixed; inset: 0; z-index: 9500; display: grid; place-items: center; padding: 16px; background: rgba(0, 0, 0, .55); }
  .imp-veil .modal-box { width: min(520px, 100%); max-height: calc(100vh - 32px); overflow-y: auto; }
  .imp-veil .imp-body { margin: .5rem 0 0; color: var(--ink); font-size: 1.1rem; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
  .imp-veil .modal-row { margin-top: 1.2rem; }
  .imp-veil .imp-who { color: var(--pencil); font-size: .85rem; }
  .imp-veil .btn:disabled { opacity: .5; cursor: default; }`;
  document.head.append(css);

  // signed in, the bell's copy of it says whether it was seen on any device
  async function seen(a) {
    if (read().includes(a.id)) return true;
    if (!user) return false;
    const { data } = await db.from('notifications').select('id, seen').eq('kind', 'announce').eq('message_id', a.message_id).limit(1);
    if (data && data[0]) a.bell = data[0].id;
    return !!(data && data[0] && data[0].seen);
  }
  function done(a) {
    try { localStorage.setItem(SEEN, JSON.stringify([...read(), a.id].slice(-50))); } catch (e) {}
    if (a.bell) db.rpc('clear_notifications', { p_ids: [a.bell] }).then(() => {}, () => {});
  }

  const el = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; e.textContent = text || ''; return e; };
  const busy = () => ['setup', 'acts-setup', 'milestone', 'notes'].some((id) => { const e = document.getElementById(id); return e && !e.hidden; });   // first-time setup goes first
  async function next() {
    if (open || !queue.length || window.chalkFirstVisit) return;   // not on someone's first visit: they see it next time
    open = true;
    const a = queue.shift();
    if (await seen(a).catch(() => false)) { open = false; return next(); }
    while (busy()) await new Promise((ok) => setTimeout(ok, 1000));

    const veil = el('div', 'imp-veil');
    const box = el('div', 'modal-box');
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'imp-title');
    box.setAttribute('aria-describedby', 'imp-body');
    box.tabIndex = -1;
    const title = el('p', 'modal-step', 'Announcement');
    title.id = 'imp-title';
    const body = el('p', 'imp-body', a.body);
    body.id = 'imp-body';
    const row = el('div', 'modal-row');
    const ok = el('button', 'btn primary');
    ok.type = 'button';
    ok.disabled = true;
    row.append(el('span', 'imp-who', a.author ? 'From ' + a.author : ''), ok);
    box.append(title, body, row);
    veil.append(box);
    document.body.append(veil);
    const before = document.activeElement;
    box.focus({ preventScroll: true });
    // keys stay in here, so nothing behind it can be used or close it
    const keys = (e) => {
      if (ok.disabled || e.key === 'Tab' || e.key === 'Escape') e.preventDefault();
      e.stopPropagation();
      if (!ok.disabled && e.key === 'Tab') ok.focus();
    };
    window.addEventListener('keydown', keys, true);

    let left = WAIT;
    const tick = () => {
      ok.textContent = left ? 'Got it (' + left + ')' : 'Got it';
      if (left) { left--; return; }
      ok.disabled = false;
      ok.focus({ preventScroll: true });
      clearInterval(timer);
    };
    const timer = setInterval(tick, 1000);
    tick();
    ok.addEventListener('click', () => {
      done(a);
      window.removeEventListener('keydown', keys, true);
      veil.remove();
      if (before && before.focus) before.focus({ preventScroll: true });
      open = false;
      next();
    });
  }

  // a new one replaces whatever was still waiting; a deleted one is dropped
  window.addEventListener('chalk-important', (e) => { queue.splice(0, queue.length, e.detail); if (db) next(); });
  window.addEventListener('chalk-announce-gone', (e) => { const id = e.detail && e.detail.id; const k = queue.findIndex((q) => q.id === id); if (k >= 0) queue.splice(k, 1); });
  (async () => {
    try {
      const client = await loadOnline();
      const { data: s } = await client.auth.getSession();
      user = (s.session && s.session.user) || null;
      const since = new Date(Date.now() - DAYS * 864e5).toISOString();
      const { data } = await client.from('announcements').select('id, message_id, body, author').eq('important', true).gt('created_at', since).order('id', { ascending: false }).limit(1);
      db = client;
      const waiting = queue.splice(0);
      queue.push(...(data || []).reverse());
      if (waiting.length) queue.splice(0, queue.length, waiting[waiting.length - 1]);
      next();
    } catch (e) {}
  })();
})();
