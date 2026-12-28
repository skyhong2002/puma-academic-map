import { parseUrl } from './parse-url.js';
import { locatedUnit } from './unit-locations.js';
import roster from '../data/signatories.json';
import { createAtlas, pointKey } from './atlas.js';
import { mountDirectory } from './directory.js';
import { isTaiwan, people } from './person-data.js';
import { campusView } from './campus-view.js';
import { personAvatar } from './person-avatar.js';
import { personView } from './person-view.js';
import { commentBoardId } from './comment-board-id.js';
import { archivedComments, commentSnapshot } from './comment-snapshot.js';
import { track } from './analytics.js';

const $ = (id) => document.getElementById(id);
const panel = $('map-panel');
const details = $('place-details');
const directoryElement = $('directory');
const overview = $('map-overview');
const commentTotal = $('overview-comments');
const home = $('home-panel');
const publicComments = $('public-comments');
const publicList = $('public-comments-list');
const publicStatus = $('public-comments-status');
const publicMore = $('public-comments-more');
const panelToggle = $('panel-toggle');
const panelBack = $('panel-back');
const panelContent = $('panel-content');
const mapApp = panel.closest('.map-app');
const narrowLayout = matchMedia('(width < 720px)');
const toolbar = mapApp.querySelector('.map-toolbar');
const number = new Intl.NumberFormat('zh-TW');
let returnFocus;
let panelDetail;
let nextPublicCursor;
let loadingPublicComments = false;
let peopleByBoard;
let panelAncestors = [];
let panelView = 'home';
let campusList;
let detailScope;
let mapReady = false;
let viewIndex = history.state?.view ?? 0;
let views = new Map();
let collapsedScrollTop = 0;
let pendingReveal;
let sheetDrag;
let sheetFrame;
let sheetSnap;
let suppressHandleClick = false;

function setPanelExpanded(expanded) {
  panel.hidden = !expanded;
  panel.inert = !expanded;
  mapApp.classList.toggle('is-panel-open', expanded);
  if (!expanded) pendingReveal = undefined;
  panelToggle.setAttribute('aria-expanded', String(expanded));
  panelToggle.querySelector('.map-panel-toggle__arrow').textContent = expanded ? '‹' : '›';
  panelToggle.title = expanded ? '收合資訊面板' : '展開資訊面板';
  panelToggle.setAttribute('aria-label', panelToggle.title);
  atlas.resize();
}

function showPanel(view, { focus = true, restoreScroll = false, open = true } = {}) {
  if (panel.hidden) returnFocus = document.activeElement === document.body ? undefined : document.activeElement;
  panelView = view;
  directoryElement.hidden = view !== 'directory';
  home.hidden = view !== 'home';
  details.hidden = view !== 'detail';
  publicComments.hidden = view !== 'comments';
  if (view !== 'directory' && mapReady) directory.leaveSearch();
  updateScope();
  if (view === 'comments' && nextPublicCursor === undefined) loadPublicComments();
  if (view === 'home' && commentTotal.hasAttribute('aria-label')) loadCommentTotal();
  if (panel.hidden === open) setPanelExpanded(open);
  if (restoreScroll) panelContent.scrollTop = collapsedScrollTop;
  if (focus) {
    if (!restoreScroll) panelContent.scrollTop = 0;
    panelHeading()?.focus({ preventScroll: true });
  }
}

// 地圖的橘色圓點永遠對應目前的名單，並寫出是哪一份名單。
function currentScope() {
  if (panelView === 'directory') return directory.scope;
  if (panelView !== 'detail') return null;
  return detailScope;
}

function updateScope() {
  if (!mapReady) return;
  const scope = currentScope();
  atlas.setScope(scope);
  updateCaption(scope);
}

function updateRegion() {
  if (!mapReady) return;
  const taiwan = atlas.showsTaiwan();
  $('reset-map').setAttribute('aria-pressed', String(taiwan));
  $('show-overseas').setAttribute('aria-pressed', String(!taiwan));
}

function captionPart(tag, text, className = '') {
  const part = document.createElement(tag);
  part.className = className;
  part.textContent = text;
  return part;
}

