import {matchFolderAddress} from './folder-address.js';
import {fileMaterialPathKey} from './file-material-ratings.js';

const thumbnailSizes = {small:128,medium:256,large:384,'extra-large':512};
const star = '收藏';
const syncInterval = 60_000;
const retryInterval = 10_000;
const localFavoritePrefix = 'nexus-file-material-favorite:';

function normalizeFavorite(record,shared,pathKey) {
  const path = matchFolderAddress(record?.path,[])?.path || null;
  const id = typeof record?.id === 'string' && record.id;
  const key = pathKey(record?.canonicalPath) || pathKey(path) || (id && 'legacy:'+id);
  if (!key || !path && (shared || !id)) return null;
  const basename = path?.split(/[\\/]/).at(-1);
  const ext = basename?.lastIndexOf('.') > 0 ? basename.slice(basename.lastIndexOf('.') + 1) : '';
  return {...record,path,key,shared,favorite:true,name:record.name || basename || '未命名素材',
    ext:String(record.ext || ext).slice(0,12).toLowerCase()};
}

function mergeFavorites(shared,legacy,local,pathKey) {
  const entries = new Map();
  for (const record of legacy) {
    const entry = normalizeFavorite(record,false,pathKey);
    if (entry && !entries.has(entry.key)) entries.set(entry.key,{...entry,legacyId:entry.id});
  }
  for (const record of local) {
    const entry = normalizeFavorite(record,false,pathKey);
    if (!entry) continue;
    const indexed = entries.get(entry.key);
    entries.set(entry.key,{...(indexed || entry),local:true,localPath:entry.path});
  }
  for (const record of shared || []) {
    if (!record.favorite) continue;
    const entry = normalizeFavorite(record,true,pathKey);
    if (!entry) continue;
    const indexed = entries.get(entry.key);
    entries.set(entry.key,indexed ? {...indexed,...entry,id:indexed.id} : entry);
  }
  return [...entries.values()];
}

function sameEntries(left,right) {
  return left === right || left.length === right.length && left.every((entry,index) => entry === right[index]);
}

