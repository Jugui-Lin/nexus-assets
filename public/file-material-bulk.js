function batchMessage(action, result) {
  const [firstFailure] = result.failures;
  const skipped = firstFailure ? `，${result.failures.length} 个未处理 · ${firstFailure}` : '';
  return `${action} ${result.count} 个文件${skipped}`;
}

export function initFileMaterialBulk({bar, tagDialog, getEntries, getTab, clearSelection, addTags, addToCollection, addFavorites, notify, focusFallback}) {
  const owner = bar.ownerDocument;
  const count = bar.querySelector('[data-material-bulk-count]');
  const tagButton = bar.querySelector('[data-material-bulk-tag]');
  const collectionButton = bar.querySelector('[data-material-bulk-collection]');
  const favoriteButton = bar.querySelector('[data-material-bulk-favorite]');
  const form = tagDialog.querySelector('form');
  const tag = form.elements.tag;
  const summary = form.querySelector('[data-material-bulk-tag-summary]');
  const status = form.querySelector('[data-material-bulk-tag-status]');
  let busy = false;
  let tagSelection;

  const selected = () => ({entries:getEntries(),tab:getTab()});
  function finish({entries,tab}) {
    const current = getEntries();
    if (tab === getTab() && current.length === entries.length &&
        current.every((entry,index) => entry.path === entries[index].path)) clearSelection();
  }

  function refresh() {
    const size = getEntries().length;
    if (size < 2 && bar.contains(owner.activeElement)) focusFallback();
    bar.hidden = size < 2;
    const label = `已选 ${size} 个文件`;
    if (count.textContent !== label) count.textContent = label;
  }

  async function run(operation) {
    if (busy) return;
    busy = true;
    bar.setAttribute('aria-busy','true');
    const controls = tagDialog.open
      ? [tagButton,collectionButton,favoriteButton, ...form.querySelectorAll('input,button')]
      : [tagButton,collectionButton,favoriteButton];
    controls.forEach(control => { control.disabled = true; });
    try {
      await operation();
    } finally {
      busy = false;
      bar.removeAttribute('aria-busy');
      controls.forEach(control => { control.disabled = false; });
      refresh();
    }
  }

  tagButton.addEventListener('click',() => {
    if (busy || tagDialog.open) return;
    const selection = selected();
    if (selection.entries.length < 2) return;
    tagSelection = selection;
    tag.value = '';
    summary.textContent = `为所选 ${selection.entries.length} 个文件添加同一个标签。`;
    status.textContent = '';
    tagDialog.showModal();
  });
  tagDialog.addEventListener('cancel',event => { if (busy) event.preventDefault(); });
  tagDialog.addEventListener('close',() => { tagSelection = undefined; });
  form.addEventListener('submit',event => {
    event.preventDefault();
    const selection = tagSelection;
    const name = tag.value.trim();
    if (!selection) return;
    if (!name) {
      status.textContent = '请输入标签名称。';
      return;
    }
    void run(async () => {
      status.textContent = '正在添加标签…';
      try {
        const result = await addTags(selection.entries,name);
        const message = batchMessage('已添加标签',result);
        if (result.failures.length) status.textContent = message;
        else {
          tagDialog.close();
          finish(selection);
          notify(message);
        }
      } catch (failure) {
        status.textContent = String(failure?.message || failure);
      }
    });
  });
  collectionButton.addEventListener('click',() => {
    const selection = selected();
    if (selection.entries.length >= 2)
      void run(() => addToCollection(selection.entries,() => finish(selection))).catch(notifyFailure);
  });
  favoriteButton.addEventListener('click',() => {
    const selection = selected();
    if (selection.entries.length < 2) return;
    void run(async () => {
      const result = await addFavorites(selection.entries);
      if (!result.failures.length) finish(selection);
      notify(batchMessage('已收藏',result),Boolean(result.failures.length));
    }).catch(notifyFailure);
  });
  function notifyFailure(failure) {
    notify(String(failure?.message || failure),true);
  }
  return {refresh};
}