let captionScope;
function updateCaption(scope) {
  const caption = $('map-caption');
  caption.hidden = !scope || (scope.overviewOnly && atlas.showsCampuses());
  // 只有名單改變才重寫，移動地圖時保留焦點，也不重複朗讀。
  if (caption.hidden || scope === captionScope) return;
  captionScope = scope;
  const size = scope.people.size;
  if (!size) {
    caption.replaceChildren(captionPart('span', scope.note ?? (scope.total ? `這 ${number.format(scope.total)} 筆沒有地圖位置` : `${scope.label}：地圖上沒有符合的署名`)));
    return;
  }
  const local = [...scope.people].filter((person) => person.locations.some(isTaiwan));
  const abroad = [...scope.people].filter((person) => !local.includes(person));
  const parts = [captionPart('span', scope.label, 'map-caption__label')];
  if (!scope.match && local.length && abroad.length) {
    for (const [label, group] of [['臺灣', local], ['海外', abroad]]) {
      parts.push(captionButton(`${label} ${number.format(group.length)} 筆`,
        () => atlas.fitPoints(group.flatMap((person) => person.locations.filter((point) => isTaiwan(point) === (label === '臺灣'))))));
    }
  } else parts.push(captionPart('span', `${number.format(size)} 筆`));
  // 名單和地圖的筆數若有落差，直接說明差在哪裡。
  const { missing } = scope;
  if (missing && scope.showMissing) parts.push(captionButton(`未定位 ${number.format(missing)} 筆`, scope.showMissing));
  else if (missing) parts.push(captionPart('span', `未定位 ${number.format(missing)} 筆`));
  if (scope.siblings) parts.push(captionPart('span', '同校其他校區', 'map-caption__sibling'));
  parts.push(captionPart('span', scope.siblings ? '其他機構' : '名單以外', 'map-caption__muted'));
  caption.replaceChildren(...parts);
}

