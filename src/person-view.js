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

function identity(person, board) {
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
  const title = node('div', 'person-view__title');
  title.append(name, node('span', 'person-view__tag', person.section));
  description.append(title);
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
  header.append(portrait, description);
  return header;
}

function actions(locate, profileUrl, focusBoard) {
  const group = node('div', 'person-view__actions');
  if (locate) group.append(button('在地圖上查看', locate, 'primary'));
  const status = node('p', 'person-view__copy-status');
  status.setAttribute('role', 'status');
  const field = node('input', 'person-view__link');
  field.readOnly = true;
  field.hidden = true;
  field.setAttribute('aria-label', '人物連結');
  field.addEventListener('focus', () => field.select());
  const copy = button('複製人物連結', async () => {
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
  group.append(copy, button('前往留言板', focusBoard), status, field);
  return group;
}

function locationSection(locations, point, onSelectLocation) {
  const section = node('section', 'person-view__section');
  section.append(node('h3', '', '機構地點'));
  if (!locations.length) {
    section.append(node('div', 'ui-notice', '這筆署名目前沒有可查證的地點，所以地圖上沒有標記。'));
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
    section.append(row);
  }
  const note = locations.length ? '地點依機構公開地址標示。' : '';
  section.append(node('p', 'person-view__note', `${note}署名代表個人意見，不代表所屬機構立場。`));
  return section;
}

function references(person, locations, sourceUrl) {
  const details = node('details', 'person-view__references');
  const list = node('ul');
  const urls = new Set();
  function add({ label, url, description, kind }) {
    if (!/^https?:\/\//i.test(url)) return;
    const address = URL.parse(url);
    if (!address || urls.has(address.href)) return;
    urls.add(address.href);
    const link = node('a', '', kind === 'support' ? `相關公開活動・${label}` : label);
    link.href = address.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const item = node('li');
    item.append(link);
    if (description) item.append(`，${description}`);
    list.append(item);
  }
  for (const ref of person.refs) if (ref.kind !== 'support') add(ref);
  for (const location of locations) {
    add({ label: location.unit ? '系館座標來源' : '機構座標來源', url: location.source_url });
    add({ label: location.unit ? '系所位置來源' : '機構地址來源', url: location.address_source_url });
    const emblem = emblemFor(location.institution);
    if (!emblem) continue;
    add({ label: '機構標誌來源', url: emblem.source_url, description: emblem.credit });
    add({ label: '機構標誌使用條件', url: emblem.license_url });
    add({ label: '機構識別規範', url: emblem.usage_url });
  }
  if (person.portrait) {
    add({ label: '照片來源', url: person.portrait.source_url, description: person.portrait.credit });
    add({ label: '照片授權', url: person.portrait.license_url });
  }
  for (const ref of person.refs) if (ref.kind === 'support') add(ref);
  add({ label: '原站署名名單', url: sourceUrl });
  details.append(node('summary', '', '參考資料'), list);
  details.hidden = !list.childElementCount;
  return { details, list };
}

function keepBoardPosition(board, update) {
  const panel = board.closest('#panel-content');
  const top = board.getBoundingClientRect().top;
  const reading = panel && (board.contains(document.activeElement)
    || (panel.scrollTop > 0 && top < panel.getBoundingClientRect().top + panel.clientHeight / 2));
  update();
  if (reading) {
    const shift = board.getBoundingClientRect().top - top;
    panel.scrollTop += shift;
  }
}

export function personView(person, point, {
  locations, avatarFor, onLocate, onSelectLocation, onOpenPerson, profileUrl, sourceUrl,
}) {
  const element = node('article', 'person-view');
  const board = node('div', 'person-view__board');
  const comments = personComments(person, point);
  const heading = comments.querySelector('h3');
  function focusBoard() {
    const panel = board.closest('#panel-content');
    if (panel) board.style.minBlockSize = `${panel.clientHeight}px`;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'start' });
  }
  const { details, list } = references(person, locations, sourceUrl);
  board.append(comments, details);
  element.append(identity(person, board), actions(point && onLocate, profileUrl, focusBoard),
    locationSection(locations, point, onSelectLocation), board);
  import('./person-research.js').then(({ personResearch }) => {
    if (!element.isConnected) return;
    const research = personResearch(person, { avatarFor, onOpenPerson, referenceLinks: list.querySelectorAll('a') });
    if (!research) return;
    keepBoardPosition(board, () => {
      if (research.keywords) board.before(research.keywords);
      if (research.related) board.before(research.related);
    });
    if (research.sources.length) {
      list.append(...research.sources);
      details.hidden = false;
    }
  }, () => {});
  return { element, focusBoard };
}
