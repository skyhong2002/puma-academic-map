import { parseUrl } from './parse-url.js';
import { commentVerification } from './comment-verification.js';
import { openCommentShareCard } from './comment-share-card.js';
import { commentBoardId } from './comment-board-id.js';
import { commentSnapshot } from './comment-snapshot.js';
import './person-comments.css';

const dateFormat = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short' });
const memoryTokens = new Map();
const drafts = new Map();
let fieldId = 0;

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, onClick, variant) {
  const node = element('button', text);
  node.className = variant ? `ui-button ui-button--${variant}` : 'ui-button';
  node.type = onClick ? 'button' : 'submit';
  if (onClick) node.addEventListener('click', onClick);
  return node;
}

function tokenFor(id) {
  try {
    return memoryTokens.get(id) ?? localStorage.getItem(`puma-comment:${id}`);
  } catch {
    return memoryTokens.get(id);
  }
}

function saveToken(id, token) {
  memoryTokens.set(id, token);
  try {
    localStorage.setItem(`puma-comment:${id}`, token);
  } catch {
    // Editing remains available in the current tab when storage is unavailable.
  }
}

function removeToken(id) {
  memoryTokens.delete(id);
  try {
    localStorage.removeItem(`puma-comment:${id}`);
  } catch {
    // Storage may be unavailable in this browser.
  }
}

function newToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function request(url, { method = 'GET', data, token, signal } = {}) {
  const headers = {};
  if (data) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const timeout = AbortSignal.timeout(10_000);
  const response = await fetch(url, {
    method, headers, body: data ? JSON.stringify(data) : undefined,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status });
  return result;
}

function statusLine() {
  const status = element('p');
  status.setAttribute('role', 'status');
  return status;
}

function field(label, input, hint) {
  const group = element('div');
  const title = element('label', label);
  input.id = `comment-field-${++fieldId}`;
  title.htmlFor = input.id;
  const error = element('p');
  error.id = `${input.id}-error`;
  error.className = 'person-comments__error';
  error.setAttribute('aria-live', 'polite');
  group.append(title, input);
  if (hint) {
    hint.id = `${input.id}-hint`;
    group.append(hint);
  }
  group.append(error);
  input.setAttribute('aria-describedby', hint ? `${hint.id} ${error.id}` : error.id);
  function setError(message) {
    error.textContent = message;
    if (message) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }
  input.addEventListener('input', () => setError(''));
  return { group, input, setError };
}

