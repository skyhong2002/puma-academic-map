export function commentVerification(loadChallenge) {
  const row = document.createElement('div');
  row.className = 'person-comments__verification';
  const label = document.createElement('label');
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  label.append(checkbox, '我不是機器人');
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  status.id = 'comment-verification-status';
  checkbox.setAttribute('aria-describedby', status.id);
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'ui-button';
  retry.textContent = '重新驗證';
  retry.hidden = true;
  retry.addEventListener('click', () => {
    checkbox.focus();
    checkbox.click();
  });
  row.append(label, status, retry);

  let proof;
  let cancelVerification;
  function reset(message = '') {
    cancelVerification?.abort();
    cancelVerification = undefined;
    proof = undefined;
    checkbox.checked = false;
    status.textContent = message;
    retry.hidden = !message;
    row.dataset.state = message ? 'failed' : 'idle';
    if (message) checkbox.setAttribute('aria-invalid', 'true');
    else checkbox.removeAttribute('aria-invalid');
  }

  checkbox.addEventListener('change', async () => {
    if (!checkbox.checked) {
      reset();
      return;
    }
    const controller = new AbortController();
    cancelVerification = controller;
    retry.hidden = true;
    checkbox.removeAttribute('aria-invalid');
    row.dataset.state = 'checking';
    status.textContent = '驗證中，請稍候…';
    try {
      const { challenge } = await loadChallenge(controller.signal);
      controller.signal.throwIfAborted();
      const worker = new Worker(new URL('./comment-proof-worker.js', import.meta.url), { type: 'module' });
      let answer;
      try {
        answer = await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error()), 45_000);
          const finish = (callback, value) => {
            clearTimeout(timeout);
            controller.signal.removeEventListener('abort', abort);
            callback(value);
          };
          const abort = () => finish(reject, controller.signal.reason);
          controller.signal.addEventListener('abort', abort, { once: true });
          worker.onmessage = (event) => finish(resolve, event.data);
          worker.onerror = () => finish(reject, new Error());
          worker.postMessage(challenge);
        });
      } finally {
        worker.terminate();
      }
      if (controller.signal.aborted) return;
      proof = { challenge, answer };
      row.dataset.state = 'done';
      status.textContent = '驗證完成';
    } catch {
      if (!controller.signal.aborted) reset('驗證失敗，請再試一次。');
    }
  });

  function getProof() {
    if (proof) return proof;
    if (checkbox.checked) {
      status.textContent = '正在驗證，完成後請再送出。';
    } else if (retry.hidden) {
      checkbox.setAttribute('aria-invalid', 'true');
      status.textContent = '請先勾選「我不是機器人」。';
    }
    checkbox.focus();
  }

  return { row, checkbox, getProof, reset };
}