function captionButton(text, onClick) {
  const button = captionPart('button', text);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

// 打字停下來才移動地圖。結果若橫跨海內外，先看臺灣。
let resultsTimer;
function showResultsOnMap() {
  clearTimeout(resultsTimer);
  resultsTimer = setTimeout(() => {
    const scope = panelView === 'directory' && directory.searchInput.value.trim() && directory.scope;
    if (!scope || !scope.people.size) return;
    const points = [...scope.people].flatMap((person) => person.locations);
    const local = points.filter(isTaiwan);
    moveAfterPanelResize(() => atlas.fitPoints(local.length ? local : points));
  }, 450);
}

function panelHeading() {
  return panelView === 'home' ? home : panelContent.querySelector(':scope > section:not([hidden]) h2');
}

function setSheetTall(tall) {
  mapApp.classList.toggle('is-sheet-tall', tall);
  $('show-map').hidden = !tall;
  updatePanelBar();
}

function updatePanelBar() {
  $('panel-bar').hidden = panelBack.hidden && $('show-map').hidden;
}

function closePanel({ focusTarget = returnFocus } = {}) {
  clearSheetDrag(narrowLayout.matches);
  if (panel.hidden) return;
  collapsedScrollTop = panelContent.scrollTop;
  setPanelExpanded(false);
  setSheetTall(false);
  (focusTarget?.isConnected && focusTarget.getClientRects().length ? focusTarget : panelToggle).focus({ preventScroll: true });
}

// 面板寬高改變時地圖中心會跟著移動，等動畫結束再定位一次。
function moveAfterPanelResize(move) {
  const request = {};
  pendingReveal = request;
  move();
  const transitions = mapApp.getAnimations().filter(({ transitionProperty }) =>
    transitionProperty === 'grid-template-columns' || transitionProperty === 'grid-template-rows');
  if (!transitions.length) {
    pendingReveal = undefined;
    return;
  }
  Promise.allSettled(transitions.map((transition) => transition.finished)).then(() => {
    if (pendingReveal !== request || panel.hidden) return;
    pendingReveal = undefined;
    atlas.resize();
    move();
  });
}

function locateAfterPanelResize(point, person, options) {
  moveAfterPanelResize(() => atlas.locate(point, person, options));
}

function showCampus(campus, { restoring = false, fromParent = false, replace = false, campusView: mapView, list } = {}) {
  if (campus.campusOnly && !campus.point.unit) campus = atlas.resolveCampus(campus.point) ?? campus;
  if (!restoring && !replace && !isShowing({ type: 'campus', point: pointKey(campus.point) })) rememberParent({ fromRoot: !fromParent });
  if (!restoring) track('view_academic_location');
  const { point, people, unit, campusOnly } = campus;
  panelDetail = { type: 'campus', point: pointKey(point), campusOnly };
  atlas.select(point);
  const siblings = atlas.campusesFor(point.institution).filter((item) => item.people.length &&
    (item.point.lat !== point.lat || item.point.lon !== point.lon));
  detailScope = unit ? null : {
    people: new Set(atlas.resolveCampus(point).people),
    match: (other) => pointKey(other) === pointKey(point),
    sibling: (other) => siblings.some((item) => pointKey(item.point) === pointKey(other)),
    siblings: siblings.length,
    label: point.campus || point.institution,
    overviewOnly: true,
  };
  campusList = campusView(campus, {
    campuses: atlas.campusesFor(point.institution),
    canExpand: atlas.canExpand(point, people),
    saved: list,
    onPerson: (person) => showPerson(person, point, { fromParent: true }),
    onCampus: (next) => showCampus(next, { replace: true }),
    onUnit: (place) => showCampus({ point: place, unit: place.unit, people: atlas.peopleAt(place) }, { fromParent: true }),
    onExpand() {
      if (narrowLayout.matches) setSheetTall(false);
      locateAfterPanelResize(point, undefined, { campusView: 'people' });
    },
  });
  details.replaceChildren(campusList.element);
  showPanel('detail', { focus: !restoring });
  if (!restoring) {
    if (narrowLayout.matches) setSheetTall(false);
    locateAfterPanelResize(point, undefined, { campusView: mapView });
  }
}

// 重按目前畫面的項目不再多留一筆紀錄，上一頁才不會看起來沒反應。
function isShowing({ type, point }) {
  return panelView === 'detail' && panelDetail?.type === type && panelDetail.point === point;
}

function primaryPersonPoint(person, county, institution) {
  const available = person.locations;
  const matching = available.filter((point) => (!county || point.city === county) && (!institution || point.institution === institution));
  const locations = matching.length ? matching : available;
  return locations.map((point) => locatedUnit(person, point)).find(Boolean) ?? locations[0];
}

function showPerson(person, point, { restoring = false, tall = false, fromParent = false, replace = false, record = true } = {}) {
  if (!restoring) {
    if (!replace) rememberParent({ fromRoot: !fromParent, record });
    point = point ? locatedUnit(person, point) ?? point : primaryPersonPoint(person);
  }
  panelDetail = { type: 'person', point: point && pointKey(point), person: personRef(person) };
  detailScope = point ? null : { people: new Set(), label: person.name, note: `${person.name}沒有地圖位置` };
  atlas.select(point, person);
  const verifiedLocations = new Map(person.locations.map((location) => {
    const precise = locatedUnit(person, location) ?? location;
    return [pointKey(precise), precise];
  }));
  if (point) verifiedLocations.set(pointKey(point), point);
  const view = personView(person, point, {
    locations: [...verifiedLocations.values()],
    avatarFor: personAvatar,
    onLocate() {
      if (narrowLayout.matches) setSheetTall(false);
      locateAfterPanelResize(point, person);
    },
    onSelectLocation: (selected) => showPerson(person, selected, { replace: true }),
    onOpenPerson: (other) => showPerson(other, undefined, { fromParent: true }),
    profileUrl: async () => profileAddress(await commentBoardId(person)),
    sourceUrl: roster.source_url,
    updatedAt: roster.fetched_at,
  });
  details.replaceChildren(view.element);
  showPanel('detail', { focus: !restoring });
  if (tall) setSheetTall(true);
  if (!restoring && point) locateAfterPanelResize(point, person);
  return view;
}

function profileAddress(id) {
  const url = new URL(location.href);
  url.search = '';
  url.searchParams.set('person', id);
  url.hash = 'profile';
  return url.href;
}

const atlas = createAtlas($('map'), people, {
  onCampus: showCampus,
  onPerson: showPerson,
  onMove() {
    updateRegion();
    updateCaption(currentScope());
  },
  onTiles: (loaded) => { $('map-notice').hidden = loaded; },
  isNarrow: () => narrowLayout.matches,
  preserveResizeOrigin: () => Boolean(sheetSnap),
});
const findPerson = (entry) => people.find((person) => person.section === entry.section && person.raw === entry.raw);
let searchTracked = false;
const directory = mountDirectory(directoryElement, {
  onBeforeNavigate: rememberParent,
  onSearchClear: () => showHomePanel({ focus: false }),
  onSearchChange(query) {
    if (!query.trim()) {
      showHomePanel({ focus: false });
      return;
    }
    atlas.select();
    if (!searchTracked) {
      searchTracked = true;
      track('use_directory_search');
    }
    showPanel('directory', { focus: false });
    if (narrowLayout.matches) setSheetTall(true);
    panelContent.scrollTop = 0;
    showResultsOnMap();
  },
  onResults: updateScope,
  onKindChange: showResultsOnMap,
  unitPeople: (point) => atlas.peopleAt(point),
  onSearchOpen() {
    if (directory.searchInput.value.trim()) {
      showPanel('directory', { focus: false });
      // 先完成手機面板的展開，避免瀏覽器依零高度捲動，讓第一筆被標題遮住。
      panel.getAnimations().find((animation) => animation.transitionProperty === 'height')?.finish();
    } else if (panelView !== 'directory') {
      showHomePanel({ focus: false });
    }
  },
  onOpenInstitution(institution, county) {
    const campuses = atlas.campusesFor(institution);
    if (!campuses.some(({ people }) => people.length)) return false;
    showCampus((county && campuses.find(({ point }) => point.city === county)) || campuses[0], { fromParent: true });
    return true;
  },
  onLocateInstitution(institution, county) {
    const campuses = atlas.campusesFor(institution);
    const campus = (county && campuses.find(({ point }) => point.city === county)) || campuses[0];
    showPanel('directory', { focus: false });
    if (campus) locateAfterPanelResize(campus.point);
  },
  onOpenRegion(points) {
    showPanel('directory', { focus: false });
    panelContent.scrollTop = 0;
    if (narrowLayout.matches) setSheetTall(false);
    atlas.select();
    moveAfterPanelResize(() => atlas.fitPoints(points));
  },
  onOpenPerson(person, county, institution) {
    showPerson(person, primaryPersonPoint(person, county, institution), { fromParent: true });
  },
  onLocateUnit(point) {
    showCampus({ point, unit: point.unit, people: atlas.peopleAt(point) }, { fromParent: true });
  },
});
const homeDirectory = directory.snapshot();
mapReady = true;
updateRegion();
const compactSearch = matchMedia('(width < 360px)');
function updateSearchPlaceholder() {
  directory.searchInput.placeholder = compactSearch.matches ? '找人、機構或系所' : '搜尋姓名、機構或系所';
}
compactSearch.addEventListener('change', updateSearchPlaceholder);
updateSearchPlaceholder();
$('map-search').append(directory.searchForm);
panelToggle.addEventListener('click', (event) => {
  if (event.detail && suppressHandleClick) return;
  if (panel.hidden) showPanel(panelView, { focus: narrowLayout.matches || event.detail === 0, restoreScroll: true });
  else closePanel({ focusTarget: panelToggle });
});
panelToggle.addEventListener('keydown', (event) => {
  if (!narrowLayout.matches || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  if (event.key === 'ArrowUp') {
    if (panel.hidden) showPanel(panelView, { focus: false, restoreScroll: true });
    else setSheetTall(true);
  } else if (mapApp.classList.contains('is-sheet-tall')) {
    setSheetTall(false);
  } else closePanel({ focusTarget: panelToggle });
});
panelToggle.addEventListener('pointerdown', (event) => {
  if (!event.isPrimary || event.button !== 0) return;
  suppressHandleClick = false;
  if (!narrowLayout.matches) return;
  sheetDrag = {
    id: event.pointerId, start: event.clientY, closed: panel.hidden,
    height: panel.offsetHeight, delta: 0,
  };
  panelToggle.setPointerCapture(event.pointerId);
});
panelToggle.addEventListener('pointermove', (event) => {
  if (sheetDrag?.id !== event.pointerId) return;
  sheetDrag.delta = sheetDrag.start - event.clientY;
  if (!suppressHandleClick && Math.abs(sheetDrag.delta) < 8) return;
  suppressHandleClick = true;
  if (sheetDrag.closed && panel.hidden && sheetDrag.delta <= 0) return;
  if (!mapApp.classList.contains('is-sheet-dragging')) {
    mapApp.style.setProperty('--sheet-fixed-height', '0px');
    updateSheetDrag();
    mapApp.classList.add('is-sheet-dragging');
    // Keep the full map behind the sheet and preserve its visible origin.
    atlas.resize({ pan: false, debounceMoveend: true });
    if (panel.hidden) showPanel(panelView, { focus: false, restoreScroll: true });
    return;
  }
  if (sheetFrame === undefined) sheetFrame = requestAnimationFrame(updateSheetDrag);
});

function updateSheetDrag() {
  sheetFrame = undefined;
  const height = `clamp(var(--sheet-closed-height), ${sheetDrag.height + sheetDrag.delta}px, var(--sheet-max-height))`;
  mapApp.style.setProperty('--sheet-drag-height', height);
}

function clearSheetDrag(settle = false) {
  if (!sheetDrag) return;
  const { id } = sheetDrag;
  cancelAnimationFrame(sheetFrame);
  sheetFrame = undefined;
  const settling = settle && mapApp.classList.contains('is-sheet-dragging');
  if (settling) {
    updateSheetDrag();
    // Match the real grid row to the overlay before animating to a snap point.
    mapApp.style.setProperty('--sheet-fixed-height', `${panel.offsetHeight}px`);
    mapApp.classList.add('is-sheet-settling');
  }
  sheetDrag = undefined;
  mapApp.classList.remove('is-sheet-dragging');
  mapApp.style.removeProperty('--sheet-drag-height');
  if (settling) {
    const snap = {};
    sheetSnap = snap;
    atlas.resize({ debounceMoveend: true });
    mapApp.classList.remove('is-sheet-settling');
    requestAnimationFrame(async () => {
      const transition = mapApp.getAnimations().find((animation) => animation.transitionProperty === 'grid-template-rows');
      if (transition) await transition.finished.catch(() => {});
      if (sheetSnap === snap) sheetSnap = undefined;
    });
  }
  mapApp.style.removeProperty('--sheet-fixed-height');
  if (panelToggle.hasPointerCapture(id)) panelToggle.releasePointerCapture(id);
}
function endSheetDrag(event) {
  if (sheetDrag?.id !== event.pointerId) return;
  const { closed, delta, height } = sheetDrag;
  const dropped = event.type === 'pointerup' && narrowLayout.matches;
  clearSheetDrag(narrowLayout.matches);
  if (!suppressHandleClick || panel.hidden) return;
  if (closed) {
    if (!dropped || delta < 32) closePanel({ focusTarget: panelToggle });
    else if (delta > mapApp.clientHeight * 0.55) setSheetTall(true);
    return;
  }
  if (!dropped) return;
  if (delta > 32) setSheetTall(true);
  if (delta < -32) {
    if (mapApp.classList.contains('is-sheet-tall') && height + delta > height * 0.4) setSheetTall(false);
    else closePanel({ focusTarget: panelToggle });
  }
}
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  panelToggle.addEventListener(type, endSheetDrag);
}
function updateHandleShortcuts() {
  if (narrowLayout.matches) panelToggle.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown');
  else panelToggle.removeAttribute('aria-keyshortcuts');
}
updateHandleShortcuts();
narrowLayout.addEventListener('change', () => {
  updateHandleShortcuts();
  if (!sheetDrag) return;
  if (sheetDrag.closed) closePanel({ focusTarget: panelToggle });
  else clearSheetDrag();
});
new ResizeObserver(() => {
  mapApp.style.setProperty('--sheet-toolbar-height', `${toolbar.offsetHeight}px`);
}).observe(toolbar);
$('reset-map').addEventListener('click', () => {
  showHomePanel({ focus: false, open: !panel.hidden, resetMap: true });
});
$('show-overseas').addEventListener('click', () => {
  if (panelView !== 'directory' || directory.scope?.label !== '海外') openDirectory({ mode: 'regions', overseasFirst: true });
  moveAfterPanelResize(() => atlas.fitPoints(directory.overseas.points));
});
$('show-map').addEventListener('click', () => {
  setSheetTall(false);
  panelToggle.focus({ preventScroll: true });
});
$('close-map-notice').addEventListener('click', () => { $('map-notice').hidden = true; });
$('retry-tiles').addEventListener('click', () => {
  $('map-notice').hidden = true;
  atlas.retryTiles();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !event.defaultPrevented && !directory.isComposingSearch(event)) closePanel();
});

