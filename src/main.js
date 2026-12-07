import './style.css';
import * as db from './db.js';
import { processPhoto } from './photos.js';
import { exportBackup, parseBackup } from './backup.js';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const app = $('#app');

const DAY = 86400000;
const MAX_PHOTOS = 10;
const MAX_NOTE = 20000;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const RATING_TEXT = { 1: '아쉬웠어요', 2: '그저 그랬어요', 3: '괜찮았어요', 4: '좋았어요', 5: '최고의 한 잔' };
const FILTERS = [
  { key: 'all', label: '전체', test: () => true },
  { key: 'photo', label: '사진', test: (r) => r.photos.length > 0 },
  { key: 'top', label: '4점 이상', test: (r) => r.rating >= 4 },
  { key: 'revisit', label: '또 갈 곳', test: (r) => r.revisit === true },
];
const byDate = (a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt);
const SORTS = {
  date: { label: '방문일 최신순', compare: byDate },
  updated: { label: '최근 작성순', compare: (a, b) => b.updatedAt.localeCompare(a.updatedAt) },
  rating: { label: '별점 높은순', compare: (a, b) => b.rating - a.rating || byDate(a, b) },
  name: { label: '카페 이름순', compare: (a, b) => a.cafe.localeCompare(b.cafe, 'ko') || byDate(a, b) },
};

// Simple icons drawn on a 24px grid with one 2px stroke (shapes based on Lucide, ISC license, https://lucide.dev).
const ICONS = {
  journal: '<path d="M4 5h16"/><path d="M4 12h16"/><path d="M4 19h10"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  settings: '<path d="M4 7h9"/><path d="M19 7h1"/><path d="M4 17h1"/><path d="M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  back: '<path d="M19 12H5"/><path d="m11 18-6-6 6-6"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  arrow: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  camera: '<path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="3.5"/>',
  images: '<rect width="18" height="18" x="3" y="3"/><path d="m3 17 5-5 4 4 3-3 6 6"/>',
  heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 21h16"/>',
  upload: '<path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M4 21h16"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13 7 4 4"/>',
  trash: '<path d="M3 6h18"/><path d="M6 6v15h12V6"/><path d="M9 6V3h6v3"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  calendar: '<rect width="18" height="17" x="3" y="4"/><path d="M3 10h18"/><path d="M8 2v4"/><path d="M16 2v4"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-5"/><path d="M12 8h.01"/>',
  storage: '<rect width="18" height="7" x="3" y="13"/><path d="M3 13 6 4h12l3 9"/><path d="M7 16.5h.01"/>',
  phone: '<rect width="12" height="20" x="6" y="2"/><path d="M12 18h.01"/>',
  share: '<path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M5 12v9h14v-9"/>',
};
const icon = (name, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`;

// The logo is a wordmark only.
const WORDMARK = '<span class="wordmark">카페 한 잔</span>';

function stars(n, cls = '') {
  const items = [1, 2, 3, 4, 5].map((i) => `<svg class="star${i <= n ? ' on' : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS.star}</svg>`).join('');
  return `<span class="stars ${cls}" role="img" aria-label="별점 ${n}점">${items}</span>`;
}

// The first sentence (or line) of a note, for text-only cards.
function firstSentence(text) {
  const line = text.trim().split(/\n+/)[0].trim();
  const match = line.match(/^.+?[.!?。…~](?=\s|$)/);
  const sentence = match ? match[0] : line;
  return sentence.length > 90 ? `${sentence.slice(0, 88).trimEnd()}…` : sentence;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pad = (n) => String(n).padStart(2, '0');
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);
function weekday(s) {
  if (!isDate(s)) return '';
  const [y, m, d] = s.split('-').map(Number);
  return WEEKDAYS[new Date(y, m - 1, d).getDay()];
}
const EN_DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const EN_MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
// Receipt-style date for the monospace lines, e.g. "2026.12.07 MON".
function monoDate(s) {
  if (!isDate(s)) return s;
  const [y, m, d] = s.split('-').map(Number);
  return `${s.replaceAll('-', '.')} ${EN_DAYS[new Date(y, m - 1, d).getDay()]}`;
}
function longDate(s) {
  if (!isDate(s)) return s;
  const [y, m, d] = s.split('-').map(Number);
  return `${y}년 ${m}월 ${d}일 ${weekday(s)}요일`;
}
const monthLabel = (key) => `${key.slice(0, 4)}.${key.slice(5, 7)} ${EN_MONTHS[Number(key.slice(5, 7)) - 1] || ''}`;
const pad3 = (n) => String(n).padStart(3, '0');
const recordNo = (n) => `No.${pad3(n)}`;

// Every record gets a running number by visit date (oldest = No.001), and each visit its place
// among the visits to the same cafe. Ties on the same day are broken by id so numbers stay put.
function numbering(records) {
  const sorted = [...records].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const no = new Map();
  const nth = new Map();
  const perCafe = new Map();
  sorted.forEach((r, i) => {
    no.set(r.id, i + 1);
    const key = cafeKey(r.cafe);
    perCafe.set(key, (perCafe.get(key) || 0) + 1);
    nth.set(r.id, perCafe.get(key));
  });
  return { no, nth, perCafe };
}

