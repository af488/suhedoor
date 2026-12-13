/* Suhedoor TV for iPhone — runs entirely in Safari, no PC needed.
 * Everything (lists, favourites, logins, your photo) is stored only on this phone. */
(function () {
  'use strict';
  const VERSION = '1.0.0';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const SECURE_PAGE = location.protocol === 'https:';
  const IOS = /iP(hone|od|ad)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

  // ---------- paid channels are always left out of the free (iptv-org) lists ----------
  const PAY_TV = new RegExp('\\b(?:' + [
    'sky ?sports?', 'tnt ?sports?', 'bt ?sport', 'premier ?sports?', 'dazn', 'bein ?sports?', 'eurosport', 'canal\\+? ?sports?', 'polsat ?sport',
    'arena ?sport', 'arena ?4', 'viaplay', 'viasat ?sport', 'setanta', 'movistar', 'espn\\w*', 'fox ?sports?', 'fox ?deportes', 'fox ?footy', 'supersport',
    'ziggo ?sport', 'nova ?sport', 'mutv', 'lfc ?tv', 'chelsea ?tv', 'premier ?league', 'laliga ?tv', 'star ?sports', 'sony ?(?:ten|six|sports?)',
    'ten ?sports', 'tsn ?\\d', 'sportsnet', 'bally ?sports', 'nbc ?sports', 'cbs ?sports', 'astro ?(?:supersport|arena)', 'sport ?klub', 'match ?4',
    'digi ?sport', 'prima ?sport', 'telekom ?sport', 'magenta ?sport', 'cosmote ?sport', 'ert ?sports?', 'ssc ?\\d', 'ad ?sports? premium', 'alkass',
    'stars ?play', 'showtime ?sports', 'willow', 'sky ?sport', 'eleven ?sports?', 'rmc ?sport', 'diema ?sport', 'max ?sport ?\\d', 'antena ?sport',
    'd ?sports', 'directv ?sports', 'tyc ?sports', 'tudn', 'win ?sports', 'tigo ?sports', 'sportv', 'band ?sports', 'tivibu ?spor', 's sport',
    'nba ?tv', 'nhl ?network', 'golf ?channel', 'tv ?2 ?sport', 'megogo ?sport', 'viju', 'okko', 'marquee ?sports', 'stan ?sport', 'optus ?sport', 'kayo',
    'sport ?tv ?\\d', 'ppv'
  ].join('|') + ')\\b|\\bmatch!|\\bwin ?\\+|\\bsport ?tv ?\\+|\\bcanal\\+ ?(?:golf|foot)', 'i');
  const FREE_TV = /(pluto|golazo|sports ?hq|sports ?now|the ocho|xtra|combat|\bfast\b|\bfran? viaplay)/i; // free, ad-funded spin-offs
  function isPayTv(title) { return PAY_TV.test(title) && !FREE_TV.test(title); }

  // ---------- storage ----------
  const LS = {
    get(k, d) { try { const v = localStorage.getItem('sdgo.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('sdgo.' + k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  };
  // Channel lists can be large (Xtream accounts often have 10,000+ channels), so they go in IndexedDB.
  const DB = (function () {
    let dbp = null, mem = {};
    function open() {
      if (dbp) return dbp;
      dbp = new Promise((res) => {
        try {
          const r = indexedDB.open('suhedoor', 1);
          r.onupgradeneeded = () => r.result.createObjectStore('kv');
          r.onsuccess = () => res(r.result);
          r.onerror = () => res(null);
        } catch (e) { res(null); }
      });
      return dbp;
    }
    function tx(mode, fn) {
      return open().then((db) => new Promise((res) => {
        if (!db) return res(fn(null));
        try {
          const t = db.transaction('kv', mode), st = t.objectStore('kv');
          const r = fn(st);
          t.oncomplete = () => res(r && r.result);
          t.onerror = t.onabort = () => res(undefined);
        } catch (e) { res(undefined); }
      }));
    }
    return {
      get: (k) => tx('readonly', (st) => st ? st.get(k) : { result: mem[k] }),
      set: (k, v) => tx('readwrite', (st) => { if (st) st.put(v, k); else mem[k] = v; }),
      del: (k) => tx('readwrite', (st) => { if (st) st.delete(k); else delete mem[k]; })
    };
  })();

  const IPTV = 'https://iptv-org.github.io/iptv/';
  const PRESETS = [
    ['UK TV', 'countries/uk.m3u'], ['Ireland', 'countries/ie.m3u'], ['Sports', 'categories/sports.m3u'], ['News', 'categories/news.m3u'],
    ['Kids', 'categories/kids.m3u'], ['Movies', 'categories/movies.m3u'], ['Music', 'categories/music.m3u'], ['Bangladesh', 'countries/bd.m3u'],
    ['India', 'countries/in.m3u'], ['Pakistan', 'countries/pk.m3u'], ['UAE', 'countries/ae.m3u'], ['USA', 'countries/us.m3u']
  ];
  const S = Object.assign({
    lists: [{ id: 'uk', name: 'UK TV', type: 'm3u', url: IPTV + 'countries/uk.m3u', on: true, free: true }],
    favs: [], last: '', group: '*', splash: true, showPc: false, fail: {}
  }, LS.get('state', {}));
  function save() { LS.set('state', S); }

  let toastT = 0;
  function toast(msg, ms) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('on'), ms || 3500);
  }
  function fetchT(url, ms) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), ms || 20000);
    return fetch(url, { signal: ac.signal, cache: 'no-store' }).then((r) => {
      clearTimeout(timer);
      if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status });
      return r;
    }, (e) => { clearTimeout(timer); throw Object.assign(new Error(ac.signal.aborted ? 'timed out' : 'blocked'), { net: true, timeout: ac.signal.aborted }); });
  }
  function hostOf(u) { try { return new URL(u).host; } catch (e) { return u; } }
  function clock(t) { return new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); }

  // ======================================================================
  // Reading playlists
  // ======================================================================
  function normName(n) {
    return String(n || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/^\s*[a-z]{2,3}\s*[:|]\s*/, '').replace(/[([][^)\]]*[)\]]/g, ' ')
      .replace(/\b(hd|fhd|uhd|sd|4k|hevc|h\.?265|backup|raw|1080p?|720p?)\b/g, ' ').replace(/[^a-z0-9+]+/g, '');
  }
  let regionNames = null;
  function countryName(code) {
    const c = code.toUpperCase() === 'UK' ? 'GB' : code.toUpperCase();
    try { regionNames = regionNames || new Intl.DisplayNames(['en-GB'], { type: 'region' }); return c === 'GB' ? 'UK' : regionNames.of(c); } catch (e) { return code.toUpperCase(); }
  }
  function linkProblem(url) {
    if (!/^https?:\/\//i.test(url)) return 'proto';
    if (SECURE_PAGE && /^http:/i.test(url)) return 'http';
    if (/\.ts(\?|$)/i.test(url) && !/\.m3u8/i.test(url)) return 'ts';
    if (/\.mpd(\?|$)/i.test(url) && !(window.ManagedMediaSource || window.MediaSource)) return 'dash';
    return '';
  }
  const NP_TEXT = {
    http: 'It isn’t on a secure (https) link, and iPhone web apps can only play secure links.',
    opts: 'It needs extra settings that only the PC version can send.',
    ts: 'It’s in a format iPhone can’t play (MPEG-TS).',
    dash: 'It’s in a format this iPhone can’t play. Updating to iOS 17.1 or newer may help.',
    proto: 'It uses a kind of link web apps can’t open.'
  };
  function splitInf(line) {
    const body = line.slice(line.indexOf(':') + 1);
    let q = false;
    for (let i = 0; i < body.length; i++) {
      if (body[i] === '"') q = !q;
      else if (body[i] === ',' && !q) return [body.slice(0, i), body.slice(i + 1)];
    }
    return [body, ''];
  }
  function parseM3U(text, list) {
    const lines = String(text).replace(/^﻿/, '').split(/\r?\n/);
    const byCountry = /\/categories\//.test(list.url || '');
    const out = [], byKey = {};
    let cur = null, hidden = 0, entries = 0;
    for (let raw of lines) {
      const l = raw.trim();
      if (!l) continue;
      if (/^#EXTINF/i.test(l)) {
        const [head, name] = splitInf(l);
        const a = {};
        head.replace(/([\w-]+)="([^"]*)"/g, (m, k, v) => { a[k.toLowerCase()] = v; });
        cur = { a: a, name: (name || a['tvg-name'] || '').trim(), opts: false };
      } else if (/^#EXTVLCOPT:/i.test(l) || /^#KODIPROP:/i.test(l)) {
        if (cur && /http-(referrer|user-agent|origin)|license/i.test(l)) cur.opts = true;
      } else if (/^#EXTGRP:/i.test(l)) {
        if (cur && !cur.a['group-title']) cur.a['group-title'] = l.slice(8).trim();
      } else if (l[0] !== '#') {
        const c = cur || { a: {}, name: l.split('/').pop().split('?')[0], opts: false };
        cur = null;
        entries++;
        const notes = [];
        let n = c.name.replace(/\[([^\]]*)\]/g, (m, x) => { notes.push(x.trim()); return ' '; })
          .replace(/\s*\((\d{3,4}[pi]|\d+k)\)/gi, ' ').replace(/\s+/g, ' ').trim() || 'Channel';
        if (list.free && isPayTv(n)) { hidden++; continue; }
        const tvg = (c.a['tvg-id'] || '').trim();
        let g = (c.a['group-title'] || '').split(';')[0].trim();
        if (byCountry) { const m = /\.([a-z]{2})(@|$)/i.exec(tvg); if (m) g = countryName(m[1]); }
        if (!g || /^undefined$/i.test(g)) g = 'Other';
        const key = list.id + '|' + (tvg ? tvg.split('@')[0].toLowerCase() : normName(n) || n);
        const np = c.opts ? 'opts' : linkProblem(l);
        if (np === 'proto') continue;
        let ch = byKey[key];
        if (!ch) {
          ch = byKey[key] = { k: key, n: n, g: g, l: c.a['tvg-logo'] || '', u: [], note: notes.filter((x) => !/geo/i.test(x)).join(', '), geo: notes.some((x) => /geo/i.test(x)), alt: (tvg ? tvg.split('@')[0].toLowerCase() : '') || normName(n), list: list.id };
          out.push(ch);
        }
        if (!ch.u.some((x) => x.url === l)) ch.u.push({ url: l, np: np });
      }
    }
    out.forEach(finishChannel);
    return { items: out, hidden: hidden, entries: entries };
  }
  function finishChannel(ch) {
    ch.u.sort((a, b) => (a.np ? 1 : 0) - (b.np ? 1 : 0));
    ch.ok = ch.u.some((x) => !x.np);
    ch.np = ch.ok ? '' : ch.u[0].np;
  }

  // ---------- Xtream Codes logins ----------
  const enc = encodeURIComponent;
  function xtFromUrl(url) {
    let u;
    try { u = new URL(url); } catch (e) { return null; }
    const q = {};
    u.searchParams.forEach((v, k) => { q[k.toLowerCase()] = v; });
    if (!q.username || !q.password || !/\/(get|player_api|panel_api)\.php$/i.test(u.pathname)) return null;
    return { base: u.origin + u.pathname.replace(/\/[^/]*$/, ''), user: q.username, pass: q.password };
  }
  function xtFromParts(server, user, pass) {
    let s = String(server || '').trim();
    user = String(user || '').trim();
    pass = String(pass || '').trim();
    if (!s) return null;
    if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
    const fromLink = xtFromUrl(s);
    if (fromLink) return fromLink;
    if (!user || !pass) return null;
    let u;
    try { u = new URL(s); } catch (e) { return null; }
    return { base: u.origin + u.pathname.replace(/\/(get|player_api|panel_api)\.php$/i, '').replace(/\/+$/, ''), user: user, pass: pass };
  }
  // "Server: http://host:8080  Username: abc  Password: xyz", as providers send it
  function xtFromText(t) {
    t = String(t || '');
    if (t.length > 3000) return null;
    const server = /(?:server|host|url|portal|dns|address|domain)(?:\s*url)?\s*[:=]\s*((?:https?:\/\/)?[^\s,;]+)/i.exec(t);
    const user = /user(?:\s*name)?\s*[:=]\s*([^\s,;]+)/i.exec(t);
    const pass = /pass(?:word)?\s*[:=]\s*([^\s,;]+)/i.exec(t);
    if (!server || !user || !pass) return null;
    return xtFromParts(server[1], user[1], pass[1]);
  }
  function xtApi(base, x, action) { return base + '/player_api.php?username=' + enc(x.user) + '&password=' + enc(x.pass) + (action ? '&action=' + action : ''); }
  // On a secure page an http server can't be reached at all, so try the same server's secure addresses.
  function xtBases(base) {
    if (!SECURE_PAGE || /^https:/i.test(base)) return [base];
    const u = new URL(base), path = u.pathname.replace(/\/+$/, '');
    const out = [];
    if (u.port && u.port !== '80') out.push('https://' + u.hostname + ':' + u.port + path);
    out.push('https://' + u.hostname + path);
    return out;
  }
  async function xtLogin(x) {
    let last = null;
    for (const b of xtBases(x.base)) {
      try {
        const r = await fetchT(xtApi(b, x), 15000);
        const j = await r.json().catch(() => null);
        if (!j || typeof j !== 'object' || !j.user_info) { last = { notXtream: true, base: b }; continue; }
        return { base: b, j: j };
      } catch (e) { last = e; last.base = b; if (e.status) break; }
    }
    throw xtError(x, last);
  }
  function xtError(x, e) {
    const http = SECURE_PAGE && /^http:/i.test(x.base);
    const tried = xtBases(x.base).join(' and ');
    if (e && e.notXtream) return { title: 'Not an Xtream server', detail: hostOf(e.base) + ' answered, but not like an Xtream server. Check the server address with your provider. It usually looks like http://name.com:8080' };
    if (e && (e.status === 401 || e.status === 403)) return { title: 'Login refused', detail: 'The server refused this username and password, or it blocks this kind of connection. Check the login with your provider.' };
    if (e && e.status === 404) return { title: 'Not an Xtream server address', detail: 'There’s no Xtream login page at ' + hostOf(e.base) + '. Check the address and port number with your provider.' };
    if (e && e.status) return { title: 'The server had a problem', detail: hostOf(e.base) + ' answered with error ' + e.status + '. Try again later.' };
    if (http) return { title: 'This provider uses a plain (http) address', detail: 'iPhone web apps can only connect to secure (https) addresses. Suhedoor TV tried ' + tried + ' and the provider didn’t answer there. Ask your provider for an https address, or use this login in the PC version.' };
    return { title: 'Couldn’t reach the provider', detail: e && e.timeout ? hostOf(x.base) + ' didn’t answer in time.' : hostOf(x.base) + ' couldn’t be reached, or it doesn’t let web apps read its channel list. Check the address, or use this login in the PC version.' };
  }
  function xtAccount(j) {
    const ui = j.user_info || {};
    if (String(ui.auth) === '0') return { ok: false, error: { title: 'Wrong username or password', detail: 'The provider says this login isn’t valid. Usernames and passwords are case-sensitive.' } };
    const status = String(ui.status || ''), exp = +ui.exp_date || 0;
    const until = exp ? new Date(exp * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    if (/expired/i.test(status) || (exp && exp < Date.now() / 1000)) return { ok: false, error: { title: 'Account expired', detail: 'This account expired' + (until ? ' on ' + until : '') + '. It needs renewing with the provider.' } };
    if (status && !/^active$/i.test(status)) return { ok: false, error: { title: 'Account ' + status.toLowerCase(), detail: 'The provider says this account is “' + status + '”.' } };
    const max = +ui.max_connections || 0, act = +ui.active_cons || 0;
    const line = 'Account active' + (until ? ' until ' + until : '') + (max ? ' · ' + act + ' of ' + max + ' connection' + (max > 1 ? 's' : '') + ' in use' : '');
    return { ok: true, line: line, formats: Array.isArray(ui.allowed_output_formats) ? ui.allowed_output_formats : [], full: max && act >= max };
  }
  async function loadXtream(list) {
    const x = list.x;
    const login = await xtLogin(x);
    const acc = xtAccount(login.j);
    if (!acc.ok) throw acc.error;
    x.base = login.base;
    let cats = [];
    try { cats = await (await fetchT(xtApi(x.base, x, 'get_live_categories'), 30000)).json(); } catch (e) { cats = []; }
    let streams;
    try { streams = await (await fetchT(xtApi(x.base, x, 'get_live_streams'), 90000)).json(); } catch (e) { throw xtError(x, e); }
    const catName = {};
    (Array.isArray(cats) ? cats : []).forEach((c) => { catName[String(c.category_id)] = c.category_name; });
    const ext = acc.formats.length && acc.formats.indexOf('m3u8') < 0 ? 'ts' : 'm3u8';
    const items = (Array.isArray(streams) ? streams : []).filter((s) => s && s.stream_id != null).map((s) => {
      const url = x.base + '/live/' + enc(x.user) + '/' + enc(x.pass) + '/' + s.stream_id + '.' + ext;
      const n = String(s.name || 'Channel ' + s.stream_id).trim();
      const ch = { k: list.id + '|' + s.stream_id, n: n, g: (catName[String(s.category_id)] || 'Other').trim(), l: s.stream_icon || '', u: [{ url: url, np: ext === 'ts' ? 'ts' : linkProblem(url) }], note: '', alt: normName(n), list: list.id, xt: 1 };
      finishChannel(ch);
      return ch;
    });
    if (!items.length) throw { title: 'No live channels', detail: 'The account has no live TV channels.' };
    list.acct = acc.line + (acc.full ? ' · all connections in use right now' : '');
    return { items: items, hidden: 0, entries: items.length };
  }

  // ---------- loading and refreshing lists ----------
  const DATA = {};      // list id -> channels
  let CH = [], VIS = [], BYK = {}, ALT = {}, GROUPS = [];
  const loading = {};
  function listError(e, list) {
    if (e && e.title) return e;
    if (e && e.status) return { title: 'The list couldn’t be downloaded', detail: hostOf(list.url) + ' answered with error ' + e.status + '.' };
    if (SECURE_PAGE && /^http:/i.test(list.url || '')) return { title: 'This link isn’t secure (http)', detail: 'iPhone web apps can only read secure (https) links. Save the file to your phone and use “Add a playlist file”, or use the PC version.' };
    return { title: 'The list couldn’t be read', detail: e && e.timeout ? hostOf(list.url) + ' didn’t answer in time.' : hostOf(list.url) + ' doesn’t let web apps read it, or it couldn’t be reached. Save the file to your phone and use “Add a playlist file”, or use the PC version.' };
  }
  async function fetchList(list) {
    if (list.type === 'xtream') return loadXtream(list);
    if (list.type === 'file') throw { title: 'Saved file', detail: '' };
    const r = await fetchT(list.url, 45000);
    const text = await r.text();
    const res = parseM3U(text, list);
    if (!res.entries) throw { title: 'No channels found', detail: 'The link worked, but it isn’t a playlist the app can read.' };
    return res;
  }
  async function refreshList(list, quiet) {
    if (loading[list.id]) return loading[list.id];
    loading[list.id] = (async () => {
      try {
        const res = await fetchList(list);
        DATA[list.id] = res.items;
        Object.assign(list, { n: res.items.length, pc: res.items.filter((c) => !c.ok).length, hid: res.hidden, at: Date.now(), err: null });
        await DB.set('ch:' + list.id, res.items);
      } catch (e) {
        list.err = listError(e, list);
        if (!quiet) toast(list.name + ': ' + list.err.title);
      } finally {
        delete loading[list.id];
        save();
        rebuild();
        renderAll();
      }
    })();
    return loading[list.id];
  }
  async function loadLists() {
    await Promise.all(S.lists.map(async (l) => { const items = await DB.get('ch:' + l.id); if (Array.isArray(items)) DATA[l.id] = items; }));
    rebuild();
    renderAll();
    S.lists.forEach((l) => {
      if (!l.on || l.type === 'file') return;
      if (!DATA[l.id] || !l.at || Date.now() - l.at > 6 * 3600 * 1000) refreshList(l, !!DATA[l.id]);
    });
  }
  function rebuild() {
    CH = [];
    S.lists.forEach((l) => { if (l.on && DATA[l.id]) CH = CH.concat(DATA[l.id]); });
    VIS = CH.filter((c) => c.ok || S.showPc);
    BYK = {}; ALT = {};
    VIS.forEach((c, i) => { c.num = i + 1; BYK[c.k] = c; });
    CH.forEach((c) => { if (c.alt) (ALT[c.alt] = ALT[c.alt] || []).push(c); });
    const cnt = {};
    VIS.forEach((c) => { cnt[c.g] = (cnt[c.g] || 0) + 1; });
    GROUPS = Object.keys(cnt).sort((a, b) => (a === 'Other') - (b === 'Other') || cnt[b] - cnt[a] || a.localeCompare(b)).map((g) => [g, cnt[g]]);
  }

  // ======================================================================
  // Lists on screen (only the rows in view are drawn, so 10,000 channels scroll smoothly)
  // ======================================================================
  const ROW = 64;
  function VList(scroller, host, render) {
    const v = { items: [], a: -1, b: -1 };
    function draw(force) {
      const n = v.items.length;
      host.style.height = n * ROW + 'px';
      if (!n) { host.innerHTML = ''; v.a = v.b = -1; return; }
      const top = host.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      const vh = scroller.clientHeight || window.innerHeight;
      const a = Math.max(0, Math.floor(-top / ROW) - 6), b = Math.min(n, Math.ceil((vh - top) / ROW) + 6);
      if (!force && a === v.a && b === v.b) return;
      v.a = a; v.b = b;
      let h = '';
      for (let i = a; i < b; i++) h += render(v.items[i], i, 'top:' + i * ROW + 'px');
      host.innerHTML = h;
    }
    let raf = 0;
    scroller.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); }, { passive: true });
    window.addEventListener('resize', () => draw(true));
    v.set = (items) => { v.items = items; draw(true); };
    v.draw = () => draw(true);
    return v;
  }
  function initials(n) { return String(n).replace(/[^A-Za-z0-9 ]/g, '').split(' ').filter(Boolean).slice(0, 3).map((w) => w[0]).join('').toUpperCase() || 'TV'; }
  function logo(c, cls) {
    const ini = esc(initials(c.n));
    return '<div class="' + cls + '">' + (c.l ? '<img loading="lazy" src="' + esc(c.l) + '" alt="' + ini + '" onerror="this.parentNode.textContent=this.alt">' : ini) + '</div>';
  }
  function isFav(c) { return S.favs.indexOf(c.k) >= 0; }
  function failedRecently(c) { const t = S.fail[c.k]; return t && Date.now() - t < 24 * 3600 * 1000; }
  function rowHtml(c, i, pos) {
    let sub = c.g, bad = false;
    if (!c.ok) { sub = 'Needs the PC version'; bad = true; }
    else if (failedRecently(c)) { sub = 'Didn’t play last time · ' + c.g; bad = true; }
    else if (c.note) sub += ' · ' + c.note;
    const playing = P.ch === c && !$('player').classList.contains('off');
    return '<div class="row' + (playing ? ' playing' : '') + (c.ok ? '' : ' dim') + '" data-i="' + i + '" style="' + pos + '">' + logo(c, 'lg') +
      '<div class="t"><div class="n"><small>' + c.num + '</small>' + esc(c.n) + '</div><div class="s' + (bad ? ' bad' : '') + '">' + esc(sub) + '</div></div>' +
      '<button class="star' + (isFav(c) ? ' on' : '') + '" data-star="' + i + '" aria-label="Favourite"><svg><use href="#i-star"/></svg></button></div>';
  }
  function bindList(v, getCtx) {
    v.host = v.host || null;
    return (e) => {
      const st = e.target.closest('[data-star]');
      if (st) { toggleFav(v.items[+st.getAttribute('data-star')]); return; }
      const r = e.target.closest('.row');
      if (!r) return;
      const c = v.items[+r.getAttribute('data-i')];
      if (!c) return;
      if (!c.ok) { toast(c.n + ' needs the PC version. ' + NP_TEXT[c.np]); return; }
      const ctx = getCtx();
      openPlayer(c, ctx.items, ctx.label);
    };
  }
  function toggleFav(c) {
    if (!c) return;
    const i = S.favs.indexOf(c.k);
    if (i >= 0) S.favs.splice(i, 1); else S.favs.push(c.k);
    save();
    toast(i >= 0 ? 'Removed from favourites' : 'Added to favourites', 1800);
    renderChannels();
    chV.draw(); srV.draw(); pmV.draw();
    renderPlayerInfo();
  }

  // ---------- Channels tab ----------
  const chV = VList($('chScroll'), $('chList'), rowHtml);
  function favList() { return S.favs.map((k) => BYK[k]).filter(Boolean); }
  function groupItems(g) {
    if (g === 'fav') return { items: favList(), label: 'Your favourites' };
    if (g === '*' || !g) return { items: VIS, label: 'All channels' };
    return { items: VIS.filter((c) => c.g === g), label: 'More in ' + g };
  }
  function renderChannels() {
    const favs = favList();
    if (S.group === 'fav' && !favs.length) S.group = '*';
    if (S.group !== '*' && S.group !== 'fav' && !GROUPS.some((x) => x[0] === S.group)) S.group = '*';
    let h = '<button class="chip' + (S.group === '*' ? ' on' : '') + '" data-g="*">All<i>' + VIS.length + '</i></button>';
    if (favs.length) h += '<button class="chip' + (S.group === 'fav' ? ' on' : '') + '" data-g="fav">★ Favourites<i>' + favs.length + '</i></button>';
    GROUPS.forEach((x) => { h += '<button class="chip' + (S.group === x[0] ? ' on' : '') + '" data-g="' + esc(x[0]) + '">' + esc(x[0]) + '<i>' + x[1] + '</i></button>'; });
    $('chips').innerHTML = VIS.length ? h : '';
    const last = BYK[S.last];
    $('cont').innerHTML = last ? '<button class="cont" id="contBtn">' + logo(last, 'thumb') + '<div class="t"><div class="k">Continue watching</div><div class="n">' + esc(last.n) + '</div><div class="s">' + esc(last.g) + '</div></div><div class="play"><svg><use href="#i-play"/></svg></div></button>' : '';
    chV.set(groupItems(S.group).items);
    const busy = Object.keys(loading).length;
    const on = S.lists.filter((l) => l.on);
    let empty = '';
    if (!VIS.length) {
      if (busy) empty = '<span class="spin" style="border-color:#dde3ea;border-top-color:#16a34a"></span><br>Getting your channels…';
      else if (!on.length) empty = '<b>No channel lists switched on.</b><br>Add or switch one on in Settings.';
      else { const errs = on.filter((l) => l.err); empty = errs.length ? '<b>' + esc(errs[0].err.title) + '</b><br>' + esc(errs[0].err.detail) : 'No channels yet. Add a list in Settings.'; }
    }
    $('chEmpty').innerHTML = empty;
  }
  $('chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-g]');
    if (!b) return;
    S.group = b.getAttribute('data-g');
    save();
    renderChannels();
    const listTop = $('chList').offsetTop - 8;
    if ($('chScroll').scrollTop > listTop) $('chScroll').scrollTop = listTop;
  });
  $('chList').addEventListener('click', bindList(chV, () => groupItems(S.group)));
  $('cont').addEventListener('click', () => {
    const c = BYK[S.last];
    if (!c) return;
    const ctx = VIS.filter((x) => x.g === c.g);
    openPlayer(c, ctx, 'More in ' + c.g);
  });

  // ---------- Search tab ----------
  const srV = VList($('srScroll'), $('srList'), rowHtml);
  let srT = 0, srItems = [];
  function runSearch() {
    const q = normName($('srInput').value.trim()) || $('srInput').value.trim().toLowerCase();
    if (!q) { srItems = []; srV.set([]); $('srEmpty').innerHTML = VIS.length ? 'Type part of a channel’s name.' : ''; return; }
    srItems = VIS.filter((c) => c.n.toLowerCase().indexOf(q) >= 0 || normName(c.n).indexOf(q) >= 0).slice(0, 500);
    srV.set(srItems);
    $('srEmpty').innerHTML = srItems.length ? '' : 'No channels match “' + esc($('srInput').value.trim()) + '”.';
  }
  $('srInput').addEventListener('input', () => { clearTimeout(srT); srT = setTimeout(runSearch, 150); });
  $('srInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('srInput').blur(); });
  $('srList').addEventListener('click', bindList(srV, () => ({ items: srItems, label: 'Search results' })));

  // ---------- tabs ----------
  let TAB = 'Channels';
  function showTab(t) {
    TAB = t;
    document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('on', b.getAttribute('data-tab') === t));
    document.querySelectorAll('.scr').forEach((s) => s.classList.toggle('show', s.id === 'scr' + t));
    if (t === 'Channels') chV.draw();
    if (t === 'Search') { srV.draw(); if (!$('srInput').value) $('srEmpty').innerHTML = VIS.length ? 'Type part of a channel’s name.' : ''; }
    if (t === 'Live') loadLive();
    if (t === 'Settings') renderLists();
  }
  $('tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) showTab(b.getAttribute('data-tab')); });
  function renderAll() {
    renderChannels();
    if (TAB === 'Search') runSearch();
    renderLists();
    if (!$('player').classList.contains('off')) pmV.draw();
  }

  // ======================================================================
  // Player
  // ======================================================================
  const V = $('video');
  const NATIVE_HLS = !!V.canPlayType('application/vnd.apple.mpegurl');
  const P = { ch: null, ctx: [], label: '', url: '', tried: {}, copies: 0, hls: null, shaka: null, timer: 0, stallT: 0, stallTries: 0, ok: false, ovT: 0, hist: false };
  const pmV = VList($('pMoreScroll'), $('pMore'), rowHtml);
  const scripts = {};
  function loadScript(src) {
    if (!scripts[src]) scripts[src] = new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => { delete scripts[src]; rej(new Error('script')); }; document.head.appendChild(s); });
    return scripts[src];
  }
  function setMsg(html) { $('pMsg').innerHTML = html; }
  function setState(t, bad) { const e = $('pState'); e.textContent = t; e.classList.toggle('bad', !!bad); }
  function stopEngine() {
    clearTimeout(P.timer); clearTimeout(P.stallT);
    if (P.hls) { try { P.hls.destroy(); } catch (e) {} P.hls = null; }
    if (P.shaka) { try { P.shaka.destroy(); } catch (e) {} P.shaka = null; }
    // Letting go of the old stream first matters for Xtream accounts with one connection.
    V.removeAttribute('src');
    try { V.load(); } catch (e) {}
  }
  function copiesOf(ch) {
    const out = [];
    ch.u.forEach((x) => { if (!x.np) out.push(x.url); });
    (ALT[ch.alt] || []).forEach((o) => { if (o !== ch && o.ok) o.u.forEach((x) => { if (!x.np && out.indexOf(x.url) < 0) out.push(x.url); }); });
    return out;
  }
  function openPlayer(ch, ctx, label) {
    P.ctx = ctx && ctx.length ? ctx : VIS;
    P.label = label || 'All channels';
    $('player').classList.remove('off', 'zap');
    if (!P.hist) { history.pushState({ sdPlayer: 1 }, ''); P.hist = true; }
    startChannel(ch);
    $('pMoreT').textContent = P.label;
    pmV.set(P.ctx);
    const i = P.ctx.indexOf(ch);
    if (i >= 0) $('pMoreScroll').scrollTop = Math.max(0, i * ROW - ROW);
    showOv();
  }
  function startChannel(ch) {
    stopEngine();
    P.ch = ch; P.tried = {}; P.ok = false; P.stallTries = 0;
    S.last = ch.k; save();
    P.copies = copiesOf(ch).length;
    renderPlayerInfo();
    pmV.draw();
    tryNext();
  }
  function renderPlayerInfo() {
    const c = P.ch;
    if (!c) return;
    $('pNum').textContent = c.num || '';
    $('pName').textContent = c.n;
    const lst = S.lists.filter((l) => l.id === c.list)[0];
    $('pMeta').textContent = c.g + (lst ? ' · ' + lst.name : '') + (c.note ? ' · ' + c.note : '');
    $('aFav').classList.toggle('on', isFav(c));
    $('aFav').querySelector('span').textContent = isFav(c) ? 'Favourite' : 'Add to fav.';
    $('aCopy').disabled = P.copies < 2;
  }
  function tryNext() {
    const all = copiesOf(P.ch);
    const left = all.filter((u) => !P.tried[u]);
    if (!left.length) return giveUp();
    const url = left[0];
    P.tried[url] = 1;
    const n = all.length - left.length + 1;
    setState(n > 1 ? 'Trying another copy (' + n + ' of ' + all.length + ')…' : 'Connecting…');
    setMsg('<span class="spin"></span>');
    $('pLive').classList.add('off');
    playUrl(url);
  }
  function playUrl(url) {
    stopEngine();
    P.url = url;
    P.timer = setTimeout(() => { if (!P.ok) failed('timeout'); }, 20000);
    if (/\.mpd(\?|$)/i.test(url)) {
      V.disableRemotePlayback = true;
      loadScript('vendor/shaka-player.compiled.js').then(() => {
        if (P.url !== url) return;
        window.shaka.polyfill.installAll();
        if (!window.shaka.Player.isBrowserSupported()) return failed('format');
        const pl = P.shaka = new window.shaka.Player();
        pl.addEventListener('error', () => failed('error'));
        return pl.attach(V).then(() => pl.load(url)).then(() => V.play()).catch((e) => { if (P.url === url) failed(e && e.name === 'NotAllowedError' ? 'gesture' : 'error'); });
      }, () => failed('error'));
      return;
    }
    V.disableRemotePlayback = false;
    if (NATIVE_HLS) {
      V.src = url;
      const p = V.play();
      if (p && p.catch) p.catch((e) => { if (e && e.name === 'NotAllowedError' && P.url === url) askTap(); });
      return;
    }
    loadScript('vendor/hls.min.js').then(() => {
      if (P.url !== url) return;
      if (!window.Hls || !window.Hls.isSupported()) { V.src = url; V.play().catch(() => {}); return; }
      const h = P.hls = new window.Hls({ liveSyncDurationCount: 4, maxBufferLength: 30, manifestLoadingMaxRetry: 2, fragLoadingMaxRetry: 4 });
      h.on(window.Hls.Events.ERROR, (ev, d) => {
        if (!d.fatal) return;
        if (d.type === window.Hls.ErrorTypes.MEDIA_ERROR && !P.mediaRecovered) { P.mediaRecovered = true; h.recoverMediaError(); return; }
        failed('error');
      });
      h.loadSource(url);
      h.attachMedia(V);
      V.play().catch((e) => { if (e && e.name === 'NotAllowedError' && P.url === url) askTap(); });
    }, () => failed('error'));
  }
  function askTap() {
    clearTimeout(P.timer);
    setMsg('<b>Tap to start</b><div class="bt"><button class="g" data-pm="play">▶ Play</button></div>');
  }
  function failed(why) {
    if (!P.ch || !P.url) return;
    clearTimeout(P.timer); clearTimeout(P.stallT);
    P.ok = false;
    tryNext(why);
  }
  function giveUp() {
    stopEngine();
    const c = P.ch;
    S.fail[c.k] = Date.now();
    save();
    let why;
    if (!c.ok) why = NP_TEXT[c.np];
    else if (c.geo) why = 'It’s only available in its home country, so it may be blocked here.';
    else if (c.xt) why = 'The provider didn’t send the channel. If you’re watching on another device, all of the account’s connections may be in use.';
    else why = 'It isn’t responding. Free channels go off air or move from time to time.';
    setState('Not playing', true);
    setMsg('<b>' + esc(c.n) + ' isn’t playing</b>' + esc(why) + '<div class="bt"><button data-pm="retry">Try again</button><button class="g" data-pm="next">Next channel</button></div>');
    $('ov').classList.remove('hide');
    chV.draw();
  }
  V.addEventListener('playing', () => {
    clearTimeout(P.timer); clearTimeout(P.stallT);
    if (!P.ch) return;
    P.ok = true;
    setMsg('');
    setState(P.copies > 1 && Object.keys(P.tried).length > 1 ? 'Playing (another copy)' : 'Playing');
    $('pLive').classList.remove('off');
    if (S.fail[P.ch.k]) { delete S.fail[P.ch.k]; save(); }
    hideOvSoon();
  });
  V.addEventListener('waiting', () => {
    if (!P.ok) return;
    clearTimeout(P.stallT);
    P.stallT = setTimeout(() => {
      // Stuck for 20 seconds: reconnect once, then move to another copy.
      if (P.stallTries++ < 1) { setState('Reconnecting…'); setMsg('<span class="spin"></span>'); P.ok = false; playUrl(P.url); }
      else failed('stall');
    }, 20000);
  });
  V.addEventListener('error', () => { if (P.url && V.getAttribute('src')) failed('error'); });
  function closePlayer() {
    stopEngine();
    P.url = ''; P.ch = null;
    $('player').classList.add('off');
    setMsg('');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    renderChannels();
  }
  window.addEventListener('popstate', () => { if (P.hist) { P.hist = false; closePlayer(); } });
  function back() { if (P.hist) history.back(); else closePlayer(); }
  function zap(d) {
    const ctx = P.ctx.filter((c) => c.ok);
    if (!ctx.length) return;
    let i = ctx.indexOf(P.ch);
    i = (i + d + ctx.length) % ctx.length;
    startChannel(ctx[i]);
    showOv();
  }
  function goFull() {
    const box = $('vbox');
    if (document.fullscreenEnabled && box.requestFullscreen) { box.requestFullscreen().catch(() => {}); return; }
    if (V.webkitEnterFullscreen) { try { V.webkitEnterFullscreen(); return; } catch (e) {} }
    toast('Turn your phone sideways for a bigger picture.');
  }
  function showOv() { $('ov').classList.remove('hide'); hideOvSoon(); }
  function hideOvSoon() { clearTimeout(P.ovT); P.ovT = setTimeout(() => { if (P.ok && !$('player').classList.contains('zap')) $('ov').classList.add('hide'); }, 4000); }
  $('vbox').addEventListener('click', (e) => {
    const pm = e.target.closest('[data-pm]');
    if (pm) {
      const a = pm.getAttribute('data-pm');
      if (a === 'play') { setMsg('<span class="spin"></span>'); P.timer = setTimeout(() => { if (!P.ok) failed('timeout'); }, 20000); V.play().catch(() => askTap()); }
      if (a === 'retry') startChannel(P.ch);
      if (a === 'next') zap(1);
      return;
    }
    const b = e.target.closest('.ovb');
    if (!b) { if ($('ov').classList.contains('hide')) showOv(); else if (P.ok) $('ov').classList.add('hide'); return; }
    hideOvSoon();
    if (b.id === 'pBack') back();
    else if (b.id === 'pPrev') zap(-1);
    else if (b.id === 'pNext') zap(1);
    else if (b.id === 'pFull') goFull();
    else if (b.id === 'pList') { $('player').classList.toggle('zap'); if ($('player').classList.contains('zap')) pmV.draw(); }
  });
  $('aFav').addEventListener('click', () => toggleFav(P.ch));
  $('aRe').addEventListener('click', () => { if (P.ch) startChannel(P.ch); });
  $('aCopy').addEventListener('click', () => {
    if (!P.ch) return;
    const all = copiesOf(P.ch);
    if (all.length < 2) return;
    const left = all.filter((u) => !P.tried[u]);
    if (!left.length) P.tried = {};
    P.ok = false;
    tryNext();
  });
  $('aFull').addEventListener('click', goFull);
  $('pMore').addEventListener('click', bindList(pmV, () => ({ items: P.ctx, label: P.label })));
  $('pMore').addEventListener('click', () => { if ($('player').classList.contains('zap')) setTimeout(() => $('player').classList.remove('zap'), 150); });
  document.addEventListener('visibilitychange', () => {
    // Back from another app: live streams go stale while paused, so start again.
    if (document.visibilityState === 'visible' && P.ch && P.ok && V.paused && !$('player').classList.contains('off')) startChannel(P.ch);
  });

  // ======================================================================
  // Live sports (scores from ESPN's free public feed, straight from the phone)
  // ======================================================================
  const SPORTS = 'https://site.api.espn.com/apis/site/v2/sports/';
  const LEAGUES = [
    ['soccer/eng.1', 'Premier League', 1], ['soccer/uefa.champions', 'Champions League', 1], ['soccer/eng.fa', 'FA Cup', 1],
    ['soccer/eng.league_cup', 'Carabao Cup', 1], ['soccer/uefa.europa', 'Europa League', 1], ['soccer/uefa.europa.conf', 'Conference League', 1],
    ['soccer/eng.2', 'Championship', 1], ['soccer/sco.1', 'Scottish Premiership', 1], ['soccer/eng.w.1', 'Women’s Super League', 1],
    ['soccer/esp.1', 'LaLiga', 1], ['soccer/ita.1', 'Serie A', 1], ['soccer/ger.1', 'Bundesliga', 1], ['soccer/fra.1', 'Ligue 1', 1],
    ['soccer/uefa.nations', 'Nations League', 1], ['soccer/fifa.friendly', 'International friendly', 1],
    ['racing/f1', 'Formula 1', 0], ['mma/ufc', 'UFC', 0], ['basketball/nba', 'NBA', 1], ['football/nfl', 'NFL', 0]
  ];
  const LIVE = { data: null, at: 0, busy: null, timer: 0 };
  function ymd(t) { const d = new Date(t); return d.getUTCFullYear() + String(d.getUTCMonth() + 1).padStart(2, '0') + String(d.getUTCDate()).padStart(2, '0'); }
  function team(c) {
    const t = c.team || c.athlete || {};
    return { name: t.displayName || t.name || '', short: t.shortDisplayName || t.displayName || t.name || '', score: c.score != null && typeof c.score !== 'object' ? String(c.score) : '' };
  }
  function normEvent(ev, lg, rank) {
    const comp = (ev.competitions || [])[0] || {};
    const st = (ev.status && ev.status.type) || (comp.status && comp.status.type) || {};
    const cs = comp.competitors || [];
    let home = null, away = null;
    if (cs.length === 2 && cs[0].team && cs[1].team) {
      const h = cs.filter((c) => c.homeAway === 'home')[0] || cs[0];
      home = team(h); away = team(cs[0] === h ? cs[1] : cs[0]);
    }
    return {
      id: lg[0] + ':' + ev.id, league: lg[1], rank: rank,
      state: st.state === 'in' || st.state === 'post' ? st.state : 'pre',
      start: Date.parse(ev.date || comp.date || '') || 0,
      detail: String(st.shortDetail || st.detail || ''), name: String(ev.name || ev.shortName || ''),
      venue: (comp.venue && comp.venue.fullName) || '', home: home, away: away
    };
  }
  async function fetchLive() {
    const now = Date.now();
    const dates = ymd(now - 6 * 3600e3) + '-' + ymd(now + 30 * 3600e3);
    let fails = 0;
    const lists = await Promise.all(LEAGUES.map((lg, rank) => fetchT(SPORTS + lg[0] + '/scoreboard' + (lg[2] ? '?dates=' + dates : ''), 12000)
      .then((r) => r.json()).then((j) => (j.events || []).map((ev) => normEvent(ev, lg, rank))).catch(() => { fails++; return []; })));
    const seen = {};
    let evs = [].concat.apply([], lists).filter((e) => {
      if (seen[e.id]) return false;
      seen[e.id] = 1;
      if (e.state === 'in') return true;
      if (e.state === 'pre') return e.start > now - 3 * 3600e3 && e.start < now + 30 * 3600e3;
      return e.start > now - 6 * 3600e3;
    });
    const order = { in: 0, pre: 1, post: 2 };
    evs.sort((a, b) => order[a.state] - order[b.state] || (a.state === 'post' ? b.start - a.start : a.start - b.start) || a.rank - b.rank);
    return { events: evs, error: fails === LEAGUES.length };
  }
  function loadLive(force) {
    const anyLive = LIVE.data && LIVE.data.events.some((e) => e.state === 'in');
    if (!force && LIVE.data && Date.now() - LIVE.at < (anyLive ? 60e3 : 300e3)) { renderLive(); return Promise.resolve(); }
    if (LIVE.busy) return LIVE.busy;
    if (!LIVE.data) renderLive();
    LIVE.busy = fetchLive().then((d) => {
      if (!(d.error && LIVE.data)) { LIVE.data = d; LIVE.at = Date.now(); }
    }).finally(() => { LIVE.busy = null; renderLive(); });
    return LIVE.busy;
  }
  function kickoff(t) {
    const d = new Date(t), now = new Date();
    const hm = clock(t);
    if (d.toDateString() === now.toDateString()) return hm;
    if (d.toDateString() === new Date(now.getTime() + 864e5).toDateString()) return 'Tomorrow ' + hm;
    return d.toLocaleDateString('en-GB', { weekday: 'short' }) + ' ' + hm;
  }
  function pill(e) {
    if (e.state === 'in') return '<span class="pill live">LIVE' + (e.detail ? ' · ' + esc(e.detail) : '') + '</span>';
    if (e.state === 'pre') return '<span class="pill">' + esc(kickoff(e.start)) + '</span>';
    return '<span class="pill">' + esc(e.detail || 'FT') + '</span>';
  }
  function teams(e) {
    if (!e.home) return '<div class="ttl">' + esc(e.name) + '</div>' + (e.venue ? '<div class="ven">' + esc(e.venue) + '</div>' : '');
    const hs = parseFloat(e.home.score), as = parseFloat(e.away.score), post = e.state === 'post', sc = e.state !== 'pre';
    const line = (t, win) => '<div class="tm' + (win ? ' win' : '') + '"><span>' + esc(t.short || t.name) + '</span><span>' + (sc ? esc(t.score) : '') + '</span></div>';
    return line(e.home, post && hs > as) + line(e.away, post && as > hs);
  }
  function renderLive() {
    const d = LIVE.data;
    const live = d ? d.events.filter((e) => e.state === 'in') : [];
    $('liveBadge').textContent = live.length || '';
    // strip on the Channels tab: what's live, or the next few matches
    let strip = live.slice(0, 10), title = 'Live now';
    if (!strip.length && d) { strip = d.events.filter((e) => e.state === 'pre' && e.start < Date.now() + 8 * 3600e3).slice(0, 6); title = 'Coming up'; }
    $('liveStrip').innerHTML = strip.length ? '<div class="sec"><h2>' + title + '</h2><button data-go="live">See all</button></div><div class="hs">' +
      strip.map((e) => '<button class="mini' + (e.state === 'in' ? '' : ' pre') + '" data-go="live"><div class="top"><span>' + esc(e.league) + '</span>' + pill(e) + '</div>' + teams(e) + '</button>').join('') + '</div>' : '';
    if (!d) { $('liveList').innerHTML = '<div class="empty"><span class="spin" style="border-color:#dde3ea;border-top-color:#16a34a"></span><br>Getting today’s matches…</div>'; $('liveStatus').textContent = ''; return; }
    if (!d.events.length) {
      $('liveList').innerHTML = '<div class="empty">' + (d.error ? '<b>Couldn’t get the scores</b><br>Check your phone’s internet connection.' : 'No big matches on now or coming up today.') + '</div>';
      $('liveStatus').textContent = '';
      return;
    }
    let h = '';
    [['in', 'Live now'], ['pre', 'Coming up'], ['post', 'Just finished']].forEach((sec) => {
      const list = d.events.filter((e) => e.state === sec[0]);
      if (!list.length) return;
      h += '<div class="secl">' + sec[1] + ' <span class="muted">' + list.length + '</span></div>';
      h += list.map((e) => '<div class="lcard' + (e.state === 'in' ? ' isl' : '') + '"><div class="top"><span>' + esc(e.league) + '</span>' + pill(e) + '</div>' + teams(e) + '</div>').join('');
    });
    $('liveList').innerHTML = h;
    $('liveStatus').textContent = 'Scores updated ' + clock(LIVE.at) + '. Scores and times only: the phone version can’t see TV guides, so it can’t say which channel shows each match.';
  }
  $('liveStrip').addEventListener('click', (e) => { if (e.target.closest('[data-go]')) showTab('Live'); });
  setInterval(() => { if (document.visibilityState === 'visible') loadLive(TAB === 'Live'); }, 60e3);

  // ======================================================================
  // Settings
  // ======================================================================
  function msg(id, ok, title, detail) { $(id).className = 'msg' + (ok ? '' : ' bad'); $(id).innerHTML = (title ? '<b>' + esc(title) + '</b>' : '') + esc(detail || ''); }
  function buildSettings() {
    $('setBody').innerHTML =
      '<div class="sh">Your channel lists</div><div id="setLists"></div>' +
      '<div class="note"><button class="btn alt" id="refAll">Refresh all lists</button></div>' +
      '<div class="sh">Add free channels</div>' +
      '<div class="inp"><div class="s">Free channel lists from iptv-org. Paid channels (Sky Sports, TNT, beIN, DAZN and similar) are always left out: those streams aren’t licensed.</div><div class="chips" id="presets"></div></div>' +
      '<div class="sh">Xtream login</div>' +
      '<div class="inp"><div class="s">From your TV provider. You can paste their whole message into the first box. Your login is kept only on this phone.</div>' +
      '<input id="xtS" type="url" placeholder="Server, e.g. https://name.com:8080" autocapitalize="off" autocorrect="off" spellcheck="false">' +
      '<input id="xtU" placeholder="Username" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off">' +
      '<input id="xtP" type="password" placeholder="Password" autocomplete="off">' +
      '<div class="bt"><button class="btn" id="xtGo">Log in and add</button></div><div class="msg" id="mXt"></div></div>' +
      '<div class="sh">Add a playlist</div>' +
      '<div class="inp"><div class="n">Link</div><div class="s">An M3U link from your provider. It has to be a secure (https) link.</div>' +
      '<input id="urlIn" type="url" placeholder="https://…" autocapitalize="off" autocorrect="off" spellcheck="false"><div class="bt"><button class="btn" id="urlGo">Add</button></div><div class="msg" id="mUrl"></div></div>' +
      '<div class="inp"><div class="n">File</div><div class="s">An .m3u file saved on this phone (in Files or iCloud Drive). Use this when a link won’t open here.</div>' +
      '<input id="fileIn" type="file" accept=".m3u,.m3u8,audio/x-mpegurl,application/x-mpegurl,application/vnd.apple.mpegurl,text/plain" style="display:none"><div class="bt"><button class="btn" id="fileGo">Choose a file</button></div><div class="msg" id="mFile"></div></div>' +
      '<div class="sh">Playback</div><div id="setPlay"></div>' +
      '<div class="sh">Opening photo</div><div id="setSplash"></div>' +
      '<div class="inp"><div class="s">Pick a photo for the opening screen. It’s kept only on this phone.</div><input id="photoIn" type="file" accept="image/*" style="display:none">' +
      '<div class="bt"><button class="btn" id="photoGo">Choose photo</button><button class="btn red" id="photoRm">Remove</button><button class="btn alt" id="splashNow">Show it now</button></div></div>' +
      '<div class="sh">Put it on your Home Screen</div>' +
      '<div class="note">In Safari, tap the Share button, then <b>Add to Home Screen</b>. Suhedoor TV then opens full screen like an app. Turn the phone sideways while watching for a full-screen picture.</div>' +
      '<div class="sh">About</div>' +
      '<div class="note">Suhedoor TV for iPhone ' + VERSION + '. It runs entirely on this phone; no PC needed. Lists, favourites and logins are stored only on this phone. Some channels need the PC version, because iPhone web apps can only play secure links in formats Safari understands. On mobile data a channel uses roughly 1–2 GB an hour.</div>';
    $('refAll').onclick = () => { S.lists.forEach((l) => { if (l.on && l.type !== 'file') refreshList(l); }); toast('Refreshing your lists…'); };
    $('xtGo').onclick = addXtream;
    $('xtS').addEventListener('input', () => {
      const x = xtFromText($('xtS').value) || (/\.php\?/i.test($('xtS').value) ? xtFromUrl($('xtS').value.trim()) : null);
      if (x) { $('xtS').value = x.base; $('xtU').value = x.user; $('xtP').value = x.pass; msg('mXt', true, '', 'Filled in from what you pasted. Check it, then tap “Log in and add”.'); }
    });
    $('urlGo').onclick = addUrl;
    $('fileGo').onclick = () => $('fileIn').click();
    $('fileIn').onchange = addFile;
    $('photoGo').onclick = () => $('photoIn').click();
    $('photoIn').onchange = pickPhoto;
    $('photoRm').onclick = () => { try { localStorage.removeItem('sdgo.photo'); } catch (e) {} toast('Photo removed'); };
    $('splashNow').onclick = () => showSplash(true);
    $('setBody').addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const act = b.getAttribute('data-act'), id = b.getAttribute('data-id');
      const l = S.lists.filter((x) => x.id === id)[0];
      if (act === 'tog' && l) { l.on = !l.on; save(); rebuild(); renderAll(); if (l.on && !DATA[l.id] && l.type !== 'file') refreshList(l); }
      if (act === 'rm' && l) {
        if (b.getAttribute('data-sure') !== '1') { b.setAttribute('data-sure', '1'); b.textContent = 'Sure?'; setTimeout(() => { if (b.isConnected) { b.removeAttribute('data-sure'); b.textContent = 'Remove'; } }, 3000); return; }
        S.lists = S.lists.filter((x) => x !== l); delete DATA[l.id]; DB.del('ch:' + l.id); save(); rebuild(); renderAll(); toast(l.name + ' removed');
      }
      if (act === 'preset') addList({ name: PRESETS[+b.getAttribute('data-i')][0], type: 'm3u', url: IPTV + PRESETS[+b.getAttribute('data-i')][1], free: true });
      if (act === 'pc') { S.showPc = !S.showPc; save(); rebuild(); renderAll(); }
      if (act === 'splash') { S.splash = !S.splash; save(); renderLists(); }
    });
  }
  function renderLists() {
    if (!$('setLists')) return;
    $('setLists').innerHTML = S.lists.length ? S.lists.map((l) => {
      let s;
      if (loading[l.id]) s = '<div class="s">Loading…</div>';
      else if (l.err && !DATA[l.id]) s = '<div class="s bad">' + esc(l.err.title) + '. ' + esc(l.err.detail) + '</div>';
      else {
        const parts = [];
        if (l.n != null) parts.push((l.n - (l.pc || 0)) + ' channels');
        if (l.pc) parts.push(l.pc + ' need the PC version');
        if (l.hid) parts.push(l.hid + ' paid left out');
        if (l.at && l.type !== 'file') parts.push('updated ' + new Date(l.at).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }));
        s = '<div class="s">' + esc(parts.join(' · ')) + '</div>' + (l.acct ? '<div class="s">' + esc(l.acct) + '</div>' : '') + (l.err ? '<div class="s warn">Last refresh failed: ' + esc(l.err.title) + '</div>' : '');
      }
      return '<div class="srow"><div class="t"><div class="n">' + esc(l.name) + '</div>' + s + '</div><button class="btn red" data-act="rm" data-id="' + esc(l.id) + '">Remove</button><button class="tog' + (l.on ? '' : ' off') + '" data-act="tog" data-id="' + esc(l.id) + '" aria-label="On or off"></button></div>';
    }).join('') : '<div class="note">No lists yet. Add free channels or your provider’s login below.</div>';
    const have = S.lists.map((l) => l.url);
    $('presets').innerHTML = PRESETS.map((p, i) => have.indexOf(IPTV + p[1]) >= 0 ? '' : '<button class="chip" data-act="preset" data-i="' + i + '">+ ' + esc(p[0]) + '</button>').join('') || '<span class="muted">All added.</span>';
    const pcN = CH.filter((c) => !c.ok).length;
    $('setPlay').innerHTML = '<div class="srow"><div class="t"><div class="n">Show channels that need the PC</div><div class="s">' + (pcN ? pcN + ' channels can’t play on iPhone (not secure, or a format Safari can’t play). Shown greyed out when on.' : 'None of your channels need it right now.') + '</div></div><button class="tog' + (S.showPc ? '' : ' off') + '" data-act="pc" aria-label="On or off"></button></div>';
    $('setSplash').innerHTML = '<div class="srow"><div class="t"><div class="n">Show the opening screen</div><div class="s">When the app starts</div></div><button class="tog' + (S.splash ? '' : ' off') + '" data-act="splash" aria-label="On or off"></button></div>';
  }
  function newId() { return 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  async function addList(l) {
    l.id = newId(); l.on = true;
    S.lists.push(l);
    save();
    renderLists();
    await refreshList(l, true);
    if (l.err && !DATA[l.id]) {
      S.lists = S.lists.filter((x) => x !== l); save(); renderLists();
      return { ok: false, err: l.err };
    }
    toast(l.name + ': ' + (l.n - (l.pc || 0)) + ' channels added');
    return { ok: true, l: l };
  }
  async function addXtream() {
    const x = xtFromParts($('xtS').value, $('xtU').value, $('xtP').value);
    if (!x) return msg('mXt', false, 'Login incomplete', 'Fill in the server address, the username and the password.');
    $('xtGo').disabled = true;
    msg('mXt', true, '', 'Logging in…');
    const r = await addList({ name: 'Xtream · ' + hostOf(x.base), type: 'xtream', x: x, free: false });
    $('xtGo').disabled = false;
    if (!r.ok) return msg('mXt', false, r.err.title, r.err.detail);
    $('xtP').value = '';
    msg('mXt', true, 'Added ' + (r.l.n - r.l.pc) + ' channels', (r.l.acct || '') + (r.l.pc ? ' · ' + r.l.pc + ' can’t play on iPhone' : ''));
  }
  async function addUrl() {
    const u = $('urlIn').value.trim();
    if (!/^https?:\/\//i.test(u)) return msg('mUrl', false, 'That isn’t a link', 'Links start with https://');
    const x = xtFromUrl(u);
    if (x) {
      // An Xtream get.php link: log in properly instead (works more often and gives account details).
      $('xtS').value = x.base; $('xtU').value = x.user; $('xtP').value = x.pass;
      msg('mUrl', true, '', 'That’s an Xtream link, so it’s being added as an Xtream login.');
      return addXtream();
    }
    $('urlGo').disabled = true;
    msg('mUrl', true, '', 'Reading the list…');
    const r = await addList({ name: hostOf(u).replace(/^www\./, ''), type: 'm3u', url: u, free: /iptv-org\.github\.io/.test(u) });
    $('urlGo').disabled = false;
    if (!r.ok) return msg('mUrl', false, r.err.title, r.err.detail);
    $('urlIn').value = '';
    msg('mUrl', true, 'Added ' + (r.l.n - r.l.pc) + ' channels', r.l.pc ? r.l.pc + ' more can’t play on iPhone.' : '');
  }
  async function addFile() {
    const f = $('fileIn').files[0];
    $('fileIn').value = '';
    if (!f) return;
    const text = await f.text();
    const xt = xtFromText(text);
    if (xt && !/#EXTINF/i.test(text)) { $('xtS').value = xt.base; $('xtU').value = xt.user; $('xtP').value = xt.pass; return addXtream(); }
    const l = { id: newId(), name: f.name.replace(/\.(m3u8?|txt)$/i, ''), type: 'file', on: true, free: false };
    const res = parseM3U(text, l);
    if (!res.entries) return msg('mFile', false, 'No channels found', 'This file isn’t an M3U playlist.');
    DATA[l.id] = res.items;
    Object.assign(l, { n: res.items.length, pc: res.items.filter((c) => !c.ok).length, at: Date.now() });
    await DB.set('ch:' + l.id, res.items);
    S.lists.push(l); save(); rebuild(); renderAll();
    msg('mFile', true, 'Added ' + (l.n - l.pc) + ' channels', l.pc ? l.pc + ' more can’t play on iPhone.' : '');
  }

  // ---------- opening photo (kept only on this phone) ----------
  function pickPhoto() {
    const f = $('photoIn').files[0];
    $('photoIn').value = '';
    if (!f) return;
    const img = new Image();
    const url = URL.createObjectURL(f);
    img.onload = () => {
      const k = Math.min(1, 1000 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      try { localStorage.setItem('sdgo.photo', c.toDataURL('image/jpeg', 0.82)); toast('Photo saved'); showSplash(true); }
      catch (e) { toast('The photo is too big to save. Try another one.'); }
    };
    img.onerror = () => toast('That photo couldn’t be opened.');
    img.src = url;
  }
  const MEMES = [
    ['Any complaints?', 'Speak to our legal team'], ['Channel not working?', 'They’re looking into it'], ['Two humble men', 'Bending rules here and there'],
    ['Matching outfits', 'Matching excuses'], ['The board of directors', 'In an emergency meeting']
  ];
  let spT = 0;
  function showSplash(force) {
    if (!force && (!S.splash || sessionStorage.getItem('sdgo.sp'))) return;
    try { sessionStorage.setItem('sdgo.sp', '1'); } catch (e) {}
    let photo = null;
    try { photo = localStorage.getItem('sdgo.photo'); } catch (e) {}
    $('spPh').classList.toggle('off', !photo);
    if (photo) {
      $('spImg').src = photo;
      const m = MEMES[Math.floor(Math.random() * MEMES.length)];
      $('memeT').textContent = m[0]; $('memeB').textContent = m[1];
    }
    const s = $('splash');
    s.classList.remove('off', 'fade');
    const ld = s.querySelector('.ld i');
    ld.style.animation = 'none'; void ld.offsetWidth; ld.style.animation = '';
    clearTimeout(spT);
    spT = setTimeout(hideSplash, 3200);
  }
  function hideSplash() {
    clearTimeout(spT);
    const s = $('splash');
    if (s.classList.contains('off')) return;
    s.classList.add('fade');
    setTimeout(() => s.classList.add('off'), 350);
  }
  $('splash').addEventListener('click', hideSplash);

  // ---------- start ----------
  buildSettings();
  renderLists();
  showSplash(false);
  renderChannels();
  loadLists();
  loadLive();
  if (!NATIVE_HLS) loadScript('vendor/hls.min.js').catch(() => {});
  window.__sd = { S: S, P: P, DATA: DATA, parseM3U: parseM3U, xtBases: xtBases, xtFromText: xtFromText, VIS: () => VIS };
})();