if (roster.source_url) $('home-source').href = roster.source_url;
const rosterDateFormat = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeZone: 'Asia/Taipei' });
function showRosterDate(id, value) {
  const date = new Date(typeof value === 'string' ? value : NaN);
  if (!Number.isFinite(date.getTime())) return;
  const time = $(id);
  time.dateTime = date.toISOString();
  time.textContent = rosterDateFormat.format(date);
  time.parentElement.hidden = false;
}
showRosterDate('home-updated', roster.fetched_at);
fetch(`${import.meta.env.BASE_URL}roster-status.json`, { cache: 'no-cache', signal: AbortSignal.timeout(5000) })
  .then((response) => response.ok ? response.json() : null)
  .then((status) => {
    if (status?.roster_fetched_at === roster.fetched_at && Date.parse(status.checked_at) >= Date.parse(roster.fetched_at)) {
      showRosterDate('home-checked', status.checked_at);
    }
  })
  .catch(() => {});
$('home-signup').addEventListener('click', () => track('click_signup_link'));
$('map-totals').textContent = `已定位 ${number.format(people.filter((person) => person.locations.length).length)} 筆署名。`;
$('home-total').textContent = number.format(roster.sections['共同領銜'].source_rows + roster.sections['會員名單'].source_rows);
$('overview-leads').textContent = number.format(roster.sections['共同領銜'].source_rows);
$('overview-members').textContent = number.format(roster.sections['會員名單'].source_rows);
$('overview-institutions').textContent = number.format(directory.counts.institutions);

