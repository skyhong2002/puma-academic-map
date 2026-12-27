export function createPersonTooltip(container, isNarrow) {
  const card = document.createElement('div');
  card.className = 'atlas-person-tooltip';
  card.id = 'atlas-person-tooltip';
  card.setAttribute('role', 'tooltip');
  card.hidden = true;
  const name = document.createElement('strong');
  const affiliation = document.createElement('span');
  const research = document.createElement('span');
  card.append(name, affiliation, research);
  container.append(card);

  let target;
  let closeTimer;

  function close() {
    clearTimeout(closeTimer);
    if (!target) return;
    target.removeAttribute('aria-describedby');
    target = undefined;
    card.hidden = true;
  }

  function place(item) {
    const bounds = container.getBoundingClientRect();
    const anchor = item.getBoundingClientRect();
    const width = card.offsetWidth;
    const height = card.offsetHeight;
    const gutter = 6;
    const idealLeft = anchor.left - bounds.left + (anchor.width - width) / 2;
    const above = anchor.top - bounds.top - height - gutter;
    const below = anchor.bottom - bounds.top + gutter;
    const top = Math.max(gutter, Math.min(above >= gutter ? above : below, bounds.height - height - gutter));
    const left = Math.max(gutter, Math.min(idealLeft, bounds.width - width - gutter));
    card.style.translate = `${left}px ${top}px`;
  }

  function show(item, person) {
    if (isNarrow()) return;
    clearTimeout(closeTimer);
    if (target === item) return;
    close();
    target = item;
    name.textContent = person.name;
    affiliation.textContent = person.affiliation_text;
    affiliation.hidden = !affiliation.textContent;
    research.hidden = true;
    card.hidden = false;
    item.setAttribute('aria-describedby', card.id);
    place(item);

    import('./person-research.js').then(({ researchKeywords }) => {
      if (target !== item || !container.contains(item)) return;
      const keywords = researchKeywords(person).slice(0, 3);
      if (!keywords.length) return;
      research.textContent = `研究：${keywords.join('、')}`;
      research.hidden = false;
      place(item);
    }, () => {});
  }

  function delayClose() {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(close, 180);
  }

  card.addEventListener('pointerenter', () => clearTimeout(closeTimer));
  card.addEventListener('pointerleave', delayClose);
  container.addEventListener('pointerdown', close);
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !target) return;
    event.preventDefault();
    close();
  }, { capture: true });

  return {
    close,
    attach(item, person) {
      item.addEventListener('pointerenter', (event) => {
        if (event.pointerType === 'mouse') show(item, person);
      });
      item.addEventListener('pointerleave', (event) => {
        if (event.pointerType === 'mouse' && target === item) delayClose();
      });
      item.addEventListener('focus', () => {
        if (item.matches(':focus-visible')) show(item, person);
      });
      item.addEventListener('blur', () => {
        if (target === item) close();
      });
    },
  };
}
