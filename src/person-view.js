import { parseUrl } from './parse-url.js';
import { emblemFor, institutionMark } from './emblems.js';
import { personComments } from './person-comments.js';
import './person-view.css';

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function button(label, onClick, variant = '') {
  const action = node('button', variant ? `ui-button ui-button--${variant}` : 'ui-button', label);
  action.type = 'button';
  action.addEventListener('click', onClick);
  return action;
}

function sourceLink(label, url) {
  const address = /^https?:\/\//i.test(url) && parseUrl(url);
  if (!address) return null;
  const link = node('a', '', label);
  link.href = address.href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function signature(section, sourceUrl, updatedAt) {
  const evidence = node('p', 'person-view__signature');
  const label = section.endsWith('名單') ? `已列於「${section}」` : `已列於「${section}」名單`;
  evidence.append(node('strong', '', label));
  const link = sourceLink('查看原始名單', sourceUrl);
  if (link) evidence.append(link);
  const date = Date.parse(updatedAt);
  if (Number.isFinite(date)) {
    const formatted = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei' }).format(date);
    const time = node('time', '', `更新於 ${formatted}`);
    time.dateTime = updatedAt;
    evidence.append(time);
  }
  return evidence;
}

function identity(person, board, sourceUrl, updatedAt) {
  const header = node('header', 'person-view__identity');
  const portrait = node('span', 'person-view__portrait', [...person.name][0]);
  portrait.setAttribute('aria-hidden', 'true');
  if (person.portrait) {
    const image = node('img');
    image.alt = '';
    image.addEventListener('error', () => { portrait.textContent = [...person.name][0]; });
    image.src = person.portrait.image;
    portrait.replaceChildren(image);
  }
  const name = node('h2', '', person.name);
  name.tabIndex = -1;
  const description = node('div');
  description.append(name);
  if (person.affiliation_text) {
    const affiliation = node('p', 'person-view__affiliation', person.affiliation_text);
    const toggle = button('顯示全文', () => {
      const expanded = affiliation.classList.toggle('is-expanded');
      toggle.setAttribute('aria-expanded', String(expanded));
      toggle.textContent = expanded ? '收合全文' : '顯示全文';
    }, 'quiet');
    toggle.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    description.append(affiliation, toggle);
    new ResizeObserver(() => {
      if (!affiliation.isConnected || affiliation.classList.contains('is-expanded')) return;
      const fits = affiliation.scrollHeight <= affiliation.clientHeight;
      if (toggle.hidden !== fits) keepBoardPosition(board, () => { toggle.hidden = fits; });
    }).observe(affiliation);
  }
  header.append(portrait, description, signature(person.section, sourceUrl, updatedAt));
  return header;
}

function actions(name, profileUrl, writeComment, readComments) {
  const group = node('div', 'person-view__actions');
  const read = button('看留言', readComments);
  if (writeComment) group.append(button([...name].length > 5 ? '寫留言' : `留言給${name}`, writeComment, 'primary'));
  group.append(read);
  const status = node('p', 'person-view__copy-status');
  status.setAttribute('role', 'status');
  const field = node('input', 'person-view__link');
  field.readOnly = true;
  field.hidden = true;
  field.setAttribute('aria-label', '人物連結');
  field.addEventListener('focus', () => field.select());
  const copy = button('複製連結', async () => {
    field.hidden = true;
    status.textContent = '';
    let link;
    try {
      link = await profileUrl();
      await navigator.clipboard.writeText(link);
      status.textContent = '已複製';
    } catch {
      if (!link) {
        status.textContent = '暫時無法取得人物連結，請再試一次。';
        return;
      }
      status.textContent = '請選取下方連結並複製。';
      field.value = link;
      field.hidden = false;
      if (document.activeElement === copy) field.focus();
    }
  });
  group.append(copy, status, field);
  return { group, setCount: (count) => { read.textContent = count ? `看 ${count}留言` : '看留言'; } };
}

function locationSection(locations, point, onSelectLocation, onLocate) {
  const section = node('section', 'person-view__section');
  section.append(node('h3', '', '機構地點'));
  if (!locations.length) {
    section.append(node('div', 'ui-notice', '尚無可查證的地點。'));
  }
  const multiple = locations.length > 1;
  for (const location of locations) {
    const row = node(multiple ? 'button' : 'div', 'person-view__location');
    if (multiple) {
      row.type = 'button';
      row.setAttribute('aria-pressed', String(location === point));
      row.addEventListener('click', () => {
        if (location === point) return;
        const container = section.closest('.person-view').parentElement;
        onSelectLocation(location);
        container?.querySelector('.person-view__location[aria-pressed="true"]')?.focus();
      });
    }
    const { institution, campus, unit, building, city, country } = location;
    const text = node('span');
    text.append(node('strong', '', [institution, campus].filter(Boolean).join('・')));
    const detail = [unit, building, city, country].filter(Boolean).join('・');
    if (detail) text.append(node('span', 'person-view__address', detail));
    row.append(institutionMark(institution), text);
    const place = node('div', 'person-view__place');
    place.append(row);
    const links = node('div', 'person-view__place-links');
    if (point === location) links.append(button('在地圖上查看', onLocate));
    const link = sourceLink('地點來源', location.address_source_url) ?? sourceLink('地點來源', location.source_url);
    if (link) {
      link.className = 'person-view__source';
      link.setAttribute('aria-label', `${[institution, campus, unit, building].filter(Boolean).join('・')}地點來源（另開視窗）`);
      links.append(link);
    }
    if (links.childElementCount) place.append(links);
    section.append(place);
  }
  if (locations.length) section.append(node('p', 'person-view__note', '地點依機構公開地址標示。'));
  return section;
}

function references(person, locations, sourceUrl) {
  const details = node('details', 'person-view__references');
  details.append(node('summary', '', '參考資料'));
  function group(title) {
    const section = node('section');
    const list = node('ul');
    section.append(node('h4', '', title), list);
    details.append(section);
    return list;
  }
  const signature = group('署名來源');
  const research = group('人物與研究');
  const places = group('地點');
  const images = group('圖像授權');
  const urls = new Set();
  function add(list, { label, url, description, kind }) {
    const link = sourceLink(kind === 'support' ? `相關公開活動・${label}` : label, url);
    if (!link || urls.has(link.href)) return;
    urls.add(link.href);
    const item = node('li');
    item.append(link);
    if (description) item.append(`，${description}`);
    list.append(item);
  }
  add(signature, { label: '原始名單', url: sourceUrl });
  for (const ref of person.refs) if (ref.kind !== 'support') add(research, ref);
  for (const location of locations) {
    add(places, { label: location.unit ? '系館座標來源' : '機構座標來源', url: location.source_url });
    add(places, { label: location.unit ? '系所位置來源' : '機構地址來源', url: location.address_source_url });
    const emblem = emblemFor(location.institution);
    if (!emblem) continue;
    add(images, { label: '機構標誌來源', url: emblem.source_url, description: emblem.credit });
    add(images, { label: '機構標誌使用條件', url: emblem.license_url });
    add(images, { label: '機構識別規範', url: emblem.usage_url });
  }
  if (person.portrait) {
    add(images, { label: '照片來源', url: person.portrait.source_url, description: person.portrait.credit });
    add(images, { label: '照片授權', url: person.portrait.license_url });
  }
  for (const ref of person.refs) if (ref.kind === 'support') add(research, ref);
  function updateGroups() {
    for (const list of [signature, research, places, images]) list.parentElement.hidden = !list.childElementCount;
    details.hidden = !details.querySelector('li');
  }
  updateGroups();
  return {
    details,
    addResearch({ sources, keywords }) {
      research.append(...sources);
      updateGroups();
      if (!keywords || !research.childElementCount) return;
      const target = research.previousElementSibling;
      target.id = 'person-research-sources';
      target.tabIndex = -1;
      const link = node('a', 'person-view__source', '關鍵字來源');
      link.href = `#${target.id}`;
      link.addEventListener('click', (event) => {
        event.preventDefault();
        details.open = true;
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'start' });
      });
      const header = node('div', 'person-view__keyword-heading');
      header.append(keywords.querySelector('h3'), link);
      keywords.prepend(header);
    },
  };
}

