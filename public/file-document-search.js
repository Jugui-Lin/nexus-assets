export function initFileDocumentSearch({trigger,dialog,getDirectory,search,locate,notify}) {
  const form = dialog.querySelector('[data-document-search-form]');
  const scope = form.querySelector('[data-document-search-scope]');
  const query = form.elements.namedItem('query');
  const field = form.elements.namedItem('field');
  const recursive = form.elements.namedItem('recursive');
  const submit = form.querySelector('button[type="submit"]');
  const status = dialog.querySelector('[role="status"]');
  const results = dialog.querySelector('.file-document-search-results');
  const owner = dialog.ownerDocument;
  const create = tag => owner.createElement(tag);
  const resultButtons = new WeakMap();
  let directory;
  let version = 0;

  function setBusy(busy) {
    if (submit.disabled !== busy) submit.disabled = busy;
    const value = String(busy);
    if (results.getAttribute('aria-busy') !== value) results.setAttribute('aria-busy',value);
  }

  function clearResults(message) {
    version++;
    setBusy(false);
    if (results.firstChild) results.replaceChildren();
    if (!results.hidden) results.hidden = true;
    if (status.textContent !== message) status.textContent = message;
  }

  function update() {
    const current = getDirectory();
    const disabled = !current;
    if (trigger.disabled !== disabled) trigger.disabled = disabled;
    if (dialog.open && directory !== current) dialog.close();
  }

  trigger.hidden = false;
  update();
  trigger.addEventListener('click',() => {
    const current = getDirectory();
    if (!current || dialog.open) return;
    directory = current;
    scope.textContent = current;
    clearResults('搜索已被 Windows 索引的 Word 和 PDF 文档。');
    dialog.showModal();
    query.select();
  });

  dialog.addEventListener('keydown',event => {
    if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
    event.preventDefault();
    dialog.close();
  });

  results.addEventListener('click',async event => {
    const match = resultButtons.get(event.target.closest?.('button'));
    if (!match || !dialog.open || match.version !== version || directory !== getDirectory()) return;
    dialog.close();
    try {
      if (!await locate(match.path)) notify('索引中的原文件已移动或无法访问。',true);
    } catch (failure) {
      notify(String(failure?.message || failure),true);
    }
  });

  form.addEventListener('input',() => clearResults(''));
  form.addEventListener('submit',async event => {
    event.preventDefault();
    const terms = query.value.trim();
    if (!terms || submit.disabled || directory !== getDirectory()) return;
    clearResults('正在搜索 Windows 索引…');
    const request = version;
    setBusy(true);
    const isCurrent = () => dialog.open && version === request && directory === getDirectory();
    try {
      const {matches,indexed,truncated} = await search({directory,query:terms,field:field.value,recursive:recursive.checked});
      if (!isCurrent()) return;
      const content = owner.createDocumentFragment();
      for (const match of matches) {
        const row = create('li');
        const button = create('button');
        button.type = 'button';
        button.className = 'button subtle';
        const name = create('strong');
        name.textContent = match.title || match.path.split(/[\\/]/).at(-1);
        const path = create('small');
        path.className = 'muted';
        path.dir = 'ltr';
        path.textContent = match.path;
        button.title = match.path;
        button.append(name,path);
        row.append(button);
        content.append(row);
        resultButtons.set(button,{path:match.path,version:request});
      }
      results.append(content);
      results.hidden = matches.length === 0;
      status.textContent = matches.length
        ? truncated ? '已显示前 ' + matches.length + ' 项。可以缩小搜索范围。' : matches.length + ' 项匹配'
        : indexed === false ? '当前范围未加入 Windows 搜索索引。可在 Windows 的索引选项中查看范围。'
        : '未找到匹配的已索引文档。请检查关键词及 Windows 的文档内容索引设置。';
    } catch (failure) {
      if (isCurrent()) status.textContent = String(failure?.message || failure || '文档搜索失败。');
    } finally {
      if (isCurrent()) setBusy(false);
    }
  });
  return {update};
}