// Small round "stamps" for a visit: revisit wish, then first / nth visit.
function stamps(r, nums, cls = '') {
  const nth = nums.nth.get(r.id) || 1;
  const items = [];
  if (r.revisit) items.push('<span class="stamp stamp-revisit">또 갈 곳</span>');
  items.push(nth === 1 ? '<span class="stamp">첫 방문</span>' : `<span class="stamp"><b>${nth}</b>번째</span>`);
  return `<span class="stamps ${cls}">${items.join('')}</span>`;
}
const cafeKey = (name) => name.trim().toLowerCase();
const recordPath = (id) => `/record/${encodeURIComponent(id)}`;
const editPath = (id) => `/edit/${encodeURIComponent(id)}`;
function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '-';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))}KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)}MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)}GB`;
}

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

const state = { records: [], filter: 'all', term: '', sort: 'date' };
let view = 'home'; // home | detail | editor | settings | leaving
let editing = null; // the record being edited (working copy)
let original = null; // saved version of `editing`, if it already exists
let urls = [];
let queue = Promise.resolve(); // serialises draft writes
let autosaveTimer = null;
let photoBusy = false;
let backupBusy = false;
let persisted = false;
let updateRequested = false;

// Short confirmations float just above the tab bar (or save bar) and leave after 2 seconds;
// errors stay a little longer so they can be read.
function toast(message, ms = 2000) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), ms);
}

function fail(e) {
  e = e || new Error('기기 저장소에 쓰지 못했습니다.');
  console.error(e);
  toast(e.name === 'QuotaExceededError' ? '기기 저장 공간이 부족합니다. 백업 후 공간을 확보해 주세요.' : e.message || '작업에 실패했습니다. 다시 시도해 주세요.', 4500);
}

function imageURL(blob) {
  const url = URL.createObjectURL(blob);
  urls.push(url);
  return url;
}

function cleanup() {
  const old = urls;
  urls = [];
  setTimeout(() => old.forEach(URL.revokeObjectURL), 1000);
}

/* ------------------------------------------------------------------ */
/* Routing (hash based, so the phone's back gesture works)             */
/* ------------------------------------------------------------------ */

let rendered = null;
let renderToken = 0;
const scrollMemory = new Map();

const currentPath = () => location.hash.replace(/^#/, '') || '/';

function canLeave() {
  if (!photoBusy) return true;
  toast('사진을 처리하고 있어요. 잠시 기다려 주세요.');
  return false;
}

function navigate(path) {
  if (!canLeave()) return;
  if (path === currentPath()) {
    render();
    return;
  }
  history.pushState({ app: true, from: currentPath() }, '', `#${path}`);
  render();
}

function replace(path) {
  history.replaceState(history.state, '', `#${path}`);
  render();
}

// Go back if we came from `path`, otherwise replace the current entry with it.
function goBackOr(path) {
  if (!canLeave()) return;
  if (history.state?.app && history.state.from === path) history.back();
  else replace(path);
}

function onLocationChange() {
  const path = currentPath();
  if (path === rendered) return;
  if (photoBusy) {
    history.pushState({ app: true, from: path }, '', `#${rendered}`);
    toast('사진을 처리하고 있어요. 잠시 기다려 주세요.');
    return;
  }
  render(true);
}

function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

async function render(restoreScroll = false) {
  const token = ++renderToken;
  if (view === 'editor') flushAutosave();
  if (rendered) scrollMemory.set(rendered, window.scrollY);
  const path = currentPath();
  rendered = path;
  $$('dialog').forEach((d) => {
    d.close();
    d.remove();
  });
  await queue.catch(() => {});
  const stale = () => token !== renderToken;
  const [, name = '', rawId = ''] = path.split('/');
  const id = safeDecode(rawId);
  try {
    if (name === '') {
      const data = await loadHome();
      if (stale()) return;
      renderHome(data);
    } else if (name === 'settings') {
      const data = await loadSettings();
      if (stale()) return;
      renderSettings(data);
    } else if (name === 'new' || name === 'edit' || name === 'record') {
      const [records, savedDraft] = await Promise.all([db.getAll(), db.getMeta('draft')]);
      if (stale()) return;
      state.records = records;
      if (name === 'new') {
        renderEditor(null, savedDraft);
      } else {
        const record = records.find((r) => r.id === id);
        if (!record) {
          toast('기록을 찾을 수 없어요.');
          replace('/');
          return;
        }
        if (name === 'edit') renderEditor(record, savedDraft);
        else renderDetail(record);
      }
    } else {
      replace('/');
      return;
    }
  } catch (e) {
    fail(e);
    return;
  }
  window.scrollTo(0, restoreScroll ? scrollMemory.get(path) || 0 : 0);
}

/* ------------------------------------------------------------------ */
/* Layout                                                              */
/* ------------------------------------------------------------------ */

function navButton(key, label, iconName, active, cls = '') {
  const current = active === key;
  return `<button type="button" data-nav="${key}" aria-label="${label}" class="${cls}${current ? ' active' : ''}"${current ? ' aria-current="page"' : ''}>${icon(iconName)}<span>${label}</span></button>`;
}

// On phones the menu is a bottom tab bar (hidden while writing, so it never covers the fields);
// on wide screens it moves into the top header. CSS shows only one of the two.
function shell(content, active = '', { tabbar = true, page = '' } = {}) {
  document.body.classList.toggle('no-tabbar', !tabbar);
  app.innerHTML = `
    <header class="header">
      <div class="header-inner">
        <a href="#/" class="brand" aria-label="카페 한 잔 홈">${WORDMARK}</a>
        <span class="masthead" aria-hidden="true">${monoDate(today())}</span>
        <nav class="top-nav" aria-label="주 메뉴">
          ${navButton('home', '나의 기록', 'journal', active, 'nav-link')}
          ${navButton('settings', '설정', 'settings', active, 'nav-link')}
          <button type="button" class="primary nav-new" data-nav="new" aria-label="기록 남기기">${icon('plus')}<span>기록 남기기</span></button>
        </nav>
      </div>
    </header>
    <main id="main" class="page-${page}">${content}</main>
    ${tabbar ? `<nav class="bottom-nav" aria-label="주 메뉴">
      ${navButton('home', '나의 기록', 'journal', active)}
      <button type="button" class="new-nav" data-nav="new" aria-label="기록 남기기"><span class="new-nav-icon">${icon('plus')}</span><span>기록 남기기</span></button>
      ${navButton('settings', '설정', 'settings', active)}
    </nav>` : ''}`;
  $('.brand').onclick = (e) => {
    e.preventDefault();
    navigate('/');
  };
  const targets = { home: '/', new: '/new', settings: '/settings' };
  $$('[data-nav]').forEach((b) => (b.onclick = () => navigate(targets[b.dataset.nav])));
}

function confirmDialog({ title, message, confirm = '확인', cancel = '취소', danger = false }) {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'confirm';
    dialog.innerHTML = `<h2>${esc(title)}</h2><p>${esc(message)}</p>
      <div class="actions">
        <button type="button" class="secondary" data-value="cancel">${esc(cancel)}</button>
        <button type="button" class="${danger ? 'danger' : 'primary'}" data-value="ok">${esc(confirm)}</button>
      </div>`;
    document.body.append(dialog);
    // Settle from the click itself; the async `close` event only covers Escape / route changes.
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      if (dialog.open) dialog.close();
      dialog.remove();
      resolve(ok);
    };
    dialog.addEventListener('close', () => finish(false));
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) finish(false);
    });
    $$('[data-value]', dialog).forEach((b) => (b.onclick = () => finish(b.dataset.value === 'ok')));
    dialog.showModal();
  });
}