function homeChip(label, count, onClick) {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'ui-chip';
  chip.append(label);
  if (count !== undefined) {
    const total = document.createElement('span');
    total.className = 'ui-chip__count';
    total.textContent = number.format(count);
    chip.append(total);
  }
  chip.addEventListener('click', onClick);
  return chip;
}
$('home-regions').append(
  ...directory.topRegions.slice(0, 6).map(({ name, count }) => homeChip(name, count, () => directory.openRegion(name))),
  homeChip('海外', directory.overseas.count, () => $('show-overseas').click()),
  homeChip('全部地區', undefined, () => openDirectory({ mode: 'regions' })),
);
$('home-institutions').append(directory.institutionList(directory.topInstitutions.slice(0, 5)));

function showCommentTotal(total) {
  commentTotal.textContent = number.format(total);
  commentTotal.removeAttribute('aria-label');
}

if (import.meta.env.PROD) {
  archivedComments.then(async (comments) => {
    showCommentTotal(comments.length);
    if (!atlas.setCommentedPeople) return;
    const boards = await boardPeople();
    atlas.setCommentedPeople(new Set(comments.map((comment) => boards.get(comment.person)).filter(Boolean)));
  }).catch(() => {});
}

async function loadCommentTotal() {
  try {
    if (import.meta.env.PROD) {
      await commentSnapshot();
      return;
    }
    const response = await fetch('/api/people/comment-count', { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error('Comment count unavailable');
    const { total } = await response.json();
    if (!Number.isSafeInteger(total) || total < 0) throw new Error('Invalid comment count');
    showCommentTotal(total);
  } catch {
    commentTotal.setAttribute('aria-label', '暫時無法讀取留言數');
  }
}
loadCommentTotal();

overview.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-overview]');
  if (!button) return;
  const view = button.dataset.overview;
  if (view === 'comments') {
    rememberParent({ fromRoot: true });
    showPanel('comments');
    if (narrowLayout.matches) setSheetTall(true);
  } else openDirectory(view === 'institutions' ? { mode: 'institutions' } : { mode: 'people', filter: view });
});

