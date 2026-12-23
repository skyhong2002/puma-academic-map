import { emblemFor, emblemImage } from './emblems.js';

export function personAvatar(person) {
  const avatar = document.createElement('span');
  avatar.className = 'map-person-avatar';
  avatar.setAttribute('aria-hidden', 'true');
  const emblem = !person.portrait && person.locations.map(({ institution }) => emblemFor(institution)).find(Boolean);
  if (person.portrait) {
    const image = document.createElement('img');
    image.className = 'map-person-avatar__portrait';
    image.src = person.portrait.image;
    image.alt = '';
    image.loading = 'lazy';
    avatar.append(image);
  } else if (emblem) {
    avatar.append(emblemImage(emblem));
  } else {
    avatar.textContent = [...person.name].at(0);
  }
  return avatar;
}