function lightbox(src, alt) {
  const dialog = document.createElement('dialog');
  dialog.className = 'lightbox';
  dialog.innerHTML = `<button type="button" class="lightbox-close" aria-label="닫기">${icon('close')}</button><img src="${src}" alt="${esc(alt)}">`;
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('click', () => {
    dialog.close();
    dialog.remove();
  });
  dialog.showModal();
}

/* ------------------------------------------------------------------ */
/* Home                                                                */
/* ------------------------------------------------------------------ */

async function loadHome() {
  const [records, draft, lastBackup, firstUse] = await Promise.all([db.getAll(), db.getMeta('draft'), db.getMeta('lastBackup'), db.getMeta('firstUse')]);
  return { records, draft, overdue: Date.now() - (lastBackup || firstUse) > 30 * DAY };
}

// Receipt-style figures under the headline: all cups, cafes, this month, places to go back to.
function statsStrip(records) {
  const month = today().slice(0, 7);
  const stats = [
    ['TOTAL', records.length, '모든 기록'],
    ['CAFES', new Set(records.map((r) => cafeKey(r.cafe))).size, '다녀온 카페'],
    [EN_MONTHS[Number(month.slice(5)) - 1], records.filter((r) => r.date.startsWith(month)).length, '이번 달 기록'],
    ['AGAIN', records.filter((r) => r.revisit).length, '또 갈 곳'],
  ];
  return `<dl class="stats">${stats.map(([label, n, title]) => `<div><dt>${label}<span class="sr-only"> ${title}</span></dt><dd>${pad3(n)}</dd></div>`).join('')}</dl>`;
}

let chipObserver = null;

// Filter chips scroll sideways; an edge fades while there is more to see in that direction.
function watchChipFade() {
  chipObserver?.disconnect();
  const wrap = $('#chips-wrap');
  if (!wrap) return;
  const chips = $('.chips', wrap);
  const update = () => {
    const max = chips.scrollWidth - chips.clientWidth;
    wrap.classList.toggle('fade-start', chips.scrollLeft > 2);
    wrap.classList.toggle('fade-end', chips.scrollLeft < max - 2);
  };
  chips.addEventListener('scroll', update, { passive: true });
  if ('ResizeObserver' in window) {
    chipObserver = new ResizeObserver(update);
    chipObserver.observe(chips);
  }
  update();
}

