let snapshot;

export function commentSnapshot() {
  if (!snapshot) {
    const path = `${import.meta.env.BASE_URL}comments-snapshot.json`;
    snapshot = fetch(path, { signal: AbortSignal.timeout(5000) })
      .then((response) => {
        if (!response.ok) throw new Error('Comment snapshot unavailable');
        return response.json();
      })
      .then((data) => {
        if (!Array.isArray(data?.comments)) throw new Error('Invalid comment snapshot');
        return data;
      })
      .catch((error) => {
        snapshot = undefined;
        console.warn(`無法載入留言快照，請確認 ${path} 存在且格式正確。`);
        throw error;
      });
  }
  return snapshot;
}
