const labels = {
  pending:'准备中',running:'传输中',completed:'已完成',partial:'部分完成',failed:'失败',cancelled:'已取消',
};
const operations = {copy:'复制',move:'移动',paste:'粘贴'};
const number = new Intl.NumberFormat('zh-CN');
const retention = 40;
const isActive = task => task.state === 'pending' || task.state === 'running';
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : undefined;
const message = error => String(error?.message || error || '');

export function initExplorerTransfers({button,listenProgress}) {
  const owner = button.ownerDocument;
  const dialog = owner.createElement('dialog');
  dialog.className = 'modal explorer-transfers';
  dialog.id = button.getAttribute('aria-controls');
  dialog.setAttribute('aria-labelledby','explorer-transfer-title');
  dialog.innerHTML = `
    <div class="modal-header">
      <h2 id="explorer-transfer-title">传输任务</h2>
      <button type="button" class="icon-button" aria-label="关闭" data-transfer-close>×</button>
    </div>
    <p class="muted" data-transfer-empty>暂无传输任务。</p>
    <ul class="explorer-transfer-list" data-transfer-list aria-label="任务记录"></ul>
    <div class="modal-footer">
      <button type="button" class="button subtle" data-transfer-clear>清除已结束的记录</button>
    </div>`;
  owner.body.append(dialog);
  const list = dialog.querySelector('[data-transfer-list]');
  const empty = dialog.querySelector('[data-transfer-empty]');
  const clear = dialog.querySelector('[data-transfer-clear]');
  const badge = button.querySelector('[data-transfer-active-count]');
  const tasks = new Map();
  const displayed = new Map();
  let lastActive;

  function appendText(container,tag,content,className) {
    const node = owner.createElement(tag);
    if (className) node.className = className;
    node.textContent = content;
    container.append(node);
    return node;
  }

  function renderJob(task) {
    const row = owner.createElement('li');
    row.className = 'explorer-transfer-job';
    row.dataset.transferState = task.state;
    const heading = owner.createElement('div');
    heading.className = 'explorer-transfer-heading';
    appendText(heading,'strong',operations[task.effect] || operations.paste);
    appendText(heading,'span',labels[task.state]);
    row.append(heading);
    appendText(row,'p',task.directoryPath,'explorer-transfer-path').dir = 'ltr';
    const parts = [];
    if (task.progress && isActive(task)) {
      const {completed,total,estimatedCompleted,estimatedTotal} = task.progress;
      if (total !== undefined && completed !== undefined)
        parts.push(`已处理 ${number.format(completed)} / ${number.format(total)} 项`);
      if (estimatedTotal > 0 && estimatedCompleted < estimatedTotal) {
        const progress = owner.createElement('progress');
        progress.max = estimatedTotal;
        progress.value = estimatedCompleted;
        progress.setAttribute('aria-label','Windows 估算进度');
        row.append(progress);
        parts.push('Windows 估算进度');
      }
    } else if (!isActive(task)) {
      if (task.completed !== undefined) parts.push(`完成 ${number.format(task.completed)} 项`);
      if (task.replaced) parts.push(`替换 ${number.format(task.replaced)} 项`);
      if (task.skipped) parts.push(`跳过 ${number.format(task.skipped)} 项`);
    }
    if (!parts.length && task.total !== undefined) parts.push(`${number.format(task.total)} 项`);
    if (parts.length) appendText(row,'p',parts.join(' · '),'muted');
    if (task.error) appendText(row,'p',task.error,'explorer-transfer-error');
    if (task.failures.length || task.warnings.length) {
      const failures = owner.createElement('ul');
      failures.className = 'explorer-transfer-errors';
      failures.setAttribute('aria-label','处理结果明细');
      for (const {path,error} of task.failures) {
        const item = appendText(failures,'li',error,'explorer-transfer-error');
        if (path) appendText(item,'bdi',path,'explorer-transfer-path').dir = 'ltr';
      }
      for (const warning of task.warnings) appendText(failures,'li',warning);
      row.append(failures);
    }
    return row;
  }

  function renderSummary() {
    const active = [...tasks.values()].filter(isActive).length;
    if (active !== lastActive) {
      lastActive = active;
      badge.hidden = active === 0;
      badge.textContent = active ? number.format(active) : '';
      button.setAttribute('aria-label',active ? `传输任务，${active} 项正在处理` : '传输任务');
    }
    if (!dialog.open) return;
    empty.hidden = tasks.size > 0;
    clear.disabled = tasks.size === active;
  }

  function renderTask(task) {
    if (!dialog.open) return;
    const row = renderJob(task);
    const previous = displayed.get(task.id);
    if (previous) previous.replaceWith(row);
    else list.prepend(row);
    displayed.set(task.id,row);
  }

  function removeTask(id) {
    tasks.delete(id);
    displayed.get(id)?.remove();
    displayed.delete(id);
  }

  function prune() {
    const finished = [...tasks.values()].filter(task => !isActive(task))
      .sort((left,right) => left.finishedAt - right.finishedAt);
    for (const task of finished.slice(0,Math.max(0,finished.length - retention))) removeTask(task.id);
  }

  function begin({effect,directoryPath,paths,total}) {
    const id = owner.defaultView.crypto.randomUUID();
    const task = {id,effect,directoryPath,total:count(total) ?? paths?.length,state:'pending',
      failures:[],warnings:[],progressListeners:new Set()};
    tasks.set(id,task);
    renderTask(task);
    renderSummary();
    const update = data => {
      if (!isActive(task)) return;
      const effect = operations[data.effect] ? data.effect : task.effect;
      const total = count(data.total) ?? task.total;
      if (effect === task.effect && total === task.total) return;
      task.effect = effect;
      task.total = total;
      renderTask(task);
    };
    const running = () => {
      if (task.state !== 'pending') return;
      task.state = 'running';
      renderTask(task);
    };
    const settle = state => {
      task.state = state;
      task.finishedAt = owner.defaultView.performance.now();
      task.progressListeners.clear();
      renderTask(task);
      prune();
      renderSummary();
    };
    const complete = (outcome = {}) => {
      if (!isActive(task)) return;
      outcome ??= {};
      const details = Array.isArray(outcome.failureItems) ? outcome.failureItems : [];
      task.error = message(outcome.error);
      task.failures = details.map(({path,error}) => ({path,error:message(error)}));
      if (!task.failures.length && Array.isArray(outcome.errors))
        task.failures = outcome.errors.map(error => ({error:message(error)}));
      task.warnings = Array.isArray(outcome.warnings) ? outcome.warnings.map(message) : [];
      task.total = count(outcome.total) ?? task.total;
      task.skipped = count(outcome.skipped);
      task.replaced = count(outcome.replaced);
      const failed = Boolean(task.error || task.failures.length);
      task.completed = count(outcome.completed) ?? count(outcome.copied) ??
        (!failed && task.total !== undefined ? Math.max(0,task.total - (task.skipped || 0)) : undefined);
      if (failed) settle(task.completed > 0 ? 'partial' : 'failed');
      else settle(task.skipped && task.completed > 0 ? 'partial' : 'completed');
    };
    return {id,update,running,complete,fail:error => complete({error:message(error)}),subscribeProgress(listener) {
      if (isActive(task)) task.progressListeners.add(listener);
      if (task.state === 'running' && task.progress) listener(task.progress);
      return () => task.progressListeners.delete(listener);
    },cancel() {
      if (task.state === 'pending') settle('cancelled');
    }};
  }

  function updateProgress({transferId,completed,total,estimatedCompleted,estimatedTotal} = {}) {
    const task = tasks.get(transferId);
    if (!task || task.state !== 'running') return;
    const progress = {completed:count(completed),total:count(total),estimatedCompleted:count(estimatedCompleted),
      estimatedTotal:count(estimatedTotal)};
    if (task.progress && Object.keys(progress).every(key => progress[key] === task.progress[key])) return;
    task.progress = progress;
    renderTask(task);
    for (const listener of task.progressListeners) listener(progress);
  }

  const subscription = Promise.resolve().then(() => listenProgress?.(updateProgress)).catch(() => {});
  button.addEventListener('click',() => {
    if (dialog.open) return;
    dialog.showModal();
    displayed.clear();
    list.replaceChildren(...[...tasks.values()].reverse().map(task => {
      const row = renderJob(task);
      displayed.set(task.id,row);
      return row;
    }));
    renderSummary();
  });
  dialog.querySelector('[data-transfer-close]').addEventListener('click',() => dialog.close());
  dialog.addEventListener('close',() => {
    if (dialog.open) return;
    displayed.clear();
    list.replaceChildren();
  });
  clear.addEventListener('click',() => {
    for (const [id,task] of tasks) if (!isActive(task)) removeTask(id);
    renderSummary();
  });
  button.hidden = false;
  return {begin,subscription};
}
