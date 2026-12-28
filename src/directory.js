// 縣市 → 機構 → 校區目錄，以及公開署名搜尋。
// 只讀 data/*.json；所有文字以 textContent 寫入，不使用 innerHTML。
import './directory.css';
import { institutionMark } from './emblems.js';
import { findUnits } from './unit-locations.js';
import roster from '../data/signatories.json';
import { affiliationSources, isTaiwan, people } from './person-data.js';
import { personAvatar } from './person-avatar.js';
const institutionFiles = import.meta.glob('../data/institutions/*.json', { eager: true, import: 'default' });

const COUNTY_ORDER = [
  '基隆市', '臺北市', '新北市', '桃園市', '新竹市', '新竹縣', '苗栗縣', '臺中市',
  '彰化縣', '南投縣', '雲林縣', '嘉義市', '嘉義縣', '臺南市', '高雄市', '屏東縣',
  '宜蘭縣', '花蓮縣', '臺東縣', '澎湖縣', '金門縣', '連江縣',
];
const COUNTY_CODES = {
  'TW-KEE': '基隆市', 'TW-TPE': '臺北市', 'TW-NWT': '新北市', 'TW-TAO': '桃園市',
  'TW-HSZ': '新竹市', 'TW-HSQ': '新竹縣', 'TW-MIA': '苗栗縣', 'TW-TXG': '臺中市',
  'TW-CHA': '彰化縣', 'TW-NAN': '南投縣', 'TW-YUN': '雲林縣', 'TW-CYI': '嘉義市',
  'TW-CYQ': '嘉義縣', 'TW-TNN': '臺南市', 'TW-KHH': '高雄市', 'TW-PIF': '屏東縣',
  'TW-ILA': '宜蘭縣', 'TW-HUA': '花蓮縣', 'TW-TTT': '臺東縣', 'TW-PEN': '澎湖縣',
  'TW-KIN': '金門縣', 'TW-LIE': '連江縣',
};
const REGIONS = [
  ['北部', ['基隆市', '臺北市', '新北市', '桃園市', '新竹市', '新竹縣', '宜蘭縣']],
  ['中部', ['苗栗縣', '臺中市', '彰化縣', '南投縣', '雲林縣']],
  ['南部', ['嘉義市', '嘉義縣', '臺南市', '高雄市', '屏東縣']],
  ['東部與離島', ['花蓮縣', '臺東縣', '澎湖縣', '金門縣', '連江縣']],
];
const TYPE_LABEL = { university: '大學', research: '研究機構', regional: '大學' };
const PAGE = 40;
const SEARCH_LIMIT = 30;
const HIT_LIMIT = 4;

// ---------- 資料整理 ----------

const norm = (text) => String(text ?? '').replace(/\s+/g, '').replace(/台/g, '臺').toLowerCase();

function normalizeCounty(value) {
  if (value == null || value === '') return null;
  const raw = String(value).trim();
  if (COUNTY_CODES[raw.toUpperCase()]) return COUNTY_CODES[raw.toUpperCase()];
  const name = raw.replace(/台/g, '臺');
  return COUNTY_ORDER.includes(name) ? name : null;
}

function safeUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
  } catch {
    return null;
  }
}

function formatDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso ?? '');
  return new Intl.DateTimeFormat('zh-TW', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: 'long', day: 'numeric',
  }).format(date);
}

const institutions = Object.entries(institutionFiles).flatMap(([path, items]) => {
  const type = path.split('/').pop().replace('.json', '');
  return items.map((item) => ({ ...item, type }));
}).map((item, index) => {
  const campuses = item.campuses.map((campus, campusIndex) => ({
    ...campus,
    id: `${index}-${campusIndex}`,
    county: normalizeCounty(campus.county),
  }));
  const terms = [...new Set([item.name, ...(item.aliases || [])])];
  return {
    ...item,
    id: `inst-${index}`,
    campuses,
    counties: [...new Set(campuses.map((campus) => campus.county))],
    aliasKeys: terms.map(norm).filter(Boolean),
    searchKey: norm([item.name, ...(item.aliases || []), ...campuses.flatMap((c) => [c.name, c.county, c.address])].join('|')),
    entries: [],
  };
});
const institutionById = new Map(institutions.map((item) => [item.id, item]));

const SOURCE_URL = safeUrl(roster.source_url);
const FETCHED_AT = formatDate(roster.fetched_at);

const entries = [];
for (const [section, data] of Object.entries(roster.sections || {})) {
  (data.entries || []).forEach((row, index) => {
    const affiliationKey = norm(row.affiliation_text);
    const candidates = institutions.filter((inst) => inst.aliasKeys.some((key) => affiliationKey.includes(key)));
    const entry = {
      id: `${section}-${index}`,
      section,
      name: row.name,
      affiliation: row.affiliation_text,
      raw: row.raw,
      candidates,
      nameKey: norm(row.name),
      textKey: norm(row.raw),
    };
    candidates.forEach((inst) => inst.entries.push(entry));
    entries.push(entry);
  });
  (data.unparsed || []).forEach((raw, index) => {
    entries.push({
      id: `${section}-unparsed-${index}`,
      section,
      name: '',
      affiliation: '',
      raw: String(raw),
      unparsed: true,
      candidates: [],
      nameKey: '',
      textKey: norm(raw),
    });
  });
}
function sourcesFor(entry) {
  return affiliationSources(entry.section, entry.raw).filter((source) => source.kind !== 'support');
}

