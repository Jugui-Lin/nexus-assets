const tabNames = ['tags', 'collections', 'favorites', 'shortcuts'];
const pathKey = path => typeof path === 'string' ? path.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase() : '';
const windowsPath = path => path.replaceAll('/', '\\');
const baseName = path => path.split('/').filter(Boolean).at(-1);

export function initFileTeamOrganizer({root, request, networkPaths, openFolder, revealFile, getDirectory, selectedFile,
  loadCollections, updateCollectionSelection, notify}) {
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
    status.hidden = activeTab === 'collections' || Boolean(snapshot?.available && !failed);
    if (activeTab === 'collections') {
      updateCollectionSelection();
      return;
    }
    status.textContent = failed ? '团队同步暂时不可用' : !loaded ? '正在连接团队…'
      : snapshot?.configured ? '此功能需要新版团队服务' : '在团队设置中连接团队';
    const entry = byPath.get(pathKey(currentPath));
    const hasFile = Boolean(currentPath && writable());
    favoriteButton.disabled = !hasFile;
    favoriteButton.textContent = entry?.favorite ? '取消收藏所选文件' : '收藏所选文件';
    favoriteButton.setAttribute('aria-pressed', String(Boolean(entry?.favorite)));
    tagInput.disabled = tagForm.querySelector('button').disabled = !hasFile;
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
        const btn = button(tag + ' ×', () => write('tag',currentSelection,false,tag));
        btn.disabled = !writable();
        btn.setAttribute('aria-label', '移除所选文件的标签 ' + tag);
        return btn;
      }));
      const tags = new Map();
      for (const record of snapshot?.files || []) {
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
        : tags.size ? [] : [empty('暂无团队标签')]));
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
  async function write(kind,path,enabled,tag) {
    if (!path || !writable()) return false;
    const teamId = snapshot.teamId;
    const current = generation;
    writing = true;
    render();
    try {
      const value = await request('team_set_file_organization',{teamId,path,kind,enabled,...(tag && {tag})});
      if (current !== generation) return false;
      apply(value);
      failed = false;
      publish();
      return true;
    } catch (failure) {
      if (current === generation) notify(String(failure?.message || failure),true);
      return false;
    } finally {
      if (current === generation) {
        writing = false;
        render();
      }
    }
  }
  function selectionChanged() {
    if (!visible) return;
    const selected = selectedFile()?.path;
    if (selected === currentSelection) { render(); return; }
    currentSelection = selected;
    currentPath = selected?.startsWith('\\\\') ? selected : undefined;
    render();
    if (selected && !currentPath) void networkPaths([selected]).then(([network]) => {
      if (selected !== currentSelection) return;
      currentPath = network;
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
    if (!tag) return;
    if (await write('tag',currentSelection,true,tag) && tagInput.value.trim() === tag) tagInput.value = '';
  });
  pinButton.addEventListener('click',() => write('pin',getDirectory(),true));
  show(activeTab);
  return {
    refresh, reset, selectionChanged, show,
    setFavorite:(path,value) => write('favorite',path,value),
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
