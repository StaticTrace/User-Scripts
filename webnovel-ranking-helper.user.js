// ==UserScript==
// @name         WebNovel Ranking Helper
// @namespace    wn-ranking-helper
// @version      0.6.0
// @description  Search, tag, genre and author filters and a hide button for WebNovel novel and fan-fic rankings
// @match        https://www.webnovel.com/ranking/*
// @grant        GM_getValue
// @grant        GM_setValue
// @run-at       document-idle
// ==/UserScript==

(() => {
  'use strict';

  const TITLE = 'h3 a[href*="/book/"]';
  let timer = 0;

  // One collapsible chip list per entry. A book has one genre and one author, so it
  // needs to match any "only" genre or author, but every "only" tag.
  const sections = [
    { label: 'Tags', field: 'tags', stored: 'excluded', match: 'every' },
    { label: 'Genres', field: 'genres', stored: 'excludedGenres', match: 'some' },
    { label: 'Authors', field: 'authors', stored: 'excludedAuthors', match: 'some' },
  ].map(section => ({ ...section, only: new Set(), excluded: new Set(), drawn: '' }));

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
    #wnr-panel, .wnr-hide { --bg: #fff; --fg: #1f222b; --soft: #f3f5fa; --line: #e3e6ee; --accent: #3b62e0; }
    .wnr-dark #wnr-panel, .wnr-dark .wnr-hide {
      --bg: #202124; --fg: #e6e7ea; --soft: #2b2d32; --line: #383a40; --accent: #4a6cdb; }
    #wnr-panel { position: fixed; right: 16px; bottom: 16px; z-index: 99999; box-sizing: border-box;
      width: 280px; max-height: calc(100vh - 32px); overflow: auto; padding: 12px; background: var(--bg);
      color: var(--fg); border: 1px solid var(--line); border-radius: 14px; box-shadow: 0 10px 30px #0003;
      font-size: 13px; line-height: 1.4; text-align: left; }
    #wnr-panel.wnr-collapsed { width: auto; padding: 0; border: 0; background: none; box-shadow: none; }
    #wnr-panel[hidden], #wnr-panel [hidden] { display: none !important; }
    .wnr-body { display: flex; flex-direction: column; gap: 8px; }
    .wnr-head { display: flex; align-items: center; gap: 8px; }
    .wnr-head button { margin-left: auto; }
    #wnr-panel input[type="search"] { box-sizing: border-box; width: 100%; height: 32px; padding: 0 12px;
      border: 1px solid var(--line); border-radius: 8px; background: var(--soft); color: var(--fg);
      font: inherit; }
    #wnr-panel summary { cursor: pointer; }
    #wnr-panel button, .wnr-hide { font: inherit; padding: 2px 9px; border: 1px solid var(--line);
      border-radius: 999px; background: var(--soft); color: var(--fg); cursor: pointer; }
    #wnr-panel button.wnr-open { padding: 10px 18px; border: 0; background: var(--accent); color: #fff;
      font-weight: bold; }
    .wnr-chips { display: flex; flex-wrap: wrap; gap: 4px; max-height: 30vh; overflow: auto;
      padding: 6px 2px 2px; }
    #wnr-panel .wnr-chips button { font-size: 11px; }
    #wnr-panel .wnr-chips button[data-state="only"] { background: var(--accent); color: #fff; }
    #wnr-panel .wnr-chips button[data-state="not"] { text-decoration: line-through; color: #d93a4c;
      border-color: currentColor; }
    .wnr-hide { margin: 4px 0; font-size: 12px; }
    #wnr-panel .wnr-find { margin-top: 6px; }
    .wnr-none { padding: 6px 2px 0; opacity: 0.7; }
    .wnr-foot { display: flex; gap: 8px; }
    .wnr-foot button { flex: 1; }
  `;
  document.head.append(style);

  const panel = document.createElement('div');
  panel.id = 'wnr-panel';
  panel.hidden = true;
  panel.innerHTML = `
    <button type="button" class="wnr-open">Ranking tools</button>
    <div class="wnr-body">
      <div class="wnr-head"><strong>Ranking tools</strong><span class="wnr-count"></span>
        <button type="button" class="wnr-close" aria-label="Hide ranking tools">–</button></div>
      <input type="search" placeholder="Title, description, tag, author" aria-label="Search">
      <label><input type="checkbox"> Show hidden books</label>
      <div class="wnr-foot"><button type="button" class="wnr-save">Save filters</button>
        <button type="button" class="wnr-load">Load filters</button></div>
      <input type="file" accept=".json" hidden>
    </div>`;
  document.body.append(panel);

  const $ = selector => panel.querySelector(selector);
  const search = $('input[type="search"]');
  const showHidden = $('input[type="checkbox"]');
  const body = $('.wnr-body');
  const openButton = $('.wnr-open');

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

  // Every filter a book has to pass. New filters go here.
  function isVisible(card, isHidden, query) {
    return (showHidden.checked || !isHidden) &&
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

  // Narrows a section's chips to what's typed in its own search box.
  function filterChips({ find, box, none }) {
    const query = find.value.trim().toLowerCase();
    let found = 0;
    for (const chip of box.children) {
      chip.hidden = !chip.dataset.value.toLowerCase().includes(query);
      if (!chip.hidden) found++;
    }
    none.hidden = !query || found > 0;
  }

  // Rebuilds a section's chips only when something about them changes.
  function drawSection(section, cards) {
    const { label, field, only, excluded, summary, box } = section;
    const counts = new Map([...only, ...excluded].map(value => [value, 0]));
    for (const card of cards) {
      for (const value of card[field]) counts.set(value, (counts.get(value) || 0) + 1);
    }
    const chips = [...counts]
      .sort(([a, m], [b, n]) => n - m || a.localeCompare(b))
      .map(([value, n]) => [value, n, only.has(value) ? 'only' : excluded.has(value) ? 'not' : '']);
    if (section.drawn === JSON.stringify(chips)) return;
    section.drawn = JSON.stringify(chips);
    const active = only.size + excluded.size;
    const listed = chips.filter(([, n]) => n).length;
    summary.textContent = `${label} (${listed})${active ? `, ${active} active` : ''}`;
    box.replaceChildren(...chips.map(([value, n, state]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.title = 'Click: only this, then hide it, then off';
      button.textContent = `${value} ${n}`;
      Object.assign(button.dataset, { value, state });
      return button;
    }));
    filterChips(section);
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
    for (const card of cards) {
      const isHidden = hidden.has(card.id);
      const visible = isVisible(card, isHidden, query);
      drawHideButton(card, isHidden);
      card.el.style.display = visible ? '' : 'none';
      if (visible) shown++;
    }
    for (const section of sections) drawSection(section, cards);

    const collapsed = GM_getValue('collapsed', window.innerWidth < 1480);
    const count = `${shown} of ${cards.length}`;
    panel.hidden = !cards.length;
    panel.classList.toggle('wnr-collapsed', collapsed);
    openButton.hidden = !collapsed;
    body.hidden = collapsed;
    openButton.textContent = shown < cards.length ? `Ranking tools (${count})` : 'Ranking tools';
    $('.wnr-count').textContent = count;
    document.documentElement.classList.toggle('wnr-dark', isDarkPage());
    observer.observe(document.body, { childList: true, subtree: true });
  }

  // The scroll event nudges the site's lazy image loader after cards move.
  function apply() {
    render();
    window.dispatchEvent(new Event('scroll'));
  }

  const observer = new MutationObserver(() => {
    if (!timer) timer = setTimeout(() => { timer = 0; render(); }, 200);
  });

  for (const section of sections) {
    const details = document.createElement('details');
    const name = section.label.toLowerCase();
    details.innerHTML = `<summary></summary>
      <input type="search" class="wnr-find" placeholder="Find ${name}" aria-label="Find ${name}">
      <div class="wnr-chips"></div><div class="wnr-none" hidden>No matching ${name}</div>`;
    [section.summary, section.find, section.box, section.none] = details.children;
    section.find.addEventListener('input', () => filterChips(section));
    showHidden.closest('label').before(details);

    // Each click steps a chip through: off, only, hide, off.
    section.box.addEventListener('click', event => {
      const { value } = event.target.dataset;
      if (!value) return;
      if (section.only.delete(value) || load(section.stored).has(value)) toggle(section.stored, value);
      else section.only.add(value);
      apply();
      [...section.box.children].find(chip => chip.dataset.value === value)?.focus();
    });
  }
  const picker = $('input[type="file"]');
  $('.wnr-save').addEventListener('click', saveFilters);
  $('.wnr-load').addEventListener('click', () => picker.click());
  picker.addEventListener('change', async () => {
    if (picker.files[0]) await loadFilters(picker.files[0]);
    picker.value = '';
  });
  search.addEventListener('input', apply);
  showHidden.addEventListener('change', apply);
  window.addEventListener('focus', render);
  openButton.addEventListener('click', () => { GM_setValue('collapsed', false); render(); });
  $('.wnr-close').addEventListener('click', () => { GM_setValue('collapsed', true); render(); });

  render();
})();