function renderHome({ records, draft, overdue }) {
  view = 'home';
  state.records = records;
  const hasRecords = records.length > 0;
  const year = today().slice(0, 4);
  const chips = FILTERS.map(({ key, label, test }) => {
    const count = key === 'all' ? records.length : records.filter(test).length;
    return `<button type="button" class="chip" data-filter="${key}" aria-pressed="${state.filter === key}">${label}<span class="chip-count">${pad3(count)}</span></button>`;
  }).join('');
  const sortOptions = Object.entries(SORTS)
    .map(([key, { label }]) => `<option value="${key}"${state.sort === key ? ' selected' : ''}>${label}</option>`)
    .join('');
  const notices = [
    draft ? `<button id="resume" class="notice" type="button"><span class="notice-tag">DRAFT</span><span class="notice-text">작성하던 기록${draft.cafe.trim() ? ` · ${esc(draft.cafe.trim())}` : ''}</span><strong>이어서 쓰기${icon('arrow')}</strong></button>` : '',
    overdue ? `<button id="backup-reminder" class="notice" type="button"><span class="notice-tag">BACKUP</span><span class="notice-text">마지막 백업 후 30일 지남</span><strong>백업하기${icon('arrow')}</strong></button>` : '',
  ].join('');

  shell(
    hasRecords
      ? `<section class="hero">
          <p class="kicker"><span>VOL. ${year}</span><span>${pad3(records.length)} CUPS</span></p>
          <h1 class="headline">MY CUPS. <br class="br-m">${year}</h1>
          ${statsStrip(records)}
        </section>
        ${notices ? `<div class="notices">${notices}</div>` : ''}
        <div class="toolbar">
          <div class="chips-wrap" id="chips-wrap"><div class="chips" role="group" aria-label="기록 필터">${chips}</div></div>
          <div class="search-row">
            <label class="search">${icon('search')}<input type="search" id="search" placeholder="카페, 메뉴, 이야기" aria-label="기록 검색" value="${esc(state.term)}" enterkeyhint="search"></label>
            <label class="sort"><span class="sr-only">정렬</span><select id="sort" aria-label="기록 정렬">${sortOptions}</select>${icon('chevron')}</label>
          </div>
        </div>
        <section class="journal" aria-label="나의 카페 기록"><div id="cards" class="cards"></div></section>
        <footer class="colophon"><span>카페 한 잔</span><span>VOL. ${year}</span><span>END.</span></footer>`
      : `${notices ? `<div class="notices">${notices}</div>` : ''}
        <section class="journal journal-empty" aria-label="나의 카페 기록"><div id="cards" class="cards"></div></section>`,
    'home',
    { page: hasRecords ? 'home' : 'home-empty' },
  );

  if ($('#resume')) $('#resume').onclick = () => navigate('/new');
  if ($('#backup-reminder')) $('#backup-reminder').onclick = () => navigate('/settings');
  if (hasRecords) {
    $('#search').oninput = (e) => {
      state.term = e.target.value;
      renderCards();
    };
    $('#sort').onchange = (e) => {
      state.sort = e.target.value;
      renderCards();
    };
    $$('.chip').forEach(
      (chip) =>
        (chip.onclick = () => {
          state.filter = chip.dataset.filter;
          $$('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
          // Bring a chip that sits half under the edge fade fully into view.
          const row = chip.parentElement;
          const left = chip.offsetLeft - row.offsetLeft;
          if (left < row.scrollLeft || left + chip.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollTo({ left: left - 24, behavior: 'smooth' });
          renderCards();
        }),
    );
    watchChipFade();
  }
  renderCards();
}

const cardDate = (r) => `<time datetime="${esc(r.date)}">${esc(monoDate(r.date))}</time>`;
const cardNo = (r, nums) => `<span class="card-no"><small>No.</small>${pad3(nums.no.get(r.id))}</span>`;

// Records with photos are large magazine spreads; records without are small text cards
// that only take the height of their content.
function cardHtml(r, nums, feature = false) {
  const href = `#${recordPath(r.id)}`;
  const menu = r.menu.trim() ? `<span class="card-menu">${esc(r.menu)}</span>` : '';
  if (r.photos[0]) {
    return `<a class="card photo-card${feature ? ' feature' : ''}" href="${href}" data-id="${esc(r.id)}">
      <div class="card-photo">
        <img src="${imageURL(r.photos[0].thumbnail)}" alt="" loading="lazy" decoding="async" width="400" height="300">
        ${r.photos.length > 1 ? `<span class="photo-count">${icon('images')}${pad(r.photos.length)}</span>` : ''}
        ${stamps(r, nums)}
      </div>
      <div class="card-body">
        <div class="card-top">${cardNo(r, nums)}${stars(r.rating)}</div>
        <h3 class="card-title">${esc(r.cafe)}</h3>
        <p class="card-meta">${cardDate(r)}${menu}</p>
      </div>
    </a>`;
  }
  const quote = r.note.trim() ? firstSentence(r.note) : '';
  return `<a class="card text-card" href="${href}" data-id="${esc(r.id)}">
    <div class="card-top">${cardNo(r, nums)}${stamps(r, nums)}</div>
    <h3 class="card-title">${esc(r.cafe)}</h3>
    ${quote ? `<p class="card-quote">${esc(quote)}</p>` : ''}
    <p class="card-meta">${cardDate(r)}${menu}</p>
    ${stars(r.rating)}
  </a>`;
}

function renderCards() {
  const container = $('#cards');
  if (!container) return;
  const term = state.term.trim().toLowerCase();
  const filter = FILTERS.find((f) => f.key === state.filter) || FILTERS[0];
  const list = state.records
    .filter((r) => filter.test(r) && (!term || `${r.cafe} ${r.menu} ${r.note}`.toLowerCase().includes(term)))
    .sort((SORTS[state.sort] || SORTS.date).compare);

  // Revoke the previous cards' thumbnail URLs.
  cleanup();

  if (!list.length) {
    const none = state.records.length === 0;
    container.innerHTML = none
      ? `<div class="empty">
          <p class="kicker"><span>MY CUPS. ${today().slice(0, 4)}</span><span>No.000</span></p>
          <h1 class="headline">아직 한 잔도<br>없음.</h1>
          <button class="primary big" id="new-record" type="button">${icon('plus')}첫 잔 기록하기</button>
        </div>`
      : `<div class="empty empty-small">
          <h2>맞는 기록 없음.</h2>
          <p>다른 검색어나 필터로 찾아보세요.</p>
          <button type="button" class="secondary" id="reset-filters">검색·필터 초기화</button>
        </div>`;
    if ($('#new-record')) $('#new-record').onclick = () => navigate('/new');
    if ($('#reset-filters'))
      $('#reset-filters').onclick = () => {
        state.term = '';
        state.filter = 'all';
        $('#search').value = '';
        $$('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.filter === 'all')));
        renderCards();
      };
    return;
  }

  // Sorted by visit date, records are grouped by month. Each month is its own grid, so the
  // magazine layout never pulls a card across a month heading. The first photo of a group leads.
  const nums = numbering(state.records);
  const groups = [];
  for (const r of list) {
    const key = state.sort === 'date' ? r.date.slice(0, 7) : '';
    if (!groups.length || groups.at(-1).key !== key) groups.push({ key, items: [] });
    groups.at(-1).items.push(r);
  }
  container.innerHTML = groups
    .map(({ key, items }) => {
      const lead = items.find((r) => r.photos.length);
      const cards = items.map((r) => cardHtml(r, nums, r === lead)).join('');
      const heading = key ? `<h2 class="month-label"><span>${monthLabel(key)}</span><span>${pad3(items.length)} CUPS</span></h2>` : '';
      return `<section class="month">${heading}<div class="grid">${cards}</div></section>`;
    })
    .join('');
  $$('.card', container).forEach(
    (card) =>
      (card.onclick = (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        navigate(recordPath(card.dataset.id));
      }),
  );
  packGrid(container);
}

// Magazine packing: the grid has tiny rows, and each card spans as many as its own height needs,
// so small text cards stack tightly beside the big photo cards. Heights change when fonts load
// or the width changes, so the spans follow a ResizeObserver.
const ROW = 4;
let gridObserver = null;
function spanCard(card) {
  const gap = parseFloat(getComputedStyle(card.parentElement).columnGap) || 0;
  card.style.gridRowEnd = `span ${Math.ceil((card.getBoundingClientRect().height + gap) / ROW)}`;
}
function packGrid(container) {
  gridObserver?.disconnect();
  const cards = $$('.grid > .card', container);
  $$('.grid', container).forEach((g) => g.classList.add('packed'));
  cards.forEach(spanCard);
  if ('ResizeObserver' in window) {
    gridObserver = new ResizeObserver((entries) => entries.forEach((e) => e.target.isConnected && spanCard(e.target)));
    cards.forEach((c) => gridObserver.observe(c));
  }
}

/* ------------------------------------------------------------------ */
/* Detail                                                              */
/* ------------------------------------------------------------------ */

function renderDetail(r) {
  view = 'detail';
  cleanup();
  const nums = numbering(state.records);
  const nth = nums.nth.get(r.id) || 1;
  const total = nums.perCafe.get(cafeKey(r.cafe)) || 1;
  const single = r.photos.length === 1;
  const hasPhotos = r.photos.length > 0;

  shell(
    `<div class="page-top"><button class="back" id="back" type="button" aria-label="나의 기록으로 돌아가기">${icon('back')}나의 기록</button></div>
    <article class="detail${hasPhotos ? ' has-photos' : ''}">
      ${hasPhotos ? `
      <div class="gallery">
        <div class="detail-photos${single ? ' single' : ''}" id="gallery">${r.photos.map((p, i) => `<img src="${imageURL(p.image)}" alt="${esc(r.cafe)} 사진 ${i + 1}" decoding="async">`).join('')}</div>
        ${single ? '' : `<span class="gallery-count" id="gallery-count" aria-hidden="true">01 / ${pad(r.photos.length)}</span>`}
      </div>` : ''}
      <div class="detail-text">
        <header class="detail-head">
          <p class="detail-no">${recordNo(nums.no.get(r.id))}</p>
          <h1>${esc(r.cafe)}</h1>
          <div class="detail-sub">
            <time class="detail-date" datetime="${esc(r.date)}"><span class="sr-only">${esc(longDate(r.date))}</span><span aria-hidden="true">${esc(monoDate(r.date))}</span></time>
            ${stamps(r, nums, 'detail-stamps')}
          </div>
        </header>
        <dl class="receipt">
          <div><dt>MENU</dt><dd class="detail-menu${r.menu.trim() ? '' : ' empty-value'}">${esc(r.menu.trim() || '—')}</dd></div>
          <div><dt>RATING</dt><dd class="receipt-rating">${stars(r.rating)}<span><b>${r.rating}/5</b> ${RATING_TEXT[r.rating] || ''}</span></dd></div>
          <div><dt>VISIT</dt><dd>${total > 1 ? `<b class="mono">${pad(nth)}/${pad(total)}</b> ${nth === 1 ? '첫 방문' : `${nth}번째 방문`}` : '첫 방문'}</dd></div>
        </dl>
        ${r.note.trim() ? `<section class="detail-note"><h2 class="sr-only">기억하고 싶은 이야기</h2><p class="full-note">${esc(r.note)}</p></section>` : ''}
        <div class="detail-actions">
          <button class="secondary" id="edit" type="button">${icon('edit')}기록 수정</button>
          <button class="text-danger" id="delete" type="button">${icon('trash')}기록 삭제</button>
        </div>
      </div>
    </article>`,
    '',
    { page: 'detail' },
  );

  $('#back').onclick = () => goBackOr('/');
  $('#edit').onclick = () => navigate(editPath(r.id));
  $('#delete').onclick = async () => {
    const ok = await confirmDialog({ title: '이 기록을 삭제할까요?', message: '삭제한 기록은 백업 파일이 있어야 복원할 수 있어요.', confirm: '삭제하기', danger: true });
    if (!ok) return;
    try {
      await db.deleteRecord(r.id);
      if ((await db.getMeta('draft'))?.id === r.id) await db.clearDraft();
      toast('삭제 완료.');
      goBackOr('/');
    } catch (e) {
      fail(e);
    }
  };
  const gallery = $('#gallery');
  if (gallery) {
    $$('img', gallery).forEach((img) => (img.onclick = () => lightbox(img.src, img.alt)));
    const counter = $('#gallery-count');
    if (counter)
      gallery.addEventListener(
        'scroll',
        () => {
          const index = Math.round(gallery.scrollLeft / gallery.clientWidth) + 1;
          counter.textContent = `${pad(Math.min(index, r.photos.length))} / ${pad(r.photos.length)}`;
        },
        { passive: true },
      );
  }
}

/* ------------------------------------------------------------------ */
/* Editor                                                              */
/* ------------------------------------------------------------------ */

function blankRecord() {
  return { id: crypto.randomUUID(), cafe: '', date: today(), menu: '', rating: 5, revisit: false, note: '', photos: [], updatedAt: new Date().toISOString() };
}

const hasContent = (r) => Boolean(r.cafe.trim() || r.menu.trim() || r.note.trim() || r.photos.length);
function isChanged(a, b) {
  const fields = ['cafe', 'date', 'menu', 'note', 'rating'];
  return fields.some((k) => a[k] !== b[k]) || Boolean(a.revisit) !== Boolean(b.revisit) || a.photos.map((p) => p.id).join() !== b.photos.map((p) => p.id).join();
}

const dateText = (s) => (isDate(s) ? longDate(s) : '날짜를 골라 주세요');

function renderEditor(record, savedDraft) {
  if (savedDraft && record && savedDraft.id !== record.id) toast('작성 중인 임시 기록이 있어요. 먼저 저장하거나 지워 주세요.');
  // Only one draft exists. It wins over the saved record, so unsaved edits are never lost.
  if (savedDraft) record = savedDraft;
  editing = record ? structuredClone(record) : blankRecord();
  original = state.records.find((r) => r.id === editing.id) || null;
  const isEdit = Boolean(original);
  const path = isEdit ? editPath(editing.id) : '/new';
  if (currentPath() !== path) history.replaceState(history.state, '', `#${path}`);
  rendered = path;
  view = 'editor';
  cleanup();

  const names = new Map();
  for (const r of state.records) if (!names.has(cafeKey(r.cafe))) names.set(cafeKey(r.cafe), r.cafe.trim());
  const ratingInputs = [1, 2, 3, 4, 5]
    .map(
      (n) =>
        `<input type="radio" class="sr-only" name="rating" id="rating-${n}" value="${n}"${editing.rating === n ? ' checked' : ''}><label for="rating-${n}"${n <= editing.rating ? ' class="on"' : ''}>${icon('star')}<span class="sr-only">${n}점</span></label>`,
    )
    .join('');

  shell(
    `<div class="page-top"><button class="back" id="editor-back" type="button" aria-label="${isEdit ? '기록으로 돌아가기' : '나의 기록으로 돌아가기'}">${icon('back')}${isEdit ? '기록으로 돌아가기' : '나의 기록'}</button></div>
    <section class="editor">
      <p class="kicker"><span>${isEdit ? 'EDIT' : 'NEW CUP'}</span><span>${today().replaceAll('-', '.')}</span></p>
      <h1 class="page-title">${isEdit ? '고쳐 쓰기.' : '오늘의 한 잔.'}</h1>
      <p class="status-line" id="draft-status" role="status">쓰는 동안 이 기기에 자동 임시 저장.</p>
      <form id="record-form">
        <div class="field">
          <label for="cafe"><span class="field-no" aria-hidden="true">01</span>카페 이름 <span class="required" aria-hidden="true">*</span></label>
          <input id="cafe" name="cafe" required maxlength="200" list="cafes" placeholder="카페 이름" value="${esc(editing.cafe)}" autocomplete="off" enterkeyhint="next">
          <datalist id="cafes">${[...names.values()].map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>
        </div>
        <div class="field">
          <label for="date"><span class="field-no" aria-hidden="true">02</span>방문한 날</label>
          <div class="date-field">
            ${icon('calendar')}<span id="date-display" aria-hidden="true">${esc(dateText(editing.date))}</span>${icon('chevron', 'date-chevron')}
            <input id="date" name="date" type="date" required max="${today()}" value="${esc(editing.date)}">
          </div>
        </div>
        <fieldset class="field rating-field">
          <legend><span class="field-no" aria-hidden="true">03</span>별점</legend>
          <div class="star-input">${ratingInputs}<span class="rating-text" id="rating-text">${RATING_TEXT[editing.rating]}</span></div>
        </fieldset>
        <div class="field">
          <label for="menu"><span class="field-no" aria-hidden="true">04</span>함께한 메뉴</label>
          <input id="menu" name="menu" maxlength="500" placeholder="아이스 라테, 바스크 치즈케이크…" value="${esc(editing.menu)}" enterkeyhint="next">
        </div>
        <div class="field">
          <label for="note"><span class="field-no" aria-hidden="true">05</span>기억하고 싶은 이야기</label>
          <textarea id="note" name="note" rows="6" maxlength="${MAX_NOTE}" placeholder="맛, 공간, 오늘의 기분.">${esc(editing.note)}</textarea>
          <div class="field-foot" id="note-count">${editing.note.length.toLocaleString()} / ${MAX_NOTE.toLocaleString()}</div>
        </div>
        <div class="field">
          <label for="photos"><span class="field-no" aria-hidden="true">06</span>사진 <small id="photo-count"></small></label>
          <div id="photo-previews" class="photo-previews"></div>
          <label class="photo-picker" for="photos">${icon('camera')}<span>사진 추가</span><small>HEIC · JPG · PNG</small></label>
          <input id="photos" type="file" accept="image/*,.heic,.heif" multiple class="sr-only">
          <p class="hint photo-hint">첫 장이 대표 사진. 긴 변 1600px로 줄여 이 기기에만 저장.</p>
        </div>
        <label class="toggle">
          <input type="checkbox" id="revisit" name="revisit"${editing.revisit ? ' checked' : ''}>
          <span class="toggle-track" aria-hidden="true"></span>
          <span class="toggle-label"><span class="stamp stamp-revisit" aria-hidden="true">또 갈 곳</span>또 가고 싶은 곳이에요</span>
        </label>
        <div class="save-bar">
          <div class="save-bar-inner">
            <button class="secondary" id="discard" type="button">${isEdit ? '수정 취소' : '임시 기록 지우기'}</button>
            <button class="primary" id="save" type="submit">${icon('check')}기록 저장하기</button>
          </div>
        </div>
      </form>
    </section>`,
    'new',
    { tabbar: false, page: 'editor' },
  );

  const form = $('#record-form');
  form.addEventListener('input', (e) => {
    if (e.target.id === 'photos') return;
    if (e.target.id === 'note') $('#note-count').textContent = `${e.target.value.length.toLocaleString()} / ${MAX_NOTE.toLocaleString()}`;
    if (e.target.id === 'date') $('#date-display').textContent = dateText(e.target.value);
    if (e.target.name === 'rating') updateStars();
    // Text fields are saved shortly after typing pauses; choices are saved at once.
    if (e.target.matches('input[type=text], input:not([type]), input[type=search], textarea')) scheduleAutosave();
    else autosave();
  });
  form.addEventListener('change', (e) => {
    if (e.target.id === 'photos') return;
    if (e.target.matches('input[type=date]')) {
      $('#date-display').textContent = dateText(e.target.value);
      autosave();
    }
  });
  // The native date input sits invisibly over the styled field; open its picker on any click.
  $('#date').addEventListener('click', (e) => {
    try {
      e.currentTarget.showPicker?.();
    } catch {}
  });
  form.onsubmit = save;
  $('#photos').onchange = attachPhotos;
  $('#discard').onclick = discard;
  $('#editor-back').onclick = () => {
    flushAutosave();
    if (hasContent(editing) && (!original || isChanged(editing, original))) toast('작성 중인 기록은 임시 저장해 두었어요.');
    goBackOr(original ? recordPath(original.id) : '/');
  };
  renderPhotoPreviews();
}

function updateStars() {
  const value = Number($('input[name=rating]:checked')?.value || 5);
  $$('.star-input label').forEach((label, i) => label.classList.toggle('on', i < value));
  $('#rating-text').textContent = RATING_TEXT[value];
}

function collect() {
  if (view !== 'editor' || !$('#record-form')) return;
  for (const key of ['cafe', 'date', 'menu', 'note']) editing[key] = $(`#${key}`).value;
  editing.rating = Number($('input[name=rating]:checked')?.value || 5);
  editing.revisit = $('#revisit').checked;
  editing.updatedAt = new Date().toISOString();
}

function scheduleAutosave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(autosave, 400);
}

function flushAutosave() {
  if (!autosaveTimer) return queue;
  return autosave();
}

function autosave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = null;
  if (view !== 'editor' || !$('#record-form')) return queue;
  collect();
  const snapshot = structuredClone(editing);
  const status = $('#draft-status');
  status.textContent = '임시 저장 중…';
  queue = queue.catch(() => {}).then(() => db.setMeta('draft', snapshot));
  queue.then(
    () => {
      if (status.isConnected) status.textContent = '✓ 이 기기에 임시 저장했어요.';
    },
    (e) => {
      if (status.isConnected) status.textContent = '저장 실패 · 저장 공간을 확인해 주세요.';
      fail(e);
    },
  );
  return queue;
}

function renderPhotoPreviews() {
  cleanup();
  const box = $('#photo-previews');
  box.innerHTML = editing.photos
    .map(
      (p, i) => `<figure class="thumb">
        <img src="${imageURL(p.thumbnail)}" alt="첨부 사진 ${i + 1}">
        ${i === 0 ? '<span class="cover-badge">대표</span>' : `<button type="button" class="make-cover" data-cover="${i}" aria-label="사진 ${i + 1}을 대표 사진으로">대표로</button>`}
        <button type="button" class="remove" data-remove="${i}" aria-label="사진 ${i + 1} 삭제">${icon('close')}</button>
      </figure>`,
    )
    .join('');
  const full = editing.photos.length >= MAX_PHOTOS;
  $('#photo-count').textContent = `${pad(editing.photos.length)} / ${MAX_PHOTOS}`;
  $('.photo-picker').classList.toggle('is-full', full);
  $('#photos').disabled = full || photoBusy;
  $$('[data-remove]', box).forEach(
    (b) =>
      (b.onclick = () => {
        if (photoBusy) return;
        editing.photos.splice(Number(b.dataset.remove), 1);
        autosave();
        renderPhotoPreviews();
      }),
  );
  $$('[data-cover]', box).forEach(
    (b) =>
      (b.onclick = () => {
        if (photoBusy) return;
        const [photo] = editing.photos.splice(Number(b.dataset.cover), 1);
        editing.photos.unshift(photo);
        autosave();
        renderPhotoPreviews();
        toast('대표 사진을 바꿨어요.');
      }),
  );
}

async function attachPhotos(e) {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length) return;
  if (files.length + editing.photos.length > MAX_PHOTOS) {
    toast(`사진은 최대 ${MAX_PHOTOS}장까지 첨부할 수 있어요. (남은 자리 ${MAX_PHOTOS - editing.photos.length}장)`);
    return;
  }
  photoBusy = true;
  $('#save').disabled = true;
  $('#photos').disabled = true;
  $('.photo-picker').classList.add('is-busy');
  try {
    for (const [i, file] of files.entries()) {
      $('#draft-status').textContent = files.length > 1 ? `사진을 작게 다듬고 있어요… (${i + 1}/${files.length})` : '사진을 작게 다듬고 있어요…';
      editing.photos.push(await processPhoto(file));
      await autosave();
      renderPhotoPreviews();
    }
    toast('사진을 첨부했어요.');
  } catch (err) {
    fail(err);
  } finally {
    photoBusy = false;
    if ($('#save')) {
      $('#save').disabled = false;
      $('.photo-picker').classList.remove('is-busy');
      renderPhotoPreviews();
    }
  }
}

