const rowsPerPage = 40;
const checkInterval = 15_000;
const pollInterval = 400;
const checkedStatuses = new Set(['readWrite','readOnly','offline','mixed']);
const accessLabels = {readWrite:'可读写',readOnly:'只读',offline:'离线',mixed:'权限不同'};
const terminalStatuses = new Set(['completed','cancelled','failed']);
const updateLabels = {scanning:'正在读取 NAS',preparing:'正在准备索引',publishing:'正在保存共享索引'};
const number = new Intl.NumberFormat('zh-CN');
const date = new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
const pause = delay => new Promise(resolve => setTimeout(resolve,delay));
const describe = error => String(error?.message || error);
const pathKey = path => path.replaceAll('/','\\').replace(/\\+$/,'').toLowerCase();
const canCancel = status => status === 'scanning' || status === 'preparing';

function preferredRows(rows, showHidden) {
  const selected = new Map();
  for (const row of rows) {
    if (typeof row.path !== 'string') continue;
    const key = pathKey(row.path);
    const previous = selected.get(key);
    if (!previous || row.showHidden === showHidden && previous.showHidden !== showHidden)
      selected.set(key,row);
  }
  return [...selected.values()].sort((a,b) => b.updatedAt - a.updatedAt || a.path.localeCompare(b.path,'zh-CN'));
}

function cell(row, value) {
  const result = row.insertCell();
  result.textContent = value;
  return result;
}

