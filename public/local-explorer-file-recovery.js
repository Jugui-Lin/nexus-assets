export function initExplorerFileRecovery({dialog,list,restore,onRestored}) {
  const document = dialog.ownerDocument;
  const rows = dialog.querySelector('[data-recycle-files]');
  const status = dialog.querySelector('[data-recycle-status]');
  const refresh = dialog.querySelector('[data-recycle-refresh]');
  const restoreButtons = new WeakMap();
  let loading = false;
  let restoring = false;
  let generation = 0;

  function setRestoring(value) {
    restoring = value;
    refresh.disabled = restoring || loading;
    for (const button of rows.querySelectorAll('button')) button.disabled = restoring;
  }

  function render(entries) {
    const content = document.createDocumentFragment();
    for (const entry of entries) {
      const row = document.createElement('li');
      const details = document.createElement('div');
      const name = document.createElement('strong');
      const location = document.createElement('span');
      const date = document.createElement('time');
      const restoreButton = document.createElement('button');
      name.textContent = entry.name;
      location.textContent = entry.originalPath;
      location.title = entry.originalPath;
      if (entry.deletedAt != null) {
        const deleted = new Date(entry.deletedAt);
        date.dateTime = deleted.toISOString();
        date.textContent = deleted.toLocaleString();
      }
      restoreButton.type = 'button';
      restoreButton.className = 'button subtle';
      restoreButton.textContent = '还原';
      restoreButton.setAttribute('aria-label','还原 ' + entry.name);
      restoreButton.disabled = restoring;
      restoreButtons.set(restoreButton,entry);
      details.append(name,location);
      row.append(details,date,restoreButton);
      content.append(row);
    }
    rows.replaceChildren(content);
  }

  async function load(message = '') {
    const request = ++generation;
    loading = true;
    refresh.disabled = true;
    rows.replaceChildren();
    status.textContent = '正在读取 Windows 回收站…';
    try {
      const {entries,truncated} = await list();
      if (request !== generation || !dialog.open) return;
      render(entries);
      status.textContent = [message,entries.length ? '' : '回收站为空。',truncated ? '当前仅显示一部分项目。' : '']
        .filter(Boolean).join(' ');
    } catch (failure) {
      if (request === generation) status.textContent = String(failure?.message || failure);
    } finally {
      if (request === generation) {
        loading = false;
        refresh.disabled = restoring;
      }
    }
  }

  async function restoreEntry(entry) {
    if (restoring || loading) return;
    setRestoring(true);
    status.textContent = '正在还原 ' + entry.name + '…';
    try {
      const path = await restore({id:entry.id});
      onRestored(path);
      if (dialog.open) await load('已还原 ' + entry.name + '。');
    } catch (failure) {
      status.textContent = String(failure?.message || failure);
    } finally {
      setRestoring(false);
    }
  }

  rows.addEventListener('click',event => {
    const entry = restoreButtons.get(event.target.closest?.('button'));
    if (entry) void restoreEntry(entry);
  });
  refresh.addEventListener('click',() => void load());
  dialog.addEventListener('close',() => { generation++; loading = false; });
  return () => {
    if (dialog.open) return;
    dialog.showModal();
    void load();
  };
}