function openDirectory(next) {
  rememberParent({ fromRoot: true });
  showPanel('directory', { focus: false });
  directory.browse(next);
  panelContent.scrollTop = 0;
  if (narrowLayout.matches) setSheetTall(!next.overseasFirst);
}

publicMore.addEventListener('click', loadPublicComments);
details.addEventListener('commentschange', () => {
  publicList.replaceChildren();
  nextPublicCursor = undefined;
  loadCommentTotal();
});
$('public-comments-browse').addEventListener('click', () => openDirectory({ mode: 'people' }));

function boardPeople() {
  peopleByBoard ??= Promise.all(people.map(async (person) => [await commentBoardId(person), person]))
    .then((entries) => new Map(entries));
  return peopleByBoard;
}

const commentDate = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeZone: 'Asia/Taipei' });

function publicCommentRow(comment, person) {
  const row = document.createElement('li');
  const board = document.createElement('button');
  board.type = 'button';
  board.className = 'map-public-comments__board';
  board.textContent = `給${person.name}`;
  board.setAttribute('aria-label', `給${person.name}，開啟留言板`);
  board.addEventListener('click', () => openPersonBoard(person, { fromParent: true }));
  const affiliation = document.createElement('p');
  affiliation.className = 'person-row__affiliation';
  affiliation.textContent = person.affiliation_text;
  const body = document.createElement('p');
  body.className = 'map-public-comments__body';
  body.textContent = comment.body;

  const meta = document.createElement('p');
  meta.className = 'map-public-comments__meta';
  const name = comment.authorName?.trim();
  const url = typeof comment.authorWebsite === 'string' && parseUrl(comment.authorWebsite);
  if (url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) {
    const website = document.createElement('a');
    website.href = url.href;
    website.target = '_blank';
    website.rel = 'ugc nofollow noopener noreferrer';
    website.textContent = name || '個人網站';
    if (!name) meta.append('匿名・');
    meta.append(website);
  } else {
    meta.append(name || '匿名');
  }
  if (Number.isFinite(comment.createdAt)) meta.append(`・${commentDate.format(comment.createdAt)}`);
  const open = document.createElement('span');
  open.className = 'map-public-comments__open';
  open.setAttribute('aria-hidden', 'true');
  open.textContent = '看人物頁 ›';
  const footer = document.createElement('div');
  footer.className = 'map-public-comments__footer';
  footer.append(meta, open);

  const content = document.createElement('div');
  content.className = 'map-public-comments__content';
  content.append(board, affiliation, body, footer);
  row.append(personAvatar(person), content);
  return row;
}