async function save(e) {
  e.preventDefault();
  if (photoBusy) return;
  const button = $('#save');
  button.disabled = true;
  try {
    clearTimeout(autosaveTimer);
    autosaveTimer = null;
    collect();
    if (!editing.cafe.trim()) {
      $('#cafe').focus();
      throw new Error('카페 이름을 입력해 주세요.');
    }
    await queue.catch(() => {});
    const isEdit = Boolean(original);
    const record = { ...editing, cafe: editing.cafe.trim(), updatedAt: new Date().toISOString() };
    await db.saveRecord(record);
    view = 'leaving';
    editing = null;
    toast(isEdit ? '수정 완료.' : '저장 완료.');
    goBackOr(isEdit ? recordPath(record.id) : '/');
  } catch (err) {
    fail(err);
    button.disabled = false;
  }
}

async function discard() {
  if (photoBusy) return;
  collect();
  const isEdit = Boolean(original);
  const dirty = isEdit ? isChanged(editing, original) : hasContent(editing);
  if (dirty) {
    const ok = await confirmDialog(
      isEdit
        ? { title: '수정한 내용을 버릴까요?', message: '저장된 기록은 그대로 남아요.', confirm: '버리기', danger: true }
        : { title: '작성 중인 기록을 지울까요?', message: '지운 내용은 되돌릴 수 없어요.', confirm: '지우기', danger: true },
    );
    if (!ok) return;
  }
  clearTimeout(autosaveTimer);
  autosaveTimer = null;
  await queue.catch(() => {});
  try {
    await db.clearDraft();
  } catch (e) {
    fail(e);
    return;
  }
  const back = isEdit ? recordPath(original.id) : '/';
  view = 'leaving';
  editing = null;
  toast(isEdit ? '수정을 취소했어요.' : '임시 기록을 지웠어요.');
  goBackOr(back);
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

async function loadSettings() {
  const [lastBackup, records] = await Promise.all([db.getMeta('lastBackup'), db.getAll()]);
  let registration = null;
  let estimate = null;
  try {
    if ('serviceWorker' in navigator) registration = await navigator.serviceWorker.getRegistration();
  } catch {}
  try {
    estimate = (await navigator.storage?.estimate?.()) || null;
  } catch {}
  return { lastBackup, count: records.length, photos: records.reduce((n, r) => n + r.photos.length, 0), registration, estimate };
}

function renderSettings({ lastBackup, count, photos, registration, estimate }) {
  view = 'settings';
  cleanup();
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const offline = !('serviceWorker' in navigator)
    ? '이 브라우저는 오프라인 사용을 지원하지 않아요.'
    : registration?.active
      ? '✓ 오프라인 사용 준비가 완료됐어요.'
      : '온라인에서 앱을 다시 열어 오프라인 준비를 완료해 주세요.';
  const usage = estimate ? formatBytes(estimate.usage) : '-';
  const fold = (iconName, title, note, body) => `<details class="fold">
      <summary>${icon(iconName)}<span class="fold-title">${title}</span>${note ? `<small>${note}</small>` : ''}${icon('chevron', 'chev')}</summary>
      <div class="fold-body">${body}</div>
    </details>`;

  shell(
    `<div class="page-top"><button class="back" id="settings-back" type="button" aria-label="나의 기록으로 돌아가기">${icon('back')}나의 기록</button></div>
    <section class="settings-page">
      <p class="kicker"><span>SETTINGS</span><span>${pad3(count)} CUPS</span></p>
      <div class="settings-main">
      <h1 class="page-title">백업.</h1>
      <p class="lead">기록은 이 기기에만 있음. 한 달에 한 번 백업.</p>

      <div class="panel backup-panel">
        <div class="backup-info"><span>LAST BACKUP<span class="sr-only"> 마지막 백업</span></span><strong id="last-backup">${lastBackup ? new Date(lastBackup).toLocaleDateString('ko-KR') : '아직 백업하지 않았어요'}</strong></div>
        <div class="backup-buttons">
          <button class="primary" id="export" type="button">${icon('download')}백업 내보내기</button>
          <label class="secondary import-label" for="import">${icon('upload')}백업 가져오기</label>
          <input class="sr-only" id="import" type="file" accept=".json,application/json">
        </div>
        <p class="status-line" id="backup-status" role="status">같은 기록은 중복 없이 합쳐요.</p>
      </div>
      </div>
      <div class="settings-info">

      ${fold(
        'info',
        '백업은 이렇게 동작해요',
        '',
        `<p>데이터는 이 기기에만 저장되며 PC나 다른 기기와 동기화되지 않아요. 사진과 임시 작성 내용을 포함한 모든 기록을 파일 하나로 백업할 수 있어요. 기기를 바꾸기 전에도 꼭 백업해 주세요.</p>
         <p>가져올 때 같은 기록은 중복 없이 합치고, 더 최근에 수정한 내용을 유지해요.</p>
         <p>백업 파일에는 사진과 기록이 포함돼요. 개인 공간에 보관하고 다운로드가 끝났는지 확인해 주세요.</p>`,
      )}
      ${fold(
        'storage',
        '이 기기의 저장소',
        `${count}개 · ${usage}`,
        `<dl class="storage-grid">
           <div><dt>CUPS<span class="sr-only"> 기록</span></dt><dd>${pad3(count)}</dd></div>
           <div><dt>PHOTOS<span class="sr-only"> 사진</span></dt><dd>${pad3(photos)}</dd></div>
           <div><dt>USED<span class="sr-only"> 사용 중</span></dt><dd>${usage}</dd></div>
         </dl>
         <p>${persisted ? '✓ 영구 저장이 허용되어 있어요.' : '영구 저장을 요청했어요. 허용 여부는 브라우저가 결정해요.'}</p>
         <p>Safari 데이터 삭제, 앱 삭제 또는 저장 공간 정리로 기록이 사라질 수 있어요. 브라우저와 홈 화면 앱의 저장소가 다를 수 있으니 옮기기 전에 백업해 주세요.</p>`,
      )}
      ${fold(
        'phone',
        '아이폰에 설치하기',
        standalone ? '설치됨' : '',
        `${standalone
          ? '<p>✓ 홈 화면 앱으로 실행 중이에요.</p>'
          : `<ol><li>Safari에서 이 앱의 주소를 열어 주세요.</li><li>공유 버튼 <span class="inline-ico">${icon('share')}</span>을 눌러 <strong>홈 화면에 추가</strong>를 고르세요.</li><li>홈 화면에서 ‘카페 한 잔’을 앱처럼 열 수 있어요.</li></ol>
             <p>처음 한 번 온라인으로 연 뒤에는 오프라인에서도 쓸 수 있어요.</p>`}
         <p id="offline-status" class="status-line">${offline}</p>`,
      )}
      </div>
      <footer class="colophon"><span>카페 한 잔</span><span>OFFLINE · ON-DEVICE</span><span>END.</span></footer>
    </section>`,
    'settings',
    { page: 'settings' },
  );
  $('#settings-back').onclick = () => goBackOr('/');
  $('#export').onclick = doExport;
  $('#import').onchange = doImport;
}

// While a backup export/import runs, both buttons are locked so a second action is never silently dropped.
function setBackupBusy(busy) {
  backupBusy = busy;
  if ($('#export')) $('#export').disabled = busy;
  if ($('#import')) $('#import').disabled = busy;
  if ($('.import-label')) $('.import-label').classList.toggle('is-busy', busy);
}

async function doExport() {
  if (backupBusy) return;
  setBackupBusy(true);
  const status = $('#backup-status');
  status.textContent = '사진을 포함해 백업을 만들고 있어요…';
  let url;
  try {
    await queue.catch(() => {});
    const blob = await exportBackup(await db.getAll(), await db.getMeta('draft'));
    url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `카페한잔-백업-${today()}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    await db.setMeta('lastBackup', Date.now());
    if ($('#last-backup')) $('#last-backup').textContent = new Date().toLocaleDateString('ko-KR');
    status.textContent = `백업 파일(${formatBytes(blob.size)})을 내보냈어요. 파일 앱에서 다운로드가 완료됐는지 확인해 주세요.`;
    toast('백업 파일 다운로드를 시작했어요.');
  } catch (e) {
    fail(e);
    status.textContent = '백업에 실패했어요. 다시 시도해 주세요.';
  } finally {
    setBackupBusy(false);
    if (url) setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}

async function doImport(e) {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (backupBusy) {
    toast('진행 중인 백업 작업이 끝난 뒤 다시 가져와 주세요.');
    return;
  }
  setBackupBusy(true);
  const status = $('#backup-status');
  status.textContent = '백업 파일과 사진을 확인하고 있어요…';
  try {
    const backup = await parseBackup(file);
    const before = await db.getAll();
    await db.mergeRecords(backup.records, backup.draft);
    state.records = await db.getAll();
    const added = state.records.length - before.length;
    status.textContent = `복원 완료 · 새 기록 ${added}개, 총 ${state.records.length}개. 같은 기록은 중복되지 않아요.`;
    toast('백업을 복원했어요.');
  } catch (err) {
    fail(err);
    status.textContent = '가져오지 못했어요. 기존 기록은 변경하지 않았어요.';
  } finally {
    setBackupBusy(false);
  }
}

/* ------------------------------------------------------------------ */
/* App updates                                                         */
/* ------------------------------------------------------------------ */

function showUpdate(worker) {
  if ($('#update-banner')) return;
  const banner = document.createElement('div');
  banner.id = 'update-banner';
  banner.className = 'update-banner';
  banner.setAttribute('role', 'status');
  banner.innerHTML = '<span>새 버전이 준비됐어요.</span><button type="button">지금 업데이트</button>';
  document.body.append(banner);
  $('button', banner).onclick = async () => {
    if (!canLeave()) return;
    await flushAutosave().catch(() => {});
    updateRequested = true;
    worker.postMessage('skipWaiting');
  };
}

function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker
    .register(`${import.meta.env.BASE_URL}sw.js`)
    .then((reg) => {
      if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) showUpdate(worker);
        });
      });
    })
    .catch(fail);
  // Reload only when the user asked for the update (not on the very first install).
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (updateRequested) location.reload();
  });
}

/* ------------------------------------------------------------------ */
/* Start                                                               */
/* ------------------------------------------------------------------ */

async function start() {
  try {
    try {
      persisted = (await navigator.storage?.persist?.()) || false;
    } catch {}
    if (!(await db.getMeta('firstUse'))) await db.setMeta('firstUse', Date.now());
    addEventListener('popstate', onLocationChange);
    addEventListener('hashchange', onLocationChange);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && view === 'editor') flushAutosave();
    });
    await render();
    registerServiceWorker();
  } catch (e) {
    app.innerHTML = '<main class="storage-error"><h1>저장소를 열 수 없어요</h1><p>Safari 설정과 기기 여유 공간을 확인한 뒤 새로고침해 주세요.</p></main>';
    fail(e);
  }
}

start();
