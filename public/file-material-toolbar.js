import {workspaceMaterialKind} from './asset-type-preferences.js';
import {fileMaterialPathKey,initFileMaterialRatings} from './file-material-ratings.js';

const types = [
  ['', '全部', 'grid'], ['model', '模型', 'box'], ['scene', '工程', 'folder'],
  ['material', '材质', 'stack'], ['texture', '贴图', 'picture'], ['video', '视频', 'play'],
  ['audio', '音频'], ['bim', 'BIM'], ['cad', 'CAD'], ['script', '脚本'], ['other', '其他'],
];
const sortOptions = [
  ['name:asc','名称 A–Z'], ['name:desc','名称 Z–A'], ['modified:desc','最近修改'],
  ['modified:asc','最早修改'], ['size:desc','文件从大到小'], ['size:asc','文件从小到大'],
  ['type:asc','文件类型'],
];
const ratingOptions = [[0,'所有评分'],[1,'★ 1 及以上'],[2,'★ 2 及以上'],[3,'★ 3 及以上'],[4,'★ 4 及以上'],[5,'★ 5']];
const labelOrder = new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
const countFormat = new Intl.NumberFormat('zh-CN');
const instant = value => Number.isFinite(Number(value)) ? Number(value) : (Date.parse(value) || 0);
const extensionPattern = /^[a-z0-9]{1,16}$/;
const tagKey = tag => tag.trim().toLowerCase();
const typeKeys = new Set(types.slice(1).map(([key]) => key));
const presetKey = 'nexus-file-material-filter-presets-v1';
const presetNameKey = name => name.normalize('NFC').toLowerCase();

function normalizePresetFilter(filter) {
  if (!filter || typeof filter !== 'object' || Array.isArray(filter)) return null;
  const values = (items,normalize) => Array.isArray(items)
    ? [...new Set(items.filter(value => typeof value === 'string').map(normalize).filter(Boolean))].sort() : [];
  const formats = items => values(items,value => extensionPattern.test(value.toLowerCase()) ? value.toLowerCase() : '').slice(0,96);
  const tags = items => values(items,tagKey);
  const includeTags = tags(filter.includeTags);
  const includeFormats = formats(filter.includeFormats);
  const recentOnly = filter.recentOnly === true;
  const order = typeof filter.sort === 'string' && /^(?:name|modified|created|type|size):(asc|desc)$/.test(filter.sort)
    ? filter.sort : recentOnly && filter.sort === 'recent' ? 'recent' : 'name:asc';
  const normalized = {
    kind:typeKeys.has(filter.kind) ? filter.kind : '',
    minimumRating:ratingOptions.some(([value]) => value === filter.minimumRating) ? filter.minimumRating : 0,
    includeTags,excludeTags:tags(filter.excludeTags).filter(tag => !includeTags.includes(tag)),
    includeFormats,excludeFormats:formats(filter.excludeFormats).filter(format => !includeFormats.includes(format)),
    filesOnly:filter.filesOnly === true,tagged:filter.tagged === true,recentOnly,sort:order,
    search:typeof filter.search === 'string' ? filter.search.trim().slice(0,255) : '',
  };
  return Object.entries(normalized).some(([key,value]) => key === 'sort' ? value !== 'name:asc' :
    Array.isArray(value) ? value.length > 0 : Boolean(value)) ? normalized : null;
}

function fileExtension(entry) {
  const name = entry.name || '';
  const dot = name.lastIndexOf('.');
  const parsed = (entry.ext || (dot > 0 ? name.slice(dot+1) : '')).toLowerCase();
  return extensionPattern.test(parsed) ? parsed : '';
}

function materialKind(entry,extension) {
  return typeKeys.has(entry.kind) ? entry.kind : workspaceMaterialKind(extension);
}

function matchesFacet(filter,values) {
  return (!filter.include.size || values.some(value => filter.include.has(value))) &&
    !values.some(value => filter.exclude.has(value));
}

function increment(options,key,label,count = 1) {
  const existing = options.get(key);
  if (existing) existing.count += count;
  else options.set(key,{label,count});
}