async function publicCommentPage() {
  if (import.meta.env.PROD) {
    const { comments } = await commentSnapshot();
    return { comments, next: null };
  }
  const query = nextPublicCursor ? `?before=${encodeURIComponent(nextPublicCursor)}` : '';
  const response = await fetch(`/api/people/public-comments${query}`, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error('Public comments unavailable');
  return response.json();
}

async function loadPublicComments() {
  if (loadingPublicComments) return;
  loadingPublicComments = true;
  publicMore.disabled = true;
  publicStatus.className = '';
  publicStatus.textContent = '正在載入留言…';
  try {
    const [{ comments, next }, boards] = await Promise.all([
      publicCommentPage(),
      boardPeople(),
    ]);
    const rows = document.createDocumentFragment();
    for (const comment of comments) {
      const person = boards.get(comment.person);
      if (!person) continue;
      rows.append(publicCommentRow(comment, person));
    }
    publicList.append(rows);
    nextPublicCursor = next;
    const empty = !publicList.childElementCount;
    publicStatus.className = empty ? 'ui-notice' : '';
    publicStatus.textContent = empty ? '目前沒有公開留言。' : '';
    $('public-comments-intro').hidden = empty;
    $('public-comments-browse').hidden = !empty;
    publicMore.textContent = '載入更多留言';
    publicMore.hidden = !next;
  } catch {
    publicStatus.className = 'ui-notice ui-notice--error';
    publicStatus.textContent = '暫時無法載入留言。名單和地圖仍可使用。';
    publicMore.textContent = '重新載入';
    publicMore.hidden = false;
  } finally {
    loadingPublicComments = false;
    publicMore.disabled = false;
  }
}

const SESSION_KEY = 'puma-atlas-view-v2';
const KEPT_VIEWS = 12;

function personRef(person) {
  return person && { section: person.section, raw: person.raw };
}

function panelSnapshot(options) {
  const { selection, focusedUnit, ...camera } = atlas.snapshot();
  return {
    camera,
    selection: selection && { point: pointKey(selection.point), person: personRef(selection.person) },
    focusedUnit: focusedUnit && pointKey(focusedUnit),
    panel: {
      view: panelView,
      detail: panelView === 'detail' ? { ...panelDetail, list: panelDetail?.type === 'campus' ? campusList?.state() : undefined } : undefined,
      open: !panel.hidden,
      tall: mapApp.classList.contains('is-sheet-tall'),
      scrollTop: panel.hidden ? collapsedScrollTop : panelContent.scrollTop,
    },
    directory: directory.snapshot(options),
  };
}

function updatePanelBack() {
  const previous = panelAncestors.at(-1);
  panelBack.hidden = !previous;
  updatePanelBar();
  $('panel-back-title').textContent = previous?.title ?? '';
  panelBack.setAttribute('aria-label', previous ? `上一層：${previous.title}` : '上一層');
}

function homeSnapshot() {
  const { lat, lng, zoom } = atlas.snapshot();
  return {
    camera: { lat, lng, zoom },
    directory: homeDirectory,
    panel: { view: 'home', open: true, scrollTop: 0 },
    title: '地圖首頁',
  };
}

function clearAncestors() {
  panelAncestors = [];
  updatePanelBack();
}

// 每次換頁都留一筆瀏覽器紀錄，讓手機和瀏覽器的上一頁回到前一個畫面。
function recordView(ancestors = panelAncestors) {
  views.set(viewIndex, { ...panelSnapshot({ committedQuery: true }), ancestors });
  viewIndex += 1;
  for (const index of views.keys()) if (index >= viewIndex || index < viewIndex - KEPT_VIEWS) views.delete(index);
  // 人物代碼不留在瀏覽紀錄的網址裡，避免統計工具得知訪客看了誰。要分享時按「複製連結」。
  linkedPerson = null;
  const url = new URL(location.href);
  url.searchParams.delete('person');
  url.hash = '';
  history.replaceState(history.state, '', url);
  history.pushState({ view: viewIndex }, '', url);
}

function rememberParent({ fromRoot = false, record = true } = {}) {
  const previous = panelAncestors;
  if (fromRoot || panelView === 'home') {
    panelAncestors = [{ ...homeSnapshot(), index: panelView === 'home' && record ? viewIndex : undefined }];
  } else {
    const title = panelHeading()?.textContent;
    panelAncestors = [...panelAncestors, { ...panelSnapshot(), title: title || '署名者名錄', index: viewIndex }];
  }
  if (record) recordView(previous);
  updatePanelBack();
}

function showHomePanel({ focus = true, open = true, resetMap = false } = {}) {
  if (panelView !== 'home') recordView();
  clearAncestors();
  pendingReveal = undefined;
  $('home-notice').hidden = true;
  directory.restore(homeDirectory);
  atlas.select();
  collapsedScrollTop = 0;
  setSheetTall(false);
  showPanel('home', { focus, open });
  panelContent.scrollTop = 0;
  if (resetMap) {
    atlas.resize({ pan: false });
    atlas.reset();
  }
}

$('atlas-home').addEventListener('click', () => showHomePanel({ resetMap: true }));

function saveView() {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({
      ...panelSnapshot(), ancestors: panelAncestors, linkedPerson, viewIndex, views: [...views],
    }));
  } catch {
    // The atlas still works when browser storage is unavailable.
  }
}

function restoreDetail(saved) {
  const point = atlas.resolvePoint(saved?.point);
  if (!saved) return false;
  if (saved.type === 'campus') {
    if (!point) return false;
    const campus = atlas.resolveCampus(point, saved.campusOnly);
    if (!campus) return false;
    showCampus(campus, { restoring: true, list: saved.list });
    return true;
  }
  if (saved.type !== 'person' || !saved.person) return false;
  const person = findPerson(saved.person);
  if (!person) return false;
  showPerson(person, point, { restoring: true });
  return true;
}

