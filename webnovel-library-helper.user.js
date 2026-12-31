// ==UserScript==
// @name         WebNovel Library Helper
// @namespace    wn-library-helper
// @version      0.13.0
// @description  Search, sort, unread badges and shelves for your WebNovel library
// @match        https://www.webnovel.com/library*
// @grant        GM_getValue
// @grant        GM_setValue
// @run-at       document-idle
// ==/UserScript==

(() => {
  'use strict';

  const SHELVES = ['Reading', 'Waiting', 'On hold', 'Dropped'];
  const books = GM_getValue('books', {}); // { bookId: { shelf, seen } }
  const save = () => GM_setValue('books', books);
  let nextIndex = 0;
  let timer = 0;
  let loading = false; // while true, every book shows in site order

  const style = document.createElement('style');
  style.textContent = `
    #wnh-panel, .wnh-tools { --bg: #fff; --fg: #1f222b; --muted: #676c78; --line: #e3e6ee;
      --soft: #f3f5fa; --accent: #3b62e0; --reading: #17734a; --waiting: #8a5600;
      --hold: #6548b5; --dropped: #b4283a; color-scheme: light; }
    .wnh-dark #wnh-panel, .wnh-dark .wnh-tools { --bg: #202124; --fg: #e6e7ea; --muted: #a0a4ad;
      --line: #383a40; --soft: #2b2d32; --accent: #4a6cdb; --reading: #6fd3a2; --waiting: #f2be5c;
      --hold: #b9a5f5; --dropped: #ff8b96; color-scheme: dark; }

    #wnh-panel { position: fixed; right: 16px; bottom: 16px; z-index: 99999; box-sizing: border-box;
      width: 232px; padding: 12px; background: var(--bg); color: var(--fg); border: 1px solid var(--line);
      border-radius: 14px; box-shadow: 0 10px 30px #0000001f, 0 2px 6px #00000014;
      font-size: 13px; line-height: 1.4; text-align: left; }
    #wnh-panel.wnh-collapsed { width: auto; padding: 0; border: 0; border-radius: 999px; background: var(--accent); }
    #wnh-panel[hidden], #wnh-panel [hidden] { display: none !important; }
    #wnh-panel * { box-sizing: border-box; }
    #wnh-panel button, #wnh-panel input, #wnh-panel select { font: inherit; margin: 0 !important;
      min-height: 0 !important; color: var(--fg); border: 0; cursor: pointer; }
    #wnh-panel :focus-visible, .wnh-tools :focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    .wnh-body { display: flex; flex-direction: column; gap: 8px; }
    .wnh-head { display: flex; align-items: center; gap: 8px; }
    .wnh-head strong { font-size: 14px; color: var(--fg); }
    .wnh-count { color: var(--muted); font-size: 12px; }
    #wnh-panel button.wnh-close { margin-left: auto !important; width: 24px; height: 24px; padding: 0;
      border-radius: 6px; background: transparent; color: var(--muted); font-size: 18px; line-height: 1; }
    #wnh-panel input { width: 100%; height: 34px !important; padding: 0 12px !important;
      border-radius: 8px; background: var(--soft); cursor: text; }
    #wnh-panel input::placeholder { color: var(--muted) !important; opacity: 1; }
    .wnh-field { display: flex; align-items: center; gap: 8px; margin: 0; font-weight: normal; }
    .wnh-field > b { width: 36px; font-weight: normal; color: var(--muted); }
    .wnh-pick, .wnh-chip { position: relative; flex: 1; min-width: 0; }
    .wnh-pick::after, .wnh-chip::after { content: ''; position: absolute; right: 9px; top: 50%;
      width: 5px; height: 5px; border: solid currentColor; border-width: 0 1.5px 1.5px 0;
      transform: translateY(-70%) rotate(45deg); opacity: .6; pointer-events: none; }
    #wnh-panel select { appearance: none !important; width: 100%; height: 32px !important;
      padding: 0 24px 0 10px !important; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); }
    #wnh-panel button.wnh-load, #wnh-panel button.wnh-open { height: 36px; padding: 0 14px; font-weight: bold; }
    #wnh-panel button.wnh-load { width: 100%; margin-top: 2px !important; border-radius: 8px;
      background: var(--accent); color: #fff; }
    #wnh-panel button.wnh-open { display: flex; align-items: center; gap: 10px; height: 42px;
      padding: 0 18px; border-radius: 999px; background: var(--accent); color: #fff; }
    #wnh-panel button.wnh-open:hover { filter: brightness(1.08); }
    /* Drawn with CSS, because the site's own styles can hide an SVG icon. */
    .wnh-icon { flex: none; width: 16px; height: 12px; background:
      linear-gradient(currentColor, currentColor) center top / 16px 2px no-repeat,
      linear-gradient(currentColor, currentColor) center / 10px 2px no-repeat,
      linear-gradient(currentColor, currentColor) center bottom / 4px 2px no-repeat; }
    .wnh-open em { padding: 1px 8px; border-radius: 999px; background: #fff; color: #2f4fc0;
      font-size: 12px; font-style: normal; }
    .wnh-foot { display: flex; justify-content: space-between; border-top: 1px solid var(--line);
      padding-top: 8px; }
    #wnh-panel .wnh-foot button { padding: 2px 4px; border-radius: 4px; background: transparent;
      color: var(--muted); font-size: 12px; }
    #wnh-panel .wnh-foot button:hover, #wnh-panel button.wnh-close:hover { color: var(--fg); background: var(--soft); }
    #wnh-panel button.wnh-load:hover { filter: brightness(1.08); }

    .wnh-badge { position: absolute; top: 6px; right: 6px; padding: 3px 8px; border-radius: 999px;
      background: #111319cc; color: #fff; font-size: 11px; font-weight: bold; line-height: 1.3; }
    .wnh-badge.wnh-new { background: #3b62e0; box-shadow: 0 2px 8px #0006; }
    .wnh-badge.wnh-done { background: #11131999; color: #d5d7dc; font-weight: normal; }

    .wnh-card h3 { min-height: 2lh; } /* one-line titles keep the controls level */
    .wnh-tools { display: flex; gap: 6px; width: 140px; margin-top: 4px; font-size: 12px; }
    .wnh-chip { display: flex; color: var(--muted); }
    .wnh-chip[data-shelf="Reading"] { color: var(--reading); }
    .wnh-chip[data-shelf="Waiting"] { color: var(--waiting); }
    .wnh-chip[data-shelf="On hold"] { color: var(--hold); }
    .wnh-chip[data-shelf="Dropped"] { color: var(--dropped); }
    .m-book .wnh-tools select.wnh-shelf, .m-book .wnh-tools button.wnh-note { box-sizing: border-box;
      height: 24px !important; min-height: 0 !important; margin: 0 !important; border: 0;
      border-radius: 999px; font: inherit; line-height: 24px !important; background: var(--soft); cursor: pointer; }
    .m-book .wnh-tools select.wnh-shelf { appearance: none !important; width: 100%; color: inherit;
      padding: 0 20px 0 9px !important; }
    .m-book .wnh-tools .wnh-chip[data-shelf]:not([data-shelf=""]) select {
      background: color-mix(in srgb, currentColor 13%, transparent); font-weight: bold; }
    .m-book .wnh-tools button.wnh-note { flex: none; padding: 0 9px; color: var(--muted); }
    .m-book .wnh-tools button.wnh-note.wnh-has-note { background: var(--accent); color: #fff; font-weight: bold; }
    .m-book .wnh-tools select.wnh-shelf:hover, .m-book .wnh-tools button.wnh-note:hover {
      box-shadow: inset 0 0 0 1px currentColor; }
    .wnh-tools option { background: var(--bg); color: var(--fg); font-weight: normal; }
  `;
  document.head.append(style);

  const shelfOptions = SHELVES.map(s => `<option value="${s}">${s}</option>`).join('');
  const panel = document.createElement('div');
  panel.id = 'wnh-panel';
  panel.hidden = true;
  const pick = (label, name, options) => `<label class="wnh-field"><b>${label}</b>
    <span class="wnh-pick"><select aria-label="${name}">${options}</select></span></label>`;
  panel.innerHTML = `
    <button type="button" class="wnh-open" aria-expanded="false">
      <i class="wnh-icon" aria-hidden="true"></i>
      <span>Library tools</span>
      <em hidden></em>
    </button>
    <div class="wnh-body">
      <div class="wnh-head"><strong>Library tools</strong><span class="wnh-count"></span>
        <button type="button" class="wnh-close" aria-label="Hide library tools" title="Hide">–</button></div>
      <input type="search" placeholder="Search titles, notes" aria-label="Search titles and notes">
      ${pick('Sort', 'Sort books', `
        <option value="original">Site order</option>
        <option value="least">Fewest unread first</option>
        <option value="most">Most unread first</option>
        <option value="title">Title A–Z</option>`)}
      ${pick('Shelf', 'Filter by shelf', `
        <option value="all">All shelves</option>${shelfOptions}<option value="">No shelf</option>`)}
      ${pick('Show', 'Filter by updates', `
        <option value="all">All books</option>
        <option value="new">New only</option>
        <option value="unread">Unread, not updated</option>
        <option value="updated">Updated only</option>
        <option value="unavailable">Unavailable only</option>`)}
      <button type="button" class="wnh-load">Load all books</button>
      <div class="wnh-foot">
        <button type="button" class="wnh-seen">Mark all seen</button>
        <button type="button" class="wnh-backup">Back up</button>
        <button type="button" class="wnh-restore">Restore</button>
      </div>
    </div>`;
  document.body.append(panel);

  const search = panel.querySelector('input');
  const [sort, filter, updates] = panel.querySelectorAll('select');
  const counter = panel.querySelector('.wnh-count');
  sort.value = GM_getValue('sort', 'original');

  // Starts collapsed on narrow windows, where the open panel would cover books.
  const openButton = panel.querySelector('.wnh-open');
  const body = panel.querySelector('.wnh-body');
  let collapsed = GM_getValue('collapsed', window.innerWidth < 1480);
  let filtered = false;
  function drawToggle() {
    body.hidden = collapsed;
    openButton.hidden = !collapsed;
    panel.classList.toggle('wnh-collapsed', collapsed);
    // While collapsed, still say when books are being filtered out.
    const chip = openButton.querySelector('em');
    chip.textContent = counter.textContent;
    chip.hidden = !filtered;
  }
  function setCollapsed(value) {
    collapsed = value;
    GM_setValue('collapsed', collapsed);
    drawToggle();
    (collapsed ? openButton : panel.querySelector('.wnh-close')).focus();
  }
  openButton.addEventListener('click', () => setCollapsed(false));
  panel.querySelector('.wnh-close').addEventListener('click', () => setCollapsed(true));

  // Match the controls to whatever background the page is actually showing.
  function isDarkPage() {
    for (let el = document.querySelector('.m-book') || document.body; el; el = el.parentElement) {
      const [r, g, b, a = 1] = (getComputedStyle(el).backgroundColor.match(/[\d.]+/g) || []).map(Number);
      if (b !== undefined && a > 0.5) return 0.299 * r + 0.587 * g + 0.114 * b < 128;
    }
    return false;
  }

  // Only library cards have the edit-mode checkbox, so recommendations are skipped.
  const getCards = () => [...document.querySelectorAll('.m-book')]
    .filter(card => card.querySelector('._chk input[type="checkbox"]'));

  // Wrappers between a card and the grid. The same for every book, so measure once.
  function wrapperDepth(card) {
    let el = card;
    let depth = 0;
    while (el.parentElement && el.parentElement.querySelectorAll('.m-book ._chk').length === 1) {
      el = el.parentElement;
      depth++;
    }
    return depth;
  }

  function readCard(card) {
    const link = card.querySelector('a[data-report-bid]');
    if (!link) return null;
    const match = card.querySelector('strong')?.textContent.match(/(\d+)\s*\/\s*(\d+|undefined)/);
    const read = match ? Number(match[1]) : 0;
    const total = match && match[2] !== 'undefined' ? Number(match[2]) : 0;
    const title = link.title || card.querySelector('h3')?.textContent.trim() || '';
    // Broken entries have a blank title, or a total of 0 or "undefined".
    const unavailable = !title || Boolean(match && total === 0);
    return {
      card, link, total, title, unavailable,
      hasProgress: total > 0,
      id: link.dataset.reportBid,
      unread: unavailable ? 0 : Math.max(total - read, 0),
      updated: Boolean(card.closest('._update')), // the site's update marker
    };
  }

  function decorate(book) {
    const { card, link, id, total, unread, hasProgress, unavailable } = book;
    let isNew = false;
    card.classList.add('wnh-card');
    if (!books[id]) { books[id] = {}; isNew = true; }
    const entry = books[id];
    if (hasProgress && !entry.seen) { entry.seen = total; isNew = true; }

    let badge = link.querySelector('.wnh-badge');
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'wnh-badge';
      link.append(badge);
      // Opening a book clears its "new" count.
      const markSeen = () => {
        const now = readCard(card);
        if (now?.hasProgress) { books[now.id].seen = now.total; save(); }
      };
      link.addEventListener('click', markSeen);
      link.addEventListener('auxclick', e => { if (e.button === 1) markSeen(); });
    }
    const added = hasProgress ? Math.min(total - entry.seen, unread) : 0; // never more than unread
    book.added = added;
    badge.hidden = !hasProgress && !unavailable;
    const text = unavailable ? 'Unavailable' :
      (unread ? `${unread} unread` : 'Caught up') + (added > 0 ? `, ${added} new` : '');
    if (badge.textContent !== text) badge.textContent = text;
    badge.classList.toggle('wnh-new', added > 0);
    badge.classList.toggle('wnh-done', !unavailable && !unread);

    const shelf = card.querySelector('.wnh-shelf');
    if (shelf) shelf.value = entry.shelf || '';
    else {
      const select = document.createElement('select');
      select.className = 'wnh-shelf';
      select.setAttribute('aria-label', 'Shelf');
      select.innerHTML = `<option value="">No shelf</option>${shelfOptions}`;
      select.value = entry.shelf || '';
      select.addEventListener('change', () => {
        entry.shelf = select.value;
        save();
        refresh();
      });
      const note = document.createElement('button');
      note.type = 'button';
      note.className = 'wnh-note';
      note.addEventListener('click', () => {
        const text = prompt(`Note for ${book.title || 'this book'}`, entry.note || '');
        if (text === null) return;
        entry.note = text.trim();
        save();
        refresh();
      });
      const chip = document.createElement('span');
      chip.className = 'wnh-chip';
      chip.append(select);
      const tools = document.createElement('div');
      tools.className = 'wnh-tools';
      tools.append(chip, note);
      card.append(tools);
    }
    const noteButton = card.querySelector('.wnh-note');
    noteButton.title = entry.note || 'Add a note'; // hover to read it
    noteButton.classList.toggle('wnh-has-note', Boolean(entry.note));
    const noteLabel = entry.note ? 'Note' : '+ Note';
    if (noteButton.textContent !== noteLabel) noteButton.textContent = noteLabel;
    card.querySelector('.wnh-chip').dataset.shelf = entry.shelf || '';
    return isNew;
  }

  function render() {
    observer.disconnect(); // don't react to our own changes
    document.documentElement.classList.toggle('wnh-dark', isDarkPage());
    const cards = getCards();
    const list = cards.map(readCard).filter(Boolean);
    let changed = false;
    const depth = cards.length > 1 ? wrapperDepth(cards[0]) : 0;

    for (const book of list) {
      book.item = book.card;
      for (let i = 0; i < depth; i++) book.item = book.item.parentElement;
      book.item.dataset.wnhIndex ??= nextIndex++;
      if (decorate(book)) changed = true;
    }
    if (changed) save();

    const order = loading ? 'original' : sort.value;
    const compare = {
      original: () => 0,
      least: (a, b) => (a.unread || Infinity) - (b.unread || Infinity), // caught up goes last
      most: (a, b) => b.unread - a.unread,
      title: (a, b) => a.title.localeCompare(b.title),
    }[order];
    const sorted = [...list].sort((a, b) =>
      (order === 'original' ? 0 : a.unavailable - b.unavailable) ||
      compare(a, b) || a.item.dataset.wnhIndex - b.item.dataset.wnhIndex);

    if (sorted.some((book, i) => book !== list[i])) {
      const slots = list.map(book => {
        const slot = document.createComment('');
        book.item.before(slot);
        return slot;
      });
      sorted.forEach((book, i) => slots[i].replaceWith(book.item));
    }

    const query = search.value.trim().toLowerCase();
    let shown = 0;
    for (const book of list) {
      const onShelf = filter.value === 'all' || (books[book.id].shelf || '') === filter.value;
      const inView = {
        all: true,
        new: book.added > 0,
        unread: book.unread > 0 && !book.updated,
        updated: book.updated && !book.unavailable,
        unavailable: book.unavailable,
      }[updates.value];
      const show = loading || (onShelf && inView &&
        `${book.title} ${books[book.id].note || ''}`.toLowerCase().includes(query));
      book.item.style.display = show ? '' : 'none';
      if (show) shown++;
    }
    counter.textContent = `${shown} of ${list.length}`;
    filtered = shown < list.length;
    counter.hidden = !filtered;
    drawToggle();
    panel.hidden = !list.length;

    observer.observe(document.body, { childList: true, subtree: true });
  }

  function backUp() {
    const onPage = new Map(getCards().map(readCard).filter(Boolean).map(b => [b.id, b]));
    const ids = new Set([...onPage.keys(), ...Object.keys(books)]);
    const rows = [...ids].map(id => {
      const book = onPage.get(id);
      return {
        id, title: book?.title, url: book?.link.href,
        progress: book?.card.querySelector('strong')?.textContent.trim(),
        shelf: books[id]?.shelf || '', seen: books[id]?.seen, note: books[id]?.note || '',
      };
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify({ books: rows }, null, 2)], { type: 'application/json' }));
    link.download = `webnovel-library-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  // Adds saved shelves back. It never removes a shelf you already have.
  async function restore(file) {
    let rows;
    try { rows = JSON.parse(await file.text()).books; } catch { rows = null; }
    if (!Array.isArray(rows)) { alert('That file is not a library backup.'); return; }
    let count = 0;
    for (const row of rows) {
      if (!/^\d+$/.test(row?.id)) continue;
      const entry = (books[row.id] ||= {});
      if (SHELVES.includes(row.shelf)) { entry.shelf = row.shelf; count++; }
      if (typeof row.note === 'string' && row.note) entry.note = row.note;
      if (Number.isInteger(row.seen) && row.seen > 0) entry.seen = Math.max(entry.seen || 0, row.seen);
    }
    save();
    refresh();
    alert(`Shelves restored: ${count}`);
  }

  const picker = document.createElement('input');
  picker.type = 'file';
  picker.accept = '.json';
  picker.addEventListener('change', async () => {
    if (picker.files[0]) await restore(picker.files[0]);
    picker.value = '';
  });
  const backUpButton = panel.querySelector('.wnh-backup');
  const restoreButton = panel.querySelector('.wnh-restore');
  backUpButton.addEventListener('click', backUp);
  restoreButton.addEventListener('click', () => picker.click());

  // Scrolls to the end until the site stops adding books. Click again to stop.
  const loadButton = panel.querySelector('.wnh-load');
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  let stop = false;
  loadButton.addEventListener('click', async () => {
    if (loading) { stop = true; return; }
    loading = true;
    stop = false;
    const startY = window.scrollY;
    refresh(); // filters would make the page too short to scroll
    let count = getCards().length;
    let misses = 0; // tries in a row that brought no books
    while (!stop && misses < 6) {
      loadButton.textContent = `Stop (${count} loaded)`;
      // Away from the end, to the last book, then the very bottom, so the site notices.
      window.scrollBy(0, -window.innerHeight);
      await wait(100);
      getCards().at(-1)?.scrollIntoView();
      await wait(100);
      window.scrollTo(0, document.documentElement.scrollHeight);
      window.dispatchEvent(new Event('scroll'));
      // Carry on as soon as books arrive. Try again after about 2 seconds if none do.
      for (let i = 0; i < 20 && !stop && getCards().length <= count; i++) await wait(100);
      const now = getCards().length;
      // A hidden tab may not load anything, so don't give up while you're away.
      misses = now > count || document.hidden ? 0 : misses + 1;
      count = now;
    }
    loading = false;
    loadButton.textContent = stop ? 'Load all books' : `${count} loaded. Check again`;
    window.scrollTo(0, startY);
    refresh();
  });

  panel.querySelector('.wnh-seen').addEventListener('click', () => {
    if (!confirm('Clear the "new" count on every loaded book?')) return;
    for (const book of getCards().map(readCard)) {
      if (book?.hasProgress) (books[book.id] ||= {}).seen = book.total;
    }
    save();
    refresh();
  });

  // Also nudges the site's lazy image loader after books move.
  function refresh() {
    render();
    window.dispatchEvent(new Event('scroll'));
  }

  const observer = new MutationObserver(() => {
    if (!timer) timer = setTimeout(() => { timer = 0; render(); }, 200);
  });

  search.addEventListener('input', refresh);
  filter.addEventListener('change', refresh);
  updates.addEventListener('change', refresh);
  sort.addEventListener('change', () => { GM_setValue('sort', sort.value); refresh(); });

  refresh();
})();