export function initFileMaterialFavorites({host,organizer,loadLegacy,readThumbnail,openEntry,removeLegacy,onContextMenu,
  resolvePath = async path => path,canonicalPath = path => path,storage = globalThis.localStorage,
  onBack,onCount = () => {},onMembershipChange = () => {},onSelectionChange = () => {},notify = () => {}}) {
  const doc = host.ownerDocument;
  const pathKey = path => fileMaterialPathKey(canonicalPath(path));
  const create = (tag,className,label) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (label) node.textContent = label;
    return node;
  };
  function svg(name) {
    const node = doc.createElementNS('http://www.w3.org/2000/svg','svg');
    const use = doc.createElementNS(node.namespaceURI,'use');
    use.setAttribute('href','#i-'+name);
    node.setAttribute('aria-hidden','true');
    node.append(use);
    return node;
  }
  function button(className,label,icon) {
    const node = create('button',className);
    node.type = 'button';
    node.setAttribute('aria-label',label);
    node.title = label;
    if (icon) node.append(svg(icon));
    return node;
  }

  host.classList.add('file-material-favorites');
  host.setAttribute('aria-label',star);
  host.hidden = true;
  const bar = create('header','file-material-favorites-heading');
  if (onBack) {
    const back = button('icon-button','返回当前文件夹','arrow');
    back.addEventListener('click',onBack);
    bar.append(back);
  }
  bar.append(create('h2','',star));
  const count = create('span','file-material-favorites-count');
  count.setAttribute('aria-live','polite');
  bar.append(count);
  const status = create('p','file-material-favorites-status');
  status.setAttribute('role','status');
  const grid = create('div','file-material-favorites-grid');
  grid.setAttribute('role','list');
  host.append(bar,status,grid);

  let visible = false;
  let search = '';
  let currentSize = 'medium';
  let legacy = [];
  let removedWhileLoading;
  let local = readLocal();
  let entries = [];
  let byPath = new Map();
  let signatures = new Map();
  let mergedShared;
  let mergedLegacy;
  let mergedLocal;
  let pendingWrite = Promise.resolve();
  let scope;
  let loadRequest;
  let organizerRequest;
  let organizerUnavailable = false;
  let syncAfter = 0;
  let remoteLoaded = false;
  let failed = false;
  let loadVersion = 0;
  let pendingMessage = false;
  let pendingTimer;
  let renderVersion = 0;
  let renderedCards;
  let renderedSize;
  let queued = [];
  let active = 0;
  let previews = new AbortController();
  let visibleEntries = [];
  let facetEntries = [];
  let facetSource;
  let facetQuery;
  let visibleSource;
  let filter;
  let compare;
  let previousCount = null;
  let selectedEntry = null;
  let cards = new Map();
  const cardEntries = new WeakMap();
  const observer = new IntersectionObserver(entries => {
    for (const item of entries) if (item.isIntersecting) {
      observer.unobserve(item.target);
      const preview = pending.get(item.target);
      if (preview) queued.push(preview);
    }
    pump();
  },{root:host,rootMargin:'120px'});
  const pending = new WeakMap();
  const thumbnailCache = new Map();
  const searchLabels = new WeakMap();
  const entryChanges = new EventTarget();

  function previewKey(entry,size) {
    return JSON.stringify([entry.key,entry.id,entry.modified,size]);
  }

  function remember(key,url) {
    thumbnailCache.set(key,url);
    if (thumbnailCache.size > 160) thumbnailCache.delete(thumbnailCache.keys().next().value);
  }
  function imageInto(target,url) {
    if (!url) return;
    const image = create('img');
    image.alt = '';
    image.decoding = 'async';
    image.draggable = false;
    image.addEventListener('load',() => { target.dataset.hasThumbnail = ''; },{once:true});
    image.addEventListener('error',() => { image.remove(); delete target.dataset.hasThumbnail; },{once:true});
    image.src = url;
    target.append(image);
  }
  function pump() {
    while (visible && readThumbnail && active < 3 && queued.length) {
      const {entry,target,version,size} = queued.shift();
      if (!target.isConnected || version !== renderVersion) continue;
      const key = previewKey(entry,size);
      if (thumbnailCache.has(key)) {
        imageInto(target,thumbnailCache.get(key));
        continue;
      }
      const {signal} = previews;
      active++;
      Promise.resolve().then(() => signal.aborted ? null : readThumbnail(entry,{size,signal}))
        .then(value => {
          const url = typeof value === 'string' ? value : value?.url;
          if (signal.aborted || !visible || version !== renderVersion) return;
          if (url) remember(key,url);
          imageInto(target,url);
        }).catch(() => {}).finally(() => {
          active--;
          pump();
        });
    }
  }
  function select(entry) {
    const previous = selectedEntry;
    selectedEntry = entry;
    for (const current of previous?.key === entry?.key ? [entry] : [previous,entry]) {
      if (!current) continue;
      const card = cards.get(current.key);
      const selected = current.key === entry?.key;
      card?.toggleAttribute('data-selected',selected);
      const control = card?.querySelector('.file-material-favorite-trigger');
      if (control && control.getAttribute('aria-pressed') !== String(selected))
        control.setAttribute('aria-pressed',String(selected));
    }
    if (previous?.key !== entry?.key || previous?.path !== entry?.path ||
        previous?.id !== entry?.id || previous?.shared !== entry?.shared) onSelectionChange(entry);
  }
  function activate(entry) {
    select(entry);
    Promise.resolve().then(() => openEntry(entry)).catch(handleError);
  }
  function showContextMenu(entry,card,position) {
    const anchor = card.querySelector('.file-material-favorite-trigger');
    anchor.focus({preventScroll:true});
    select(entry);
    const stillCurrent = () => visible && selectedEntry?.key === entry.key && selectedEntry.path === entry.path;
    Promise.resolve().then(() => onContextMenu(entry,position,stillCurrent,anchor)).catch(handleError);
  }
  if (onContextMenu) host.addEventListener('contextmenu',event => {
    if (!visible) return;
    event.preventDefault();
    event.stopPropagation();
    const card = event.target.closest('[data-favorite-key]');
    const entry = cardEntries.get(card);
    if (entry) showContextMenu(entry,card,{x:event.clientX,y:event.clientY});
  });
  function readLocal() {
    const entries = new Map();
    for (let index = 0; index < (storage?.length || 0); index++) {
      const key = storage.key(index);
      if (!key?.startsWith(localFavoritePrefix)) continue;
      try {
        const record = JSON.parse(storage.getItem(key));
        const path = fileMaterialPathKey(record?.path);
        if (path && key === localFavoritePrefix + path) entries.set(path,record);
      } catch {}
    }
    return entries;
  }

  function saveLocal(entry,path,enabled,recordLocalChange) {
    const key = fileMaterialPathKey(path);
    if (!key) throw Error('无法识别素材路径。');
    let record;
    if (enabled) {
      const {name,size,modified} = entry;
      record = {path,name,size,modified,favoriteAt:Date.now()};
      storage.setItem(localFavoritePrefix + key,JSON.stringify(record));
    } else {
      storage.removeItem(localFavoritePrefix + key);
    }
    if (recordLocalChange) recordLocalChange();
    else {
      local = new Map(local);
      if (record) local.set(key,record);
      else local.delete(key);
      render();
    }
  }

  async function writeFavorite(entry,enabled,version,recordLocalChange) {
    if (version !== loadVersion) return false;
    const path = entry.path && await resolvePath(entry.path);
    if (version !== loadVersion || !path) return false;
    const key = pathKey(path);
    const record = byPath.get(key);
    const save = enabled ?? !record;
    if (save && !record) {
      if (/^[\\/]{2}/.test(path)) {
        const team = organizer.getSnapshot() || await organizer.refresh();
        if (version !== loadVersion) return false;
        if (team?.available && !team.stale) {
          if (!await organizer.setFavorite(path,true,{reportError:!recordLocalChange}))
            throw Error('团队收藏未保存，请重试。');
          return version === loadVersion;
        }
        if (team?.configured !== false) throw Error('团队收藏暂时无法同步。');
      }
      saveLocal(entry,path,true,recordLocalChange);
    } else if (!save && record) {
      if (record.legacyId && removeLegacy) {
        await removeLegacy(record,scope?.teamId);
        if (version !== loadVersion) return false;
        removedWhileLoading?.add(record.legacyId);
        legacy = legacy.filter(item => item.id !== record.legacyId);
        render();
      }
      if (record.shared && !await organizer.setFavorite(path,false)) throw Error('团队收藏未取消，请重试。');
      if (version === loadVersion && record.local) saveLocal(record,record.localPath,false);
    }
    return version === loadVersion;
  }

  function enqueueFavoriteWrite(operation) {
    const version = loadVersion;
    const write = pendingWrite.then(() => operation(version));
    pendingWrite = write.catch(handleError);
    return write;
  }
  function changeFavorite(entry,enabled) {
    enqueueFavoriteWrite(version => writeFavorite(entry,enabled,version));
    return pendingWrite;
  }
  function addFavorites(entries) {
    return enqueueFavoriteWrite(async version => {
      let localChanged = false;
      const receipt = {count:0,failures:[]};
      for (const entry of entries) {
        try {
          if (!await writeFavorite(entry,true,version,() => { localChanged = true; }))
            throw Error('未能识别文件路径，或收藏来源已经切换。');
          receipt.count++;
        } catch (failure) {
          receipt.failures.push([entry.name,String(failure?.message || failure)].filter(Boolean).join(' · '));
        }
      }
      if (localChanged) {
        local = readLocal();
        render();
      }
      return receipt;
    });
  }

  function refreshEntries(aliasesChanged) {
    const shared = organizer.getSnapshot()?.files;
    if (!aliasesChanged && shared === mergedShared && legacy === mergedLegacy && local === mergedLocal) return;
    [mergedShared,mergedLegacy,mergedLocal] = [shared,legacy,local];
    const nextByPath = new Map();
    const nextSignatures = new Map();
    const merged = mergeFavorites(shared,legacy,local.values(),pathKey).map(entry => {
      const signature = JSON.stringify(entry);
      const retained = signatures.get(entry.key) === signature ? byPath.get(entry.key) : entry;
      nextByPath.set(entry.key,retained);
      nextSignatures.set(entry.key,signature);
      return retained;
    });
    const membershipChanged = nextByPath.size !== byPath.size || merged.some(entry => !byPath.has(entry.key));
    byPath = nextByPath;
    signatures = nextSignatures;
    if (!sameEntries(entries,merged)) entries = merged;
    if (membershipChanged || aliasesChanged) onMembershipChange();
  }

  function refreshVisibleEntries() {
    if (facetSource !== entries || facetQuery !== search) {
      facetSource = entries;
      facetQuery = search;
      const terms = search ? search.split(/\s+/) : [];
      const next = terms.length ? entries.filter(entry => {
        let text = searchLabels.get(entry);
        if (text === undefined) {
          text = [entry.name,entry.path,entry.ext,...(entry.tags || [])].join(' ').toLowerCase();
          searchLabels.set(entry,text);
        }
        return terms.every(term => text.includes(term));
      }) : entries;
      if (!sameEntries(facetEntries,next)) {
        facetEntries = next;
        entryChanges.dispatchEvent(new Event('change'));
      }
    }
    if (visibleSource === facetEntries) return;
    visibleSource = facetEntries;
    const next = filter ? facetEntries.filter(filter) : facetEntries.slice();
    if (compare) next.sort(compare);
    if (!sameEntries(visibleEntries,next)) visibleEntries = next;
  }

  function render(aliasesChanged = false) {
    refreshEntries(aliasesChanged);
    const incomplete = Boolean(loadRequest || organizerRequest || failed || scope?.configured && organizerUnavailable);
    const total = entries.length || (incomplete ? undefined : 0);
    if (total !== previousCount) {
      previousCount = total;
      onCount(previousCount);
    }
    if (!visible) return;
    refreshVisibleEntries();
    const countHidden = total === undefined;
    if (count.hidden !== countHidden) count.hidden = countHidden;
    const countText = countHidden ? '' : visibleEntries.length+' 项';
    if (count.textContent !== countText) count.textContent = countText;
    const syncing = Boolean(loadRequest || organizerRequest);
    const statusHidden = visibleEntries.length > 0 || (total === undefined && syncing && !pendingMessage);
    if (status.hidden !== statusHidden) status.hidden = statusHidden;
    const statusText = total === undefined ? syncing ? '正在同步收藏…' : '收藏暂时无法同步'
      : entries.length ? '没有匹配的收藏' : '暂无收藏';
    if (status.textContent !== statusText) status.textContent = statusText;
    const size = thumbnailSizes[currentSize];
    if (visibleEntries === renderedCards && size === renderedSize) return;
    renderedCards = visibleEntries;
    renderedSize = size;
    observer.disconnect();
    previews.abort();
    previews = new AbortController();
    queued = [];
    const version = ++renderVersion;
    const content = doc.createDocumentFragment();
    cards = new Map();
    for (const entry of visibleEntries) {
      const card = create('article','file-material-favorite');
      card.setAttribute('role','listitem');
      card.dataset.favoriteKey = entry.key;
      if (entry.path) card.dataset.favoritePath = entry.path;
      cards.set(entry.key,card);
      cardEntries.set(card,entry);
      const open = button('file-material-favorite-trigger','选择 '+entry.name);
      open.setAttribute('aria-pressed','false');
      if (onContextMenu) open.setAttribute('aria-haspopup','menu');
      open.title = entry.path || entry.name;
      const preview = create('span','file-material-favorite-preview');
      preview.append(svg('stack'));
      const caption = create('span','file-material-favorite-caption');
      const name = create('span','file-material-favorite-name',entry.name);
      if (entry.ext) {
        const format = create('small','file-material-format',entry.ext.toUpperCase());
        format.setAttribute('aria-hidden','true');
        preview.append(format);
      }
      const directory = entry.path?.replace(/[\\/][^\\/]+$/,'') || '文件位置未挂载';
      const location = create('small','file-material-favorite-location',directory);
      location.title = directory;
      caption.append(name,location);
      open.append(preview,caption);
      open.addEventListener('click',() => select(entry));
      open.addEventListener('dblclick',() => activate(entry));
      open.addEventListener('keydown',event => {
        if (onContextMenu && (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10')) {
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) showContextMenu(entry,card,{});
          return;
        }
        if (!['Enter',' '].includes(event.key) || event.repeat) return;
        event.preventDefault();
        event.stopPropagation();
        activate(entry);
      });
      card.append(open);
      const favorite = entry.path && (entry.shared || entry.local || entry.legacyId && removeLegacy)
        ? button('file-material-favorite-star','取消收藏 '+entry.name,'star')
        : create('span','file-material-favorite-star');
      if (favorite.tagName === 'BUTTON') favorite.addEventListener('click',async () => {
        favorite.disabled = true;
        try { await changeFavorite(entry,false); }
        finally { favorite.disabled = false; }
      });
      else favorite.append(svg('star'));
      card.append(favorite);
      const launch = button('file-material-favorite-open','打开 '+entry.name,'drag-out');
      launch.addEventListener('click',() => activate(entry));
      card.append(launch);
      content.append(card);
      if (readThumbnail) {
        const url = thumbnailCache.get(previewKey(entry,size));
        if (url) imageInto(preview,url);
        else pending.set(preview,{target:preview,entry,version,size});
      }
    }
    grid.replaceChildren(content);
    select(visibleEntries.find(entry => entry.key === selectedEntry?.key) || null);
    for (const preview of grid.querySelectorAll('.file-material-favorite-preview'))
      if (pending.has(preview)) observer.observe(preview);
  }
  function handleError(error) {
    notify(String(error?.message || error || '无法打开收藏'),true);
  }
  function warmOrganizer() {
    if (organizer.getSnapshot() || !organizer.refresh || organizerRequest) return;
    const version = loadVersion;
    organizerRequest = Promise.resolve().then(() => organizer.refresh()).catch(() => {}).finally(() => {
      if (version !== loadVersion) return;
      organizerRequest = undefined;
      organizerUnavailable = !organizer.getSnapshot();
      render();
    });
  }
  function refresh() {
    if (!loadLegacy || loadRequest || Date.now() < syncAfter) return;
    const version = loadVersion;
    const removals = new Set();
    removedWhileLoading = removals;
    failed = false;
    loadRequest = Promise.resolve().then(async () => {
      const local = await loadLegacy({refresh:false});
      if (version !== loadVersion) return;
      const sameScope = scope && scope.configured === local.configured &&
        scope.teamId === local.teamId && scope.memberId === local.memberId;
      scope = {configured:local.configured,teamId:local.teamId,memberId:local.memberId};
      if (!sameScope) remoteLoaded = false;
      if (!remoteLoaded) legacy = local.entries.filter(entry => !removals.has(entry.id));
      render();
      if (!scope.configured) return;
      const remote = await loadLegacy({refresh:true,teamId:scope.teamId,memberId:scope.memberId});
      if (version !== loadVersion) return;
      scope = {configured:remote.configured,teamId:remote.teamId,memberId:remote.memberId};
      legacy = remote.entries.filter(entry => !removals.has(entry.id));
      remoteLoaded = true;
    }).catch(() => {
      if (version === loadVersion) failed = true;
    }).finally(() => {
      if (version !== loadVersion) return;
      syncAfter = Date.now() + (failed ? retryInterval : syncInterval);
      loadRequest = undefined;
      removedWhileLoading = undefined;
      render();
    });
  }
  organizer.subscribe(() => {
    if (organizer.getSnapshot()) organizerUnavailable = false;
    render();
  });
  globalThis.addEventListener?.('storage',event => {
    if (event.storageArea !== storage || event.key !== null && !event.key.startsWith(localFavoritePrefix)) return;
    local = readLocal();
    render();
  });
  return {
    warm() { warmOrganizer(); refresh(); render(); },
    aliasesChanged:() => render(true),
    has:path => byPath.has(pathKey(path)),
    changeFavorite,addFavorites,
    reset() {
      loadVersion++;
      pendingWrite = Promise.resolve();
      scope = loadRequest = organizerRequest = undefined;
      organizerUnavailable = failed = remoteLoaded = false;
      legacy = [];
      removedWhileLoading = undefined;
      syncAfter = 0;
      thumbnailCache.clear();
      renderedCards = undefined;
      select(null);
      if (visible) {
        warmOrganizer();
        refresh();
        render();
      } else {
        previousCount = null;
        render();
      }
    },
    setVisible(next) {
      if (visible === next) return;
      visible = next;
      host.hidden = !next;
      if (visible) {
        pendingMessage = false;
        pendingTimer = setTimeout(() => {
          if (!loadRequest && !organizerRequest) return;
          pendingMessage = true;
          render();
        },300);
        warmOrganizer();
        refresh();
        render();
      } else {
        clearTimeout(pendingTimer);
        renderVersion++;
        renderedCards = undefined;
        observer.disconnect();
        previews.abort();
        queued = [];
        select(null);
      }
    },
    isVisible() { return visible; },
    getSelectedEntry() { return visible ? selectedEntry : null; },
    entryForElement(element) {
      return visible ? cardEntries.get(element?.closest?.('[data-favorite-key]')) || null : null;
    },
    getDragSource(hit) {
      if (!visible) return null;
      const trigger = hit.closest('.file-material-favorite-trigger');
      const card = trigger?.closest('[data-favorite-key]');
      const entry = cardEntries.get(card);
      if (!entry?.path) return null;
      const {path,name,size} = entry;
      return {element:card,preview:trigger.querySelector('.file-material-favorite-preview'),
        entries:[{path,name,size,isDirectory:false}],paths:[path]};
    },
    getVisibleEntries() { return visible ? visibleEntries.slice() : []; },
    getFacetEntries() { return visible ? facetEntries.slice() : []; },
    subscribeEntries(listener) {
      entryChanges.addEventListener('change',listener);
      return () => entryChanges.removeEventListener('change',listener);
    },
    setSearch(query) {
      const next = query.trim().toLowerCase();
      if (next !== search) {
        search = next;
        render();
      }
    },
    setFilter(predicate,sort) {
      filter = predicate;
      compare = sort;
      visibleSource = undefined;
      render();
    },
    setDisplay({view,size,fit} = {}) {
      if (view) host.dataset.favoriteView = view;
      if (fit) host.dataset.favoriteFit = fit;
      if (size && size !== currentSize && thumbnailSizes[size]) {
        currentSize = size;
        host.dataset.favoriteSize = size;
        render();
      }
    },
  };
}
