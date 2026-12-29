// ==UserScript==
// @name         Claude Usage Box
// @namespace    local.claude.usage
// @version      2.6
// @description  Shows whatever usage limit info claude.ai sends
// @match        https://claude.ai/*
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        unsafeWindow
// @grant        GM_notification
// @sandbox      raw
// ==/UserScript==

(() => {
  'use strict';
  const KEY = 'claude-usage-box-accounts';
  // Kept in Tampermonkey's storage, so logging out of claude.ai can't erase it
  const load = () => GM_getValue(KEY, {}); // { accountId: { '5h': {...}, '7d': {...} } }
  const NAMES = KEY + '-names'; // { accountId: 'your label' }
  const COLLAPSED = KEY + '-collapsed';
  const COUNTDOWN = KEY + '-countdown';
  let box, collapsed = GM_getValue(COLLAPSED, false), countdown = GM_getValue(COUNTDOWN, false), lastView = '';

  function rename(id) {
    const names = GM_getValue(NAMES, {});
    const answer = prompt(`Name for account ${id.slice(-4)} (leave empty to show the ID)`, names[id] || '');
    if (answer === null) return;
    if (answer.trim()) names[id] = answer.trim();
    else delete names[id];
    GM_setValue(NAMES, names);
    render();
  }

  // Deletes the saved usage and name. Using that account again saves it again.
  function remove(id, name) {
    if (!confirm(`Remove saved account ${name}?\nThis only deletes its usage and name from this box.`)) return;
    const accounts = load(); // read after the dialog, so newer data isn't overwritten
    const names = GM_getValue(NAMES, {});
    delete accounts[id];
    delete names[id];
    GM_setValue(KEY, accounts);
    GM_setValue(NAMES, names);
    render();
  }

  // claude.ai keeps the active organization (one per personal account) in this cookie
  const currentOrg = () => document.cookie.match(/(?:^|;\s*)lastActiveOrg=([^;]+)/)?.[1] || 'unknown';

  function save(org, name, data) {
    const accounts = load();
    (accounts[org] ??= {})[name] = { ...data, at: Date.now() };
    GM_setValue(KEY, accounts);
    render();
  }

  // Classic interface: limit info arrives as JSON
  function fromJson(m, org) {
    if (!m) return;
    const windows = Object.entries(m.windows || {});
    if (!windows.length) save(org, '5h', { status: m.type, reset: m.resetsAt });
    for (const [name, w] of windows) {
      save(org, name, { status: w.status || m.type, used: w.utilization, reset: w.resets_at });
    }
  }

  async function readSse(res, org) {
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      const lines = (buf + value).split('\n');
      buf = lines.pop();
      for (const line of lines) {
        if (line.startsWith('data:') && line.includes('"message_limit"')) {
          try { fromJson(JSON.parse(line.slice(5)).message_limit, org); } catch {}
        }
      }
    }
  }

  // Newer interface: limit info arrives in binary (protobuf) frames
  function fields(b) {
    const out = [];
    let i = 0;
    const varint = () => {
      let v = 0, m = 1, c;
      do {
        if (i >= b.length) throw new Error('short');
        c = b[i++]; v += (c & 127) * m; m *= 128;
      } while (c & 128);
      return v;
    };
    while (i < b.length) {
      const wire = varint() % 8;
      if (wire === 0) { out.push({ wire, value: varint() }); continue; }
      const len = wire === 1 ? 8 : wire === 5 ? 4 : wire === 2 ? varint() : -1;
      if (len < 0 || i + len > b.length) throw new Error('bad');
      out.push({ wire, data: b.subarray(i, i + len) });
      i += len;
    }
    return out;
  }

  function findValues(list, hit, depth) {
    const now = Date.now() / 1000;
    for (const f of list) {
      if (f.wire === 0 && f.value > now - 3600 && f.value < now + 8 * 86400) hit.reset ??= f.value;
      if (f.wire === 1) {
        const d = new DataView(f.data.buffer, f.data.byteOffset, 8).getFloat64(0, true);
        if (d >= 0 && d <= 1.5) hit.used ??= d;
      }
      if (f.wire === 2 && depth < 4) {
        try { findValues(fields(f.data), hit, depth + 1); } catch {}
      }
    }
    return hit;
  }

  function walk(bytes, org, depth = 0) {
    let list;
    try { list = fields(bytes); } catch { return; }
    const label = list
      .map(f => (f.wire === 2 && f.data.length === 2 ? String.fromCharCode(...f.data) : ''))
      .find(t => t === '5h' || t === '7d');
    if (label) {
      const hit = findValues(list, {}, 0);
      if (hit.reset) save(org, label, hit);
      return;
    }
    if (depth < 6) list.forEach(f => f.wire === 2 && walk(f.data, org, depth + 1));
  }

  async function readFrames(res, org) {
    const reader = res.body.getReader();
    let buf = new Uint8Array(0);
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      const next = new Uint8Array(buf.length + value.length);
      next.set(buf);
      next.set(value, buf.length);
      buf = next;
      while (buf.length >= 5) {
        const len = new DataView(buf.buffer, buf.byteOffset + 1, 4).getUint32(0);
        if (len > 4e6) return reader.cancel();
        if (buf.length < 5 + len) break;
        if (buf[0] === 0) walk(buf.slice(5, 5 + len), org); // uncompressed frames only
        buf = buf.slice(5 + len);
      }
    }
  }

  // Read a copy of the replies the page already receives. Sends nothing.
  const page = unsafeWindow;
  const realFetch = page.fetch;
  page.fetch = async function (...args) {
    // Note the account when the request starts, so a late reply stays with it
    const url = String(args[0]?.url || args[0]);
    const org = url.match(/organizations\/([^/]+)\//)?.[1] || currentOrg();
    const res = await realFetch.apply(this, args);
    if (/completion|StreamTimeline/.test(url)) {
      if (res.status === 429) {
        res.clone().json().then(j => fromJson(JSON.parse(j.error.message), org)).catch(() => {});
      } else if (res.ok && res.body) {
        const type = res.headers.get('content-type') || '';
        if (type.includes('event-stream')) readSse(res.clone(), org).catch(() => {});
        else if (type.includes('connect+proto')) readFrames(res.clone(), org).catch(() => {});
      }
    }
    return res;
  };

  const COLORS = ['', '#f5c542', '#ff6b6b']; // normal, 50%+ used, 80%+ used

  function timeLeft(ms) {
    const min = Math.ceil(ms / 60000);
    if (min >= 1440) return `${Math.floor(min / 1440)}d ${Math.floor((min % 1440) / 60)}h`;
    if (min >= 60) return `${Math.floor(min / 60)}h ${min % 60}m`;
    return `${min}m`;
  }

  function describe(name, w) {
    const row = { label: name === '7d' ? 'Week' : '5h', level: 0, time: '' };
    const ms = w.reset ? w.reset * 1000 - Date.now() : null;
    if (ms !== null && ms <= 0) return { ...row, status: 'Has Reset' };
    const used = w.status === 'exceeded_limit' ? 1 : w.used;
    if (typeof used === 'number') {
      row.pct = Math.round(Math.min(used, 1) * 100);
      row.level = row.pct >= 80 ? 2 : row.pct >= 50 ? 1 : 0;
    } else {
      row.status = w.status ? w.status.replace(/_/g, ' ') : 'no % sent';
      row.level = w.status === 'approaching_limit' ? 1 : 0;
    }
    if (ms !== null) {
      row.time = countdown ? timeLeft(ms)
        : new Date(w.reset * 1000).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    }
    return row;
  }

  function age(at) {
    if (!at) return 'Age Unknown';
    const min = Math.floor((Date.now() - at) / 60000);
    if (min < 1) return 'Just Now';
    if (min < 60) return `${min}m Ago`;
    if (min < 1440) return `${Math.floor(min / 60)}h Ago`;
    return `${Math.floor(min / 1440)}d Ago`;
  }

  function span(text, css = '') {
    const el = document.createElement('span');
    el.textContent = text;
    el.style.cssText = css;
    return el;
  }

  function limitRow({ label, pct, status, time, level }) {
    const row = document.createElement('div');
    row.style.cssText = `display:flex;align-items:center;gap:8px;padding-left:2ch;color:${COLORS[level]}`;
    row.append(span(label, 'width:4ch'));
    if (pct === undefined) {
      row.append(span(status));
    } else {
      const bar = span('', 'width:80px;height:6px;border-radius:3px;background:#444;overflow:hidden');
      bar.append(span('', `display:block;height:100%;width:${pct}%;background:${COLORS[level] || '#4ade80'}`));
      row.append(bar, span(`${pct}%`, 'width:4ch;text-align:right'));
    }
    if (time) {
      const when = span(time, 'margin-left:4px');
      when.title = countdown ? 'Click to show reset time' : 'Click to show countdown';
      when.onclick = event => { // switches every time in the box
        event.stopPropagation();
        countdown = !countdown;
        GM_setValue(COUNTDOWN, countdown);
        render();
      };
      row.append(when);
    }
    return row;
  }

  function render() {
    if (!document.body) return;
    if (!box?.isConnected) {
      box = document.createElement('div');
      box.style.cssText = 'position:fixed;right:24px;bottom:12px;z-index:99999;padding:8px 10px;' +
        'background:#222;color:#eee;border:2px solid transparent;border-radius:8px;max-height:70vh;overflow:auto;' +
        'font:12px/1.5 monospace;white-space:pre;cursor:pointer';
      box.title = 'Click a name to rename it, or anywhere else to shrink or expand';
      lastView = '';
      box.onclick = () => { collapsed = !collapsed; GM_setValue(COLLAPSED, collapsed); render(); };
      document.body.append(box);
    }
    const lines = [];

    // Current account first, then every other account saved in this browser
    const accounts = load();
    const current = currentOrg();
    const others = Object.keys(accounts).filter(id => id !== current && id !== 'unknown');
    let worst = 0;
    let top; // highest % on the current account, for the shrunk icon
    for (const id of [current, ...others]) {
      const windows = Object.entries(accounts[id] || {}).sort();
      const name = GM_getValue(NAMES, {})[id] || (id === 'unknown' ? id : id.slice(-4));
      const at = Math.max(0, ...windows.map(([, w]) => w.at || 0));
      lines.push({ id, name, text: `${name}${id === current ? ' (Current)' : ''}${windows.length ? ' · ' + age(at) : ''}` });
      if (!windows.length) lines.push({ text: '  send a message to check' });
      for (const [key, w] of windows) {
        const d = describe(key, w);
        if (id === current) {
          worst = Math.max(worst, d.level);
          if (d.pct !== undefined) top = Math.max(top ?? 0, d.pct);
        }
        lines.push(d);
      }
    }

    // Redraw only on change, so a redraw doesn't swallow a click on a name
    const view = JSON.stringify([collapsed, worst, top, lines]);
    if (view === lastView) return;
    lastView = view;

    // Border (and the shrunk icon) follow the current account
    box.style.borderColor = COLORS[worst] || 'transparent';
    box.style.color = (collapsed && COLORS[worst]) || '#eee';
    if (collapsed) { box.textContent = top === undefined ? '◔' : `◔ ${top}%`; return; }
    box.replaceChildren(...lines.map((line, i) => {
      if (line.label) return limitRow(line);
      const { id, name, text } = line;
      const row = document.createElement('div');
      if (id && i) row.style.marginTop = '8px'; // space between accounts
      if (id && id !== 'unknown') {
        const label = span(name, 'font-weight:bold'); // only the name itself renames
        label.title = 'Click to rename';
        label.onclick = event => { event.stopPropagation(); rename(id); };
        row.append(label, text.slice(name.length));
        if (id !== current) { // the current account is always listed
          const x = span('×', 'margin-left:8px;padding:0 4px;color:#999;font-size:14px');
          x.title = 'Remove saved account';
          x.onclick = event => { event.stopPropagation(); remove(id, name); };
          row.append(x);
        }
      } else {
        row.textContent = text;
        if (id) row.style.fontWeight = 'bold';
      }
      return row;
    }));
  }

  function notify(text, tag) {
    GM_notification({ title: 'Claude usage', text, tag });
  }

  // Notify once when a limit that had some usage on it resets (any saved account)
  function checkResets() {
    const accounts = load();
    const names = GM_getValue(NAMES, {});
    for (const [id, windows] of Object.entries(accounts)) {
      for (const [key, w] of Object.entries(windows)) {
        const used = w.status === 'exceeded_limit' ? 1 : w.used;
        if (w.notified || !w.reset || w.reset * 1000 > Date.now() || !(Math.round(used * 100) > 0)) continue;
        w.notified = true; // saved first, so other tabs don't repeat it
        GM_setValue(KEY, accounts);
        const who = names[id] || (id === 'unknown' ? 'Claude' : id.slice(-4));
        const week = windows['7d'];
        const blocked = key === '5h' && week && week.reset * 1000 > Date.now() &&
          (week.used >= 1 || week.status === 'exceeded_limit');
        notify(`${who}: ${key === '7d' ? 'weekly' : '5-hour'} limit has reset.` +
          (blocked ? ' The weekly limit is still full.' : ''), `claude-reset-${id}-${key}`);
      }
    }
  }

  setInterval(() => { render(); checkResets(); }, 2000);
})();