const personKey = ({ section, raw }) => `${section}\0${raw}`;
const peopleByKey = new Map(people.map((person) => [personKey(person), person]));
const personFor = (entry) => peopleByKey.get(personKey(entry));

const locationsOf = (entry) => personFor(entry)?.locations ?? [];
const sourcedCount = entries.filter((entry) => sourcesFor(entry).length).length;
const matchedCount = entries.filter((entry) => entry.candidates.length > 0).length;
const located = entries.filter((entry) => locationsOf(entry).length);
const unlocated = entries.filter((entry) => !locationsOf(entry).length);

const institutionSignerCounts = new Map();
for (const person of people) {
  for (const name of new Set(person.locations.map(({ institution }) => institution))) {
    institutionSignerCounts.set(name, (institutionSignerCounts.get(name) ?? 0) + 1);
  }
}
const mappedInstitutions = [...institutionSignerCounts].map(([name, count]) => ({
  name, count, type: institutions.find((institution) => institution.name === name)?.type,
})).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-TW'));

// 地區頁只統計已定位的署名：同一人有兩個縣市的任職地點時，兩邊都會列出。
const regions = new Map();
for (const entry of located) {
  for (const point of locationsOf(entry)) {
    const name = isTaiwan(point) ? normalizeCounty(point.city) : point.country;
    if (!name) continue;
    if (!regions.has(name)) regions.set(name, { name, overseas: !isTaiwan(point), entries: new Set(), points: [], institutions: new Map() });
    const region = regions.get(name);
    region.entries.add(entry);
    region.points.push(point);
    if (!region.institutions.has(point.institution)) region.institutions.set(point.institution, new Set());
    region.institutions.get(point.institution).add(entry);
  }
}
const overseasRegions = [...regions.values()].filter(({ overseas }) => overseas)
  .sort((a, b) => b.entries.size - a.entries.size || a.name.localeCompare(b.name, 'zh-TW'));

const FILTERS = [
  { id: 'all', label: '全部', title: '全部署名', list: entries },
  { id: 'leads', label: '共同領銜', title: '共同領銜', list: entries.filter((entry) => entry.section === '共同領銜') },
  { id: 'members', label: '會員', title: '會員署名', list: entries.filter((entry) => entry.section === '會員名單') },
];
const unlocatedSet = new Set(unlocated);
const strokes = new Intl.Collator('zh-Hant-TW-u-co-stroke');
const byName = (a, b) => strokes.compare(a.name || a.raw, b.name || b.raw);
const institutionOf = (entry) => locationsOf(entry)[0]?.institution ?? '';
const SORTS = [
  ['source', '原始名單順序'],
  ['name', '姓名筆畫', byName],
  ['institution', '機構', (a, b) => Number(!institutionOf(a)) - Number(!institutionOf(b)) ||
    strokes.compare(institutionOf(a), institutionOf(b)) || byName(a, b)],
];
const SCOPES = ['mapped', 'catalog'];
const MODES = [['people', '署名者'], ['institutions', '機構'], ['regions', '地區']];
const format = (count) => count.toLocaleString('zh-TW');

// ---------- DOM 小工具 ----------

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function highlight(text, query) {
  const value = String(text ?? '');
  const q = query.trim();
  if (!q) return value;
  const target = norm(q);
  // 逐字對照正規化後的位置，讓「台」可以命中「臺」。
  const map = [];
  let normalized = '';
  for (let i = 0; i < value.length; i += 1) {
    const ch = norm(value[i]);
    for (const c of ch) { normalized += c; map.push(i); }
  }
  const at = normalized.indexOf(target);
  if (at < 0 || !target) return value;
  const start = map[at];
  const end = map[at + target.length - 1] + 1;
  return h('span', {}, value.slice(0, start), h('mark', { text: value.slice(start, end) }), value.slice(end));
}

