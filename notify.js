// Announcements from Chalk Chat's Global announcements channel pop up on every
// Study Hall page, for everyone, account or not. Each one shows once per browser.
// Next to the version number: a profile button for everyone (it opens Chalk Chat), and a
// notifications bell for people signed in.
// Runs after the page's own script and uses its loadOnline() (the Supabase client).
(() => {
  const SEEN = 'chalk-news-seen';
  const read = () => { try { return Number(localStorage.getItem(SEEN)) || 0; } catch (e) { return 0; } };
  const write = (id) => { try { localStorage.setItem(SEEN, String(id)); } catch (e) {} };

  const style = document.createElement('style');
  style.textContent = `
  /* the panel, border, corners and text come from the page's setup box (.modal-box, .modal-step, .btn) */
  /* centred with margins, not a transform, so the setup box's slide-in can't push it sideways */
  .news-pop { position: fixed; top: 18px; left: 0; right: 0; z-index: 9000; width: min(460px, calc(100vw - 32px)); margin: 0 auto; }
  .news-pop > .news-body { margin: 0.2rem 0 0; color: var(--ink); line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
  .news-pop .modal-row { margin-top: 1.1rem; }
  .news-pop .news-who { color: var(--pencil); font-size: 0.85rem; }`;
  document.head.appendChild(style);

  // never on top of setup: hold the newest one until setup closes
  const busy = () => ['setup', 'acts-setup'].some((id) => { const e = document.getElementById(id); return e && !e.hidden; });
  let held = null, holdTimer = null;
  function show(a) {
    if (!a || a.id <= read()) return;
    if (busy()) {
      if (!held || a.id > held.id) held = a;
      if (!holdTimer) holdTimer = setInterval(() => { if (busy()) return; clearInterval(holdTimer); holdTimer = null; const h = held; held = null; show(h); }, 1000);
      return;
    }
    write(a.id);
    document.querySelectorAll('.news-pop').forEach((x) => x.remove());
    const box = document.createElement('div');
    box.className = 'modal-box news-pop';
    box.setAttribute('role', 'alert');
    const head = document.createElement('p');
    head.className = 'modal-step';
    head.textContent = 'Announcement';
    const text = document.createElement('p');
    text.className = 'news-body';
    text.textContent = a.body;
    const foot = document.createElement('div');
    foot.className = 'modal-row';
    const who = document.createElement('span');
    who.className = 'news-who';
    who.textContent = a.author ? 'From ' + a.author : '';
    const ok = document.createElement('button');
    ok.type = 'button';
    ok.className = 'btn primary';
    ok.textContent = 'Got it';
    ok.addEventListener('click', () => box.remove());
    foot.append(who, ok);
    box.append(head, text, foot);
    document.body.appendChild(box);
    ok.focus({ preventScroll: true });
  }

  // ---- the bell: @mentions, friend requests, new polls and announcements, for
  // anyone signed in to Chalk Chat in this browser (the page shares its sign-in)
  const bellCss = document.createElement('style');
  bellCss.textContent = `
  .bell-btn { position: relative; }
  .ver-row { position: fixed; left: 1.2rem; bottom: .35rem; z-index: 21; display: flex; align-items: center; gap: .55rem; min-height: 32px; }
  .ver-row .ver-corner { position: static; margin-right: .3rem; }
  /* one button size; each icon centred in it. The picture is scaled as a whole (its shape stays 60% of the circle) */
  .ver-row .icon-btn { width: 32px; height: 32px; padding: 0; }
  .ver-row .icon-btn > svg { width: 19px !important; height: 19px !important; }
  .ver-row #gear > svg { width: 21px !important; height: 21px !important; }
  .ver-row .me-btn .hn-av.me-pic { width: 22px; height: 22px; }
  .ver-row .me-btn .hn-av.me-pic svg { width: 60% !important; height: 60% !important; }
  /* folded sidebar: only the version stays, in the same place */
  @media (min-width: 761px) { body.os.rail-mini .ver-row > :not(.ver-corner) { display: none; } }
  @media (max-width: 760px) { body:not(.on-home) .ver-row { display: none; } }
  .bell-btn svg, .me-btn svg { width: 19px; height: 19px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  .bell-count { position: absolute; top: -4px; right: -6px; min-width: 15px; height: 15px; padding: 0 3px; box-shadow: 0 0 0 2px var(--rail, #080808); background: var(--accent, #f2f2f2); color: var(--card, #111);
    border-radius: 2px; font-size: .62rem; font-weight: 700; line-height: 15px; text-align: center; }
  .bell-list { position: fixed; z-index: 8999; width: min(340px, calc(100vw - 24px)); max-height: 60vh; overflow-y: auto; padding: 6px;
    background: var(--card, #131313); color: var(--ink, #f2f2f2); border: 1px solid var(--edge, #2e2e2e); border-radius: var(--r, 3px); box-shadow: var(--shadow, none); -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px); }
  .bell-list h2 { display: flex; justify-content: space-between; align-items: center; margin: 2px 4px 6px; font-size: .78rem; font-weight: 600; }
  .bell-list h2 button { padding: 2px 8px; background: none; border: 1px solid var(--edge, #2e2e2e); border-radius: var(--r, 3px); color: inherit; font: inherit; font-size: .7rem; cursor: pointer; }
  .bell-row { display: block; width: 100%; padding: 7px 6px; background: none; border: 0; border-top: 1px solid var(--edge, #2e2e2e); color: inherit; font: inherit; font-size: .8rem; text-align: left; cursor: pointer; }
  .bell-row:hover, .bell-row:focus-visible { background: var(--paper-2, rgba(255, 255, 255, .06)); outline: none; }
  .bell-row.new { font-weight: 600; }
  .bell-row small { display: block; margin-top: 2px; font-size: .68rem; font-weight: 400; color: var(--pencil, #9a9a9a); }
  html.lowend .bell-list, html.fast .bell-list { -webkit-backdrop-filter: none; backdrop-filter: none; }
  html.fast .news-pop { animation: none; }
  .bell-empty { margin: 4px 6px 6px; font-size: .78rem; color: var(--pencil, #9a9a9a); }`;
  document.head.appendChild(bellCss);

  // the row by the version number. Settings joins it on wide screens (on phones this row only shows
  // on Home, so Settings stays at the top there); the profile button and bell join once online
  const ver = document.getElementById('hello-updated');
  const row = ver && document.createElement('div');
  if (row) {
    row.className = 'ver-row';
    ver.parentNode.insertBefore(row, ver);
    row.append(ver);
    const gear = document.getElementById('gear');
    if (gear) {
      const home = gear.parentNode, after = gear.nextSibling;
      const wide = matchMedia('(min-width: 761px)');
      const place = () => { if (wide.matches) row.append(gear); else home.insertBefore(gear, after); };
      wide.addEventListener('change', place);
      place();
    }
  }

  // Chalk Chat's own settings (friends, hidden people, log out), once it has signed in
  window.openChatSettings = (tab) => {
    if (typeof showPanel !== 'function') return;
    showPanel('chat');
    let tries = 0;
    const go = () => {
      let chat = null;
      try {
        const w = document.querySelector('#panel-chat iframe').contentWindow;
        if (w.openChatSettings && w.document.getElementById('me-name').textContent !== '\u2014') chat = w;
      } catch (e) {}
      if (chat) chat.openChatSettings(tab);
      else if (++tries < 50) setTimeout(go, 150);
    };
    go();
  };

  async function bell(db) {
    const { data: { user } } = await db.auth.getUser();
    if (!row) return;
    const me = document.createElement('button');
    me.type = 'button';
    me.className = 'icon-btn me-btn';
    me.title = user ? 'Your profile' : 'Make an account';
    me.setAttribute('aria-label', me.title);
    me.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5a7 7 0 0 1 14 0"/></svg>';
    // signed in: your profile opens right here (home.js); signed out: Chalk Chat, to make an account
    me.addEventListener('click', () => {
      if (typeof window.openProfileCard === 'function') { window.openProfileCard(); return; }
      if (typeof showPanel !== 'function') return;
      showPanel('chat');
      if (!user) return;
      const frame = document.querySelector('#panel-chat iframe');
      let tries = 0;
      const go = () => {
        let name = null;
        try { name = frame.contentDocument.getElementById('me-name'); } catch (e) {}
        if (name && name.textContent !== '\u2014') name.click();
        else if (++tries < 50) setTimeout(go, 150);
      };
      go();
    });
    row.insertBefore(me, row.querySelector('#gear'));
    window.dispatchEvent(new Event('chalk-me-btn'));   // home.js puts your picture on it
    if (!user) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'icon-btn bell-btn';
    btn.setAttribute('aria-haspopup', 'true');
    btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 14.5V9.5a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 19a2 2 0 0 0 4 0"/></svg>';
    const count = document.createElement('span');
    count.className = 'bell-count';
    count.hidden = true;
    btn.appendChild(count);
    row.insertBefore(btn, me);
    const list = document.createElement('div');
    list.className = 'bell-list';
    list.hidden = true;
    list.setAttribute('role', 'region');
    list.setAttribute('aria-label', 'Notifications');
    document.body.appendChild(list);
    let rows = [];

    const paintCount = () => {
      const n = rows.filter((r) => !r.seen).length;
      count.textContent = n > 99 ? '99+' : String(n);
      count.hidden = !n;
      btn.title = n ? 'Notifications, ' + n + ' new' : 'Notifications';
      btn.setAttribute('aria-label', btn.title);
    };
    const load = async () => {
      const { data } = await db.from('notifications').select('id, kind, title, room_id, channel_id, message_id, seen, created_at')
        .order('id', { ascending: false }).limit(30);
      rows = data || [];
      paintCount();
      if (!list.hidden) paintList();
    };
    // opens Chalk Chat on that message (or on the request to answer, for friend requests)
    const open = (r) => {
      if (typeof showPanel !== 'function') return;
      if (r.kind === 'friend') { window.openChatSettings('friends'); return; }
      showPanel('chat');
      const frame = document.querySelector('#panel-chat iframe');
      if (frame && r.room_id && r.channel_id) frame.src = 'class-chat.html?room=' + r.room_id + '&channel=' + r.channel_id + (r.message_id ? '&msg=' + r.message_id : '');
    };
    const clear = (ids) => db.rpc('clear_notifications', { p_ids: ids }).then(load);
    function paintList() {
      list.replaceChildren();
      const head = document.createElement('h2');
      head.append('Notifications');
      if (rows.some((r) => !r.seen)) {
        const all = document.createElement('button');
        all.type = 'button';
        all.textContent = 'Mark all read';
        all.addEventListener('click', () => clear(null));
        head.append(all);
      }
      list.append(head);
      if (!rows.length) { const p = document.createElement('p'); p.className = 'bell-empty'; p.textContent = 'You’re all caught up.'; list.append(p); }
      rows.forEach((r) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'bell-row' + (r.seen ? '' : ' new');
        const when = document.createElement('small');
        when.textContent = new Date(r.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
        b.append(r.title, when);
        b.addEventListener('click', () => { list.hidden = true; btn.setAttribute('aria-expanded', 'false'); if (!r.seen) clear([r.id]); open(r); });
        list.append(b);
      });
    }
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      list.hidden = !list.hidden;
      btn.setAttribute('aria-expanded', String(!list.hidden));
      if (list.hidden) return;
      const at = btn.getBoundingClientRect();
      list.style.bottom = (window.innerHeight - at.top + 6) + 'px';
      list.style.left = Math.max(12, at.left) + 'px';
      paintList();
    });
    document.addEventListener('click', (e) => { if (!list.hidden && !list.contains(e.target)) { list.hidden = true; btn.setAttribute('aria-expanded', 'false'); } });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !list.hidden) { list.hidden = true; btn.setAttribute('aria-expanded', 'false'); btn.focus(); } });
    await load();
    db.channel('notifications:' + user.id)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + user.id }, load)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + user.id }, load)   // read in Chat: the count drops
      .subscribe();
  }

  async function start() {
    try {
      const db = await loadOnline();
      bell(db).catch(() => {});
      // anything posted in the last 3 days that this browser hasn't seen yet
      const since = new Date(Date.now() - 3 * 864e5).toISOString();
      const { data } = await db.from('announcements').select('id, body, author').eq('important', false).eq('home', false).gt('created_at', since).order('id', { ascending: false }).limit(1);
      if (data && data[0]) show(data[0]);
      db.channel('announcements')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'announcements' }, ({ new: a }) => { window.dispatchEvent(new CustomEvent('chalk-announce', { detail: a })); if (a.important) window.dispatchEvent(new CustomEvent('chalk-important', { detail: a })); else if (!a.home) show(a); })   // important.js shows those
        .subscribe();
    } catch (e) {}
  }
  start();
})();