function websiteError(value) {
  if (!value) return '';
  const url = parseUrl(value);
  if (!/^https?:\/\//i.test(value) || !url) return '請輸入完整網址，例如 https://example.org。';
  if (url.username || url.password) return '網址中不能包含帳號或密碼。';
  if (url.href.length > 300) return '網址太長，請改用較短的網址。';
  return '';
}

function commentForm(key, label, initial = {}) {
  const form = element('form');
  form.noValidate = true;
  let draft = drafts.get(key);
  const values = draft ?? initial;
  const input = element('textarea');
  input.required = true;
  input.maxLength = 500;
  input.rows = 3;
  input.value = values.body ?? '';
  const count = element('p');
  count.className = 'person-comments__count';
  function updateCount() {
    const left = input.maxLength - input.value.length;
    count.setAttribute('aria-live', left <= 50 ? 'polite' : 'off');
    count.textContent = `還可輸入 ${left} 字`;
  }
  updateCount();
  input.addEventListener('input', updateCount);
  const body = field(label, input, count);
  const authors = element('details');
  authors.className = 'person-comments__authors';
  const name = element('input');
  name.type = 'text';
  name.maxLength = 50;
  name.value = values.authorName ?? '';
  const author = field('名字或暱稱', name);
  const website = element('input');
  website.type = 'url';
  website.maxLength = 300;
  website.value = values.authorWebsite ?? '';
  const site = field('個人網站', website, element('p', '請加上 https:// 或 http://，例如 https://example.org。'));
  authors.open = Boolean(name.value || website.value);
  authors.append(element('summary', '加上名字或網站（選填）'), author.group, site.group);
  form.append(body.group, authors);

  function fields() {
    return { body: input.value, authorName: name.value, authorWebsite: website.value };
  }
  function remember() {
    draft = { ...fields(), token: draft?.token };
    drafts.set(key, draft);
  }
  input.addEventListener('input', remember);
  authors.addEventListener('input', () => {
    authors.open = true;
    remember();
  });

  function clear() {
    if (drafts.get(key) === draft) drafts.delete(key);
    draft = undefined;
    form.reset();
    authors.open = false;
    updateCount();
  }
  function validate() {
    const message = input.value.trim() ? '' : '請輸入留言內容。';
    const nameError = /[\p{Cc}\p{Bidi_Control}]/u.test(name.value) ? '請移除名字中的控制字元。' : '';
    const urlError = websiteError(website.value);
    body.setError(message);
    author.setError(nameError);
    site.setError(urlError);
    if (nameError || urlError) authors.open = true;
    const invalid = message ? input : nameError ? name : urlError ? website : null;
    invalid?.focus();
    return !invalid;
  }
  function showError(error) {
    if (![400, 409, 413].includes(error.status)) return false;
    const target = error.message.includes('個人網站') ? site : error.message.includes('名字') ? author : body;
    if (target !== body) authors.open = true;
    target.setError(error.message);
    if (form.contains(document.activeElement) || document.activeElement === document.body) target.input.focus();
    return true;
  }
  function setBusy(busy) {
    input.readOnly = name.readOnly = website.readOnly = busy;
    form.setAttribute('aria-busy', String(busy));
  }
  function postingToken() {
    remember();
    draft.token ??= newToken();
    return draft.token;
  }
  return { form, input, fields, validate, showError, setBusy, clear, postingToken };
}

const errorText = (error) => error.status && error.message
  ? error.message : '暫時無法連線到留言服務，請稍後再試。';

function commentMeta(comment, own) {
  const meta = element('div');
  meta.className = 'person-comments__meta';
  const website = comment.authorWebsite && parseUrl(comment.authorWebsite);
  const hasSite = website && ['http:', 'https:'].includes(website.protocol) && !website.username && !website.password;
  if (!hasSite || !comment.authorName) meta.append(element('strong', comment.authorName || '匿名'));
  if (hasSite) {
    const link = element('a', comment.authorName || '個人網站');
    link.href = website.href;
    link.target = '_blank';
    link.rel = 'ugc nofollow noopener noreferrer';
    meta.append(link);
  }
  if (own) {
    const badge = element('span', '你的留言');
    badge.className = 'person-comments__badge';
    meta.append(badge);
  }
  const time = element('time', dateFormat.format(comment.createdAt));
  time.dateTime = new Date(comment.createdAt).toISOString();
  meta.append(time);
  if (comment.updatedAt != null) meta.append(element('span', '已編輯'));
  return meta;
}

function commentItem(comment, own) {
  const item = element('li');
  const body = element('p', comment.body);
  body.className = 'person-comments__body';
  item.append(commentMeta(comment, own), body);
  return item;
}

export function personComments(person, point, { avatarFor, showProfile, onCount }) {
  const section = element('section');
  section.className = 'person-comments';
  section.setAttribute('aria-label', `${person.name}的留言板`);
  const heading = element('h3', '留言板');
  heading.tabIndex = -1;
  const boardId = commentBoardId(person);
  // 從分享連結直接進到留言板時，先看得出是在留言給誰。
  const recipient = element('header');
  recipient.className = 'person-comments__recipient';
  const who = element('p', [person.name, person.affiliation_text].filter(Boolean).join('・'));
  const title = element('div');
  title.append(heading, who);
  recipient.append(avatarFor(person), title, button('看人物資料', showProfile, 'quiet'));
  const list = element('ol');
  list.setAttribute('aria-label', '公開留言');
  list.setAttribute('role', 'list');

  if (import.meta.env.PROD) {
    const status = statusLine();
    const retry = button('重新載入留言', loadSnapshot);
    section.append(recipient, element('p', '留言已關閉。'), status, retry, list);
    async function loadSnapshot() {
      retry.hidden = true;
      status.textContent = '正在載入留言…';
      try {
        const [id, { comments }] = await Promise.all([boardId, commentSnapshot()]);
        const entries = comments.filter((comment) => comment.person === id);
        list.replaceChildren(...entries.map((comment) => commentItem(comment)));
        status.textContent = entries.length ? '' : '目前沒有留言。';
        if (entries.length) {
          const count = `${entries.length} 則`;
          heading.textContent = `留言板・${count}`;
          onCount?.(count);
        }
      } catch {
        status.textContent = '暫時無法載入留言。';
        retry.hidden = false;
      }
    }
    loadSnapshot();
    return { element: section };
  }

  const endpoint = boardId.then((id) => `/api/people/${id}/comments`);
  const draftKey = (id) => JSON.stringify([person.section, person.raw, id]);
  const composer = commentForm(draftKey(), `我想對${person.name}說`);
  const { form, input } = composer;
  form.className = 'person-comments__composer';
  // 先看得到留言；要寫的人點一下才展開表單，有草稿時直接展開。
  const composerArea = element('div');
  const opener = button(`寫留言給${person.name}…`, openComposer);
  opener.className = 'person-comments__opener';
  opener.hidden = Boolean(input.value);
  form.hidden = !input.value;
  composerArea.append(opener, form);
  function openComposer() {
    if (composerArea.hidden) {
      list.querySelector('textarea')?.focus();
      return;
    }
    opener.hidden = true;
    form.hidden = false;
    input.focus();
  }
  const trap = element('label', '網站（請留空）');
  trap.className = 'ui-sr';
  trap.setAttribute('aria-hidden', 'true');
  const website = element('input');
  website.name = 'website';
  website.tabIndex = -1;
  website.autocomplete = 'off';
  trap.append(website);
  const verification = commentVerification(async (signal) => request(`${await endpoint}/challenge`, { signal }));
  const rule = element('p', '送出後會公開顯示。用同一個瀏覽器可以編輯或刪除，清除瀏覽資料後就不行。');
  const submit = button('送出留言', null, 'primary');
  const status = statusLine();
  verification.checkbox.addEventListener('change', () => { status.textContent = ''; });
  form.append(trap, verification.row, rule, submit, status);
  const notice = element('div');
  const listStatus = statusLine();
  const retry = button('重新載入留言', load);
  retry.hidden = true;
  notice.append(listStatus, retry);
  const more = button('載入較早的留言', load, 'block');
  more.hidden = true;
  const deleted = statusLine();
  deleted.className = 'person-comments__deleted';
  deleted.tabIndex = -1;
  section.append(recipient, notice, composerArea, deleted, list, more);

  let next = null;
  let loading = false;
  const shown = new Map();

  // 公開留言彙整頁要跟著更新。
  const announceChange = () => section.dispatchEvent(new Event('commentschange', { bubbles: true }));

  function updateEmptyState() {
    const count = shown.size ? `${shown.size}${next ? '+' : ''} 則` : '';
    heading.textContent = count ? `留言板・${count}` : '留言板';
    onCount?.(count);
    notice.hidden = Boolean(shown.size || next);
    listStatus.textContent = notice.hidden ? '' : '還沒有留言，歡迎寫下第一則留言。';
  }

  function setEditing(editing) {
    composerArea.hidden = editing;
    for (const edit of list.querySelectorAll('.person-comments__edit')) edit.disabled = editing;
  }

  function renderComment(comment) {
    const token = tokenFor(comment.id);
    const item = commentItem(comment, token);
    if (!token) return item;

    const key = draftKey(comment.id);
    const actions = element('div');
    actions.className = 'person-comments__actions';
    const feedback = statusLine();
    const change = button('編輯', () => startEdit(true), 'quiet');
    change.classList.add('person-comments__edit');
    change.disabled = composerArea.hidden;
    const remove = button('刪除', confirmRemoval, 'quiet');
    remove.classList.add('person-comments__remove');
    const share = button('分享字卡', () => openCommentShareCard(section, person, point, comment, boardId, share));
    actions.append(change, remove, share);
    item.append(actions, feedback);
    if (drafts.has(key) && !composerArea.hidden && !form.contains(document.activeElement)) startEdit(false);

    function confirmRemoval() {
      const prompt = element('div');
      prompt.className = 'ui-notice ui-notice--error person-comments__confirm';
      const question = element('p', '確定刪除這則留言？刪除後無法復原。');
      question.id = `comment-delete-${comment.id}`;
      const confirm = button('刪除留言', deleteComment, 'primary');
      const cancel = button('取消', () => {
        prompt.remove();
        feedback.textContent = '';
        actions.hidden = false;
        remove.focus();
      });
      cancel.setAttribute('aria-describedby', question.id);
      confirm.setAttribute('aria-describedby', question.id);
      const controls = element('div');
      controls.className = 'person-comments__actions';
      controls.append(confirm, cancel);
      prompt.append(question, controls);
      actions.hidden = true;
      deleted.textContent = feedback.textContent = '';
      item.insertBefore(prompt, feedback);
      cancel.focus();

      async function deleteComment() {
        if (confirm.hasAttribute('aria-disabled')) return;
        confirm.setAttribute('aria-disabled', 'true');
        cancel.disabled = true;
        feedback.textContent = '刪除中…';
        try {
          await request(`${await endpoint}/${comment.id}`, { method: 'DELETE', token });
          removeToken(comment.id);
          drafts.delete(key);
          shown.delete(comment.id);
          const returnFocus = prompt.contains(document.activeElement) || document.activeElement === document.body;
          item.remove();
          if (retry.hidden && !loading) updateEmptyState();
          deleted.textContent = '留言已刪除。';
          announceChange();
          if (returnFocus) deleted.focus();
        } catch (error) {
          feedback.textContent = `刪除失敗。${errorText(error)}`;
          confirm.removeAttribute('aria-disabled');
          cancel.disabled = false;
        }
      }
    }

    function startEdit(focus) {
      deleted.textContent = '';
      setEditing(true);
      const editor = commentForm(key, '編輯你的留言', comment);
      const save = button('儲存', null, 'primary');
      const cancel = button('取消', () => {
        editor.clear();
        editor.form.remove();
        feedback.textContent = '';
        body.hidden = actions.hidden = false;
        setEditing(false);
        change.focus();
      });
      const controls = element('div');
      controls.className = 'person-comments__actions';
      controls.append(save, cancel);
      editor.form.append(controls);
      actions.hidden = body.hidden = true;
      feedback.textContent = '';
      item.insertBefore(editor.form, feedback);
      if (focus) {
        editor.input.focus();
        save.scrollIntoView({ block: 'nearest' });
      }
      editor.form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (save.hasAttribute('aria-disabled') || !editor.validate()) return;
        cancel.disabled = true;
        save.setAttribute('aria-disabled', 'true');
        editor.setBusy(true);
        feedback.textContent = '儲存中…';
        try {
          const updated = await request(`${await endpoint}/${comment.id}`, {
            method: 'PATCH', token, data: editor.fields(),
          });
          editor.clear();
          setEditing(false);
          const replacement = renderComment(updated);
          shown.set(updated.id, replacement);
          announceChange();
          const returnFocus = editor.form.contains(document.activeElement) || document.activeElement === document.body;
          item.replaceWith(replacement);
          if (returnFocus) replacement.querySelector('button').focus();
          replacement.querySelector('[role="status"]').textContent = '留言已更新。';
        } catch (error) {
          feedback.textContent = editor.showError(error) ? '' : errorText(error);
        } finally {
          save.removeAttribute('aria-disabled');
          cancel.disabled = false;
          editor.setBusy(false);
        }
      });
    }
    return item;
  }

  async function load() {
    if (loading) return;
    loading = true;
    const trigger = more.hidden ? retry : more;
    trigger.setAttribute('aria-disabled', 'true');
    if (trigger === more) more.textContent = '正在載入較早的留言…';
    notice.className = 'ui-notice';
    listStatus.textContent = '正在載入留言…';
    try {
      const url = await endpoint;
      const result = await request(next ? `${url}?before=${encodeURIComponent(next)}` : url);
      const hadFocus = document.activeElement === trigger;
      let firstAdded;
      for (const comment of result.comments) {
        if (shown.has(comment.id)) continue;
        const item = renderComment(comment);
        shown.set(comment.id, item);
        list.append(item);
        firstAdded ??= item;
      }
      next = result.next;
      more.hidden = !next;
      retry.hidden = true;
      updateEmptyState();
      if (hadFocus) {
        const target = firstAdded ?? heading;
        target.tabIndex = -1;
        target.focus();
      }
    } catch {
      const hadFocus = document.activeElement === trigger;
      notice.hidden = false;
      notice.className = 'ui-notice ui-notice--error';
      listStatus.textContent = '暫時無法載入留言，現在送出也可能失敗。';
      retry.hidden = false;
      more.hidden = true;
      if (hadFocus) retry.focus();
    } finally {
      loading = false;
      more.textContent = '載入較早的留言';
      trigger.removeAttribute('aria-disabled');
    }
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.hasAttribute('aria-disabled')) return;
    deleted.textContent = '';
    status.textContent = '';
    if (!composer.validate()) return;
    const proof = verification.getProof();
    if (!proof) return;
    submit.setAttribute('aria-disabled', 'true');
    verification.checkbox.disabled = true;
    composer.setBusy(true);
    status.textContent = '送出中…';
    try {
      const token = composer.postingToken();
      const comment = await request(await endpoint, {
        method: 'POST', data: { ...composer.fields(), website: website.value, token, ...proof },
      });
      saveToken(comment.id, token);
      composer.clear();
      verification.reset();
      form.hidden = true;
      opener.hidden = false;
      const item = renderComment(comment);
      shown.get(comment.id)?.remove();
      shown.set(comment.id, item);
      list.prepend(item);
      announceChange();
      if (retry.hidden && !loading) updateEmptyState();
      const hasFocus = form.contains(document.activeElement) || document.activeElement === document.body;
      if (hasFocus && section.getClientRects().length) {
        status.textContent = '';
        openCommentShareCard(section, person, point, comment, boardId, opener, { justPosted: true });
      } else status.textContent = '留言已公開。';
    } catch (error) {
      status.textContent = '';
      if (error.status === 428) {
        verification.reset('驗證已失效，請重新驗證。');
        verification.checkbox.disabled = false;
        if (form.contains(document.activeElement)) verification.checkbox.focus();
      } else if (!composer.showError(error)) status.textContent = errorText(error);
    } finally {
      submit.removeAttribute('aria-disabled');
      verification.checkbox.disabled = false;
      composer.setBusy(false);
    }
  });
  load();
  return { element: section, openComposer };
}