function keepBoardPosition(board, update) {
  const panel = board.closest('#panel-content');
  if (!panel) return update();
  const details = board.previousElementSibling;
  const panelTop = panel.getBoundingClientRect().top;
  const anchor = details.open && Array.from(details.querySelectorAll('summary, h4, li'))
    .find((item) => item.getBoundingClientRect().bottom > panelTop) || board;
  const top = anchor.getBoundingClientRect().top;
  const reading = board.contains(document.activeElement) || details.contains(document.activeElement)
    || (panel.scrollTop > 0 && top < panelTop + panel.clientHeight / 2);
  update();
  if (reading) {
    const shift = anchor.getBoundingClientRect().top - top;
    panel.scrollTop += shift;
  }
}

export function personView(person, point, {
  locations, avatarFor, onLocate, onSelectLocation, onOpenPerson, profileUrl, sourceUrl, updatedAt,
}) {
  const element = node('article', 'person-view');
  function showProfile() {
    const panel = element.closest('#panel-content');
    if (panel) panel.scrollTop = 0;
    element.querySelector('h2').focus({ preventScroll: true });
  }
  let buttons;
  const comments = personComments(person, point, { avatarFor, showProfile, onCount: (count) => buttons.setCount(count) });
  const board = comments.element;
  const heading = board.querySelector('h3');
  function focusBoard() {
    const panel = board.closest('#panel-content');
    if (panel) board.style.minBlockSize = `${panel.clientHeight + heading.offsetTop - board.offsetTop}px`;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'start' });
  }
  function writeComment() {
    focusBoard();
    comments.openComposer();
  }
  const { details, addResearch } = references(person, locations, sourceUrl);
  buttons = actions(person.name, profileUrl, comments.openComposer && writeComment, focusBoard);
  element.append(identity(person, board, sourceUrl, updatedAt), buttons.group,
    locationSection(locations, point, onSelectLocation, onLocate), details, board);
  import('./person-research.js').then(({ personResearch }) => {
    if (!element.isConnected) return;
    const research = personResearch(person, { avatarFor, onOpenPerson, referenceLinks: details.querySelectorAll('a') });
    if (!research) return;
    keepBoardPosition(board, () => {
      addResearch(research);
      if (research.keywords) details.before(research.keywords);
      if (research.related) details.before(research.related);
    });
  }, () => {});
  return { element, focusBoard };
}
