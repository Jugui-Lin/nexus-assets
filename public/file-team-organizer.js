const tabNames = ['tags', 'collections', 'favorites', 'shortcuts'];
const pathKey = path => typeof path === 'string' ? path.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase() : '';
const windowsPath = path => path.replaceAll('/', '\\');
const baseName = path => path.split(/[\\/]/).filter(Boolean).at(-1);
const sharedPath = path => /^[\\/]{2}/.test(path || '');
const localTagPrefix = 'nexus-file-material-tags-v1:';
const localTagLimit = 30;

function loadLocalTags(storage) {
  const files = new Map();
  try {
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (!key?.startsWith(localTagPrefix)) continue;
      try {
        const record = JSON.parse(storage.getItem(key));
        const path = pathKey(record?.path);
        if (path && !sharedPath(path) && key === localTagPrefix + path &&
            Array.isArray(record.tags) && record.tags.length && record.tags.length <= localTagLimit &&
            record.tags.every(tag => typeof tag === 'string' && tag.length <= 128 && tag.trim())) files.set(path,record);
      } catch { /* Ignore invalid saved records. */ }
    }
  } catch { /* Storage can be unavailable. */ }
  return files;
}

export function initFileTeamOrganizer({root, request, networkPaths, resolvePath, openFolder, revealFile, getDirectory, selectedFile,
  loadCollections, updateCollectionSelection, notify, storage = globalThis.localStorage}) {
  const tabs = [...root.querySelectorAll('[data-file-team-tab]')];
  const sections = Object.fromEntries(tabNames.map(name => [name, root.querySelector('#file-team-' + name)]));
  const status = root.querySelector('[data-file-team-status]');
  const pinButton = root.querySelector('[data-file-team-pin-current]');
  const pinList = root.querySelector('[data-file-team-pin-drop]');
  const favoriteButton = root.querySelector('[data-file-team-favorite]');
  const favorites = root.querySelector('[data-file-team-favorites]');
  const tagForm = root.querySelector('[data-file-team-tag-form]');
  const tagInput = tagForm.elements.tag;
  const selectionTags = root.querySelector('[data-file-team-selection-tags]');
  const tagList = root.querySelector('[data-file-team-tags]');
  const matches = root.querySelector('[data-file-team-matches]');
  const updates = new EventTarget();
  let snapshot;
  let publishedSnapshot;
  let byPath = new Map();
  let localTags = loadLocalTags(storage);
  let visible = false;
  let activeTab = 'shortcuts';
  let activeTag = '';
  let currentSelection;
  let currentPath;
  let generation = 0;
  let read;
  let writing = false;
  let failed = false;
  let loaded = false;

  const writable = () => snapshot?.available && !failed && !writing;
  const tagEntries = () => localTags.size ? [...(snapshot?.files || []), ...localTags.values()] : snapshot?.files || [];
  const localTagsFor = path => localTags.get(pathKey(path))?.tags || [];
  const element = (tag, className, label) => {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (label) item.textContent = label;
    return item;
  };
  function button(label, action, pressed) {
    const item = element('button', 'button subtle file-team-button', label);
    item.type = 'button';
    if (pressed !== undefined) item.setAttribute('aria-pressed', String(pressed));
    item.addEventListener('click', action);
    return item;
  }
  function empty(label) {
    return element('p', 'file-team-empty', label);
  }
  function fileRow(record, folder = false, remove) {
    const row = element('div','file-team-file-row');
    const name = button(baseName(record.path), () => {
      const path = windowsPath(record.path);
      Promise.resolve(folder ? openFolder(path) : revealFile(path)).catch(failure => notify(String(failure?.message || failure), true));
    });
    name.title = windowsPath(record.path);
    row.append(name);
    if (remove) {
      const unpin = button('×', remove);
      unpin.classList.add('file-team-unpin');
      unpin.title = '取消团队固定';
      unpin.setAttribute('aria-label','取消固定 ' + baseName(record.path));
      unpin.disabled = !writable();
      row.append(unpin);
    }
    return row;
  }
  function render() {
    if (!visible) return;
    status.hidden = activeTab === 'collections' || Boolean(snapshot?.available && !failed) ||
      activeTab === 'tags' && Boolean(currentPath && !sharedPath(currentPath) || !currentPath && localTags.size);
    if (activeTab === 'collections') {
      updateCollectionSelection();
      return;
    }
    status.textContent = failed ? '团队同步暂时不可用' : !loaded ? '正在连接团队…'
      : snapshot?.configured ? '此功能需要新版团队服务' : '在团队设置中连接团队';
    const shared = sharedPath(currentPath);
    const entry = (shared ? byPath : localTags).get(pathKey(currentPath));
    const hasFile = Boolean(shared && writable());
    const canTag = Boolean(currentPath && (shared ? writable() : !writing));
    favoriteButton.disabled = !hasFile;
    favoriteButton.textContent = entry?.favorite ? '取消收藏所选文件' : '收藏所选文件';
    favoriteButton.setAttribute('aria-pressed', String(Boolean(entry?.favorite)));
    tagInput.disabled = tagForm.querySelector('button').disabled = !canTag;
    pinButton.disabled = !getDirectory() || !writable();
    if (activeTab === 'shortcuts') {
      const pins = snapshot?.pins || [];
      pinList.dataset.teamDropReady = String(Boolean(snapshot?.available && !failed));
      pinList.replaceChildren(...(pins.length ? pins.map(record => fileRow(record,true,() => write('pin',record.path,false)))
        : [empty('将共享文件夹拖到此处')]));
    } else if (activeTab === 'favorites') {
      const sharedFavorites = (snapshot?.files || []).filter(record => record.favorite);
      favorites.replaceChildren(...(sharedFavorites.length ? sharedFavorites.map(record => fileRow(record))
        : [empty('暂无团队收藏')]));
    } else {
      selectionTags.replaceChildren(...(entry?.tags || []).map(tag => {
        const btn = button(tag + ' ×', () => changeTags([{path:currentSelection}],tag,false).then(reportTagFailure));
        btn.disabled = !canTag;
        btn.setAttribute('aria-label', '移除所选文件的标签 ' + tag);
        return btn;
      }));
      const tags = new Map();
      for (const record of tagEntries()) {
        for (const tag of record.tags) {
          const key = tag.toLowerCase();
          if (!tags.has(key)) tags.set(key, {tag, rows:[]});
          tags.get(key).rows.push(record);
        }
      }
      if (!tags.has(activeTag)) activeTag = '';
      tagList.replaceChildren(...[...tags].sort(([,a],[,b]) => a.tag.localeCompare(b.tag,'zh-CN'))
        .map(([key,{tag,rows}]) => button(tag + ' · ' + rows.length, () => selectTag(key), activeTag === key)));
      const files = tags.get(activeTag)?.rows;
      matches.replaceChildren(...(files?.length ? files.map(record => fileRow(record))
        : tags.size ? [] : [empty('暂无标签')]));
    }
  }
  function selectTag(key) {
    activeTag = activeTag === key ? '' : key;
    render();
  }
  function apply(value) {
    if (!value || typeof value.available !== 'boolean') throw Error('团队服务未返回素材整理数据');
    if (snapshot?.available && value.available && snapshot.teamId === value.teamId &&
        snapshot.memberId === value.memberId && snapshot.revision > value.revision) return false;
    const unchanged = snapshot?.teamId === value.teamId && snapshot?.memberId === value.memberId &&
      snapshot?.revision === value.revision && snapshot?.available === value.available && snapshot?.configured === value.configured;
    if (unchanged) return false;
    snapshot = value;
    byPath = new Map((value.files || []).map(item => [pathKey(item.path),item]));
    return true;
  }
  function publish() {
    const next = snapshot && failed ? {...snapshot,stale:true} : snapshot;
    if (next === publishedSnapshot || next?.stale && publishedSnapshot?.stale &&
        next.teamId === publishedSnapshot.teamId && next.memberId === publishedSnapshot.memberId &&
        next.revision === publishedSnapshot.revision) return;
    publishedSnapshot = next;
    updates.dispatchEvent(new Event('change'));
  }
  function refresh() {
    if (read) return read;
    if (writing) return Promise.resolve(snapshot);
    const current = generation;
    const startedWith = snapshot;
    read = Promise.resolve().then(() => request('team_file_organization')).then(value => {
      if (current !== generation) return;
      const changed = apply(value);
      const needsRender = changed || failed || !loaded;
      failed = false;
      loaded = true;
      if (needsRender) render();
      publish();
      return snapshot;
    }).catch(() => {
      if (current !== generation || startedWith !== snapshot) return;
      failed = true;
      loaded = true;
      render();
      publish();
    }).finally(() => { if (current === generation) read = null; });
    return read;
  }
  function reset() {
    generation++;
    read = null;
    loaded = failed = writing = false;
    snapshot = undefined;
    byPath.clear();
    activeTag = '';
    render();
    publish();
    if (visible) {
      if (activeTab === 'collections') void loadCollections();
      return refresh();
    }
  }
  async function write(kind,path,enabled,tag,{reportError = true,deferPublish = false} = {}) {
    if (!path || !writable()) return false;
    const teamId = snapshot.teamId;
    const current = generation;
    writing = true;
    if (!deferPublish) render();
    try {
      const value = await request('team_set_file_organization',{teamId,path,kind,enabled,...(tag && {tag})});
      if (current !== generation) return false;
      apply(value);
      failed = false;
      if (!deferPublish) publish();
      return true;
    } catch (failure) {
      if (!reportError) throw failure;
      if (current === generation) notify(String(failure?.message || failure),true);
      return false;
    } finally {
      if (current === generation) {
        writing = false;
        if (!deferPublish) render();
      }
    }
  }
  function setLocalTag(path, name, enabled) {
    const id = pathKey(path);
    const key = localTagPrefix + id;
    const tags = localTagsFor(path);
    const lower = name.toLowerCase();
    const present = tags.some(tag => tag.toLowerCase() === lower);
    if (enabled === present) return false;
    if (enabled && tags.length >= localTagLimit) throw Error('单个文件最多可添加 30 个标签。');
    const next = enabled ? [...tags,name] : tags.filter(tag => tag.toLowerCase() !== lower);
    if (next.length) {
      const record = {path,tags:next};
      storage.setItem(key,JSON.stringify(record));
      localTags.set(id,record);
    } else {
      storage.removeItem(key);
      localTags.delete(id);
    }
    return true;
  }
  async function changeTags(entries, name, enabled = true) {
    const context = generation;
    const receipt = {count:0,failures:[]};
    const deferPublish = entries.length > 1;
    let localChanged = false;
    const lower = name.toLowerCase();
    for (const entry of entries) {
      try {
        if (context !== generation) throw Error('团队连接已切换。');
        const path = entry.path && await resolvePath(entry.path);
        if (context !== generation) throw Error('团队连接已切换。');
        if (!path) throw Error('无法识别素材路径。');
        if (sharedPath(path)) {
          if (!snapshot?.available || failed) await refresh();
          if (context !== generation) throw Error('团队连接已切换。');
          if (!snapshot?.available || failed) throw Error('共享文件标签暂时无法同步。');
          const tags = byPath.get(pathKey(path))?.tags || [];
          if (enabled !== tags.some(tag => tag.toLowerCase() === lower) &&
              !await write('tag',path,enabled,name,{reportError:false,deferPublish}))
            throw Error('共享文件标签暂时无法同步。');
        } else {
          localChanged = setLocalTag(path,name,enabled) || localChanged;
        }
        receipt.count++;
      } catch (failure) {
        receipt.failures.push([entry.name,String(failure?.message || failure)].filter(Boolean).join(' · '));
      }
    }
    const previous = publishedSnapshot;
    if (deferPublish && context === generation) publish();
    if (localChanged || deferPublish && previous !== publishedSnapshot) render();
    if (localChanged && previous === publishedSnapshot) updates.dispatchEvent(new Event('change'));
    return receipt;
  }
  function reportTagFailure({failures}) {
    if (failures.length) notify(failures[0],true);
  }
  globalThis.addEventListener?.('storage',event => {
    if (event.storageArea !== storage || event.key !== null && !event.key.startsWith(localTagPrefix)) return;
    localTags = loadLocalTags(storage);
    render();
    updates.dispatchEvent(new Event('change'));
  });
  function selectionChanged() {
    if (!visible) return;
    const selected = selectedFile()?.path;
    if (selected === currentSelection) { render(); return; }
    currentSelection = selected;
    currentPath = sharedPath(selected) ? selected : undefined;
    render();
    if (selected && !currentPath) void networkPaths([selected]).then(([network]) => {
      if (selected !== currentSelection) return;
      currentPath = network || selected;
      render();
    }).catch(() => {});
  }
  function show(tab) {
    activeTab = tab;
    for (const item of tabs) {
      const selected = item.dataset.fileTeamTab === tab;
      item.setAttribute('aria-selected', String(selected));
      item.tabIndex = selected ? 0 : -1;
    }
    for (const name of tabNames) sections[name].hidden = name !== tab;
    render();
    if (visible && tab === 'collections') void loadCollections();
  }
  for (const item of tabs) item.addEventListener('click', () => show(item.dataset.fileTeamTab));
  tabs[0].parentElement.addEventListener('keydown', event => {
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (!step) return;
    event.preventDefault();
    const name = tabNames[(tabNames.indexOf(activeTab) + step + tabs.length) % tabs.length];
    show(name);
    tabs.find(item => item.dataset.fileTeamTab === name).focus();
  });
  favoriteButton.addEventListener('click', () => write('favorite',currentSelection,!byPath.get(pathKey(currentPath))?.favorite));
  tagForm.addEventListener('submit',async event => {
    event.preventDefault();
    const tag = tagInput.value.trim();
    if (!tag || !currentSelection) return;
    const result = await changeTags([{path:currentSelection}],tag);
    if (result.count && tagInput.value.trim() === tag) tagInput.value = '';
    reportTagFailure(result);
  });
  pinButton.addEventListener('click',() => write('pin',getDirectory(),true));
  show(activeTab);
  return {
    refresh, reset, selectionChanged, show,
    addTags:changeTags, getTagEntries:tagEntries, getLocalTags:localTagsFor,
    setFavorite:(path,value,options) => write('favorite',path,value,undefined,options),
    getSnapshot:() => publishedSnapshot,
    subscribe(listener) {
      const changed = () => listener(publishedSnapshot);
      updates.addEventListener('change',changed);
      return () => updates.removeEventListener('change',changed);
    },
    setVisible(next) {
      if (visible === next) return;
      visible = next;
      if (visible) {
        selectionChanged();
        if (activeTab === 'collections') void loadCollections();
        void refresh();
      }
    },
    async pinFolders(entries) {
      for (const {path} of entries) if (!await write('pin',path,true)) break;
    },
  };
}
