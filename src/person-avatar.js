// 沒有照片時一律用姓名首字。校徽只代表機構，不拿來代表個人。
export function personAvatar(person) {
  const avatar = document.createElement('span');
  avatar.className = 'map-person-avatar';
  avatar.setAttribute('aria-hidden', 'true');
  if (person.portrait) {
    const image = document.createElement('img');
    image.className = 'map-person-avatar__portrait';
    image.src = person.portrait.image;
    image.alt = '';
    image.loading = 'lazy';
    avatar.append(image);
  } else {
    avatar.textContent = [...person.name].at(0);
  }
  return avatar;
}