export function initFileMaterialToolbar({root,explorer,organizer,favorites,onFavoritesChange,networkPaths,searchInput,inspector,
  showJobs,showConnections,openFolder,notify,getStackSequences,setStackSequences}) {
  const doc = root.ownerDocument;
  const query = selector => root.querySelector(selector);
  const controls = attribute => new Map([...root.querySelectorAll('['+attribute+']')]
    .map(node => [node.getAttribute(attribute),node]));
  const tools = controls('data-material-tool');
  const panels = controls('data-material-panel');
  const actions = controls('data-material-action');
  const tool = name => tools.get(name);
  const typeTool = tool('type');
  const typeLabel = typeTool.querySelector('span');
  const panel = name => panels.get(name);
  const action = name => actions.get(name);
  const rateValue = query('[data-material-rate-value]');
  const search = query('[data-material-search]');
  const stackSequences = query('[data-material-stack-sequences]');
  const subfolderScope = query('[data-material-subfolder-scope]');
  const scopeToggle = subfolderScope.querySelector('[data-scope-toggle]');
  const scopeArrow = subfolderScope.querySelector('[popovertarget]');
  const depthPanel = query('#file-material-depth');
  const depthOptions = [...depthPanel.querySelectorAll('button')];
  const clearFilters = tool('clear-filters');
  const presetSection = query('[data-material-presets]');
  const presetList = query('[data-material-preset-list]');
  const presetEdit = query('[data-material-preset-edit]');
  const presetForm = query('[data-material-preset-form]');
  const presetName = presetForm.querySelector('input');
  const scopeStatus = query('[data-material-subfolders-status]');
  const scopeEmpty = root.parentElement.querySelector('[data-material-scope-empty]');
  const scopeMessage = scopeEmpty.querySelector('[data-material-scope-message]');
  const trySubfolderScope = scopeEmpty.querySelector('[data-material-try-subfolder-scope]');
  const clearScopeFilters = scopeEmpty.querySelector('[data-material-clear-scope-filters]');
  const density = query('[data-material-density]');
  const fit = query('[data-material-fit]');
  const favoriteBadge = query('[data-material-favorite-count]');
  const jobBadge = query('[data-material-job-count]');
  const views = [...root.querySelectorAll('[data-material-view]')];
  const quick = [...root.querySelectorAll('[data-material-quick-filter]')];
  const ratings = initFileMaterialRatings();
  const favoriteMetadata = new WeakMap();
  const facets = Object.fromEntries(['tag','format'].map(name => [name,{
    name, search:query('[data-material-'+name+']'), host:query('[data-material-'+name+'-options]'),
    clear:query('[data-material-clear="'+name+'"]'), include:new Set(), exclude:new Set(),
  }]));
  let kind = '';
  let minimumRating = 0;
  let sort = 'name:asc';
  let favoritesSelected = false;
  let favoritesSearch = '';
  let favoriteCount;
  let recentOnly = false;
  let favoriteSort;
  let favoriteDisplay;
  let visible = false;
  let directory;
  let directoryAddress;
  let generation = 0;
  let selectedForRating = null;
  let currentView = 'grid';
  let scopeBusy = false;
  let scopeTimer;
  let presets = [];
  let pendingPresetSearch;

  const checked = name => quick.find(button => button.dataset.materialQuickFilter === name)?.getAttribute('aria-pressed') === 'true';
  const hasTagFilter = () => checked('tagged') || facets.tag.include.size > 0 || facets.tag.exclude.size > 0;
  const canUsePresets = () => directory && !favorites.isVisible();
  const pressed = (button,value) => button.setAttribute('aria-pressed',String(Boolean(value)));
  const selectedFile = () => {
    if (favorites.isVisible()) return favorites.getSelectedEntry()?.path || null;
    const selection = explorer.getSelectedEntries();
    return selection.length === 1 && !selection[0].isDirectory ? selection[0].path : null;
  };
  function closePanel(name) {
    if (panel(name).matches(':popover-open')) panel(name).hidePopover();
  }
  function markFilters() {
    const flags = {type:kind, tag:facets.tag.include.size || facets.tag.exclude.size,
      rating:minimumRating, format:facets.format.include.size || facets.format.exclude.size,
      sort:sort !== 'name:asc', search:search.value.trim(), 'more-filters':quick.some(button => button.getAttribute('aria-pressed') === 'true')};
    for (const [name,value] of Object.entries(flags)) tool(name).classList.toggle('is-active',Boolean(value));
    clearFilters.hidden = !(flags.type || flags.tag || flags.rating || flags.format || flags.search || flags['more-filters'] || recentOnly);
    const chosenType = kind && types.find(([key]) => key === kind)?.[1];
    const label = chosenType ? '类型 · '+chosenType : '类型';
    if (typeTool.title !== label) {
      typeLabel.textContent = chosenType || '类型';
      typeTool.title = label;
      typeTool.setAttribute('aria-label', label);
    }
    pressed(tool('favorites'),favoritesSelected);
    pressed(tool('recent'),recentOnly);
    if (canUsePresets() && panel('more-filters').matches(':popover-open')) refreshPresetControls();
  }
  function updateAvailable() {
    for (const name of ['type','rating','format','sort','search','view']) tool(name).disabled = !directory && !favoritesSelected;
    tool('recent').disabled = !directory;
    presetSection.hidden = !canUsePresets();
    renderMaterialScope();
    action('open-folder').disabled = !directory || favoritesSelected;
    action('select-visible').disabled = !directory || favoritesSelected;
  }
  function renderMaterialScope() {
    const browsing = visible && !favorites.isVisible();
    const state = explorer.getMaterialScopeState?.();
    const pending = browsing && Boolean(state?.pending);
    const canInclude = explorer.canMaterialIncludeSubfolders?.() ?? Boolean(directory);
    const includeSubfolders = explorer.getMaterialIncludeSubfolders?.() ?? false;
    pressed(stackSequences,getStackSequences());
    stackSequences.disabled = !browsing || !directory;
    const depth = String(explorer.getMaterialSubfolderDepth?.() ?? '');
    const label = depth ? '含 ' + depth + ' 层' : '全部层级';
    scopeToggle.textContent = includeSubfolders ? label : '本层';
    scopeToggle.title = includeSubfolders ? '切换为仅本层' : '切换为' + label;
    scopeToggle.setAttribute('aria-label',scopeToggle.textContent + '，' + scopeToggle.title);
    pressed(scopeToggle,includeSubfolders);
    for (const button of depthOptions) pressed(button,button.value === (includeSubfolders ? depth : 'current'));
    subfolderScope.toggleAttribute('data-recursive',includeSubfolders);
    subfolderScope.hidden = !browsing || !canInclude;
    scopeToggle.disabled = scopeArrow.disabled = subfolderScope.hidden || pending;
    if (scopeArrow.disabled && depthPanel.matches(':popover-open')) depthPanel.hidePopover();
    if (pending !== scopeBusy) {
      scopeBusy = pending;
      clearTimeout(scopeTimer);
      if (pending) scopeTimer = setTimeout(() => {
        scopeStatus.textContent = '读取中…';
        scopeStatus.hidden = false;
      },150);
      else {
        scopeStatus.hidden = true;
        scopeStatus.textContent = '';
      }
    }
    const hasFilters = kind || minimumRating || recentOnly || searchInput.value.trim() ||
      quick.some(button => button.getAttribute('aria-pressed') === 'true') ||
      Object.values(facets).some(facet => facet.include.size || facet.exclude.size);
    const empty = browsing && !pending && state?.files === 0 && (includeSubfolders || hasFilters);
    scopeEmpty.hidden = !empty;
    if (!empty) return;
    const partialMessage = includeSubfolders ? '已读取的范围内没有匹配素材，部分子文件夹未读取。' : '已读取的范围内没有匹配的素材。';
    const message = state.partial ? partialMessage
      : !includeSubfolders ? '本层没有符合当前筛选的素材。'
        : hasFilters ? '当前筛选下没有匹配的素材。' : '当前目录及子文件夹中没有素材。';
    if (scopeMessage.textContent !== message) scopeMessage.textContent = message;
    trySubfolderScope.hidden = includeSubfolders || !canInclude || !state.hasSubfolders;
    clearScopeFilters.hidden = !hasFilters;
  }
  async function changeSubfolderScope(value) {
    if (!explorer.setMaterialScope(value !== 'current',value)) return;
    renderMaterialScope();
    await updatePathFilter();
  }
  function element(tag,className,content) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  }
  function icon(name) {
    const svg = doc.createElementNS('http://www.w3.org/2000/svg','svg');
    const use = doc.createElementNS(svg.namespaceURI,'use');
    use.setAttribute('href','#i-'+name);
    svg.setAttribute('aria-hidden','true');
    svg.append(use);
    return svg;
  }
  function option(label) {
    const button = element('button','asset-filter-option');
    button.type = 'button';
    button.append(element('span','asset-filter-label',label));
    return button;
  }
  function readPresets() {
    try {
      const stored = JSON.parse(doc.defaultView.localStorage.getItem(presetKey));
      if (!Array.isArray(stored)) return [];
      const names = new Set();
      const loaded = [];
      for (const item of stored) {
        if (typeof item?.name !== 'string') continue;
        const name = item.name.trim().slice(0,40);
        const key = presetNameKey(name);
        const filter = normalizePresetFilter(item.filter);
        if (!name || names.has(key) || !filter) continue;
        names.add(key);
        loaded.push({name,filter});
      }
      return loaded;
    } catch { return []; }
  }
  function writePresets(next) {
    try { doc.defaultView.localStorage.setItem(presetKey,JSON.stringify(next)); }
    catch { notify('无法在此设备保存常用筛选'); return false; }
    presets = next;
    return true;
  }
  function currentPresetFilter() {
    const order = explorer.getMaterialSort();
    return normalizePresetFilter({kind,minimumRating,recentOnly,
      sort:order.temporary && recentOnly ? 'recent' : sortKey(order),search:searchInput.value,
      includeTags:[...facets.tag.include],excludeTags:[...facets.tag.exclude],
      includeFormats:[...facets.format.include],excludeFormats:[...facets.format.exclude],
      filesOnly:checked('files-only'),tagged:checked('tagged')});
  }
  function refreshPresetControls() {
    const current = currentPresetFilter();
    presetEdit.disabled = !current;
    presetEdit.title = current ? '' : '先设置筛选条件或排序';
    const signature = JSON.stringify(current);
    for (const [index,row] of [...presetList.children].entries()) {
      pressed(row.firstElementChild,JSON.stringify(presets[index].filter) === signature);
    }
  }
  function revealPresetForm(visible) {
    presetEdit.hidden = visible;
    presetForm.hidden = !visible;
    presetForm.reset();
    presetName.setCustomValidity('');
    if (visible) presetName.focus({preventScroll:true});
  }
  function renderPresets() {
    presetList.replaceChildren(...presets.map(preset => {
      const row = element('div','asset-filter-menu-row');
      const apply = option(preset.name);
      apply.title = '应用「'+preset.name+'」';
      apply.addEventListener('click',() => applyPreset(preset.filter));
      const remove = element('button','asset-filter-pin');
      remove.type = 'button';
      remove.title = '移除「'+preset.name+'」';
      remove.setAttribute('aria-label',remove.title);
      remove.append(icon('trash'));
      remove.addEventListener('click',() => {
        if (!writePresets(presets.filter(item => item !== preset))) return;
        const index = [...presetList.children].indexOf(row);
        renderPresets();
        const target = presetList.children[Math.min(index,presets.length-1)]?.firstElementChild ||
          (presetEdit.disabled || presetEdit.hidden ? quick[0] : presetEdit);
        target.focus({preventScroll:true});
      });
      row.append(apply,remove);
      return row;
    }));
    refreshPresetControls();
  }
  function applyPreset(filter) {
    if (!canUsePresets()) return;
    kind = filter.kind;
    minimumRating = filter.minimumRating;
    facets.tag.include = new Set(filter.includeTags);
    facets.tag.exclude = new Set(filter.excludeTags);
    facets.format.include = new Set(filter.includeFormats);
    facets.format.exclude = new Set(filter.excludeFormats);
    for (const button of quick) pressed(button,filter[button.dataset.materialQuickFilter === 'files-only' ? 'filesOnly' : 'tagged']);
    recentOnly = filter.recentOnly;
    const order = explorer.getMaterialSort();
    if (filter.sort === 'recent') explorer.setMaterialRecentSort(true);
    else if (order.temporary || filter.sort !== sortKey(order)) {
      const [field,direction] = filter.sort.split(':');
      explorer.applyMaterialSort({sortBy:field === 'modified' ? 'date' : field,descending:direction === 'desc'},{refresh:false});
    }
    syncSort();
    search.value = filter.search;
    pendingPresetSearch = filter.search;
    refreshFilter();
    closePanel('more-filters');
    tool('more-filters').focus({preventScroll:true});
  }
  function renderChoices(name,values,selected,apply) {
    const host = query('[data-material-'+name+']');
    const options = values.map(([key,label,glyph,count]) => {
      const button = option(label);
      button.dataset.materialChoice = key;
      pressed(button,selected === key);
      if (name === 'type') button.prepend(glyph ? icon(glyph) : element('span'));
      if (count != null) button.append(element('span','asset-filter-count',countFormat.format(count)));
      button.addEventListener('click',() => {
        closePanel(name);
        tool(name).focus({preventScroll:true});
        apply(key);
      });
      return button;
    });
    const focused = host.contains(doc.activeElement) ? doc.activeElement.dataset.materialChoice : null;
    host.replaceChildren(...options);
    options.find(button => button.dataset.materialChoice === focused)?.focus({preventScroll:true});
  }
  function metadata(entry) {
    let value = favoriteMetadata.get(entry);
    if (!value) {
      const extension = fileExtension(entry);
      value = {extension,kind:materialKind(entry,extension),formats:[extension]};
      favoriteMetadata.set(entry,value);
    }
    return value;
  }
  function favoriteTagLabels(entry) {
    return [...(entry.tags || []),...organizer.getLocalTags(entry.path),...organizer.getLocalTags(entry.canonicalPath)];
  }
  function matchesFavorite(entry,omit,tagged) {
    const details = metadata(entry);
    if ((omit !== 'type' && kind && details.kind !== kind) ||
        (omit !== 'format' && !matchesFacet(facets.format,details.formats)) ||
        (minimumRating && Math.max(ratings.get(entry.path),ratings.get(entry.canonicalPath),entry.rating || 0) < minimumRating)) return false;
    if (!tagged && (omit === 'tag' || !facets.tag.include.size && !facets.tag.exclude.size)) return true;
    const tags = favoriteTagLabels(entry).map(tagKey);
    return (!tagged || tags.length > 0) && (omit === 'tag' || matchesFacet(facets.tag,tags));
  }
  function favoriteFacetEntries(omit) {
    const tagged = checked('tagged');
    return (favorites.getFacetEntries?.() || favorites.getVisibleEntries()).filter(entry => matchesFavorite(entry,omit,tagged));
  }
  function countEntries(omit) {
    if (favorites.isVisible()) {
      return favoriteFacetEntries(omit).map(entry => {
        const {kind,extension} = metadata(entry);
        return [kind, extension, 1];
      });
    }
    const counts = explorer.getMaterialFormatCounts?.();
    if (counts) return Object.entries(counts).map(([extension,count]) => [workspaceMaterialKind(extension),extension,count]);
    return (explorer.getVisibleFileEntries?.() || []).map(entry => {
      const extension = fileExtension(entry);
      return [workspaceMaterialKind(extension), extension, 1];
    });
  }
  function renderTypes() {
    const totals = new Map();
    for (const [category,extension,count] of countEntries('type')) {
      if (!matchesFacet(facets.format,[extension])) continue;
      totals.set(category,(totals.get(category) || 0) + count);
      totals.set('',(totals.get('') || 0) + count);
    }
    renderChoices('type',types.map(([key,label,glyph]) => [key,label,glyph,totals.get(key) || 0]),kind,value => {
      kind = value;
      refreshFilter();
    });
  }
  function renderRatings() {
    renderChoices('rating',ratingOptions,minimumRating,value => {
      minimumRating = value;
      refreshFilter();
    });
  }
  function renderSort() {
    renderChoices('sort',sortOptions,sort,value => {
      sort = value;
      applySort();
    });
  }
  function facetMode(facet,key) {
    if (facet.include.has(key)) return 'include';
    if (facet.exclude.has(key)) return 'exclude';
    return 'neutral';
  }
  function toggleFacet(facet,key,exclude) {
    const selected = exclude ? facet.exclude : facet.include;
    const other = exclude ? facet.include : facet.exclude;
    if (selected.has(key)) selected.delete(key);
    else if (selected.size < (facet.name === 'format' ? 96 : Infinity)) {
      other.delete(key);
      selected.add(key);
    }
    renderFacet(facet);
    refreshFilter();
  }
  function renderFacet(facet) {
    const options = new Map();
    if (facet.name === 'format') {
      for (const [category,extension,count] of countEntries('format')) {
        if (extension && (!kind || kind === category)) increment(options,extension,extension.toUpperCase(),count);
      }
    } else {
      const favoriteView = favorites.isVisible();
      const entries = favoriteView ? favoriteFacetEntries('tag') : directoryTagEntries;
      for (const entry of entries) {
        if (!favoriteView) {
          const extension = fileExtension(entry);
          if (kind && materialKind(entry,extension) !== kind || !matchesFacet(facets.format,[extension])) continue;
        }
        const tags = new Map((favoriteView ? favoriteTagLabels(entry) : entry.tags || []).map(label => [tagKey(label),label]));
        for (const [key,label] of tags) if (key) increment(options,key,label);
      }
    }
    for (const key of [...facet.include,...facet.exclude]) {
      if (!options.has(key)) increment(options,key,facet.name === 'format' ? key.toUpperCase() : key,0);
    }
    const term = facet.search.value.trim().toLowerCase();
    const filter = facet.name === 'format' ? term.replace(/^\./,'') : term;
    const focused = facet.host.contains(doc.activeElement) ? doc.activeElement.dataset.materialFacetValue : null;
    const rows = [...options].filter(([key]) => key.includes(filter)).sort(([,a],[,b]) => labelOrder.compare(a.label,b.label))
      .map(([key,{label,count}]) => {
        const button = option(label);
        const mode = facetMode(facet,key);
        button.dataset.materialFacetValue = key;
        button.dataset.mode = mode;
        button.setAttribute('aria-label',label + '，' + countFormat.format(count) + ' 项' +
          (mode === 'include' ? '，已包含' : mode === 'exclude' ? '，已排除' : ''));
        const mark = element('span','asset-filter-mark',mode === 'exclude' ? '−' : undefined);
        mark.setAttribute('aria-hidden','true');
        if (mode === 'include') mark.append(icon('check'));
        button.prepend(mark);
        button.append(element('span','asset-filter-count',countFormat.format(count)));
        return button;
      });
    facet.host.replaceChildren(...(rows.length ? rows : [element('p','asset-filter-empty',
      filter ? '没有匹配的选项' : '当前没有可用选项')]));
    rows.find(row => row.dataset.materialFacetValue === focused)?.focus({preventScroll:true});
    facet.clear.disabled = !facet.include.size && !facet.exclude.size;
  }
  function refreshOpenFilters() {
    if (panel('type').matches(':popover-open')) renderTypes();
    for (const facet of Object.values(facets)) if (panel(facet.name).matches(':popover-open')) renderFacet(facet);
  }
  function updateFavoritesFilter() {
    const [field,direction] = sort.split(':');
    const sign = direction === 'desc' ? -1 : 1;
    const tagged = checked('tagged');
    favorites.setFilter(entry => matchesFavorite(entry,null,tagged),(left,right) => {
      const name = labelOrder.compare(left.name,right.name);
      const comparison = field === 'size' ? (left.size || 0) - (right.size || 0)
        : field === 'modified' ? instant(left.modified) - instant(right.modified)
        : field === 'type' ? labelOrder.compare(metadata(left).extension,metadata(right).extension) : name;
      return sign * comparison || name;
    });
  }
  async function aliases() {
    if (!directory) return [];
    const current = directory;
    directoryAddress ??= Promise.resolve().then(() => networkPaths([current])).then(values => values?.[0]).catch(() => null);
    const network = await directoryAddress;
    return [...new Set([current,network].map(fileMaterialPathKey).filter(Boolean))];
  }
  function materialDepth() {
    return explorer.getMaterialIncludeSubfolders?.() ? explorer.getMaterialSubfolderDepth?.() ?? Infinity : 0;
  }
  function pathInDirectory(source,roots,depth) {
    const key = fileMaterialPathKey(source);
    const base = roots.find(root => key.startsWith(root+'/'));
    if (!base) return null;
    const suffix = source.replaceAll('\\','/').slice(base.length+1);
    if (suffix.split('/').length - 1 > depth) return null;
    return directory.replace(/[\\/]+$/,'') + '\\' + suffix.replaceAll('/','\\');
  }
  function scopedTagEntries(roots) {
    const depth = materialDepth();
    const known = new Map();
    for (const record of organizer.getTagEntries()) {
      const path = pathInDirectory(record.path,roots,depth);
      if (!path) continue;
      const key = fileMaterialPathKey(path);
      const stored = known.get(key);
      known.set(key,{path,tags:stored ? [...new Set([...stored.tags,...record.tags])] : record.tags});
    }
    return known;
  }
  let directoryTagEntries = [];
  async function refreshTagChoices() {
    if (favorites.isVisible()) return renderFacet(facets.tag);
    const opened = directory;
    const roots = await aliases();
    if (opened !== directory || favorites.isVisible()) return;
    const filter = searchInput.value.trim().toLowerCase();
    directoryTagEntries = [...scopedTagEntries(roots).values()]
      .map(record => ({...record,name:record.path.split(/[\\/]/).at(-1)}))
      .filter(record => !filter || record.name.toLowerCase().includes(filter));
    if (panel('tag').matches(':popover-open')) renderFacet(facets.tag);
  }
  async function updatePathFilter() {
    const request = ++generation;
    markFilters();
    if (favorites.isVisible()) return updateFavoritesFilter();
    if (!visible || !directory) return;
    const options = {recentOnly,filesOnly:checked('files-only'),kind,
      includeFormats:[...facets.format.include].sort(),excludeFormats:[...facets.format.exclude].sort()};
    const showMatching = paths => {
      options.searchQuery = pendingPresetSearch;
      pendingPresetSearch = undefined;
      return explorer.setMaterialSelectionFilter(paths,options);
    };
    const tagged = checked('tagged');
    const taggedFilter = hasTagFilter();
    if (!taggedFilter && !minimumRating) {
      await showMatching(undefined);
      return;
    }
    const roots = await aliases();
    if (request !== generation) return;
    const depth = materialDepth();
    const known = taggedFilter ? scopedTagEntries(roots) : new Map();
    const rated = new Map(minimumRating ? ratings.entries().filter(entry => entry.rating >= minimumRating)
      .flatMap(entry => {
        const path = pathInDirectory(entry.path,roots,depth);
        return path ? [[fileMaterialPathKey(path),path]] : [];
      }) : []);
    // An exclusion-only tag filter also matches files without metadata.
    const requiresTagged = tagged || facets.tag.include.size;
    const candidates = minimumRating ? rated : new Map([...known].map(([key,entry]) => [key,entry.path]));
    const matched = [...candidates].filter(([key]) => {
      const tags = known.get(key)?.tags.map(tagKey) || [];
      return (!requiresTagged || tags.length > 0) && matchesFacet(facets.tag,tags);
    }).map(([,path]) => path);
    if (!minimumRating && !requiresTagged) {
      options.excludePaths = [...known.values()].filter(entry => !matchesFacet(facets.tag,entry.tags.map(tagKey))).map(entry => entry.path);
      await showMatching(undefined);
    } else await showMatching(matched);
  }
  const refreshFilter = () => { void updatePathFilter().catch(notify); };
  function renderMetadata() {
    const snapshot = organizer.getSnapshot();
    if (!favorites.isVisible()) {
      const known = favoriteCount ?? snapshot?.files?.filter(record => record.favorite).length;
      favoriteBadge.textContent = known == null ? '' : String(known);
    }
    if (panel('tag').matches(':popover-open')) void refreshTagChoices();
    if (hasTagFilter()) refreshFilter();
  }
  function renderRating() {
    const path = selectedFile();
    if (path === selectedForRating) return;
    selectedForRating = path;
    rateValue.disabled = action('rate-selection').disabled = !path;
    rateValue.value = String(path ? ratings.get(path) : 0);
    if (path) void networkPaths([path]).then(items => {
      if (selectedForRating === path && items?.[0]) rateValue.value = String(ratings.get(items[0]) || ratings.get(path));
    }).catch(() => {});
  }
  function stateChanged() {
    if (!visible) return;
    syncSort();
    const next = explorer.getCurrentDirectory();
    if (directory !== next) {
      directory = next;
      pendingPresetSearch = undefined;
      directoryAddress = null;
      directoryTagEntries = [];
      updateAvailable();
      refreshFilter();
      if (panel('view').matches(':popover-open')) syncDisplay();
      if (panel('tag').matches(':popover-open')) void refreshTagChoices();
    } else renderMaterialScope();
    renderRating();
    if (!panel('search').matches(':popover-open')) {
      search.value = favorites.isVisible() ? favoritesSearch : pendingPresetSearch ?? searchInput.value;
      markFilters();
    }
  }
  function syncSort() {
    if (favorites.isVisible()) {
      sort = favoriteSort;
      return;
    }
    sort = sortKey(explorer.getMaterialSort());
  }
  function sortKey({sortBy,descending}) {
    return (sortBy === 'date' ? 'modified' : sortBy) + ':' + (descending ? 'desc' : 'asc');
  }
  function applySort() {
    const [field,direction] = sort.split(':');
    markFilters();
    if (favorites.isVisible()) {
      favoriteSort = sort;
      return updateFavoritesFilter();
    }
    void explorer.applyMaterialSort({sortBy:field === 'modified' ? 'date' : field,descending:direction === 'desc'});
  }
  function setSearch() {
    pendingPresetSearch = undefined;
    if (favorites.isVisible()) {
      favoritesSearch = search.value;
      favorites.setSearch(search.value);
    } else if (searchInput.value !== search.value) explorer.setDirectorySearch(search.value);
    markFilters();
  }
  function setRecent(next) {
    if (recentOnly === next) return;
    recentOnly = next;
    explorer.setMaterialRecentSort(next);
    syncSort();
    refreshFilter();
  }
  function syncDisplay() {
    const current = favorites.isVisible() ? favoriteDisplay : explorer.getMaterialDisplay();
    currentView = current.view;
    density.value = current.size;
    fit.value = current.fit;
    for (const button of views) pressed(button,button.dataset.materialView === currentView);
  }
  function setView(next) {
    currentView = next;
    for (const button of views) pressed(button,button.dataset.materialView === next);
    const display = {view:next,size:density.value,fit:fit.value};
    if (favorites.isVisible()) {
      favoriteDisplay = display;
      favorites.setDisplay(display);
    } else explorer.setMaterialDisplay(display);
  }
  function setFavorites(next) {
    if (favoritesSelected === next) return;
    pendingPresetSearch = undefined;
    favoritesSelected = next;
    if (next) {
      setRecent(false);
      favoriteSort ??= sort;
      favoriteDisplay ??= explorer.getMaterialDisplay();
      favorites.setDisplay(favoriteDisplay);
    }
    favorites.setVisible(visible && next);
    onFavoritesChange(favorites.isVisible());
    selectedForRating = undefined;
    updateAvailable();
    stateChanged();
    refreshFilter();
  }

  for (const [name,render] of Object.entries({type:renderTypes,rating:renderRatings,sort:renderSort})) {
    panel(name).addEventListener('beforetoggle',event => { if (event.newState === 'open') render(); });
    panel(name).addEventListener('toggle',event => {
      if (event.newState === 'open') panel(name).querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
    });
  }
  panel('more-filters').addEventListener('beforetoggle',event => {
    if (event.newState === 'closed') revealPresetForm(false);
    else if (canUsePresets()) {
      presets = readPresets();
      renderPresets();
    }
  });
  presetEdit.addEventListener('click',() => revealPresetForm(true));
  query('[data-material-preset-cancel]').addEventListener('click',() => {
    revealPresetForm(false);
    (presetEdit.disabled ? quick[0] : presetEdit).focus({preventScroll:true});
  });
  presetName.addEventListener('input',() => presetName.setCustomValidity(''));
  presetForm.addEventListener('submit',event => {
    event.preventDefault();
    if (!canUsePresets()) return;
    const name = presetName.value.trim();
    const duplicate = presets.some(preset => presetNameKey(preset.name) === presetNameKey(name));
    if (!name || duplicate) {
      presetName.setCustomValidity(duplicate ? '已存在同名筛选' : '请输入筛选名称');
      presetName.reportValidity();
      return;
    }
    const filter = currentPresetFilter();
    if (!filter || !writePresets([...presets,{name,filter}])) return;
    revealPresetForm(false);
    renderPresets();
    presetList.lastElementChild.firstElementChild.focus({preventScroll:true});
  });
  panel('tag').addEventListener('toggle',event => {
    if (event.newState === 'open') void refreshTagChoices();
  });
  for (const facet of Object.values(facets)) {
    panel(facet.name).addEventListener('beforetoggle',event => {
      if (event.newState !== 'open') return;
      facet.search.value = '';
      renderFacet(facet);
    });
    facet.search.addEventListener('input',() => renderFacet(facet));
    for (const eventName of ['click','contextmenu','keydown']) {
      facet.host.addEventListener(eventName,event => {
        if (eventName === 'keydown' && (event.key !== 'Enter' || !event.shiftKey)) return;
        const button = event.target.closest('[data-material-facet-value]');
        if (!button) return;
        event.preventDefault();
        toggleFacet(facet,button.dataset.materialFacetValue,eventName !== 'click');
      });
    }
    facet.clear.addEventListener('click',() => {
      facet.include.clear();
      facet.exclude.clear();
      renderFacet(facet);
      facet.search.focus({preventScroll:true});
      refreshFilter();
    });
  }
  facets.format.search.addEventListener('keydown',event => {
    if (event.key !== 'Enter') return;
    const extension = event.currentTarget.value.trim().toLowerCase().replace(/^\./,'');
    if (!extensionPattern.test(extension)) return;
    event.preventDefault();
    if (!facets.format.include.has(extension)) toggleFacet(facets.format,extension,false);
  });
  stackSequences.addEventListener('click',() => {
    try { setStackSequences(!getStackSequences()); }
    catch (failure) { notify(failure); }
    renderMaterialScope();
  });
  scopeToggle.addEventListener('click',() => {
    const value = explorer.getMaterialIncludeSubfolders() ? 'current' : String(explorer.getMaterialSubfolderDepth() ?? '');
    void changeSubfolderScope(value).catch(notify);
  });
  for (const button of depthOptions) button.addEventListener('click',() => {
    depthPanel.hidePopover();
    void changeSubfolderScope(button.value).catch(notify);
  });
  depthPanel.addEventListener('toggle',() => {
    if (depthPanel.matches(':popover-open')) depthPanel.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
  });
  depthPanel.addEventListener('keydown',event => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    event.stopPropagation();
    const index = depthOptions.indexOf(doc.activeElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    depthOptions[(index + step + depthOptions.length) % depthOptions.length].focus();
  });
  trySubfolderScope.addEventListener('click',() => {
    const currentDirectory = directory;
    const returnFocus = doc.activeElement === trySubfolderScope;
    void changeSubfolderScope('1').catch(notify).finally(() => {
      if (returnFocus && directory === currentDirectory &&
          (doc.activeElement === trySubfolderScope || doc.activeElement === doc.body)) {
        scopeToggle.focus({preventScroll:true});
      }
    });
  });
  for (const button of quick) button.addEventListener('click',() => {
    pressed(button,button.getAttribute('aria-pressed') !== 'true');
    refreshFilter();
  });
  search.addEventListener('input',setSearch);
  search.addEventListener('keydown',event => {
    if (event.key === 'Enter') { event.preventDefault(); closePanel('search'); }
  });
  tool('search').addEventListener('click',() => { search.value = favorites.isVisible() ? favoritesSearch : searchInput.value; });
  tool('favorites').addEventListener('click',() => setFavorites(!favoritesSelected));
  tool('recent').addEventListener('click',() => { if (favoritesSelected) setFavorites(false); setRecent(!recentOnly); });
  tool('jobs').addEventListener('click',showJobs);
  tool('info').addEventListener('click',inspector.toggle);
  tool('connections').addEventListener('click',showConnections);
  panel('view').addEventListener('beforetoggle',event => { if (event.newState === 'open') syncDisplay(); });
  for (const button of views) button.addEventListener('click',() => setView(button.dataset.materialView));
  for (const select of [density,fit]) select.addEventListener('change',() => setView(currentView));
  action('edit-tags').addEventListener('click',() => { closePanel('tag'); organizer.show('tags'); });
  action('show-favorites').addEventListener('click',() => { closePanel('more'); organizer.show('favorites'); });
  action('select-visible').addEventListener('click',() => { closePanel('more'); explorer.selectVisibleMaterialRows(); });
  action('open-folder').addEventListener('click',() => { closePanel('more'); if (directory) openFolder(directory); });
  action('rate-selection').addEventListener('click',async () => {
    const path = selectedFile();
    if (!path) return;
    const value = Number(rateValue.value);
    const [network] = await networkPaths([path]).catch(() => []);
    if (selectedFile() !== path) return;
    try {
      ratings.set(network || path,value);
      if (network && fileMaterialPathKey(network) !== fileMaterialPathKey(path)) ratings.set(path,0);
      closePanel('rating');
    } catch (failure) { notify(failure); }
  });
  function resetFilters() {
    pendingPresetSearch = undefined;
    kind = search.value = '';
    minimumRating = 0;
    for (const facet of Object.values(facets)) {
      facet.include.clear();
      facet.exclude.clear();
    }
    for (const button of quick) pressed(button,false);
    setRecent(false);
    setSearch();
    refreshFilter();
    closePanel('more-filters');
  }
  clearFilters.addEventListener('click',() => {
    if (doc.activeElement === clearFilters) (tool('type').disabled ? tool('tag') : tool('type')).focus({preventScroll:true});
    resetFilters();
  });
  action('reset').addEventListener('click',resetFilters);
  clearScopeFilters.addEventListener('click',resetFilters);
  if (inspector.pane) new MutationObserver(() => pressed(tool('info'),!inspector.pane.hidden))
    .observe(inspector.pane,{attributes:true,attributeFilter:['hidden']});
  ratings.subscribe(() => { if (minimumRating) refreshFilter(); });
  organizer.subscribe(renderMetadata);
  favorites.subscribeEntries?.(refreshOpenFilters);
  explorer.subscribeMaterialFacets?.(refreshOpenFilters);
  explorer.subscribeMaterialScope?.(renderMaterialScope);
  renderMetadata();
  return {
    stateChanged,setFavorites,
    setFavoriteCount(count) {
      favoriteCount = count;
      favoriteBadge.textContent = count == null ? '' : String(count);
    },
    setJobCount(count) {
      const button = tool('jobs');
      const label = count ? `导入任务 · ${count} 个进行中` : '导入任务';
      if (button.title === label) return;
      jobBadge.textContent = count ? String(count) : '';
      button.title = label;
      button.setAttribute('aria-label',label);
    },
    setVisible(value) {
      if (value === visible) return;
      visible = value;
      favorites.setVisible(value && favoritesSelected);
      onFavoritesChange(favorites.isVisible());
      renderMaterialScope();
      if (!value) {
        generation++;
        pendingPresetSearch = undefined;
        for (const popup of root.querySelectorAll('[popover]:popover-open')) popup.hidePopover();
        return;
      }
      directory = undefined;
      selectedForRating = undefined;
      stateChanged();
      updateAvailable();
    },
    setConnections(count) {
      query('[data-material-connection-count]').textContent = String(count);
      const label = 'DCC 连接中心，'+count+' 个创作工具实例在线';
      tool('connections').title = label;
      tool('connections').setAttribute('aria-label',label);
      tool('connections').classList.toggle('is-active',count > 0);
    },
  };
}
