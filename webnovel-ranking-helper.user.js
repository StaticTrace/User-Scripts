// ==UserScript==
// @name         WebNovel Ranking Helper
// @namespace    wn-ranking-helper
// @version      0.9.0
// @description  Search, tag, genre and author filters a hide button and library hiding for WebNovel novel and fan-fic rankings
// @match        https://www.webnovel.com/ranking/*
// @grant        GM_getValue
// @grant        GM_setValue
// @run-at       document-idle
// ==/UserScript==

(() => {
  'use strict';

  const TITLE = 'h3 a[href*="/book/"]';
  let timer = 0;

  // One tab per entry. A book has one genre and one author, so it
  // needs to match any "only" genre or author, but every "only" tag.
  const sections = [
    { label: 'Tags', field: 'tags', stored: 'excluded', match: 'every' },
    { label: 'Genres', field: 'genres', stored: 'excludedGenres', match: 'some' },
    { label: 'Authors', field: 'authors', stored: 'excludedAuthors', match: 'some' },
  ].map(section => ({ ...section, only: new Set(), excluded: new Set(), query: '' }));

  const load = key => new Set(GM_getValue(key, []));
  function toggle(key, value) {
    const set = load(key); // re-read, so another tab's changes are kept
    if (!set.delete(value)) set.add(value);
    GM_setValue(key, [...set]);
  }

  // Keep books hidden with version 0.1.
  if (!GM_getValue('hidden')) {
    GM_setValue('hidden', Object.entries(GM_getValue('books', {}))
      .filter(([, book]) => book.hidden).map(([id]) => id));
  }

  const style = document.createElement('style');
  style.textContent = `
    #wnr-panel, .wnr-hide { --bg: #fff; --fg: #1c1e26; --muted: #666b7a; --soft: #f1f3f8;
      --line: #e1e4ec; --accent: #3b62e0; --danger: #c22f42; }
    .wnr-dark #wnr-panel, .wnr-dark .wnr-hide { --bg: #1d1e22; --fg: #e8e9ec; --muted: #a0a4b1;
      --soft: #2a2c32; --line: #3a3d45; --accent: #4a6cdb; --danger: #d64558; }
    #wnr-panel { position: fixed; right: 16px; bottom: 16px; z-index: 99999; box-sizing: border-box;
      width: 320px; height: min(640px, calc(100vh - 32px)); color: var(--fg); background: var(--bg);
      border: 1px solid var(--line); border-radius: 16px; box-shadow: 0 16px 40px #0004;
      font: 13px/1.4 system-ui, sans-serif; text-align: left; }
    #wnr-panel * { box-sizing: border-box; }
    #wnr-panel[hidden], #wnr-panel [hidden] { display: none !important; }
    .wnr-body { display: flex; flex-direction: column; gap: 10px; height: 100%; padding: 14px; overflow: auto; }
    .wnr-head, .wnr-tabs, .wnr-active, .wnr-foot { flex: none; }
    .wnr-head { display: flex; justify-content: space-between; align-items: start; }
    .wnr-head strong { font-size: 15px; }
    .wnr-count, .wnr-n, .wnr-none, .wnr-tabs span { color: var(--muted); font-variant-numeric: tabular-nums; }
    #wnr-panel button, .wnr-hide { font: inherit; margin: 0; padding: 4px 10px; border: 1px solid var(--line);
      border-radius: 8px; background: var(--bg); color: var(--fg); cursor: pointer; }
    #wnr-panel button:hover, .wnr-hide:hover { border-color: var(--accent); }
    #wnr-panel :focus-visible, .wnr-hide:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    #wnr-panel input[type="search"] { flex: none; width: 100%; height: 34px; margin: 0; padding: 0 12px;
      border: 1px solid var(--line); border-radius: 10px; background: var(--soft); color: var(--fg);
      font: inherit; }
    .wnr-active { display: flex; flex-wrap: wrap; gap: 4px; max-height: 84px; overflow: auto; }
    #wnr-panel .wnr-active button[data-state="only"] { background: var(--accent); color: #fff; }
    #wnr-panel .wnr-active button[data-state="not"] { border-color: var(--danger); color: var(--danger); }
    #wnr-panel .wnr-active .wnr-clear { border-color: transparent; text-decoration: underline; }
    .wnr-tabs { display: flex; gap: 2px; padding: 3px; border-radius: 10px; background: var(--soft); }
    #wnr-panel .wnr-tabs button { flex: 1; padding: 4px; border-color: transparent; background: none; }
    #wnr-panel .wnr-tabs button[aria-pressed="true"] { background: var(--bg); border-color: var(--line);
      font-weight: 600; }
    .wnr-tabs span { margin-left: 5px; font-weight: 400; }
    .wnr-list { flex: 1; min-height: 80px; overflow-y: auto; }
    .wnr-row { display: flex; align-items: center; gap: 6px; padding: 4px 3px;
      border-bottom: 1px solid var(--line); }
    .wnr-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    #wnr-panel .wnr-row button { padding: 2px 8px; font-size: 12px; }
    #wnr-panel .wnr-row button[aria-pressed="true"] { color: #fff; border-color: transparent; }
    #wnr-panel .wnr-row [data-mode="only"][aria-pressed="true"] { background: var(--accent); }
    #wnr-panel .wnr-row [data-mode="not"][aria-pressed="true"] { background: var(--danger); }
    .wnr-body label { display: flex; align-items: center; gap: 8px; margin: 0; }
    .wnr-foot { display: flex; gap: 8px; }
    #wnr-panel .wnr-all { flex: none; padding: 7px; border-color: transparent; background: var(--accent);
      color: #fff; font-weight: 600; }
    #wnr-panel.wnr-collapsed { left: auto; right: 16px; bottom: 16px; width: auto; height: auto;
      border: 0; background: none; box-shadow: none; }
    .wnr-collapsed .wnr-body { display: none; }
    #wnr-panel .wnr-open { padding: 11px 18px; border: 0; border-radius: 999px; background: var(--accent);
      color: #fff; font-weight: 600; box-shadow: 0 6px 18px #0004; }
    .wnr-hide { margin: 4px 0; padding: 1px 10px; font-size: 12px; background: var(--soft); }
    @media (max-width: 520px) {
      #wnr-panel { left: 0; right: 0; bottom: 0; width: auto; height: 80vh; border-radius: 16px 16px 0 0; }
    }
  `;
  document.head.append(style);

  const panel = document.createElement('div');
  panel.id = 'wnr-panel';
  panel.hidden = true;
  panel.innerHTML = `
    <button type="button" class="wnr-open">Filters</button>
    <div class="wnr-body">
      <div class="wnr-head"><div><strong>Ranking filters</strong><div class="wnr-count" role="status"></div></div>
        <button type="button" class="wnr-close" aria-label="Close filters">×</button></div>
      <input type="search" class="wnr-query" placeholder="Search title, author, tag" aria-label="Search books">
      <div class="wnr-active" hidden></div>
      <div class="wnr-tabs"></div>
      <input type="search" class="wnr-find" placeholder="Find tags" aria-label="Find in this list">
      <div class="wnr-none" hidden></div>
      <div class="wnr-list"></div>
      <button type="button" class="wnr-all">Load all novels</button>
      <label><input type="checkbox"><span class="wnr-hidden">Show hidden books</span></label>
      <label><input type="checkbox" class="wnr-owned"><span class="wnr-owned-count"></span></label>
      <div class="wnr-foot"><button type="button" class="wnr-save">Save filters</button>
        <button type="button" class="wnr-load">Load filters</button></div>
      <input type="file" accept=".json" hidden>
    </div>`;
  document.body.append(panel);

  const $ = selector => panel.querySelector(selector);
  const search = $('.wnr-query');
  const find = $('.wnr-find');
  const list = $('.wnr-list');
  const activeBar = $('.wnr-active');
  const none = $('.wnr-none');
  const showHidden = $('input[type="checkbox"]');
  const hideLibrary = $('.wnr-owned');
  hideLibrary.checked = GM_getValue('hideLibrary', true);
  const body = $('.wnr-body');
  const openButton = $('.wnr-open');
  let current = sections[0];
  let drawnList = '';
  let loading = false;

  // The author isn't a link: it's the text after the genre, as in "Games · Name".
  function readAuthor(el) {
    let text = '';
    let node = el.querySelector('a[href*="/stories/"]')?.nextSibling;
    for (; node; node = node.nextSibling) {
      if (node.nodeType !== Node.COMMENT_NODE) text += node.textContent;
    }
    return text.replace(/^[\s·]+/, '').trim();
  }

  function getCards() {
    const links = [...document.querySelectorAll(TITLE)];
    if (links.length < 2 || !/^\/ranking\/(novel|fanfic)(\/|$)/.test(location.pathname)) return [];
    return links.map(link => {
      // The card is the biggest element around a title that holds no other title.
      let el = link;
      while (el.parentElement.querySelectorAll(TITLE).length === 1) el = el.parentElement;
      const read = selector => [...el.querySelectorAll(selector)]
        .map(a => a.textContent.replace('#', '').trim()).filter(Boolean);
      return {
        el, link,
        id: link.href.match(/_(\d+)(?:[/?#]|$)/)?.[1],
        tags: new Set(read('a[href*="/tags/"]').map(tag => tag.toUpperCase())),
        genres: new Set(read('a[href*="/stories/"]')),
        authors: new Set([readAuthor(el)].filter(Boolean)),
      };
    }).filter(card => card.id);
  }

  // Title, description, tags and author, without the site's buttons or ours.
  function searchText({ el, link }) {
    const copy = el.cloneNode(true);
    copy.querySelectorAll('.wnr-hide, a[href*="/book/"], a[title="Add to library"]')
      .forEach(node => node.remove());
    return `${link.textContent} ${copy.textContent}`.toLowerCase();
  }

  function passesSection({ field, match, only, excluded }, card) {
    const values = card[field];
    if ([...values].some(value => excluded.has(value))) return false;
    return !only.size || [...only][match](value => values.has(value));
  }

  // The site shows "Add" by default, and "In Library" for books you have.
  function inLibrary({ el }) {
    const label = el.querySelector('._add_library');
    return Boolean(label && getComputedStyle(label).display !== 'none');
  }

  // Every filter a book has to pass. New filters go here.
  function isVisible(card, isHidden, query) {
    return (showHidden.checked || !isHidden) &&
      !(hideLibrary.checked && card.owned) &&
      sections.every(section => passesSection(section, card)) &&
      (!query || searchText(card).includes(query));
  }

  function drawHideButton({ el, link, id }, isHidden) {
    let button = el.querySelector('.wnr-hide');
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'wnr-hide';
      button.addEventListener('click', event => {
        event.stopPropagation();
        toggle('hidden', button.dataset.id);
        apply();
      });
      link.closest('h3').after(button);
    }
    button.dataset.id = id;
    const label = isHidden ? 'Unhide' : 'Hide';
    if (button.textContent !== label) button.textContent = label;
  }

  function make(tag, props, ...children) {
    const el = Object.assign(document.createElement(tag), props);
    el.append(...children);
    return el;
  }

  // Sets a value to 'only', 'not' (hide) or '' (off).
  function setFilter(section, value, mode) {
    const excluded = load(section.stored);
    excluded.delete(value);
    section.only.delete(value);
    if (mode === 'only') section.only.add(value);
    if (mode === 'not') excluded.add(value);
    GM_setValue(section.stored, [...excluded]);
  }

  // Narrows the open list to what's typed above it.
  function filterRows() {
    const query = current.query.trim().toLowerCase();
    let found = 0;
    for (const row of list.children) {
      row.hidden = !row.dataset.value.toLowerCase().includes(query);
      if (!row.hidden) found++;
    }
    const name = current.label.toLowerCase();
    none.hidden = found > 0;
    none.textContent = query ? `No matching ${name}` : `No ${name} on this page`;
  }

  // Updates the tab counts, and rebuilds the open list only when it changes.
  function drawList(cards) {
    for (const section of sections) {
      const counts = new Map([...section.only, ...section.excluded].map(value => [value, 0]));
      for (const card of cards) {
        for (const value of card[section.field]) counts.set(value, (counts.get(value) || 0) + 1);
      }
      section.rows = [...counts]
        .sort(([a, m], [b, n]) => n - m || a.localeCompare(b))
        .map(([value, n]) => [value, n,
          section.only.has(value) ? 'only' : section.excluded.has(value) ? 'not' : '']);
      section.tab.lastChild.textContent = section.rows.filter(([, n]) => n).length;
      section.tab.setAttribute('aria-pressed', section === current);
    }
    const key = JSON.stringify([current.field, current.rows]);
    if (key === drawnList) return;
    drawnList = key;
    const top = list.scrollTop;
    list.replaceChildren(...current.rows.map(([value, n, state]) => {
      const button = (mode, text) => {
        const el = make('button', { type: 'button' }, text);
        el.dataset.mode = mode;
        el.setAttribute('aria-pressed', state === mode);
        el.setAttribute('aria-label', `${text} ${value}`);
        return el;
      };
      const row = make('div', { className: 'wnr-row' },
        make('span', { className: 'wnr-name', title: value }, value),
        make('span', { className: 'wnr-n' }, n),
        button('only', 'Only'), button('not', 'Hide'));
      Object.assign(row.dataset, { value, state });
      return row;
    }));
    list.scrollTop = top;
    filterRows();
  }

  // Every active filter in one place, each removable with a click.
  function drawActive() {
    const pills = sections.flatMap(section => [
      ...[...section.only].map(value => [section, value, 'only']),
      ...[...section.excluded].map(value => [section, value, 'not']),
    ]).map(([section, value, state]) => {
      const pill = make('button', { type: 'button', title: 'Remove this filter' },
        `${state === 'only' ? 'Only' : 'Hide'} ${value} ×`);
      pill.dataset.state = state;
      pill.addEventListener('click', () => { setFilter(section, value, ''); apply(); });
      return pill;
    });
    activeBar.hidden = !pills.length;
    if (!pills.length) return activeBar.replaceChildren();
    const clear = make('button', { type: 'button', className: 'wnr-clear' }, 'Clear all');
    clear.addEventListener('click', clearFilters);
    activeBar.replaceChildren(...pills, clear);
  }

  function clearFilters() {
    if (!confirm('Clear all tag, genre and author filters?')) return;
    for (const section of sections) {
      section.only.clear();
      GM_setValue(section.stored, []);
    }
    apply();
  }

  // Writes hidden books and filter picks to a file, for another browser or device.
  function saveFilters() {
    const data = {
      app: 'wn-ranking-helper',
      hidden: [...load('hidden')],
      excluded: Object.fromEntries(sections.map(s => [s.field, [...load(s.stored)]])),
      only: Object.fromEntries(sections.map(s => [s.field, [...s.only]])),
    };
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    link.download = `webnovel-ranking-filters-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  // Adds a saved file's filters to the ones already here. It never removes a hidden one.
  async function loadFilters(file) {
    let data;
    try { data = JSON.parse(await file.text()); } catch { data = null; }
    if (data?.app !== 'wn-ranking-helper') return alert('That is not a ranking filters file.');
    const strings = list => Array.isArray(list) ? list.filter(v => typeof v === 'string') : [];
    const add = (key, list) => GM_setValue(key, [...new Set([...load(key), ...strings(list)])]);
    add('hidden', data.hidden);
    for (const { field, stored, only } of sections) {
      add(stored, data.excluded?.[field]);
      for (const value of strings(data.only?.[field])) only.add(value);
      for (const value of load(stored)) only.delete(value); // hiding wins over "only"
    }
    apply();
    alert('Filters loaded.');
  }

  function isDarkPage() {
    for (let el = document.querySelector(TITLE) || document.body; el; el = el.parentElement) {
      const [r, g, b, a = 1] = (getComputedStyle(el).backgroundColor.match(/[\d.]+/g) || []).map(Number);
      if (b !== undefined && a > 0.5) return 0.299 * r + 0.587 * g + 0.114 * b < 128;
    }
    return false;
  }

  function render() {
    observer.disconnect(); // don't react to our own changes
    const cards = getCards();
    const hidden = load('hidden');
    for (const section of sections) section.excluded = load(section.stored);
    const query = search.value.trim().toLowerCase();
    let shown = 0;
    let hiddenHere = 0;
    let ownedHere = 0;
    for (const card of cards) {
      const isHidden = hidden.has(card.id);
      card.owned = inLibrary(card);
      if (card.owned) ownedHere++;
      const visible = loading || isVisible(card, isHidden, query);
      drawHideButton(card, isHidden);
      card.el.style.display = visible ? '' : 'none';
      card.el.style.opacity = isHidden ? '0.5' : '';
      if (visible) shown++;
      if (isHidden) hiddenHere++;
    }
    drawList(cards);
    drawActive();

    const collapsed = GM_getValue('collapsed', window.innerWidth < 1480);
    const count = `${shown} of ${cards.length}`;
    panel.hidden = !cards.length;
    panel.classList.toggle('wnr-collapsed', collapsed);
    openButton.hidden = !collapsed;
    body.hidden = collapsed;
    openButton.textContent = shown < cards.length ? `Filters ${shown}/${cards.length}` : 'Filters';
    $('.wnr-count').textContent = `${count} books shown`;
    $('.wnr-hidden').textContent = `Show hidden books (${hiddenHere})`;
    $('.wnr-owned-count').textContent = `Hide books in my library (${ownedHere})`;
    document.documentElement.classList.toggle('wnr-dark', isDarkPage());
    observer.observe(document.body, { childList: true, subtree: true, attributeFilter: ['class', 'style'] });
  }

  // The scroll event nudges the site's lazy image loader after cards move.
  function apply() {
    render();
    window.dispatchEvent(new Event('scroll'));
  }

  // Attribute changes only matter on the library button and its label.
  const observer = new MutationObserver(changes => {
    if (timer || !changes.some(c => c.type === 'childList' || c.target.matches('._add_library, .add_to_library'))) return;
    timer = setTimeout(() => { timer = 0; render(); }, 200);
  });

  for (const section of sections) {
    section.tab = make('button', { type: 'button' }, section.label, make('span', {}));
    section.tab.addEventListener('click', () => {
      current = section;
      find.value = section.query;
      find.placeholder = `Find ${section.label.toLowerCase()}`;
      list.scrollTop = 0;
      render();
    });
    $('.wnr-tabs').append(section.tab);
  }
  find.addEventListener('input', () => { current.query = find.value; filterRows(); });
  list.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const { value, state } = button.parentElement.dataset;
    const { mode } = button.dataset;
    setFilter(current, value, state === mode ? '' : mode);
    apply();
    [...list.children].find(row => row.dataset.value === value)
      ?.querySelector(`[data-mode="${mode}"]`).focus({ preventScroll: true });
  });
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.target.value) $('.wnr-close').click();
  });
  const picker = $('input[type="file"]');
  $('.wnr-save').addEventListener('click', saveFilters);
  $('.wnr-load').addEventListener('click', () => picker.click());
  picker.addEventListener('change', async () => {
    if (picker.files[0]) await loadFilters(picker.files[0]);
    picker.value = '';
  });
  // Scrolls down until the site stops adding books. Click again to stop.
  const loadButton = $('.wnr-all');
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  loadButton.addEventListener('click', async () => {
    if (loading) { loading = false; loadButton.disabled = true; return; }
    loading = true; // every book shows meanwhile, so the page stays long enough to scroll
    apply();
    const startY = window.scrollY;
    let count = 0;
    let idle = 0;
    while (loading && idle < 5) {
      const cards = getCards();
      idle = cards.length > count ? 0 : idle + 1;
      count = cards.length;
      loadButton.textContent = `Stop (${count} loaded)`;
      cards.at(-1)?.el.scrollIntoView();
      window.dispatchEvent(new Event('scroll'));
      await wait(100);
      window.scrollTo(0, document.documentElement.scrollHeight);
      window.dispatchEvent(new Event('scroll'));
      await wait(900);
    }
    loading = false;
    loadButton.disabled = false;
    loadButton.textContent = 'Load all novels';
    window.scrollTo(0, startY);
    apply();
  });
  search.addEventListener('input', apply);
  showHidden.addEventListener('change', apply);
  hideLibrary.addEventListener('change', () => { GM_setValue('hideLibrary', hideLibrary.checked); apply(); });
  window.addEventListener('focus', render);
  openButton.addEventListener('click', () => { GM_setValue('collapsed', false); render(); });
  $('.wnr-close').addEventListener('click', () => { GM_setValue('collapsed', true); render(); openButton.focus(); });

  render();
})();