function searchIcon() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('class', 'pa-dir-search-icon');
  svg.setAttribute('aria-hidden', 'true');
  const circle = document.createElementNS(NS, 'circle');
  Object.entries({ cx: 8.5, cy: 8.5, r: 5.5, fill: 'none', stroke: 'currentColor', 'stroke-width': 2 })
    .forEach(([k, v]) => circle.setAttribute(k, v));
  const path = document.createElementNS(NS, 'path');
  Object.entries({ d: 'M13 13l4.5 4.5', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round' })
    .forEach(([k, v]) => path.setAttribute(k, v));
  svg.append(circle, path);
  return svg;
}

// ---------- 主元件 ----------

export function mountDirectory(element, {
  onLocateUnit, onLocateInstitution, onOpenInstitution, onOpenRegion, onResults, onKindChange, unitPeople, onSearchChange, onSearchOpen, onSearchClear, onOpenPerson, onBeforeNavigate,
} = {}) {
  if (!element) throw new Error('mountDirectory 需要容器元素');
  const uid = `pa-dir-${Math.random().toString(36).slice(2, 8)}`;
  const initial = () => ({
    mode: 'people',
    filter: 'all',
    unlocatedOnly: false,
    sort: 'source',
    scope: 'mapped',
    placeFilter: '',
    region: null,
    overseasFirst: false,
    institution: null,
    query: '',
    kind: 'all',
    entryLimit: PAGE,
    searchLimit: SEARCH_LIMIT,
  });
  const state = initial();

  element.classList.add('pa-directory');
  element.replaceChildren();

  const title = h('h2', { class: 'pa-dir-title', id: `${uid}-title`, tabindex: '-1' });
  const subtitle = h('p', { class: 'pa-dir-subtitle' });
  const header = h('header', { class: 'pa-dir-header' }, title, subtitle);

  const searchInput = h('input', {
    class: 'pa-dir-search-input',
    id: `${uid}-search`,
    type: 'search',
    inputmode: 'search',
    enterkeyhint: 'search',
    autocomplete: 'off',
    spellcheck: 'false',
    'aria-describedby': `${uid}-search-hint`,
    'aria-controls': `${uid}-main`,
  });
  const clearButton = h('button', {
    type: 'button', class: 'pa-dir-search-clear', hidden: true, 'aria-label': '清除搜尋', text: '清除',
  });
  const searchForm = h('form', { class: 'pa-dir-search', role: 'search', 'aria-label': '搜尋名錄' },
    h('label', { class: 'ui-sr', for: searchInput.id, text: '搜尋姓名、機構、系所或縣市' }),
    h('div', { class: 'pa-dir-search-field' }, searchIcon(), searchInput, clearButton),
    h('p', { class: 'ui-sr', id: `${uid}-search-hint`, text: '可搜尋原始名單的文字；按 ↓ 移到第一筆結果，Esc 清除。' }),
  );

  const modeButtons = new Map(MODES.map(([mode, label]) => [mode, h('button', {
    type: 'button', class: 'pa-dir-mode', text: label, onClick: () => browse({ mode }),
  })]));
  const modes = h('div', { class: 'pa-dir-modes', role: 'group', 'aria-label': '名錄分類' }, ...modeButtons.values());
  const chips = h('div', { class: 'pa-dir-chips', role: 'group' });
  const live = h('p', { class: 'ui-sr', role: 'status' });
  const unlocatedToggle = h('button', { type: 'button', class: 'ui-chip', onClick: () => browse({ unlocatedOnly: !state.unlocatedOnly }) });
  const sortSelect = h('select', { class: 'pa-dir-sort', onChange: () => browse({ sort: sortSelect.value }) },
    SORTS.map(([value, label]) => h('option', { value, text: label })));
  const listOptions = h('div', { class: 'pa-dir-options' }, unlocatedToggle, h('label', {}, '排序', sortSelect));
  const main = h('div', { class: 'pa-dir-main', id: `${uid}-main` });
  const coverage = h('details', { class: 'pa-dir-coverage' },
    h('summary', { text: '統計口徑與名單來源' }),
    h('ul', {},
      h('li', { text: `原始名單共 ${format(entries.length)} 筆署名，其中 ${format(matchedCount)} 筆的原文含已收錄機構名稱或別名。` }),
      h('li', { text: '同一筆署名可能同時提及多個機構，因此各機構的提及數相加會超過署名總數。' }),
      h('li', { text: unlocated.length ? `${format(unlocated.length)} 筆尚未加入地圖，可用「只看尚未定位」查看。` : '所有署名都已加入地圖。' }),
      h('li', { text: `已有 ${format(sourcedCount)} / ${format(entries.length)} 筆附學術單位查核來源。每則來源的查核範圍見連結說明。` }),
      h('li', { text: '同名署名者分開列出，不合併。' }),
      h('li', { text: '地點為機構公開的校區地址，不代表署名者任職於該校區，也不代表機構本身表態。' }),
      h('li', {}, '名單來源：',
        SOURCE_URL ? h('a', { href: SOURCE_URL, target: '_blank', rel: 'noopener noreferrer', text: '原始名單' }) : '原始名單',
        `，擷取於 ${FETCHED_AT}。`)));
  element.append(header, modes, chips, listOptions, live, main, coverage);

  // ---- 搜尋事件 ----
  let searchTimer = 0;
  let compositionTimer;
  let composing = false;
  let searchStarted = false;
  const isComposingSearch = (event) => composing || event.isComposing || event.keyCode === 229;

  function rememberSearchStart() {
    if (searchStarted || !searchInput.value.trim()) return;
    searchStarted = true;
    onBeforeNavigate?.({ fromRoot: true });
  }

  function applyQuery() {
    state.query = searchInput.value;
    state.kind = 'all';
    state.searchLimit = SEARCH_LIMIT;
    render();
  }

  function scheduleSearch() {
    if (searchStarted && !searchInput.value.trim()) {
      clearSearch();
      return;
    }
    rememberSearchStart();
    onSearchChange?.(searchInput.value);
    clearTimeout(searchTimer);
    searchTimer = setTimeout(applyQuery, 120);
  }

  function firstSearchResult() {
    rememberSearchStart();
    onSearchOpen?.();
    // 按鍵可能比延遲搜尋更早到。查詢沒變時保留結果類型和已展開的名單。
    clearTimeout(searchTimer);
    if (searchInput.value !== state.query) applyQuery();
    return main.querySelector('[data-result]');
  }

  searchInput.addEventListener('compositionstart', () => {
    clearTimeout(compositionTimer);
    clearTimeout(searchTimer);
    composing = true;
  });
  searchInput.addEventListener('compositionend', () => {
    // Some browsers dispatch the key that confirmed the candidate after compositionend.
    compositionTimer = setTimeout(() => { composing = false; }, 0);
    scheduleSearch();
  });
  searchInput.addEventListener('input', (event) => {
    if (!isComposingSearch(event)) scheduleSearch();
  });
  searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (isComposingSearch(event)) return;
    (firstSearchResult() || searchInput).focus();
  });
  searchInput.addEventListener('keydown', (event) => {
    if (isComposingSearch(event)) return;
    if (event.key === 'Escape' && searchInput.value) {
      event.preventDefault();
      clearSearch();
    } else if (event.key === 'ArrowDown') {
      const first = firstSearchResult();
      if (first) { event.preventDefault(); first.focus(); }
    }
  });
  clearButton.addEventListener('click', () => { clearSearch(); searchInput.focus(); });
  main.addEventListener('keydown', (event) => {
    if (!state.query.trim() || !['ArrowDown', 'ArrowUp', 'Escape'].includes(event.key)) return;
    const items = [...main.querySelectorAll('[data-result]')];
    const index = items.indexOf(document.activeElement);
    if (event.key === 'Escape') { event.preventDefault(); searchInput.focus(); return; }
    if (index < 0) return;
    event.preventDefault();
    if (event.key === 'ArrowUp' && index === 0) { searchInput.focus(); return; }
    items[Math.min(items.length - 1, Math.max(0, index + (event.key === 'ArrowDown' ? 1 : -1)))].focus();
  });

  function resetSearch() {
    clearTimeout(searchTimer);
    searchInput.value = '';
    state.query = '';
    state.kind = 'all';
    searchStarted = false;
  }

  function clearSearch() {
    // 先通知外層記下目前的結果，上一頁才能回到這次搜尋。
    onSearchClear?.();
    resetSearch();
    render();
  }

  // ---- 導覽動作 ----
  function browse(next) {
    Object.assign(state, { region: null, institution: null, placeFilter: '', entryLimit: PAGE }, next);
    resetSearch();
    render();
  }

  function openRegion(name) {
    const region = regions.get(name);
    onBeforeNavigate?.();
    browse({ mode: 'regions', region: name });
    onOpenRegion?.(region?.points ?? []);
    title.focus({ preventScroll: true });
  }

  function openInstitution(name, county = null) {
    if (onOpenInstitution?.(name, county)) return;
    const institution = institutions.find((item) => item.name === name);
    if (!institution) return;
    onBeforeNavigate?.();
    browse({ mode: 'institutions', scope: 'catalog', institution: institution.id });
    onLocateInstitution?.(name, county);
    title.focus({ preventScroll: true });
  }

  // ---- 繪製 ----
  function setTitle(text, sub = '') {
    title.textContent = text;
    subtitle.textContent = sub;
    subtitle.hidden = !sub;
    live.textContent = [text, sub].filter(Boolean).join('，');
  }

  function clearOnEscape(event) {
    if (event.key !== 'Escape' || !event.target.value) return;
    event.preventDefault();
    event.target.value = '';
    event.target.dispatchEvent(new Event('input'));
  }

  function chip(label, count, pressed, onClick) {
    return h('button', { type: 'button', class: 'ui-chip', 'aria-pressed': String(pressed), onClick },
      label, count === undefined ? null : h('span', { class: 'ui-chip__count', text: format(count) }));
  }

  function setChips(label, items) {
    chips.hidden = !items.length;
    chips.setAttribute('aria-label', label);
    chips.replaceChildren(...items);
  }

  let scope = null;
  function render() {
    scope = null;
    clearButton.hidden = !searchInput.value;
    const query = state.query.trim();
    modes.hidden = Boolean(query || state.region || state.institution);
    for (const [mode, item] of modeButtons) item.setAttribute('aria-pressed', String(state.mode === mode));
    if (query) renderSearch(query);
    else if (state.institution) renderInstitution(institutionById.get(state.institution));
    else if (state.region) renderRegion(state.region);
    else if (state.mode === 'institutions') renderInstitutions();
    else if (state.mode === 'regions') renderRegions();
    else renderPeople();
    listOptions.hidden = Boolean(query || state.region || state.institution || state.mode !== 'people');
    onResults?.(scope);
  }

  // 告訴地圖目前名單包含哪些人，讓圓點和名單一致。
  function scopeOf(list, label, match) {
    return { people: new Set(list.map(personFor).filter((person) => person?.locations.length)), total: list.length, missing: list.filter((entry) => unlocatedSet.has(entry)).length, label, match };
  }

  function renderPeople() {
    const filter = FILTERS.find(({ id }) => id === state.filter) ?? FILTERS[0];
    const missing = filter.list.filter((entry) => unlocatedSet.has(entry));
    const picked = state.unlocatedOnly ? missing : filter.list;
    const compare = SORTS.find(([value]) => value === state.sort)?.[2];
    const list = compare ? [...picked].sort(compare) : picked;
    if (filter.id !== 'all' || state.unlocatedOnly) {
      scope = scopeOf(list, state.unlocatedOnly ? '尚未定位' : filter.title);
      scope.showMissing = () => {
        browse({ unlocatedOnly: true });
        title.focus({ preventScroll: true });
      };
    }
    setTitle(state.unlocatedOnly ? `${filter.title}・尚未定位` : filter.title, `共 ${format(list.length)} 筆`);
    setChips('名單身分', FILTERS.map(({ id, label, list: all }) => chip(label, all.length, id === filter.id, () => {
      browse({ filter: id });
      chips.querySelector('[aria-pressed="true"]').focus();
    })));
    unlocatedToggle.replaceChildren('只看尚未定位', h('span', { class: 'ui-chip__count', text: format(missing.length) }));
    unlocatedToggle.setAttribute('aria-pressed', String(state.unlocatedOnly));
    unlocatedToggle.hidden = !unlocated.length;
    sortSelect.value = state.sort;
    main.replaceChildren(...[
      state.unlocatedOnly && h('p', { class: 'pa-dir-note', text: '目前查不到可用的機構座標，所以地圖上沒有標記。已有的學術關係來源可在人物頁查閱。' }),
      list.length ? entryList(list, { tagged: filter.id !== 'leads' })
        : h('div', { class: 'ui-notice' }, h('p', { text: '這份名單的署名都已標在地圖上。' })),
    ].filter(Boolean));
  }

  function renderInstitutions() {
    const mapped = state.scope === 'mapped';
    const source = mapped ? mappedInstitutions
      : [...institutions].sort((a, b) => b.entries.length - a.entries.length)
        .map(({ name, type, entries: mentions, aliasKeys }) => ({ name, type, count: mentions.length, aliasKeys }));
    setChips('', []);
    setTitle(mapped ? '地圖上的機構' : '職稱提到的機構', mapped
      ? `共 ${format(source.length)} 所，依署名筆數排列。不同校區合計為一所。`
      : `用簡稱和別名比對職稱文字，統計其中 ${format(source.length)} 所。一筆署名可能提到多所，所以和地圖上的筆數不同。`);
    const filter = h('input', { type: 'search', class: 'pa-dir-filter', placeholder: '找機構，例如「師大」', 'aria-label': '在機構名單中找' });
    const empty = h('p', { class: 'pa-dir-note', role: 'status' });
    filter.addEventListener('keydown', clearOnEscape);
    let list = institutionList(source, { unit: mapped ? '筆署名' : '筆提及' });
    const applyFilter = () => {
      // 記在狀態裡，從校區回到這份名單時才能還原。
      state.placeFilter = filter.value;
      const q = norm(filter.value);
      const shown = source.filter(({ name }) => norm(name).includes(q) ||
        institutions.some((inst) => inst.name === name && inst.aliasKeys.some((key) => key.includes(q))));
      const fresh = institutionList(shown, { unit: mapped ? '筆署名' : '筆提及', query: filter.value });
      list.replaceWith(fresh);
      list = fresh;
      list.hidden = !shown.length;
      empty.textContent = q ? shown.length ? `符合 ${format(shown.length)} 所` : '沒有符合的機構。' : '';
    };
    filter.addEventListener('input', applyFilter);
    main.replaceChildren(h('div', { class: 'pa-dir-section' }, filter, empty, list),
      h('button', {
        type: 'button', class: 'ui-button ui-button--quiet pa-dir-switch', onClick: () => {
          browse({ scope: mapped ? 'catalog' : 'mapped' });
          title.focus({ preventScroll: true });
          element.scrollIntoView({ block: 'start' });
        },
        text: mapped ? `改看職稱提到的 ${format(institutions.length)} 所機構` : '回到地圖上的機構',
      }));
    if (state.placeFilter) {
      filter.value = state.placeFilter;
      applyFilter();
    }
  }

  function institutionList(list, { unit = '筆署名', county = null, query = '', result = false } = {}) {
    return h('ul', { class: 'pa-dir-places', role: 'list' }, list.map((item) => h('li', {},
      h('button', {
        type: 'button', class: 'pa-dir-place', dataset: result ? { result: '' } : {},
        onClick: () => openInstitution(item.name, county),
      },
      institutionMark(item.name),
      h('span', { class: 'pa-dir-place-copy' },
        h('span', { class: 'pa-dir-place-name' }, highlight(item.name, query)),
        h('span', { class: 'pa-dir-place-meta', text: [item.type && TYPE_LABEL[item.type], item.place].filter(Boolean).join('・') })),
      h('span', { class: 'pa-dir-place-count' }, h('strong', { text: format(item.count) }), ` ${item.unit ?? unit}`)))));
  }

  function regionButton(name, count, { result = false } = {}) {
    return h('li', {}, h('button', {
      type: 'button', class: 'pa-dir-region', dataset: result ? { result: '' } : {}, onClick: () => openRegion(name),
    }, h('span', { text: name }),
    h('span', { class: 'pa-dir-region-count', text: count ? format(count) : '尚無', 'aria-label': count ? `${count} 筆署名` : '尚無已定位的署名' })));
  }

  function renderRegions() {
    setTitle('依地區瀏覽', '數字是已定位的署名筆數。同一筆署名可能列在多個地區。');
    setChips('', []);
    const group = (label, items) => h('section', { class: 'pa-dir-section' },
      h('h3', { text: label }), h('ul', { class: 'pa-dir-regions', role: 'list' }, items));
    const taiwan = REGIONS.map(([label, counties]) => group(label, counties.map((name) => regionButton(name, regions.get(name)?.entries.size))));
    const overseas = group('海外', overseasRegions.map(({ name, entries: list }) => regionButton(name, list.size)));
    if (state.overseasFirst) scope = scopeOf(overseasRegions.flatMap(({ entries: list }) => [...list]), '海外', (point) => !isTaiwan(point));
    main.replaceChildren(...(state.overseasFirst ? [overseas, ...taiwan] : [...taiwan, overseas]));
  }

  function renderRegion(name) {
    const region = regions.get(name);
    const catalogued = institutions.filter((inst) => inst.counties.includes(name) && !region?.institutions.has(inst.name));
    setChips('', []);
    setTitle(name, region
      ? `${format(region.entries.size)} 筆已定位署名・${format(region.institutions.size)} 所機構`
      : '尚無已定位的署名');
    const nodes = [];
    if (region) {
      scope = scopeOf([...region.entries], name, (point) => (region.overseas ? point.country : normalizeCounty(point.city)) === name);
      const list = [...region.institutions].map(([institution, signers]) => ({
        name: institution, count: signers.size, type: institutions.find((item) => item.name === institution)?.type,
      })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-TW'));
      nodes.push(h('section', { class: 'pa-dir-section' }, h('h3', { text: '機構' }),
        institutionList(list, { county: region.overseas ? null : name })));
      nodes.push(h('section', { class: 'pa-dir-section' }, h('h3', { text: '署名者' }), entryList([...region.entries], { county: name })));
    } else {
      nodes.push(h('div', { class: 'ui-notice' },
        h('p', { text: `目前沒有署名可以確認到${name}。` }),
        h('p', { text: '名單中仍可能有在此任職的署名者，可用上方搜尋查找原文。' })));
    }
    if (catalogued.length) {
      nodes.push(h('details', { class: 'pa-dir-coverage' },
        h('summary', { text: `另外收錄 ${catalogued.length} 所機構，尚無已定位的署名` }),
        institutionList(catalogued.map((inst) => ({ name: inst.name, type: inst.type, count: inst.entries.length })), { unit: '筆提及' })));
    }
    main.replaceChildren(...nodes);
  }

  function renderInstitution(inst) {
    setChips('', []);
    scope = scopeOf(inst.entries, inst.name);
    setTitle(inst.name, `${format(inst.entries.length)} 筆署名原文提及，目前都還無法確認校區。`);
    main.replaceChildren(inst.entries.length ? entryList(inst.entries, { institution: inst.name })
      : h('div', { class: 'ui-notice' }, h('p', { text: '名單中目前沒有署名提及這所機構。' })));
  }

  function entryList(list, options = {}) {
    const shown = list.slice(0, state.entryLimit);
    const wrap = h('div', { class: 'pa-dir-entries-wrap' },
      h('ol', { class: 'person-list', role: 'list' }, shown.map((entry) => entryItem(entry, options))));
    if (list.length > shown.length) {
      wrap.append(h('button', {
        type: 'button',
        class: 'ui-button ui-button--block',
        onClick: () => {
          state.entryLimit += PAGE;
          const fresh = entryList(list, options);
          wrap.replaceWith(fresh);
          fresh.querySelectorAll('.person-row')[shown.length]?.focus();
        },
        text: `再顯示 ${Math.min(PAGE, list.length - shown.length)} 筆（已顯示 ${format(shown.length)} / ${format(list.length)}）`,
      }));
    }
    return wrap;
  }

  function entryItem(entry, { query = '', result = false, tagged = true, county, institution } = {}) {
    const person = personFor(entry);
    const canOpen = Boolean(person && onOpenPerson);
    return h('li', {}, h(canOpen ? 'button' : 'div', {
      type: canOpen ? 'button' : null,
      class: 'person-row',
      dataset: result && canOpen ? { result: '' } : {},
      onClick: canOpen ? () => onOpenPerson(person, county, institution) : null,
    },
    person ? personAvatar(person) : h('span', { class: 'map-person-avatar', 'aria-hidden': 'true' }),
    h('span', { class: 'person-row__copy' },
      h('span', {}, h('strong', { class: 'person-row__name' }, highlight(entry.name || entry.raw, query)),
        tagged && entry.section === '共同領銜' ? h('span', { class: 'person-row__tag', text: '共同領銜' }) : null),
      entry.affiliation ? h('span', { class: 'person-row__affiliation' }, highlight(entry.affiliation, query)) : null)));
  }

  function renderSearch(query) {
    const q = norm(query);
    const instHits = institutions
      .map((inst) => {
        const nameHit = inst.aliasKeys.some((key) => key.includes(q));
        const placeHit = !nameHit && inst.searchKey.includes(q);
        return { inst, score: nameHit ? 2 : placeHit ? 1 : 0 };
      })
      .filter((hit) => hit.score > 0)
      .sort((a, b) => b.score - a.score || b.inst.entries.length - a.inst.entries.length)
      .map(({ inst, score }) => {
        const signed = institutionSignerCounts.get(inst.name);
        return { name: inst.name, named: score === 2, type: inst.type, place: inst.counties.filter(Boolean).join('、'),
          count: signed ?? inst.entries.length, unit: signed ? '筆署名' : '筆提及' };
      });
    const regionHits = [...COUNTY_ORDER, ...overseasRegions.map(({ name }) => name)].filter((name) => norm(name).includes(q));
    const unitHits = findUnits(query).map((point) => ({ point, count: unitPeople?.(point).length ?? 0 })).sort((a, b) => b.count - a.count);

    // 署名：姓名命中優先，再來是原文命中。不依縣市或校區推論個人位置。
    const nameHits = [];
    const textHits = [];
    for (const entry of entries) {
      if (entry.nameKey && entry.nameKey.includes(q)) nameHits.push(entry);
      else if (entry.textKey.includes(q)) textHits.push(entry);
    }
    nameHits.sort((a, b) => (b.nameKey === q) - (a.nameKey === q));
    const personHits = [...nameHits, ...textHits];

    const limited = (list) => state.kind === 'all' ? list.slice(0, HIT_LIMIT) : list;
    const peopleSection = {
      id: 'people', label: nameHits.length ? '署名者' : '姓名與職稱', unit: '筆', count: personHits.length,
      content: () => {
        const shown = personHits.slice(0, state.searchLimit);
        const nodes = [h('ol', { class: 'person-list', role: 'list' }, shown.map((entry) => entryItem(entry, { query, result: true })))];
        if (personHits.length > shown.length) nodes.push(h('button', {
          type: 'button', class: 'ui-button ui-button--block',
          onClick: () => {
            state.searchLimit += SEARCH_LIMIT;
            render();
            main.querySelectorAll('.person-row')[shown.length]?.focus();
          },
          text: `再顯示 ${Math.min(SEARCH_LIMIT, personHits.length - shown.length)} 筆（已顯示 ${format(shown.length)} / ${format(personHits.length)}）`,
        }));
        nodes.push(h('p', { class: 'pa-dir-note', text: '搜尋原始名單的姓名與職稱。機構由名稱比對，未經查核，也不代表任職校區。' }));
        return nodes;
      },
    };
    const placeSections = [
      { id: 'regions', label: '地區', unit: '個', count: regionHits.length,
        content: () => [h('ul', { class: 'pa-dir-regions', role: 'list' },
          limited(regionHits).map((name) => regionButton(name, regions.get(name)?.entries.size, { result: true })))] },
      { id: 'institutions', label: '機構', unit: '所', count: instHits.length,
        content: () => [institutionList(limited(instHits), { query, result: true })] },
      { id: 'units', label: '系所', unit: '個', count: unitHits.length,
        content: () => [h('ul', { class: 'pa-dir-places', role: 'list' }, limited(unitHits).map(({ point, count }) => h('li', {},
          h('button', { type: 'button', class: 'pa-dir-place', dataset: { result: '' }, onClick: () => onLocateUnit?.(point) },
            institutionMark(point.institution),
            h('span', { class: 'pa-dir-place-copy' },
              h('span', { class: 'pa-dir-place-name' }, highlight(point.unit, query)),
              h('span', { class: 'pa-dir-place-meta', text: `${point.institution}・${point.building}` })),
            h('span', { class: 'pa-dir-place-count' }, h('strong', { text: format(count) }), ' 筆署名')))))] },
    ];
    // 找人時先看人；輸入校名、系所或地名時先看地點。
    const sections = (nameHits.length ? [peopleSection, ...placeSections] : [...placeSections, peopleSection])
      .filter(({ count }) => count);
    const total = sections.reduce((sum, { count }) => sum + count, 0);
    if (!sections.some(({ id }) => id === state.kind)) state.kind = 'all';
    // 地圖範圍：「全部」是各類結果的聯集，選了類型就只留那一類。機構只算定位在該機構的署名，不算文字提及。
    const signersAt = (names) => located.filter((entry) => locationsOf(entry).some(({ institution }) => names.has(institution)));
    const regionEntries = regionHits.flatMap((name) => [...regions.get(name)?.entries ?? []]);
    const unitSigners = unitHits.flatMap(({ point }) => unitPeople?.(point) ?? []);
    const everyone = scopeOf([...personHits, ...signersAt(new Set(instHits.filter(({ named }) => named).map(({ name }) => name))), ...regionEntries], `「${query}」`);
    for (const person of unitSigners) everyone.people.add(person);
    scope = everyone;
    if (state.kind !== 'all') {
      const label = `「${query}」的${sections.find(({ id }) => id === state.kind).label}`;
      if (state.kind === 'people') scope = scopeOf(personHits, label);
      else if (state.kind === 'regions') scope = scopeOf(regionEntries, label);
      else if (state.kind === 'units') scope = { ...scopeOf([], label), people: new Set(unitSigners) };
      else {
        scope = scopeOf(signersAt(new Set(instHits.map(({ name }) => name))), label);
        // 只因地址相符而列出的機構，不把其他縣市校區的人算進這次搜尋。
        scope.people = new Set([...scope.people].filter((person) => everyone.people.has(person)));
      }
    }
    setTitle(`搜尋「${query}」`, sections.map(({ label, count, unit }) => `${label} ${format(count)} ${unit}`).join('、'));
    const showKind = (kind) => {
      state.kind = kind;
      render();
      onKindChange?.();
      (chips.querySelector('[aria-pressed="true"]') ?? title).focus({ preventScroll: true });
      element.scrollIntoView({ block: 'start' });
    };
    setChips('結果類型', sections.length > 1
      ? [{ id: 'all', label: '全部' }, ...sections].map(({ id, label, count }) =>
        chip(label, count, id === state.kind, () => showKind(id)))
      : []);

    if (!total) {
      setTitle(`找不到「${query}」`);
      main.replaceChildren(h('div', { class: 'ui-notice' },
        h('p', { text: '沒有符合的姓名、機構、系所或地區。' }),
        h('p', { text: '可以只輸入姓名的一部分，或改用機構簡稱，例如「臺大」「中研院」。' }),
        h('button', { type: 'button', class: 'ui-button', text: '改看全部署名', onClick: () => browse({ mode: 'people', filter: 'all' }) })));
      return;
    }
    main.replaceChildren(...sections.filter(({ id }) => ['all', id].includes(state.kind)).map(({ id, label, unit, count, content }) =>
      h('section', { class: 'pa-dir-section', 'aria-label': label },
        h('h3', { text: id === 'people' && !nameHits.length ? `姓名或職稱寫到「${query}」` : label }),
        content(),
        id !== 'people' && state.kind === 'all' && count > HIT_LIMIT
          ? h('button', { type: 'button', class: 'ui-button ui-button--quiet', text: `顯示全部 ${format(count)} ${unit}${label}`, onClick: () => showKind(id) }) : null)));
  }

  render();

  return {
    title,
    searchForm,
    searchInput,
    get scope() { return scope; },
    isComposingSearch,
    // 離開結果頁後再改搜尋字，算是一次新的搜尋。
    leaveSearch() { searchStarted = false; },
    counts: { institutions: mappedInstitutions.length },
    topRegions: [...regions.values()].filter(({ overseas }) => !overseas)
      .sort((a, b) => b.entries.size - a.entries.size).map(({ name, entries: list }) => ({ name, count: list.size })),
    topInstitutions: mappedInstitutions,
    overseas: { count: new Set(overseasRegions.flatMap(({ entries: list }) => [...list])).size, points: overseasRegions.flatMap(({ points }) => points) },
    institutionList,
    openRegion,
    browse(next) {
      browse({ ...initial(), ...next });
      title.focus({ preventScroll: true });
    },
    snapshot({ committedQuery = false } = {}) {
      return {
        ...state,
        institution: institutionById.get(state.institution)?.name,
        query: composing || committedQuery ? state.query : searchInput.value,
      };
    },
    restore(saved) {
      if (!saved) return;
      clearTimeout(searchTimer);
      const base = initial();
      const limit = (value, fallback) => Number.isInteger(value) && value > 0 ? value : fallback;
      Object.assign(state, {
        mode: MODES.some(([mode]) => mode === saved.mode) ? saved.mode : base.mode,
        filter: FILTERS.some(({ id }) => id === saved.filter) ? saved.filter : base.filter,
        unlocatedOnly: saved.unlocatedOnly === true,
        sort: SORTS.some(([value]) => value === saved.sort) ? saved.sort : base.sort,
        scope: SCOPES.includes(saved.scope) ? saved.scope : base.scope,
        placeFilter: typeof saved.placeFilter === 'string' ? saved.placeFilter : base.placeFilter,
        region: regions.has(saved.region) || COUNTY_ORDER.includes(saved.region) ? saved.region : null,
        overseasFirst: saved.overseasFirst === true,
        institution: institutions.find(({ name }) => name === saved.institution)?.id ?? null,
        query: typeof saved.query === 'string' ? saved.query : '',
        kind: typeof saved.kind === 'string' ? saved.kind : base.kind,
        entryLimit: limit(saved.entryLimit, PAGE),
        searchLimit: limit(saved.searchLimit, SEARCH_LIMIT),
      });
      searchInput.value = state.query;
      searchStarted = Boolean(state.query.trim());
      render();
    },
  };
}
