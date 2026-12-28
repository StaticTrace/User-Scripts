// ==UserScript==
// @name         WebNovel Library Helper
// @namespace    wn-library-helper
// @version      0.10.0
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

  const style = document.createElement('style');
  style.textContent = `
    #wnh-panel { position: fixed; right: 16px; bottom: 16px; z-index: 99999; display: flex;
      flex-direction: column; gap: 6px; width: 190px; box-sizing: border-box; text-align: center;
      padding: 10px; background: #fff; color: #222; border: 1px solid #ccc;
      border-radius: 10px; box-shadow: 0 4px 16px #0003; font: 14px sans-serif; }
    #wnh-panel[hidden] { display: none; }
    #wnh-panel input, #wnh-panel select, .wnh-shelf { padding: 4px; background: #fff;
      color: #222; border: 1px solid #ccc; border-radius: 6px; }
    .wnh-badge { position: absolute; top: 6px; right: 6px; padding: 2px 6px;
      border-radius: 6px; background: #222d; color: #fff; font: bold 11px sans-serif; }
    #wnh-panel input, #wnh-panel select { box-sizing: border-box; width: 100%; margin: 0 !important;
      height: 30px !important; min-height: 0 !important; padding: 0 6px !important; }
    .m-book select.wnh-shelf { flex: 1; min-width: 0; box-sizing: border-box; font-size: 12px;
      height: 22px !important; min-height: 0 !important; line-height: 18px !important;
      margin: 0 !important; padding: 0 4px !important; }
    .wnh-row { display: flex; gap: 6px; }
    #wnh-panel button.wnh-load, #wnh-panel button.wnh-seen { flex: none; }
    .wnh-tools { display: flex; gap: 4px; width: 140px; margin-top: 2px; }
    .m-book button.wnh-note { height: 22px; padding: 0 6px; font-size: 12px; background: #fff;
      color: #222; border: 1px solid #ccc; border-radius: 6px; cursor: pointer; }
    .m-book button.wnh-note.wnh-has-note { background: #ffd866; }
    #wnh-panel button { flex: 1; height: 30px; padding: 0; background: #fff; color: #222;
      border: 1px solid #ccc; border-radius: 6px; cursor: pointer; }
  `;
  document.head.append(style);

  const shelfOptions = SHELVES.map(s => `<option value="${s}">${s}</option>`).join('');
  const panel = document.createElement('div');
  panel.id = 'wnh-panel';
  panel.hidden = true;
  panel.innerHTML = `
    <input type="search" placeholder="Search titles, notes" aria-label="Search titles and notes">
    <select aria-label="Sort books">
      <option value="original">Original order</option>
      <option value="least">Fewest unread first</option>
      <option value="most">Most unread first</option>
      <option value="title">Title A–Z</option>
    </select>
    <select aria-label="Filter by shelf">
      <option value="all">All shelves</option>${shelfOptions}<option value="">No shelf</option>
    </select>
    <select aria-label="Filter by updates">
      <option value="all">All books</option>
      <option value="new">New only</option>
      <option value="unread">Unread, no blue dot</option>
      <option value="updated">Updated only</option>
      <option value="unavailable">Unavailable only</option>
    </select>
    <span></span>
    <button type="button" class="wnh-load">Load all books</button>
    <button type="button" class="wnh-seen">Mark all seen</button>
    <div class="wnh-row"><button type="button">Back up</button><button type="button">Restore</button></div>`;
  document.body.append(panel);

  const search = panel.querySelector('input');
  const [sort, filter, updates] = panel.querySelectorAll('select');
  const counter = panel.querySelector('span');
  sort.value = GM_getValue('sort', 'original');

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
      note.textContent = 'Note';
      note.addEventListener('click', () => {
        const text = prompt(`Note for ${book.title || 'this book'}`, entry.note || '');
        if (text === null) return;
        entry.note = text.trim();
        save();
        refresh();
      });
      const tools = document.createElement('div');
      tools.className = 'wnh-tools';
      tools.append(select, note);
      card.append(tools);
    }
    const noteButton = card.querySelector('.wnh-note');
    noteButton.title = entry.note || 'Add a note'; // hover to read it
    noteButton.classList.toggle('wnh-has-note', Boolean(entry.note));
    return isNew;
  }

  function render() {
    observer.disconnect(); // don't react to our own changes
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

    const compare = {
      original: () => 0,
      least: (a, b) => (a.unread || Infinity) - (b.unread || Infinity), // caught up goes last
      most: (a, b) => b.unread - a.unread,
      title: (a, b) => a.title.localeCompare(b.title),
    }[sort.value];
    const sorted = [...list].sort((a, b) =>
      (sort.value === 'original' ? 0 : a.unavailable - b.unavailable) ||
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
      const show = onShelf && inView &&
        `${book.title} ${books[book.id].note || ''}`.toLowerCase().includes(query);
      book.item.style.display = show ? '' : 'none';
      if (show) shown++;
    }
    counter.textContent = `${shown} of ${list.length}`;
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
  const [backUpButton, restoreButton] = panel.querySelectorAll('.wnh-row button');
  backUpButton.addEventListener('click', backUp);
  restoreButton.addEventListener('click', () => picker.click());

  // Scrolls to the bottom until the site stops adding books. Click again to stop.
  const loadButton = panel.querySelector('.wnh-load');
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  let loading = false;
  loadButton.addEventListener('click', async () => {
    if (loading) { loading = false; return; }
    loading = true;
    const startY = window.scrollY;
    let count = getCards().length;
    let idle = 0;
    while (loading && idle < 5) {
      loadButton.textContent = `Stop (${count} loaded)`;
      window.scrollBy(0, -600);
      await wait(100);
      window.scrollTo(0, document.documentElement.scrollHeight);
      window.dispatchEvent(new Event('scroll'));
      await wait(900);
      const now = getCards().length;
      idle = now > count ? 0 : idle + 1;
      count = now;
    }
    loading = false;
    loadButton.textContent = 'Load all books';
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
