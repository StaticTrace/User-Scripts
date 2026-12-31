// ==UserScript==
// @name         WebNovel Comment Blocker
// @namespace    wn-comment-blocker
// @version      1.3.0
// @description  Hide comments, replies and reviews from users you choose on WebNovel
// @match        https://www.webnovel.com/book/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @run-at       document-idle
// ==/UserScript==

(() => {
  'use strict';

  // Where a username can be found: profile links, avatars (their address holds the user ID).
  const AUTHOR = 'a[href*="/profile/"], img[src*="/userheadimg/"], img[data-src*="/userheadimg/"], ' +
    'img[data-original*="/userheadimg/"], .m-comment-hd h3, .m-comment-hd h4';
  const PROFILE = /\/profile\/(\d+)/;
  const AVATAR = /\/userheadimg\/(\d+)/;
  // What marks a box as a comment: a reply control or a short time such as "7mth".
  const ACTION = '[title="reply" i], [title="view replies" i], [href="#tplReviewDrop"], .m-comment-ft, [class*="reply" i]';
  const TIME = /^\s*(\d+\s?(s|m|h|d|w|min|mth|yr)s?( ago)?|\d{4}-\d\d-\d\d( \d\d:\d\d)?)\s*$/;
  const OURS = '#wnb-panel, .wnb-note, .wnb-btn';
  // The chapter's own text. It is never a comment, so names in it are ignored.
  const STORY = '.cha-paragraph > div > p';

  const list = () => GM_getValue('blocked', []);
  const clean = text => (text || '').replace(/\s+/g, ' ').trim();
  const lower = text => clean(text).toLowerCase();
  // IDs decide when both sides have one, so a renamed user stays blocked.
  const same = (a, b) => a.id && b.id ? a.id === b.id : !!a.name && lower(a.name) === lower(b.name);
  // Who wrote a paragraph comment: its first profile link (the replies come after it).
  const ownerOf = comment => readUser(comment.querySelector('a[href*="/profile/"]') || comment);
  const revealed = new WeakSet();
  let timer = 0;
  let last = 0;

  const style = document.createElement('style');
  style.textContent = `
    [data-wnb="hidden"] { display: none !important; }
    #wnb-panel, .wnb-note, .wnb-btn { --bg: #fff; --fg: #1c1e26; --muted: #666b7a; --line: #e1e4ec; --accent: #3b62e0; }
    .wnb-dark #wnb-panel, .wnb-dark .wnb-note, .wnb-dark .wnb-btn { --bg: #1d1e22; --fg: #e8e9ec; --muted: #a0a4b1;
      --line: #3a3d45; --accent: #6d8cf0; }
    #wnb-panel { position: fixed; left: 16px; bottom: 16px; z-index: 2147483647;
      font: 13px/1.4 system-ui, sans-serif; text-align: left; color: var(--fg); }
    #wnb-panel [hidden] { display: none !important; }
    #wnb-panel * { box-sizing: border-box; }
    #wnb-panel button, #wnb-panel input[type="text"], .wnb-btn, .wnb-note button { font: inherit; margin: 0;
      padding: 5px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); color: var(--fg); }
    #wnb-panel button, .wnb-btn, .wnb-note button { cursor: pointer; }
    #wnb-panel button:hover, .wnb-btn:hover, .wnb-note button:hover { border-color: var(--accent); }
    .wnb-box, .wnb-toast { width: min(300px, calc(100vw - 32px)); margin-bottom: 8px; padding: 12px;
      background: var(--bg); border: 1px solid var(--line); border-radius: 14px; box-shadow: 0 12px 32px #0004; }
    .wnb-box { display: flex; flex-direction: column; gap: 8px; }
    .wnb-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .wnb-row input { flex: 1; min-width: 0; }
    .wnb-list { max-height: 35vh; overflow: auto; }
    .wnb-list span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .wnb-list .wnb-row { padding: 3px 0; border-bottom: 1px solid var(--line); }
    #wnb-panel label { display: flex; gap: 8px; align-items: center; margin: 0; }
    #wnb-panel .wnb-open { border-radius: 999px; box-shadow: 0 6px 18px #0004; }
    .wnb-muted { color: var(--muted); }
    .wnb-btn { display: inline-block; margin: 0 6px !important; padding: 0 8px !important; font-size: 11px !important;
      line-height: 18px; opacity: .65; vertical-align: middle; }
    .wnb-btn:hover, .wnb-btn:focus-visible { opacity: 1; }
    .wnb-note { margin: 6px 0; font: 12px system-ui, sans-serif; color: var(--muted); }
  `;
  document.head.append(style);

  const panel = document.createElement('div');
  panel.id = 'wnb-panel';
  panel.innerHTML = `
    <div class="wnb-toast wnb-row" role="status" hidden><span></span><button type="button">Undo</button></div>
    <div class="wnb-box" hidden>
      <div class="wnb-row"><strong>Blocked users <span class="wnb-muted">${typeof GM_info === 'undefined' ? '' : GM_info.script.version}</span></strong><button type="button" class="wnb-close" aria-label="Close">×</button></div>
      <div class="wnb-muted wnb-count"></div>
      <div class="wnb-muted wnb-status"></div>
      <div class="wnb-row"><input type="text" placeholder="Username, profile link or ID" aria-label="User to block">
        <button type="button" class="wnb-add">Block</button></div>
      <div class="wnb-list"></div>
      <label><input type="checkbox" data-key="enabled">Hide blocked users</label>
      <label><input type="checkbox" data-key="notes">Leave a “hidden” note with a Show button</label>
      <div class="wnb-row"><button type="button" class="wnb-export">Export list</button>
        <button type="button" class="wnb-import">Import list</button><input type="file" accept=".json" hidden></div>
    </div>
    <button type="button" class="wnb-open" hidden></button>`;
  document.body.append(panel);

  const $ = selector => panel.querySelector(selector);
  const box = $('.wnb-box');
  const input = $('input[type="text"]');
  const toast = $('.wnb-toast');
  const picker = $('input[type="file"]');
  const settings = { enabled: true, notes: false };

  function readUser(el) {
    const link = el.closest('a[href*="/profile/"]');
    const img = el.matches('img') ? el : el.querySelector('img');
    const src = img ? `${img.getAttribute('src')} ${img.dataset.src} ${img.dataset.original}` : '';
    const id = link?.getAttribute('href').match(PROFILE)?.[1] || src.match(AVATAR)?.[1] || '';
    const name = clean(link?.title || img?.alt || link?.textContent || el.textContent);
    return { id, name };
  }

  // Every place on the page that names a comment's author, in page order.
  function findAuthors(blocked) {
    const elements = new Set(document.querySelectorAll(AUTHOR));
    // Plain-text names of blocked users, for comments with no link or picture.
    const names = new Set(blocked.map(user => lower(user.name)).filter(Boolean));
    const quotes = [];
    const walker = names.size && document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker && walker.nextNode()) {
      const text = lower(walker.currentNode.textContent);
      const el = walker.currentNode.parentElement;
      if (el.closest(`${OURS}, ${STORY}, script, style`)) continue;
      if (names.has(text) && !el.closest('a[href*="/profile/"]')) elements.add(el);
      if (text.endsWith(':') && names.has(text.slice(0, -1))) quotes.push({ el, start: text });
    }
    const authors = [...elements]
      .filter(el => !el.closest(`${OURS}, ${STORY}, blockquote`))
      .filter(el => !(el.matches('h3, h4') && el.querySelector('a[href*="/profile/"]')))
      .map(el => ({ el, user: readUser(el), avatar: el.matches('img') || !!el.querySelector('img') }))
      .filter(({ user }) => (user.id || user.name) && !user.name.startsWith('@'))
      .sort((a, b) => a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
    return { authors, quotes };
  }

  function hasSignal(node) {
    if (node.querySelector(ACTION)) return true;
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) if (TIME.test(walker.currentNode.textContent)) return true;
    return false;
  }

  // The box holding one author's comment, or null if this name isn't on a comment.
  function findBlock({ el, user }, authors) {
    // True if the box also holds someone else's picture, or someone named before this author.
    const shared = node => authors.some(other => node.contains(other.el) && !same(other.user, user) &&
      (other.avatar || other.el.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
    // Paragraph comments have a fixed layout, so their author always gets the whole comment.
    const para = el.closest('.j_para_comment_main');
    if (para && same(ownerOf(para), user)) return para;
    const known = el.closest('.m-comment');
    if (known && !shared(known)) return known;
    let node = el;
    for (let depth = 0; depth < 7; depth++) {
      node = node.parentElement;
      if (!node || node === document.body || node.matches('html, main') || node.querySelector('h1, .cha-paragraph') || shared(node)) return null;
      if (!hasSignal(node)) continue;
      // Take the "View replies" line with it when it sits just outside.
      const parent = node.parentElement;
      const view = '[title="view replies" i]';
      const wider = !node.querySelector(view) && parent !== document.body &&
        parent.querySelectorAll(view).length === 1 && !parent.querySelector('.cha-paragraph') && !shared(parent);
      return wider ? parent : node;
    }
    return null;
  }

  function make(tag, props, ...children) {
    const el = Object.assign(document.createElement(tag), props);
    el.append(...children);
    return el;
  }

  function addButton(block, user) {
    let button = block.querySelector('.wnb-btn');
    if (!button) {
      const named = [...block.querySelectorAll('a, h3, h4, strong, span, p')]
        .find(el => !el.querySelector('img') && lower(el.textContent) === lower(user.name));
      const anchor = named || block.querySelector('a[href*="/profile/"]') || block.firstElementChild;
      if (!anchor) return null;
      button = make('button', { type: 'button', className: 'wnb-btn' }, 'Block');
      anchor.after(button);
    }
    Object.assign(button.dataset, { id: user.id, name: user.name });
    button.title = `Hide everything from ${user.name || user.id}`;
    return button;
  }

  function hide(el, name) {
    if (revealed.has(el)) return;
    el.dataset.wnb = 'hidden';
    if (!settings.notes) return;
    const show = make('button', { type: 'button' }, 'Show');
    const note = make('div', { className: 'wnb-note' }, `Hidden: ${name || 'blocked user'} `, show);
    show.addEventListener('click', event => {
      event.stopPropagation();
      revealed.add(el);
      render();
    });
    el.before(note);
  }

  // The hidden data the site stores on a comment (book, paragraph and comment IDs).
  const ejs = el => { try { return JSON.parse(el.dataset.ejs); } catch { return {}; } };

  // Takes hidden comments and their replies off the paragraph and panel counts. The site loads
  // a paragraph's comments only when you open them, so what was hidden there is remembered.
  function fixCounts(hiddenBlocks, blocked) {
    const paras = GM_getValue('paras', {}); // paragraph ID -> { comment ID: number hidden }
    const modal = document.querySelector('#modalParaComment');
    const open = modal?.dataset.reportParagraphid;
    let changed = false;
    let read = 0;
    for (const comment of document.querySelectorAll('.j_para_comment_main')) {
      const drop = comment.querySelector('.j_para_drop');
      const para = (drop && ejs(drop).paragraphId) || (modal?.contains(comment) ? open : '');
      const review = ejs(comment).reviewId || comment.className.match(/j_review_del_(\d+)/)?.[1];
      if (!/^\w+$/.test(para || '') || !review) continue;
      read++;
      const replies = comment.querySelector('.j_more_replies_body');
      let n;
      if (blocked.some(entry => same(entry, ownerOf(comment)))) {
        const total = comment.querySelector('[data-total]')?.dataset.total ??
          comment.querySelector('.j_get_more_replies')?.textContent.match(/\d+/)?.[0];
        n = 1 + (Number(total) || 0);
      } else if (replies?.children.length) n = hiddenBlocks.filter(el => replies.contains(el)).length;
      else n = 0;
      const entry = paras[para] || {};
      if ((entry[review] || 0) === n) continue;
      if (n) entry[review] = n; else delete entry[review];
      paras[para] = entry;
      changed = true;
    }
    if (changed) GM_setValue('paras', paras);

    const sum = comments => Object.values(comments || {}).reduce((total, n) => total + n, 0);
    let updated = 0;
    for (const [para, comments] of Object.entries(settings.enabled && !settings.notes ? paras : {})) {
      const hidden = sum(comments);
      if (!hidden) continue;
      const counts = [...document.querySelectorAll(`.j_para_${para} .j_para_comment_count`)];
      if (open === para) counts.push(modal.querySelector('.j_modal_para_comment_count'));
      for (const el of counts.filter(Boolean)) {
        const total = el.textContent.trim();
        if (!/^\d+$/.test(total)) continue;
        const left = Math.max(0, total - hidden);
        Object.assign(el.dataset, { wnbTotal: total, wnbShown: left, wnbFor: para });
        el.textContent = left;
        if (para === open) updated++;
        if (!left && el.matches('.j_para_comment_count')) el.dataset.wnb = 'hidden';
      }
    }
    // A short report for the panel, so a problem on the live site can be traced.
    return open ? `Open paragraph: ${read} comment(s) read, ${sum(paras[open])} to take off, ${updated} number(s) changed` : '';
  }

  // Puts the site's own numbers back, unless the site has changed them since.
  function restoreCounts() {
    for (const el of document.querySelectorAll('[data-wnb-total]')) {
      const { wnbTotal, wnbShown, wnbFor } = el.dataset;
      const para = el.closest('#modalParaComment')?.dataset.reportParagraphid ?? wnbFor;
      if (para === wnbFor && el.textContent.trim() === wnbShown) el.textContent = wnbTotal;
      delete el.dataset.wnbTotal;
    }
  }

  function isDarkPage() {
    const [r, g, b, a = 1] = (getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g) || []).map(Number);
    return b !== undefined && a > 0.5 && 0.299 * r + 0.587 * g + 0.114 * b < 128;
  }

  function render() {
    observer.disconnect(); // don't react to our own changes
    last = Date.now();
    for (const key in settings) settings[key] = GM_getValue(key, settings[key]);
    let blocked = list();
    restoreCounts();
    document.querySelectorAll('[data-wnb]').forEach(el => delete el.dataset.wnb);
    document.querySelectorAll('.wnb-note').forEach(el => el.remove());

    const { authors, quotes } = findAuthors(blocked);
    const blocks = new Map(); // comment box -> its author
    for (const author of authors) {
      const block = findBlock(author, authors);
      if (!block) continue;
      const found = blocks.get(block);
      if (!found) blocks.set(block, { ...author.user });
      else if (!found.id && same(found, author.user)) found.id = author.user.id;
    }

    // One comment can be found twice (by picture and by name). Keep the outer box.
    for (const [inner, user] of blocks) {
      if ([...blocks].some(([outer, other]) => outer !== inner && outer.contains(inner) && same(other, user))) {
        blocks.delete(inner);
      }
    }
    // Save the name of someone blocked by ID, for comments that show only names.
    let learned = false;
    for (const entry of blocked.filter(entry => !entry.name)) {
      const seen = [...blocks.values()].find(user => user.id === entry.id && user.name);
      if (seen) { entry.name = seen.name; learned = true; }
    }
    // Someone added both by link and by name becomes one entry.
    const merged = blocked.filter(entry => entry.id || !blocked.some(other => other.id && same(other, entry)));
    if (learned || merged.length !== blocked.length) {
      blocked = merged;
      GM_setValue('blocked', blocked);
    }

    const buttons = new Set();
    const hiddenBlocks = [];
    for (const [block, user] of blocks) {
      buttons.add(addButton(block, user));
      if (settings.enabled && blocked.some(entry => same(entry, user))) {
        hide(block, user.name);
        hiddenBlocks.push(block);
      }
    }
    // Quotes of a blocked user inside other people's replies.
    if (settings.enabled) {
      for (const { el, start } of quotes) {
        const quote = el.closest('blockquote') || el.parentElement;
        if (lower(quote.textContent).startsWith(start) && !authors.some(a => quote.contains(a.el))) {
          quote.dataset.wnb = 'hidden';
        }
      }
    }
    document.querySelectorAll('.wnb-btn').forEach(button => { if (!buttons.has(button)) button.remove(); });
    let status = '';
    try {
      status = fixCounts(hiddenBlocks, blocked);
    } catch (error) {
      status = `Count error: ${error.message}`;
    }
    $('.wnb-status').textContent = status;
    drawPanel(blocked, blocks.size, hiddenBlocks.length);
    document.documentElement.classList.toggle('wnb-dark', isDarkPage());
    observer.observe(document.body,
      { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['src', 'href', 'data-report-paragraphid'] });
  }

  function drawPanel(blocked, found, hidden) {
    $('.wnb-count').textContent = `${hidden} of ${found} comments hidden on this page`;
    $('.wnb-open').textContent = hidden ? `Blocked: ${hidden} hidden` : 'Block list';
    $('.wnb-open').hidden = !box.hidden || !found;
    for (const key in settings) $(`[data-key="${key}"]`).checked = settings[key];
    $('.wnb-list').replaceChildren(...blocked.map(user => {
      const remove = make('button', { type: 'button' }, 'Unblock');
      remove.addEventListener('click', () => unblock(user));
      return make('div', { className: 'wnb-row' },
        make('span', { title: user.id ? `ID ${user.id}` : 'Matched by name' }, user.name || `ID ${user.id}`), remove);
    }));
  }

  function block(user) {
    if ((!user.id && !user.name) || list().some(entry => same(entry, user))) return;
    GM_setValue('blocked', [...list(), user]);
    toast.hidden = false;
    toast.firstChild.textContent = `Blocked ${user.name || user.id}`;
    toast.lastChild.onclick = () => { toast.hidden = true; unblock(user); };
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { toast.hidden = true; }, 6000);
    render();
  }

  function unblock(user) {
    GM_setValue('paras', {}); // counts are worked out again as paragraphs are opened
    GM_setValue('blocked', list().filter(entry => !same(entry, user)));
    render();
  }

  function addTyped() {
    const value = clean(input.value);
    const id = value.match(PROFILE)?.[1] || value.match(/^\d{6,}$/)?.[0] || '';
    block({ id, name: id ? '' : value });
    input.value = '';
  }

  function open(isOpen) {
    box.hidden = !isOpen;
    render();
  }

  function exportList() {
    const data = JSON.stringify({ app: 'wn-comment-blocker', blocked: list() }, null, 2);
    const link = make('a', { download: 'webnovel-blocked-users.json' });
    link.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  // Adds a saved list to the one already here.
  async function importList(file) {
    let data;
    try { data = JSON.parse(await file.text()); } catch { data = null; }
    if (data?.app !== 'wn-comment-blocker' || !Array.isArray(data.blocked)) return alert('That is not a block list file.');
    const merged = list();
    for (const { id = '', name = '' } of data.blocked.filter(Boolean)) {
      const user = { id: String(id), name: String(name) };
      if ((user.id || user.name) && !merged.some(entry => same(entry, user))) merged.push(user);
    }
    GM_setValue('blocked', merged);
    render();
  }

  // Capture phase, so the site's own click handlers don't also run.
  window.addEventListener('click', event => {
    const button = event.target.closest?.('.wnb-btn');
    if (!button) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    block({ id: button.dataset.id, name: button.dataset.name });
  }, true);

  // Keeps clicks in the panel from closing the site's pop-ups.
  panel.addEventListener('click', event => event.stopPropagation());
  panel.addEventListener('change', event => {
    const { key } = event.target.dataset;
    if (!key) return;
    GM_setValue(key, event.target.checked);
    render();
  });
  $('.wnb-open').addEventListener('click', () => open(true));
  $('.wnb-close').addEventListener('click', () => open(false));
  $('.wnb-add').addEventListener('click', addTyped);
  input.addEventListener('keydown', event => { if (event.key === 'Enter') addTyped(); });
  $('.wnb-export').addEventListener('click', exportList);
  $('.wnb-import').addEventListener('click', () => picker.click());
  picker.addEventListener('change', async () => {
    if (picker.files[0]) await importList(picker.files[0]);
    picker.value = '';
  });

  // At most one pass every 200 ms while the page keeps changing.
  const observer = new MutationObserver(() => {
    if (timer) return;
    timer = setTimeout(() => { timer = 0; render(); }, Math.max(0, 200 - (Date.now() - last)));
  });

  GM_registerMenuCommand('Manage blocked users', () => open(true));
  window.addEventListener('focus', render); // picks up changes made in another tab
  render();
})();