function restorePanel(state, { back = false } = {}) {
  if (!state?.camera || !state.panel) return;
  pendingReveal = undefined;
  directory.restore(state.directory);
  mapApp.style.setProperty('--panel-duration', '0ms');
  const { view, detail, open, tall, scrollTop } = state.panel;
  const expanded = back || open === true;
  if (view !== 'detail' || !restoreDetail(detail)) {
    showPanel(['home', 'comments'].includes(view) ? view : 'directory', { focus: false, open: expanded });
  }
  setPanelExpanded(expanded);
  setSheetTall(Boolean(tall) && expanded);
  mapApp.style.setProperty('--sheet-toolbar-height', `${toolbar.offsetHeight}px`);
  collapsedScrollTop = Number.isFinite(scrollTop) ? scrollTop : 0;
  if (expanded) panelContent.scrollTop = collapsedScrollTop;
  atlas.resize({ pan: false });
  const selectedPoint = atlas.resolvePoint(state.selection?.point);
  atlas.select(selectedPoint, state.selection?.person && findPerson(state.selection.person));
  atlas.restoreView(state.camera, atlas.resolvePoint(state.focusedUnit));
  mapApp.style.removeProperty('--panel-duration');
  if (back) {
    panelHeading()?.focus({ preventScroll: true });
  }
}

panelBack.addEventListener('click', () => {
  const previous = panelAncestors.at(-1);
  if (!previous) return;
  if (previous.index !== undefined && previous.index === viewIndex - 1 && views.has(previous.index)) {
    history.back();
    return;
  }
  recordView();
  panelAncestors = panelAncestors.slice(0, -1);
  updatePanelBack();
  restorePanel(previous, { back: true });
});

window.addEventListener('popstate', (event) => {
  const next = event.state?.view ?? 0;
  if (next === viewIndex) return;
  document.querySelector('dialog[open]')?.close();
  views.set(viewIndex, { ...panelSnapshot(), ancestors: panelAncestors });
  viewIndex = next;
  linkedPerson = new URLSearchParams(location.search).get('person');
  const saved = views.get(next);
  if (!saved) {
    clearAncestors();
    restorePanel(homeSnapshot(), { back: true });
    return;
  }
  panelAncestors = saved.ancestors;
  updatePanelBack();
  restorePanel(saved, { back: saved.panel.open });
});

function restoreView(expectedLinkedPerson) {
  let state;
  try {
    state = JSON.parse(sessionStorage.getItem(SESSION_KEY));
  } catch {
    return false;
  }
  if (!state?.camera || !state.panel || (expectedLinkedPerson && state.linkedPerson !== expectedLinkedPerson)) return false;
  if (history.state?.view === state.viewIndex && Array.isArray(state.views)) {
    viewIndex = state.viewIndex;
    views = new Map(state.views);
  }
  panelAncestors = Array.isArray(state.ancestors) ? state.ancestors.slice(-20) : [];
  if (state.panel.view === 'home') panelAncestors = [];
  else if (!panelAncestors.length) panelAncestors = [{ ...homeSnapshot(), camera: state.camera }];
  updatePanelBack();
  restorePanel(state);
  return true;
}

function startHome() {
  if (restoreView()) return;
  mapApp.style.setProperty('--panel-duration', '0ms');
  showHomePanel({ focus: false, resetMap: true });
  mapApp.style.removeProperty('--panel-duration');
}

async function openLinkedPerson(id) {
  const person = (await boardPeople()).get(id);
  if (id !== linkedPerson) return;
  if (!person) {
    showMissingPerson();
    return;
  }
  if (location.hash === '#profile') showPerson(person, undefined, { record: false });
  else openPersonBoard(person, { record: false });
}

function showMissingPerson() {
  linkedPerson = null;
  const url = new URL(location.href);
  url.search = url.hash = '';
  history.replaceState(history.state, '', url);
  showHomePanel({ focus: false, resetMap: true });
  const message = document.createElement('p');
  message.textContent = '找不到這個連結對應的署名者。名單更新後連結可能會改變，請改用姓名搜尋。';
  const search = document.createElement('button');
  search.type = 'button';
  search.className = 'ui-button';
  search.textContent = '搜尋姓名';
  search.addEventListener('click', () => directory.searchInput.focus());
  $('home-notice').replaceChildren(message, search);
  $('home-notice').hidden = false;
}

function openPersonBoard(person, { fromParent = false, record = true } = {}) {
  showPerson(person, undefined, { tall: narrowLayout.matches, fromParent, record }).focusBoard();
}

let linkedPerson = new URLSearchParams(location.search).get('person');
if (linkedPerson !== null) {
  const reloading = performance.getEntriesByType('navigation')[0]?.type === 'reload';
  if (!reloading || !restoreView(linkedPerson)) openLinkedPerson(linkedPerson).catch(startHome);
} else startHome();
if (!history.state) history.replaceState({ view: viewIndex }, '');
window.addEventListener('pagehide', saveView);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveView();
});
