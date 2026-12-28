import { parseUrl } from './parse-url.js';
import records from '../data/person-research.json';
import { people } from './person-data.js';

const personKey = ({ section, raw }) => JSON.stringify([section, raw]);
const recordsByPerson = new Map(records.map((record) => [personKey(record), record]));
const peopleByKey = new Map(people.map((person) => [personKey(person), person]));
const peopleById = new Map(records.map((record) => [record.id, peopleByKey.get(personKey(record))]));

export function researchKeywords(person) {
  return [...new Set(recordsByPerson.get(personKey(person))?.keywords.map(({ label }) => label))];
}

function sourceLink(label, url) {
  const anchor = document.createElement('a');
  anchor.textContent = label;
  anchor.href = url;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  return anchor;
}

function heading(text) {
  const title = document.createElement('h3');
  title.textContent = text;
  return title;
}

function sourceAddress(url) {
  const scholar = /^scholar\.google\.com(?:\.[a-z]{2})?$/.test(url.hostname);
  const profileId = scholar && url.pathname === '/citations' && !url.searchParams.has('view_op')
    && !url.searchParams.has('citation_for_view') && url.searchParams.get('user');
  return profileId
    ? `https://scholar.google.com/citations?user=${encodeURIComponent(profileId)}`
    : url.href;
}

function researchSources(record, referenceLinks) {
  const existing = new Set(Array.from(referenceLinks, (link) => sourceAddress(new URL(link.href))));
  const sources = new Map();
  function addSource(value, keyword) {
    const url = value && parseUrl(value);
    if (!url || !['http:', 'https:'].includes(url.protocol)) return;
    const address = sourceAddress(url);
    if (existing.has(address)) return;
    const scholar = /^scholar\.google\.com(?:\.[a-z]{2})?$/.test(url.hostname);
    if (!sources.has(address)) {
      const host = url.hostname.replace(/^www\./, '');
      sources.set(address, { label: scholar ? 'Google Scholar 個人檔案' : host, scholar, keywords: new Set() });
    }
    if (keyword) sources.get(address).keywords.add(keyword);
  }
  for (const { label, source } of record.keywords) addSource(source, label);
  addSource(record.scholar);
  return Array.from(sources, ([address, { label, scholar, keywords }]) => {
    const item = document.createElement('li');
    const topics = [...keywords].join('、');
    item.append(sourceLink(scholar || !topics ? label : `研究關鍵字：${topics}（${label}）`, address));
    if (scholar && topics) item.append(`，${topics}`);
    return item;
  });
}

export function personResearch(person, { avatarFor, onOpenPerson, referenceLinks }) {
  const record = recordsByPerson.get(personKey(person));
  if (!record) return null;

  const keywordsSection = document.createElement('section');
  keywordsSection.className = 'person-view__section';
  keywordsSection.setAttribute('aria-label', '研究關鍵字');
  const keywords = document.createElement('ul');
  keywords.className = 'person-view__keywords';
  for (const label of researchKeywords(person)) {
    const item = document.createElement('li');
    item.textContent = label;
    keywords.append(item);
  }
  if (keywords.childElementCount) keywordsSection.append(heading('研究關鍵字'), keywords);

  const related = document.createElement('ul');
  related.className = 'person-list';
  for (const { id, topics } of record.related ?? []) {
    const other = peopleById.get(id);
    if (!other) continue;
    const item = document.createElement('li');
    item.hidden = related.childElementCount >= 4;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'person-row';
    button.addEventListener('click', () => onOpenPerson(other));
    const identity = document.createElement('span');
    identity.className = 'person-row__copy';
    for (const [tag, className, text] of [
      ['strong', 'person-row__name', other.name],
      ['span', 'person-row__affiliation', other.affiliation_text],
      ['span', 'person-row__topic', `共同主題：${topics.join('、')}`],
    ]) {
      const line = document.createElement(tag);
      line.className = className;
      line.textContent = text;
      identity.append(line);
    }
    button.append(avatarFor(other), identity);
    item.append(button);
    related.append(item);
  }
  let relatedSection;
  if (related.childElementCount) {
    relatedSection = document.createElement('section');
    relatedSection.className = 'person-view__section';
    relatedSection.setAttribute('aria-label', '相關研究者');
    relatedSection.append(heading('相關研究者'), related);
    if (related.childElementCount > 4) {
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'ui-button ui-button--block ui-button--quiet';
      const label = `顯示全部 ${related.childElementCount} 位`;
      toggle.textContent = label;
      toggle.setAttribute('aria-expanded', 'false');
      toggle.addEventListener('click', () => {
        const expand = toggle.getAttribute('aria-expanded') === 'false';
        for (const item of Array.from(related.children).slice(4)) item.hidden = !expand;
        toggle.setAttribute('aria-expanded', String(expand));
        toggle.textContent = expand ? '收合相關研究者' : label;
        if (expand) related.children[4].querySelector('button').focus();
        else toggle.scrollIntoView({ block: 'nearest' });
      });
      relatedSection.append(toggle);
    }
  }
  return {
    keywords: keywordsSection.childElementCount ? keywordsSection : null,
    related: relatedSection,
    sources: researchSources(record, referenceLinks),
  };
}