export function initTeamCacheSettings({api, getShowHidden, onBusyChange}) {
  const get = id => document.getElementById(id);
  const healthBox = get('team-cache-health');
  const badge = get('team-cache-health-badge');
  const route = get('team-cache-health-route');
  const lastRead = get('team-cache-health-last');
  const catalogBox = get('team-index-catalog');
  const catalogStatus = get('team-index-catalog-status');
  const catalogTable = get('team-index-catalog-table');
  const catalogRows = get('team-index-catalog-rows');
  const more = get('team-index-catalog-more');
  const reload = get('team-index-catalog-reload');
  const pick = get('team-folder-index-update');
  const progress = get('team-folder-index-progress');
  const progressPath = get('team-folder-index-path');
  const progressCounts = get('team-folder-index-counts');
  const cancel = get('team-folder-index-cancel');
  const jobStatus = get('team-folder-index-status');
  let context;
  let visible = false;
  let storageBusy = false;
  let health;
  let healthError = '';
  let healthRequest;
  let catalog;
  let catalogError = '';
  let catalogRequest;
  let nextCheck = 0;
  let shownRows = rowsPerPage;
  let selecting = false;
  let job;
  let notice = '';
  const lastUpdates = new Map();

  const busy = () => selecting || Boolean(job);
  const writable = () => context && !storageBusy && (!health || health.folderListCache?.status === 'readWrite');
  const currentJob = () => job?.key === context?.key ? job : undefined;

  function renderHealth() {
    healthBox.hidden = !context;
    lastRead.hidden = !context;
    if (!context) return;
    badge.dataset.status = health?.status || '';
    badge.textContent = accessLabels[health?.status] || (healthError ? '状态待确认' : '正在检查…');
    if (healthError) route.textContent = healthError;
    else if (!health) route.textContent = '';
    else if (health.status === 'mixed') {
      route.textContent = `缩略图 ${accessLabels[health.thumbnailCache?.status] || '不可用'} · 文件索引 ${accessLabels[health.folderListCache?.status] || '不可用'}`;
    } else if (health.status === 'readWrite') route.textContent = '优先使用团队缓存';
    else if (health.status === 'readOnly') route.textContent = '可读取团队缓存，新缓存按本机设置保存';
    else if (health.status === 'offline') route.textContent = '共享目录暂时无法访问，使用本机备用缓存';
    else route.textContent = '当前使用本机缓存';

    const sources = [['缩略图',health?.thumbnailCache],['文件索引',health?.folderListCache]];
    const seen = sources.flatMap(([label,cache]) => {
      const source = {shared:'团队缓存',local:'本机缓存',legacy:'已有共享缓存'}[cache?.lastReadSource];
      return source ? [`${label}来自${source}`] : [];
    });
    lastRead.textContent = seen.length ? '最近读取 · ' + seen.join(' · ') : '';
    lastRead.hidden = !seen.length;
  }

  function renderCatalog() {
    catalogBox.hidden = !context;
    if (!context) return;
    reload.disabled = Boolean(catalogRequest || healthRequest);
    pick.disabled = busy() || !writable();
    const rows = preferredRows(catalog?.indexes || [],getShowHidden());
    catalogStatus.textContent = catalogError || (catalogRequest && !catalog ? '正在读取共享索引…'
      : catalog?.complete === false ? '部分共享索引暂时无法读取。'
      : catalog && !rows.length ? '尚无共享索引。可以选择 NAS 文件夹更新。' : '');
    catalogTable.hidden = !rows.length;
    more.hidden = rows.length <= shownRows;
    const focusedPath = document.activeElement?.dataset.teamIndexPath;
    catalogRows.replaceChildren();
    const active = currentJob();
    for (const index of rows.slice(0,shownRows)) {
      const key = pathKey(index.path);
      const row = catalogRows.insertRow();
      const name = cell(row,'');
      const title = document.createElement('strong');
      title.textContent = index.path.split(/[\\/]/).filter(Boolean).at(-1) || index.path;
      const path = document.createElement('small');
      path.textContent = index.path;
      name.title = index.path;
      name.append(title,path);
      cell(row,index.updatedAt > 0 ? date.format(index.updatedAt) : '—');
      cell(row,Number.isSafeInteger(index.fileCount) ? number.format(index.fileCount) : '—');
      cell(row,active?.path && pathKey(active.path) === key ? '更新中' : lastUpdates.get(key) || '已缓存');
      const action = document.createElement('button');
      action.type = 'button';
      action.className = 'button subtle';
      action.textContent = '更新';
      action.dataset.teamIndexPath = index.path;
      action.setAttribute('aria-label',`更新 ${index.path} 的团队索引`);
      action.disabled = pick.disabled;
      action.addEventListener('click',() => void start(index));
      cell(row,'').append(action);
      if (focusedPath === index.path && !action.disabled) action.focus({preventScroll:true});
    }
  }

  function renderJob() {
    const active = currentJob();
    progress.hidden = !active;
    if (!active) {
      jobStatus.textContent = notice;
      return;
    }
    progressPath.textContent = progressPath.title = active.path;
    const {status,filesScanned = 0,foldersScanned = 0} = active.result || {};
    progressCounts.textContent = `已读取 ${number.format(filesScanned)} 个文件和 ${number.format(foldersScanned)} 个文件夹`;
    cancel.disabled = active.cancelPending || !canCancel(status);
    jobStatus.textContent = active.cancelPending ? '正在取消更新…' : `${updateLabels[status] || '正在启动更新'}…`;
  }

  function render() {
    renderHealth();
    renderCatalog();
    renderJob();
  }

  async function loadHealth(scope) {
    const request = {scope};
    healthRequest = request;
    healthError = '';
    render();
    try {
      const result = await api('team_thumbnail_cache_health',{
        teamId:scope.teamId,...(scope.fileWorkspace && {fileWorkspace:true}),
      });
      if (healthRequest !== request || scope.key !== context?.key) return;
      if (!checkedStatuses.has(result?.status)) throw Error('共享缓存设置已变更');
      health = result;
    } catch (error) {
      if (healthRequest !== request || scope.key !== context?.key) return;
      healthError = describe(error);
    } finally {
      if (healthRequest === request) {
        healthRequest = undefined;
        render();
      }
    }
  }

  async function loadCatalog(scope) {
    const request = {scope};
    catalogRequest = request;
    catalogError = '';
    renderCatalog();
    try {
      const result = await api('local_explorer_list_shared_indexes',{teamId:scope.teamId});
      if (catalogRequest !== request || scope.key !== context?.key) return;
      if (!Array.isArray(result?.indexes)) throw Error('无法读取共享索引');
      catalog = result;
    } catch (error) {
      if (catalogRequest === request && scope.key === context?.key) catalogError = describe(error);
    } finally {
      if (catalogRequest === request) {
        catalogRequest = undefined;
        if (request.reload && scope.key === context?.key) void loadCatalog(scope);
        else renderCatalog();
      }
    }
  }

  function refresh(force = false) {
    if (!context || !visible || !force && performance.now() < nextCheck) return;
    nextCheck = performance.now() + checkInterval;
    const scope = context;
    if (!healthRequest) void loadHealth(scope);
    if (!catalogRequest) void loadCatalog(scope);
  }

  function sync(next, open, changingStorage) {
    visible = open;
    storageBusy = changingStorage;
    if (context?.key !== next?.key) {
      health = catalog = healthRequest = catalogRequest = undefined;
      healthError = catalogError = notice = '';
      shownRows = rowsPerPage;
      nextCheck = 0;
      lastUpdates.clear();
    }
    context = next;
    render();
    refresh();
  }

  async function start(index) {
    if (!writable() || busy()) return;
    const scope = context;
    const stillCurrent = () => scope?.key === context?.key;
    const source = document.activeElement;
    selecting = true;
    notice = '';
    onBusyChange(true);
    render();
    try {
      const path = index?.path || await api('pick_folder',{purpose:'team-folder-index'});
      if (!path || !stillCurrent() || !visible) return;
      const run = job = {key:scope.key,path,cancelPending:false};
      selecting = false;
      render();
      run.result = await api('start_team_folder_index_rebuild',{
        address:path,teamId:scope.teamId,showHidden:index?.showHidden ?? getShowHidden(),
      });
      renderJob();
      if (stillCurrent() && visible && !cancel.disabled && document.activeElement === document.body)
        cancel.focus({preventScroll:true});
      while (!terminalStatuses.has(run.result?.status)) {
        if (!run.result?.id) throw Error('未能启动团队索引更新');
        renderJob();
        await pause(pollInterval);
        const snapshot = await api('team_folder_index_rebuild_status',{id:run.result.id});
        if (!terminalStatuses.has(run.result?.status)) run.result = snapshot;
      }
      if (!stillCurrent()) return;
      const key = pathKey(path);
      if (run.result.status === 'completed') {
        lastUpdates.delete(key);
        notice = '团队索引已更新。';
        if (catalogRequest) catalogRequest.reload = true;
        else void loadCatalog(scope);
      } else if (run.result.status === 'cancelled') {
        lastUpdates.set(key,'已取消');
        notice = '已取消更新，原索引仍可使用。';
      } else {
        lastUpdates.set(key,'更新失败');
        notice = run.result.error || '团队索引更新失败。';
      }
    } catch (error) {
      if (stillCurrent()) notice = describe(error);
    } finally {
      selecting = false;
      job = undefined;
      onBusyChange(false);
      render();
      if (stillCurrent() && visible && document.activeElement === document.body) {
        const key = source?.dataset.teamIndexPath;
        const button = key && [...catalogRows.querySelectorAll('button')].find(item => item.dataset.teamIndexPath === key);
        (button || pick).focus({preventScroll:true});
      }
    }
  }

  pick.addEventListener('click',() => void start());
  reload.addEventListener('click',() => refresh(true));
  more.addEventListener('click',() => { shownRows += rowsPerPage; renderCatalog(); });
  cancel.addEventListener('click', async () => {
    const active = currentJob();
    if (!active || active.cancelPending || !canCancel(active.result?.status)) return;
    active.cancelPending = true;
    renderJob();
    try {
      const snapshot = await api('cancel_team_folder_index_rebuild',{id:active.result.id});
      if (job === active && !terminalStatuses.has(active.result?.status)) active.result = snapshot;
    } catch (error) {
      if (job === active) jobStatus.textContent = describe(error);
    } finally {
      if (job === active) {
        active.cancelPending = false;
        if (terminalStatuses.has(active.result?.status)) renderJob();
        else cancel.disabled = !canCancel(active.result?.status);
      }
    }
  });

  return {sync,refresh};
}
