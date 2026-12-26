// 校區與系所頁：大校區依系所分組，可在名單內篩選。
import './campus-view.css';
import { departmentFor } from './departments.js';
import { emblemFor, emblemImage } from './emblems.js';
import { personAvatar } from './person-avatar.js';
import { locatedUnit } from './unit-locations.js';

const GROUP_FROM = 9;
const COLLAPSE_FROM = 25;
const UNKNOWN = '系所未標明';
const number = new Intl.NumberFormat('zh-TW');
const normalize = (text) => text.replace(/\s+/g, '').replaceAll('台', '臺').toLowerCase();

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, text, onClick) {
  const node = element('button', className, text);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

function groupsOf(people, point) {
  const groups = new Map();
  for (const person of people) {
    const unit = locatedUnit(person, point);
    const label = unit?.unit ?? departmentFor(person, point.institution);
    if (!groups.has(label)) groups.set(label, { label, unit, people: [] });
    groups.get(label).people.push(person);
  }
  return [...groups.values()].sort((a, b) => Number(a.label === UNKNOWN) - Number(b.label === UNKNOWN) ||
    b.people.length - a.people.length || a.label.localeCompare(b.label, 'zh-TW'));
}

export function campusView({ point, people, unit, campusOnly }, { campuses, canExpand, saved, onPerson, onCampus, onUnit, onExpand }) {
  const view = element('div', 'campus-view');
  const school = [point.institution, point.campus].filter(Boolean).join('・');
  const title = element('h2', '', unit ?? school);
  title.tabIndex = -1;
  const sub = element('p', 'campus-view__place', [unit ? school : null, unit ? point.building : null, point.city, point.country]
    .filter(Boolean).join('・'));
  const copy = element('div', 'campus-view__copy');
  copy.append(title, sub);
  const header = element('header', 'campus-view__header');
  const emblem = emblemFor(point.institution);
  if (emblem) header.append(emblemImage(emblem));
  header.append(copy);
  view.append(header);

  if (!unit && campuses.length > 1) {
    const switcher = element('div', 'campus-view__campuses');
    switcher.setAttribute('role', 'group');
    switcher.setAttribute('aria-label', '切換校區');
    const empty = [];
    for (const campus of campuses) {
      const current = campus.point.lat === point.lat && campus.point.lon === point.lon;
      const chip = button('ui-chip', campus.point.campus || campus.point.city || campus.point.institution, () => {
        if (!current) onCampus(campus);
      });
      chip.append(element('span', 'ui-chip__count', number.format(campus.people.length)));
      chip.setAttribute('aria-pressed', String(current));
      if (campus.people.length || current) switcher.append(chip);
      else empty.push(chip);
    }
    if (empty.length) {
      const more = button('ui-chip', `另有 ${empty.length} 個校區沒有署名`, () => {
        more.replaceWith(...empty);
        empty[0].focus();
      });
      switcher.append(more);
    }
    view.append(switcher);
  }

  if (!people.length) {
    const empty = element('div', 'ui-notice');
    empty.append(element('p', '', '目前沒有署名可以確認到這個校區。'),
      element('p', '', '名單原文若只寫校名，會列在該校的主要校區。'));
    view.append(empty);
    return { element: view, state: () => undefined };
  }

  const count = element('strong', 'campus-view__count', `${number.format(people.length)} 筆署名`);
  const bar = element('div', 'campus-view__bar');
  bar.append(count);
  if (canExpand) bar.append(button('ui-button campus-view__expand', '在地圖展開姓名', onExpand));
  view.append(bar);
  if (campusOnly) view.append(element('p', 'campus-view__hint', '這些署名目前只對應到校區，系館位置仍待查核。'));

  const personRow = (person) => {
    const item = element('li');
    const row = button('person-row', '', () => onPerson(person));
    const label = element('span', 'person-row__copy');
    label.append(element('strong', 'person-row__name', person.name),
      element('span', 'person-row__affiliation', person.affiliation_text));
    row.append(personAvatar(person), label);
    item.append(row);
    return { item, key: normalize(`${person.name}|${person.affiliation_text}`) };
  };
  const personList = (rows) => {
    const list = element('ul', 'person-list');
    list.setAttribute('role', 'list');
    list.append(...rows.map(({ item }) => item));
    return list;
  };

  const groups = unit ? [] : groupsOf(people, point);
  if (people.length < GROUP_FROM || groups.length < 2) {
    view.append(personList(people.map(personRow)));
    return { element: view, state: () => undefined };
  }

  const filter = element('input', 'campus-view__filter');
  filter.type = 'search';
  filter.placeholder = '在這份名單中找姓名或系所';
  filter.setAttribute('aria-label', filter.placeholder);
  const toggleAll = button('campus-view__toggle', '', () => {
    const expand = opened.size < groups.length;
    opened.clear();
    if (expand) for (const { label } of groups) opened.add(label);
    applyFilter();
  });
  const status = element('p', 'campus-view__status');
  status.setAttribute('role', 'status');
  const collapsed = people.length >= COLLAPSE_FROM;
  const opened = new Set(saved?.open ?? groups.slice(0, collapsed ? 1 : undefined).map(({ label }) => label));
  const sections = groups.map(({ label, unit: place, people: members }) => {
    const section = element('details', 'campus-view__group');
    section.open = opened.has(label);
    const summary = element('summary');
    summary.append(element('span', 'campus-view__unit', label),
      element('span', 'campus-view__unit-count', `${number.format(members.length)} 筆`));
    const rows = members.map(personRow);
    section.append(summary);
    if (place) section.append(button('campus-view__locate', `在地圖看${label}`, () => onUnit(place)));
    section.append(personList(rows));
    return { section, label, key: normalize(label), rows };
  });

  function updateToggle() {
    toggleAll.hidden = Boolean(filter.value.trim());
    toggleAll.textContent = opened.size < groups.length ? `展開全部 ${groups.length} 個系所` : '全部收合';
  }

  function applyFilter() {
    const query = normalize(filter.value);
    let shown = 0;
    for (const { section, label, key, rows } of sections) {
      const whole = !query || key.includes(query);
      let matches = 0;
      for (const row of rows) {
        row.item.hidden = !(whole || row.key.includes(query));
        if (!row.item.hidden) matches += 1;
      }
      section.hidden = !matches;
      section.open = query ? true : opened.has(label);
      shown += matches;
    }
    updateToggle();
    status.textContent = !query ? '' : shown ? `符合 ${number.format(shown)} 筆` : '這份名單沒有符合的姓名或系所。';
  }
  for (const { section, label } of sections) {
    section.querySelector('summary').addEventListener('click', () => {
      if (filter.value.trim()) return;
      if (section.open) opened.delete(label);
      else opened.add(label);
      updateToggle();
    });
  }
  filter.addEventListener('input', applyFilter);
  filter.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !filter.value) return;
    event.preventDefault();
    filter.value = '';
    applyFilter();
  });
  if (saved?.filter) {
    filter.value = saved.filter;
    applyFilter();
  }
  updateToggle();
  view.append(filter, status, toggleAll, ...sections.map(({ section }) => section));
  return { element: view, state: () => ({ open: [...opened], filter: filter.value }) };
}
