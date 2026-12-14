import {MeshPreview} from './preview.js';
import {applyTeamFolderVisibility, buildFolderTree, createFolderMatcher, filterFolderTree, findFolder, folderAncestors, mergedTeamFolderMap, rebaseMergedTeamFolder, relativeAssetPath, restoreLinkedTeamFolders} from './folders.js';
import {initWorkspaceDrag} from './workspace-drag.js';
import {initWorkspaceLayout} from './workspace-layout.js';
import {initWorkspaceLayoutPresets} from './workspace-layout-presets.js';
import {initSidebarZones} from './sidebar-zones.js';
import {initWorkspaceNavigation, normalizeAssetSearchScope} from './workspace-navigation.js';
import {initAssetCompare} from './asset-compare.js';
import {initAssetRepresentationStatus} from './asset-representation-status.js';
import {initAssetRecycle} from './asset-recycle.js';
import {initDuplicateReview} from './duplicate-review.js';
import {initSmartMapKeywords, storedMapKeywords} from './c4d-map-keywords.js';
import {initC4dImportPreferences} from './c4d-import-preferences.js';
import {initThumbnailCacheLimit} from './thumbnail-cache-limit.js';
import {initC4dDropImport, isC4dSceneAsset} from './c4d-drop-import.js';
import {buildTagTree, matchesTag, suggestAssetTags} from './asset-tags.js';
import {initAssetAI} from './asset-ai.js';
import {initWorkspacePicker, workspaceOpeningView} from './workspace-picker.js';
import {initFolderBrowser} from './folder-browser.js';
import {initAssetFolderHistory, matchFolderAddress} from './folder-address.js';
import {initLocalExplorer} from './local-explorer.js';
import {initExplorerAssetReferences} from './local-explorer-asset-references.js';
import {explorerPathFormats,formatExplorerPaths} from './local-explorer-path-format.js';
import {explorerC4dProjectMenu,initExplorerC4dSend} from './local-explorer-c4d-send.js';
import {initExplorerIndexedRecovery} from './local-explorer-indexed-recovery.js';
import {initProjectDependencies} from './project-dependencies.js';
import {initProjectCleanup} from './project-cleanup.js';
import {isExplorerRenderFrame} from './local-explorer-render-sequences.js';
import {initRenderSequenceViewer} from './render-sequence-viewer.js';
import {initRenderSequenceExport} from './render-sequence-export.js';
import {initExrChannelViewer} from './exr-channel-viewer.js';
import {initFolderSystemIntegration} from './folder-system-integration.js';
import {initFolderContext} from './folder-context.js';
import {initFolderAppearance} from './folder-appearance.js';
import {initDccConnections} from './dcc-connections.js';
import {initCloudMounts} from './cloud-mounts.js';
import {initBaiduCloud} from './baidu-cloud.js';
import {initScreenshotCover} from './screenshot-cover.js';
import {assetFilename, assetKindLabels as kinds, initQuickFilters, isRecentlyAdded, summarizeQuickFilters} from './quick-filters.js';
import {initAssetTypePreferences} from './asset-type-preferences.js';
import {initAssetFilterToolbar} from './asset-filter-toolbar.js';
import {initAssetFileCheck} from './asset-file-check.js';
import {assetFormatGroup,assetFormatGroups,retainAssetOrder} from './asset-browse-options.js';
import {createAssetSearchLocations} from './asset-search-locations.js';
import {initRuntimeLog} from './runtime-log.js';
import {initWorkspaceGuide} from './workspace-guide.js';
import {initFormatHelp} from './format-help.js';
import {initAssetEmptySearch} from './asset-empty-search.js';
import {initWorkspaceSettingsSearch} from './workspace-settings-search.js';
import {initTeamCacheSettings} from './team-cache-settings.js';
import {initVideoHoverPreview} from './video-hover-preview.js';
import {initVideoControls} from './video-controls.js';
import {initVideoFraming} from './video-framing.js';
import {initVideoRangeLoop} from './video-range-loop.js';
import {initVideoClipExport} from './video-clip-export.js';
import {initVideoCardDurations} from './video-card-durations.js';
import {initTeamAssetMessages} from './team-asset-messages.js';
import {initTeamOrganization} from './team-organization.js';
import {initNexusUpdater} from './nexus-updater.js';
import {initNexusReleaseNotes} from './nexus-release-notes.js';
import {initBrowserCapture} from './browser-capture.js';
import {initWorkspaceTabs} from './workspace-tabs.js';
import {initWorkspaceTabManagement} from './workspace-tab-management.js';
import {initWorkspaceTabOverview} from './workspace-tab-overview.js';
import {initAssetMasonry} from './asset-masonry.js';
import {initQuickImagePreview} from './quick-image-preview.js';
import {initFileTeamOrganizer} from './file-team-organizer.js';
import {initFileMaterialBulk} from './file-material-bulk.js';
import {initFileMaterialToolbar} from './file-material-toolbar.js';
import {initFileMaterialVideo,isFileMaterialVideo} from './file-material-video.js';
import {initFileMaterialFavorites} from './file-material-favorites.js';
import {initQuickMeshTools} from './quick-mesh-tools.js';
import {contactSheetLimit,initAssetContactSheet} from './asset-contact-sheet.js';
import {initWindowControls} from './window-controls.js';
import {initExplorerFileDrop} from './local-explorer-drop.js';
import {initExplorerTransfers} from './local-explorer-transfers.js';
import {initExplorerColumns} from './local-explorer-columns.js';
import {initExplorerContextMenu} from './local-explorer-context.js';
import {createExplorerSidebarWidth, initExplorerSidebar} from './local-explorer-sidebar.js';
import {initFileWorkspacePreferences, readFileWorkspacePreferences} from './file-workspace-preferences.js';
import {initFilePreferenceTransfer} from './file-preference-transfer.js';
import {transitionFileList} from './file-workspace-transition.js';
import {initFavoriteExpiry} from './favorite-expiry.js';
import {initExplorerInspector} from './local-explorer-inspector.js';
import {initExplorerNew} from './local-explorer-new.js';
import {initFileDocumentSearch} from './file-document-search.js';
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const native=Boolean(window.__TAURI__?.core),invoke=window.__TAURI__?.core.invoke;
const nativeDragOut = native && /Windows/i.test(navigator.userAgent);
const desktopWindow = nativeDragOut ? window.__TAURI__.window?.getCurrentWindow?.() : null;
const detachedWindow = /^nexus-tab-[0-9a-f]{32}$/i.test(desktopWindow?.label || '');
let shouldConfirmDesktopClose = () => false;
initWindowControls({
  windowHandle:desktopWindow,
  shouldConfirmClose:() => shouldConfirmDesktopClose(),
  report:error,
});
const runtimeLog = initRuntimeLog({copy:copyWorkspaceText});
let pendingNativeRequests = 0;
document.addEventListener('nexus-appearance-change', event => runtimeLog.add(`切换界面主题 · ${event.detail}`));
const api=async(command,args={})=>{
  if (native) pendingNativeRequests++;
  try {
    runtimeLog.start(command, args);
    let data;
    if (native) data = await invoke(command, args);
    else {
      const response = await fetch('/api/' + command, {method:'POST', headers:{'Content-Type':'application/json', 'X-Nexus-Token':$('meta[name="nexus-token"]')?.content || ''}, body:JSON.stringify(args)});
      data = await response.json();
      if (!response.ok) throw Error(data.error || '操作失败');
    }
    runtimeLog.operation(command, args, data);
    return data;
  } catch (failure) {
    runtimeLog.operation(command, args, null, failure);
    throw failure;
  } finally {
    if (native) pendingNativeRequests--;
  }
};
const gridZoomKey = 'nexus-grid-zoom-width';
const assetLayoutKey = 'nexus-asset-layout';
const assetThumbnailFitKey = 'nexus-asset-thumbnail-fit';
const alternateAssetRowsKey = 'nexus-asset-alternate-rows';
const neutralAssetPreviewKey = 'nexus-neutral-asset-preview';
const assetViewButtons = {grid:'#grid-view', masonry:'#masonry-view', list:'#list-view'};
const assetMasonry = initAssetMasonry($('#asset-grid'));
function preferredAssetLayout(preferences) {
  const layout = preferences.getItem(assetLayoutKey);
  if (Object.hasOwn(assetViewButtons, layout)) return layout;
  return preferences.getItem('nexus-list-mode') === 'true' ? 'list' : 'grid';
}
function preferredAssetThumbnailFit(preferences) {
  const value = preferences.getItem(assetThumbnailFitKey);
  return ['contain','cover','scale-down'].includes(value) ? value : 'contain';
}
const gridZoomLimits = {min: 88, max: 560};
const savedGridZoom = Number(localStorage.getItem(gridZoomKey));
const storedDensity = localStorage.getItem('nexus-grid-density');
const state = {
  assets: [], libraries: [], sessions: [], jobs: [], collections: [], hiddenFolders: [], definedTags: [],
  view: workspaceOpeningView(), library: null, folder: '', collection: null, recursive: true,
  kind: 'all', tag: null, search: '', searchScope: 'location', sort: 'added', selected: null,
  formatIncludes: [], formatExcludes: [], tagIncludes: [], tagExcludes: [],
  rating: 0, workflow: '', quickFilters: [], fileNameQuery: '',
  fileCheckStatus: '',
  assetWindowAnchor: null,
  limit: 60, layout: preferredAssetLayout(localStorage),
  thumbnailFit: preferredAssetThumbnailFit(localStorage),
  density: ['compact', 'normal', 'large'].includes(storedDensity) ? storedDensity : 'normal',
  gridZoom: savedGridZoom >= gridZoomLimits.min && savedGridZoom <= gridZoomLimits.max ? savedGridZoom : 0,
};
const expandedFolders = new Set();
const appRoot = $('#app');
const fileWorkspace = $('#file-workspace');
const fileAssetDock = $('#file-asset-dock');
const fileCollectionsPanel = $('#file-team-collections');
const fileCollectionsStatus = fileCollectionsPanel.querySelector('[data-file-collection-status]');
const fileCollectionsList = fileCollectionsPanel.querySelector('[data-file-collections]');
const fileCollectionNew = fileCollectionsPanel.querySelector('[data-file-collection-action="new"]');
const fileCollectionAdd = fileCollectionsPanel.querySelector('[data-file-collection-action="add"]');
let fileCollectionsView = null;
let fileCollectionsLoad = 0;
let fileCollectionsMarkup = '';
const fileAssetDockDivider = fileWorkspace.querySelector('[data-explorer-dock-divider]');
const fileOrganizerToggle = $('#file-organizer-toggle');
const fileAssetDockHiddenKey = 'nexus-file-asset-dock-hidden-v1';
const fileAssetWorkspace = $('#file-asset-workspace');
const fileAssetWorkspaceSwitch = $('#file-asset-workspace-switch');
const fileMaterialViewSwitch = $('#file-material-view-switch');
const fileMaterialModeControls = fileMaterialViewSwitch.parentElement;
const fileWorkspaceContent = fileWorkspace.querySelector('.local-explorer-content');
const fileContentHome = document.createComment('file list');
fileWorkspaceContent.before(fileContentHome);
const fileInspectorPane = $('#file-explorer-inspector');
const fileInspectorHome = document.createComment('file details');
fileInspectorPane.before(fileInspectorHome);
let fileAssetDockOpen = localStorage.getItem(fileAssetDockHiddenKey) !== '1';
let fileAssetWorkspaceActive = false;
let fileAssetEntryAnimation;
let fileDockDirectory = null;
const sharedSidebar = nativeDragOut ? createExplorerSidebarWidth() : null;
const fileSidebar = native ? initExplorerSidebar(fileWorkspace,sharedSidebar ?? undefined) : null;
const workspaceBar = $('#nexus-workspace-bar');
const newTabTrigger = $('#workspace-new-tab');
const newTabMenu = $('#workspace-new-tab-menu');
const newTabOptions = $('#workspace-new-tab-options');
if (nativeDragOut) {
  workspaceBar.querySelector('[data-explorer-add-tab]').hidden = true;
  $('#workspace-new-tab-controls').hidden = false;
  workspaceBar.querySelector('.local-explorer-workspace-actions').append($('#workspace-settings'));
  appRoot.hidden = appRoot.inert = true;
  appRoot.classList.add('hidden');
}
const startupStatus = $('#startup-status');
const explorerDriveAliases = new Map();
const materialFavoriteDriveChecks = new Map();
const folderCacheDriveChecks = new Map();
const folderPreviewCacheKey = 'nexus-folder-preview-cache-v1';
let folderPreviewCachePaths = readFolderPreviewCachePaths();
const folderPreviewCacheClearing = new Set();
window.addEventListener('storage',event => {
  if (event.storageArea === localStorage && (event.key === folderPreviewCacheKey || event.key === null)) {
    folderPreviewCachePaths = readFolderPreviewCachePaths();
    if (thumbnailDialog.open) {
      renderFolderPreviewCacheSettings();
      void refreshFolderPreviewCacheUsage();
    }
    localExplorer.refreshPreviewCacheSettings?.();
  }
});
let assetCatalogReady;
let fileWorkspaceShown = false;
let fileInspector;
let fileNewMenu;
let fileDocumentSearch;
let fileTeamOrganizer;
let fileMaterialBulk;
let fileMaterialToolbar;
let fileMaterialVideo;
let fileMaterialFavorites;
let workbenchTabs;
let indexedMoveRecovery;
const explorerContextMenu = native ? initExplorerContextMenu(fileWorkspace) : undefined;
const openExplorerFileWith = nativeDragOut ? path => invoke('open_local_file_with',{path}) : undefined;
const fileTransfers = nativeDragOut ? initExplorerTransfers({
  button:$('#file-explorer-transfer-jobs'),
  listenProgress:handler => window.__TAURI__.event.listen('nexus-file-transfer-progress',({payload}) => handler(payload),
    {target:{kind:'AnyLabel',label:desktopWindow?.label || 'main'}}),
}) : null;
const localExplorer = initLocalExplorer({
  root:fileWorkspace,
  detachedWindow,
  deferInitialTab:nativeDragOut,
  tabBar:workspaceBar,
  preferences:readFileWorkspacePreferences(),
  browse:native ? args => readExplorerListing('list_local_files',args) : undefined,
  treeChildren:nativeDragOut ? args => invoke('local_explorer_tree_children',args) : undefined,
  selectAllEntries:native ? args => readExplorerListing('local_explorer_selection',args) : undefined,
  entryDetails:nativeDragOut ? args => invoke('local_explorer_entry_details',args) : undefined,
  hoverDetails:nativeDragOut ? args => invoke('local_explorer_hover_details',args) : undefined,
  open:native ? args => invoke('open_local_file',args) : undefined,
  openWith:openExplorerFileWith,
  reveal:native ? args => invoke('reveal_local_file',args) : undefined,
  computer:nativeDragOut ? () => invoke('local_explorer_places') : undefined,
  driveDetails:nativeDragOut ? readExplorerDriveDetails : undefined,
  thumbnail:native ? readExplorerThumbnail : undefined,
  folderThumbnail:native ? args => readExplorerPreview('local_explorer_folder_thumbnail',args) : undefined,
  sequenceThumbnail:native ? args => readExplorerPreview('render_sequence_frame_preview',args) : undefined,
  fileIcon:nativeDragOut ? args => invoke('local_explorer_file_icon',args) : undefined,
  contextMenu:explorerContextMenu,
  systemContextMenu:nativeDragOut ? args => invoke('show_local_explorer_context_menu',args) : undefined,
  cancelSystemContextMenu:nativeDragOut ? requestId => invoke('cancel_local_explorer_context_menu',{requestId}) : undefined,
  fileAction:nativeDragOut ? args => invoke('local_explorer_file_action',args) : undefined,
  fileRecovery:nativeDragOut ? {
    undo:() => invoke('local_explorer_undo_file_operation'),
    list:() => invoke('local_explorer_recycle_bin'),
    restore:args => invoke('local_explorer_restore_recycled_file',args),
  } : undefined,
  clipboard:nativeDragOut ? args => invoke('local_explorer_clipboard',args) : undefined,
  pasteConflicts:nativeDragOut ? {
    preview:args => invoke('local_explorer_preview_paste',args),
    apply:args => invoke('local_explorer_resolve_paste',args),
  } : undefined,
  beginTransfer:fileTransfers?.begin,
  copy:copyWorkspaceText,
  columns:initExplorerColumns,
  onOpenFiles:() => { if (fileWorkspace.hidden) revealFileWorkspace(); },
  onDetachTab:nativeDragOut ? openDetachedTab : undefined,
  onOpenAssetLibrary:() => nativeDragOut ? showMaterialFolder() : showCatalogPreview().catch(error),
  onBrowseAssets:nativeDragOut ? location => browseFolderAssets(location).catch(error) : undefined,
  onSendToC4d:nativeDragOut ? sendExplorerFilesToC4d : undefined,
  onConvertToC4d:nativeDragOut ? (entry,mode,stillSelected) => queueC4dProject(explorerC4dSource(entry.path),mode,stillSelected) : undefined,
  onProjectDependencies:nativeDragOut ? path => projectDependencies.show(path) : undefined,
  onCreateFolderShortcut:nativeDragOut ? async path => toast(await invoke('create_desktop_shortcut',{folderPath:path})) : undefined,
  onInspectCleanup:nativeDragOut ? path => projectCleanup.show(path) : undefined,
  projectFiltersEnabled:nativeDragOut,
  onInspectRenderSequence:nativeDragOut ? payload => renderSequenceViewer.show(payload) : undefined,
  onExportRenderSequence:nativeDragOut ? payload => renderSequenceExport.show(payload) : undefined,
  onCompareExrChannels:nativeDragOut ? payload => exrChannelViewer.show(payload) : undefined,
  assetSearchKey:explorerPathKey,
  onSelectionChange:() => {
    fileInspector?.refresh();
    fileNewMenu?.update();
    fileDocumentSearch?.update();
    fileTeamOrganizer?.selectionChanged();
    fileMaterialBulk?.refresh();
    fileMaterialToolbar?.stateChanged();
    if ((!fileAssetDock.hidden || fileAssetWorkspaceActive) && !assetWorkspaceVisible()) {
      const directory = localExplorer.getCurrentDirectory();
      if (directory !== fileDockDirectory) {
        fileDockDirectory = directory;
        if (!fileAssetWorkspace.hidden && directory) void resolveMaterialFavoritePath(directory).catch(() => {});
        fileMaterialToolbar?.setFavorites(false);
        workspaceNavigation.render();
      }
    }
  },
  onQuickPreview:entry => isFileMaterialVideo(entry)
    ? showFileVideoQuickPreview(entry,{startTime:fileMaterialVideo?.getStartTime(entry) || 0})
    : fileInspector?.togglePreview(),
  onOpenMaterialVideo:nativeDragOut ? entry => showFileVideoQuickPreview(entry,{startTime:fileMaterialVideo?.getStartTime(entry) || 0}) : undefined,
  onCompareMaterialVideos:nativeDragOut ? entries => assetCompare.show(entries.map(videoFileDescriptor)) : undefined,
  materialFavorite:nativeDragOut ? {
    has:path => fileMaterialFavorites?.has(path) || false,
    toggle:entry => fileMaterialFavorites?.changeFavorite(entry),
  } : undefined,
});
if (nativeDragOut) fileNewMenu = initExplorerNew({
  root:fileWorkspace,
  explorer:localExplorer,
  listTemplates:() => invoke('local_explorer_new_templates'),
  create:({directory,kind,templateId,name,target}) => invoke('local_explorer_create_item',{
    directoryPath:directory,templateId:kind === 'shortcut' ? 'shortcut' : templateId,name,...(target && {target}),
  }),
  createFolder:({directory,name}) => invoke('local_explorer_file_action',{action:'new-folder',path:directory,...(name && {name})}),
  report:toast,
});
if (nativeDragOut) fileDocumentSearch = initFileDocumentSearch({
  trigger:$('#file-document-search-open'),
  dialog:$('#file-document-search'),
  getDirectory:() => !fileWorkspace.hidden && localExplorer.getCurrentDirectory(),
  search:args => invoke('local_explorer_search_documents',args),
  async locate(path) {
    const directory = assetSourceDirectory(path);
    const result = await localExplorer.revealSources([path],{directory,lead:path,keepTabs:true,refresh:true});
    if (result?.count) {
      if (fileMaterialFavorites?.isVisible()) fileMaterialToolbar?.setFavorites(false);
      return true;
    }
    if (result?.unavailable === 'tab-limit') throw Error('标签页已满，关闭一个标签页后再定位文档。');
    return false;
  },
  notify:toast,
});
function currentExplorerDetail() {
  return fileMaterialFavorites?.isVisible() ? fileMaterialFavorites.getSelectedEntry() : localExplorer.getSelectedEntry?.();
}
if (nativeDragOut) fileInspector = initExplorerInspector({
  root:fileWorkspace,
  selected:currentExplorerDetail,
  selectedEntries:() => fileMaterialFavorites?.isVisible() ? [currentExplorerDetail()].filter(Boolean) : localExplorer.getSelectedEntries(),
  isMaterial:() => !fileAssetWorkspace.hidden,
  thumbnail:args => readExplorerThumbnail(args),
  materialThumbnail:(args,entry) => fileMaterialFavorites?.isVisible()
    ? readMaterialFavoriteThumbnail(entry,args) : readExplorerThumbnail({...args,teamAssetId:entry.teamAssetId}),
  folderThumbnail:args => readExplorerPreview('local_explorer_folder_thumbnail',args),
  fileIcon:args => invoke('local_explorer_file_icon',args),
  linkDetails:args => invoke('local_explorer_entry_details',args),
  openLinkLocation:path => localExplorer.openPath(path),
  openEntry:async entry => isFileMaterialVideo(entry) ? showFileVideoQuickPreview(entry)
    : invoke('open_local_file',{path:await workspaceNetworkPath(entry.path,true)}),
  canSendEntry:entry => Boolean(explorerC4dSource(entry.path)),
  sendEntry:entry => sendExplorerFilesToC4d({files:[entry],stillSelected:() => currentExplorerDetail()?.path === entry.path && !fileWorkspace.hidden}),
});
const explorerFileDrop = nativeDragOut ? initExplorerFileDrop({
  root:fileWorkspace,
  explorer:localExplorer,
  getAdditionalDragSource:hit => fileMaterialFavorites?.getDragSource(hit),
  async transfer(args) {
    const task = fileTransfers.begin(args);
    try {
      await fileTransfers.subscription;
      task.running();
      const outcome = await invoke('local_explorer_drop_files',{...args,transferId:task.id});
      task.complete(outcome);
      if (outcome?.error) throw Error(outcome.error);
      return outcome;
    } catch (failure) {
      task.fail(failure);
      throw failure;
    }
  },
  report:toast,
  pinAssetFolders:pinExplorerAssetFolders,
  pinTeamFolders:entries => fileTeamOrganizer.pinFolders(entries),
  dragOut:dragExplorerFilesOut,
  waitForExit:() => invoke('wait_asset_drag_exit'),
}) : null;
const assetSearchInput = $('#search');
const assetSearchToggle = $('#asset-search-toggle');
const assetDisplayToggle = $('#asset-display-toggle');
const assetSearchField = $('#asset-search-field');
const assetSearchScope = $('#asset-search-scope');
const assetSearchResultsScope = $('#asset-search-results-scope');
const assetSearchToolbar = assetSearchField.parentElement;
const assetSearchStrip = assetSearchToggle.closest('.asset-filter-strip');
const emptyAssetSearch = initAssetEmptySearch($('#empty-search-help'),{input:assetSearchInput,
  clearOtherFilters:() => resetFilters(false,null,{preserveSearch:true}),
  focusSearch:() => focusAssetSearch({select:false}),
});
const assetViewNavigation = $('#main-nav');
const assetViewNavigationSlot = $('#asset-view-navigation-slot');
const assetSort = $('#sort');
const favoriteSort = 'favoriteAt';

function sortPreferenceKey(view) {
  return view === 'favorites' ? 'nexus-favorites-sort' : 'nexus-asset-sort';
}

function defaultAssetSort(view) {
  const isFavorites = view === 'favorites';
  const saved = libraryPreferences.getItem(sortPreferenceKey(view)) ?? libraryPreferences.getItem(sortPreferenceKey('all'));
  const allowed = [...assetSort.options].some(option => option.value === saved && (isFavorites || saved !== favoriteSort));
  return allowed ? saved : 'added';
}

function renderAssetSort() {
  const isFavorites = state.view === 'favorites';
  assetSort.querySelector('[value="favoriteAt"]').hidden = !isFavorites;
  if (!isFavorites && state.sort === favoriteSort) state.sort = defaultAssetSort(state.view);
  assetSort.value = state.sort;
}

function syncAssetSearchToggle() {
  const localLabel = state.library ? '当前目录' : state.collection ? '当前合集'
    : state.view === 'favorites' ? '当前收藏' : state.view === 'recent' ? '最近入库' : '全部库';
  const selectable = localLabel !== '全部库';
  const scope = selectable ? normalizeAssetSearchScope(state.searchScope, state.library) : 'location';
  for (const control of [assetSearchScope, assetSearchResultsScope]) {
    control.options[0].textContent = localLabel;
    control.options[1].disabled = control.options[1].hidden = !state.library;
    control.options[2].disabled = control.options[2].hidden = !selectable;
    control.value = scope;
    control.hidden = !selectable || (control === assetSearchResultsScope && !state.search);
  }
  const expanded = assetSearchToggle.getAttribute('aria-expanded') === 'true';
  const label = expanded ? '收起搜索' : state.search ? '搜索资产（已筛选）' : '搜索资产';
  const query = assetSearchInput.value.trim().slice(0, 100);
  assetSearchToggle.classList.toggle('has-query', Boolean(state.search));
  assetSearchToggle.setAttribute('aria-label', label);
  assetSearchToggle.title = expanded ? label : label + ' (/)' + (query
    ? ` · ${assetSearchScope.selectedOptions[0].textContent} · 「${query}」` : '');
}

function effectiveAssetSearchScope() {
  return state.search ? normalizeAssetSearchScope(state.searchScope, state.library) : 'location';
}

function alignAssetSearch() {
  if (assetSearchField.hidden || !assetSearchToolbar.clientWidth) return;
  const toolbar = assetSearchToolbar.getBoundingClientRect();
  const button = assetSearchToggle.getBoundingClientRect();
  const leftSpace = Math.min(toolbar.width, button.left - toolbar.left - 6);
  const besideButton = leftSpace >= (assetSearchScope.hidden ? 144 : 222);
  const width = Math.min(350, besideButton ? leftSpace : toolbar.width);
  const top = besideButton ? button.top : assetSearchStrip.getBoundingClientRect().bottom + 3;
  Object.assign(assetSearchField.style, {
    top:`${top - toolbar.top}px`, left:`${besideButton ? leftSpace - width : 0}px`, width:`${width}px`,
  });
}

function setAssetSearchExpanded(expanded) {
  assetSearchToggle.setAttribute('aria-expanded', String(expanded));
  assetSearchField.hidden = !expanded;
  syncAssetSearchToggle();
  if (expanded) alignAssetSearch();
}

function focusAssetSearch({select = false} = {}) {
  assetSearchToggle.scrollIntoView({block:'nearest',inline:'nearest'});
  setAssetSearchExpanded(true);
  assetSearchInput.focus({preventScroll:true});
  if (select) assetSearchInput.select();
}

function focusWorkspaceSearch(options) {
  if (isAssetView()) focusAssetSearch(options);
  else return false;
  return true;
}

assetSearchToggle.addEventListener('click', () => {
  if (assetSearchField.hidden) focusAssetSearch();
  else setAssetSearchExpanded(false);
});
document.addEventListener('pointerdown', event => {
  if (!assetSearchField.hidden && !assetSearchField.contains(event.target) && !assetSearchToggle.contains(event.target))
    setAssetSearchExpanded(false);
});
for (const element of [assetSearchToggle, assetSearchField]) {
  element.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || assetSearchField.hidden) return;
    event.preventDefault();
    event.stopPropagation();
    setAssetSearchExpanded(false);
    assetSearchToggle.focus({preventScroll:true});
  });
}
const assetSearchResize = new ResizeObserver(alignAssetSearch);
for (const region of [assetSearchToolbar, assetSearchStrip, $('#asset-pinned-filters')]) assetSearchResize.observe(region);
assetSearchStrip.addEventListener('scroll', alignAssetSearch, {passive:true});

const markedAssets = new Set();
const assetBrowseTabs = new Map();
const fileStates = new Map();
let lastFileCheck = null;
let fileCheckInFlight = null;
const customCovers = new Set();
const coverRevisions = new Map();
const openTagGroups = new Map();
const assetNameOrder = new Intl.Collator('zh-CN', {numeric:true});
let assetsById = new Map();
let assetsByLibrary = new Map();
const preparedVideoSources = new WeakMap();

function prepareVideoSource(asset) {
  const now = performance.now();
  const prepared = preparedVideoSources.get(asset);
  if (prepared && prepared.path === asset.path && now - prepared.started < 15_000) return prepared.result;
  const result = api('asset_video_source', {id:asset.id}).catch(failure => {
    if (preparedVideoSources.get(asset)?.result === result) preparedVideoSources.delete(asset);
    throw failure;
  });
  preparedVideoSources.set(asset, {path:asset.path, started:now, result});
  return result;
}

const videoHover = native ? initVideoHoverPreview({
  grid: $('#asset-grid'),
  canPreview(id) {
    const asset = assetsById.get(id);
    return !$('#asset-grid').hasAttribute('data-quiet-browse') && Boolean(state.library) && asset?.kind === 'video' &&
      !fileStates.has(id) && (!isTeamAsset(asset) || asset.teamMounted);
  },
  async source(id) {
    const {path} = await prepareVideoSource(assetsById.get(id));
    return window.__TAURI__.core.convertFileSrc(path);
  },
  isBlocked: () => Boolean($('dialog[open], .asset-menu:not(.hidden), #files-drop-overlay:not(.hidden), .dragging-assets, .marquee-selecting')),
}) : null;
const videoCardDurations = native ? initVideoCardDurations({
  grid: $('#asset-grid'),
  scope: collectionScope,
  lookup(id) {
    const asset = assetsById.get(id);
    if (asset?.kind === 'video' && !fileStates.has(id) && (!isTeamAsset(asset) || asset.teamMounted)) return asset;
  },
  measure: loadVideoCardDuration,
  onDuration(badge, asset, label) {
    badge.closest('.asset-card')?.setAttribute('aria-label',assetCardLabel(asset,label));
  },
}) : null;
let navSummary = null;
let displayedLibraryTree = null;
let displayedSubfolder = null;
let displayedAssetRows = [];
let assetModeHighlight;
let assetModeHighlightTimer;
let folderTrees = new Map();
let markedAnchor = null;
const team = { active: false, configured: false, info: null, revision: null, pending: null, epoch: 0,
  rememberedIdentity: false, rememberedUrl: null,
  fromLocalIndex: false, thumbnailCacheRoot: null, thumbnailCacheShared: false, thumbnailCacheNeedsTrust: false,
  thumbnailCacheUnsupportedPlatform: false,
  catalog: null, allLibraries: [], removedFolders: [], sharedHiddenFolders: [], linkedFolders: [], folderVisibility: false,
  online: [], presencePending: null, presenceUnsupported: false, covers: new Map(), coversPending: null };
let personalWorkspace = {id:'personal', name:'个人工作空间'};
function libraryScope() {
  return team.active ? `team:${team.info.team.id}` : `personal:${personalWorkspace.id}`;
}
function libraryPreferenceKey(key) {
  const scope = libraryScope();
  return scope === 'personal:personal' ? key : `nexus-library-preference:${scope}:${key}`;
}
const libraryPreferences = {
  getItem: key => localStorage.getItem(libraryPreferenceKey(key)),
  setItem: (key, value) => localStorage.setItem(libraryPreferenceKey(key), value),
  removeItem: key => localStorage.removeItem(libraryPreferenceKey(key)),
};
const originGroupPreference = 'nexus-search-group-origins';
const assetSearchLocations = createAssetSearchLocations({
  resolve:nativeDragOut ? paths => api('search_network_paths',{paths}) : undefined,
  libraryName:id => state.libraries.find(library => library.id === id)?.name,
  refresh:() => { if (state.search && isAssetView()) renderAssets(); },
});
const assetTypePreferences = initAssetTypePreferences({
  preferences:libraryPreferences,
  getAssets:() => state.assets,
  notify:toast,
  onChange() {
    renderAssets();
    renderInspector(false).catch(error);
  },
});
function displayAssetType(asset) {
  const kind = assetTypePreferences.effectiveKind(asset);
  return assetTypePreferences.label(kind, kinds[kind]);
}
const editor = { id: null, revision: null, dirty: false, saving: false };
const names={all:'全部资产',favorites:'我的收藏',recent:'最近入库',jobs:'导入任务'};
const viewLabel = view => team.active && view === 'favorites' ? '收藏' : names[view];
const isAssetView = () => ['all', 'favorites', 'recent'].includes(state.view);
const kindIcons = {video:'play', audio:'play', texture:'grid', scene:'folder', material:'stack', script:'notes', other:'notes'};
const workflowLabels = {wip:'制作中', review:'待审核', approved:'已审核', archived:'已归档'};
const dccs={blender:{name:'Blender',logo:'B',hint:'4.5+ · OBJ / FBX / BLEND / USD / MAX'},c4d:{name:'Cinema 4D',logo:'C4',hint:'2023+ · 基础导入 OBJ / FBX / C4D / Alembic · 高级功能以实例能力为准'},maya:{name:'Maya',logo:'M',hint:'适配待验证 · OBJ / FBX / MA / MB'},max:{name:'3ds Max',logo:'3D',hint:'Windows · 适配待验证 · MAX / FBX / OBJ'},houdini:{name:'Houdini',logo:'H',hint:'适配待验证 · HIP / FBX / 几何文件'}};
const compat={blender:['obj','fbx','gltf','glb','abc','usd','usda','usdc','stl','ply','blend','max'],c4d:['obj','fbx','abc','stl','c4d'],maya:['obj','fbx','abc','ma','mb'],max:['obj','fbx','3ds','max'],houdini:['obj','fbx','abc','usd','usda','usdc','hip','hiplc','hipnc']};
const smartFormats = new Set([...compat.c4d, 'blend', 'max', 'zip', 'sbsar', 'png', 'jpg', 'jpeg', 'webp', 'tif', 'tiff', 'exr', 'hdr', 'tga', 'bmp', 'ies', 'psd', 'dds', 'gif']);
const smartFields = {kind: '#smart-kind', renderer: '#smart-renderer', lod: '#smart-lod', texture_resolution: '#smart-resolution'};
const smartKey = 'nexus-smart-import-v1';

function canUseSmartImport(session, asset) {
  return session?.dcc === 'c4d' && session.smartImport === true && smartFormats.has(asset?.ext) &&
    (!Array.isArray(session.smartImportFormats) || session.smartImportFormats.includes(asset.ext));
}

function sessionSupportsAsset(session, asset) {
  return compat[session.dcc]?.includes(asset.ext) && !needsBlenderMaxBridge(session, asset);
}

function needsBlenderMaxBridge(session, asset) {
  return session?.dcc === 'blender' && asset?.ext === 'max' && session.maxImport !== true;
}

function usesC4dSceneDialog(session, asset) {
  return session?.dcc === 'c4d' && isC4dSceneAsset(asset) &&
    (canUseSmartImport(session, asset) || compat.c4d.includes(asset.ext));
}

function loadSmartSettings() {
  try { return JSON.parse(libraryPreferences.getItem(smartKey)) || {}; }
  catch { return {}; }
}

function smartOptions() {
  const saved = loadSmartSettings();
  const value = name => [...$(smartFields[name]).options].find(option => option.value === String(saved[name] ?? ''))?.value;
  const mapKeywords = storedMapKeywords(saved.map_keywords);
  return {kind: value('kind') || 'auto', renderer: value('renderer') || 'auto',
    lod: value('lod') ? Number(value('lod')) : null,
    texture_resolution: value('texture_resolution') ? Number(value('texture_resolution')) : null,
    ...(mapKeywords ? {map_keywords:mapKeywords} : {})};
}

function queueAsset(asset, session, scene = false, overrides = {}) {
  let options = canUseSmartImport(session, asset) ? smartOptions() : null;
  if (options && Array.isArray(session.smartImportFormats)) {
    options = {kind:'scene', renderer:'standard', lod:null, texture_resolution:null};
    if (asset.ext === 'max' && overrides.max_mode) options.max_mode = overrides.max_mode;
    if (asset.ext === 'max' && session.maxMaterialPreferences === true && overrides.max_material_renderer) {
      options.max_material_renderer = overrides.max_material_renderer;
    }
  } else if (options && scene) {
    Object.assign(options, {kind:'scene', lod:null}, overrides);
  }
  const source = asset.filePath ? {filePath:asset.filePath} : {assetId:asset.id};
  return api('queue_import', {...source, sessionId: session.id, workspace:libraryScope(),
    smartOptions:options});
}

async function queueC4dProject(source, mode, stillSelected = () => assetsById.get(source?.id) === source) {
  if (!source || !(source.ext === 'max' || source.ext === 'blend' && mode === 'application')) {
    throw Error('请选择支持转换的 MAX 或 BLEND 工程');
  }
  const scope = collectionScope();
  const isCurrent = () => scope === collectionScope() && stillSelected();
  const sessions = (await refreshExplorerC4dSessions()).filter(session => session.projectExport);
  if (!isCurrent()) return;
  const preferredSession = $('#target-session')?.value;
  const session = sessions.find(item => item.id === preferredSession) || sessions[0];
  if (!session) throw Error('请在 DCC 连接中心检查桥接状态，重开 Cinema 4D 后再转换');
  const destination = await api('pick_folder', {purpose:'c4d-project'});
  if (!destination || !isCurrent()) return;
  const options = smartOptions();
  if (source.filePath) options.kind = 'scene';
  const input = source.filePath ? {filePath:source.filePath} : {assetId:source.id};
  const job = await api('queue_import', {...input, sessionId:session.id, smartOptions:options, workspace:libraryScope(),
    projectExport:{destination, mode}});
  if (scope !== collectionScope()) return;
  if (!state.jobs.some(item => item.id === job.id)) state.jobs.unshift(job);
  renderJobCount();
  if (state.view === 'jobs') renderJobs();
  toast('已加入转换队列，可在「导入任务」查看进度和输出目录');
}
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=(name,cls='')=>`<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const bytes=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':n<1073741824?(n/1048576).toFixed(1)+' MB':(n/1073741824).toFixed(2)+' GB';
const timestamp = v => typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v) || 0;
const date=v=>new Date(timestamp(v)).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
let toastTimer,previewSerial=0;
const preview=new MeshPreview($('#preview-canvas'));
const quickRenderer=new MeshPreview($('#quick-preview-canvas'),null,{inspection:true});
const quickMeshTools = initQuickMeshTools($('#quick-preview-tools'),quickRenderer);
const thumbnailRenderer = new MeshPreview(document.createElement('canvas'), {width:320,height:234});
const thumbCache=new Map();
const thumbnailSizeKey = 'nexus-thumbnail-pixels';
const rasterBrowseSizeLimit = 192 * 1024 * 1024;
const pngBrowseSizeLimit = 512 * 1024 * 1024;
let thumbnailSize = Number(localStorage.getItem(thumbnailSizeKey)) || 256;
if (!Number.isInteger(thumbnailSize) || thumbnailSize < 128 || thumbnailSize > 1024) thumbnailSize = 256;
let toastPointer;
document.addEventListener('pointermove',event => { toastPointer = {x:event.clientX,y:event.clientY}; },{passive:true});
function toast(message,error=false) {
  const notification = $('#toast');
  notification.textContent = String(message);
  notification.classList.remove('hidden');
  notification.classList.toggle('error',error);
  delete notification.dataset.toastPosition;
  if (toastPointer && document.hasFocus()) {
    const {x,y} = toastPointer;
    const {left,right,top,bottom,width} = notification.getBoundingClientRect();
    if (x >= left - 18 && x <= right + 18 && y >= top - 18 && y <= bottom + 18) {
      notification.dataset.toastPosition = width > innerWidth/2 - 40 ? 'top' : x < innerWidth/2 ? 'right' : 'left';
    }
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => notification.classList.add('hidden'),error ? 6500 : 3500);
}
function error(e){toast(e?.message||e,true);}
function openDialog(id){const d=$(id);if(!d.open)d.showModal();}
function confirmDiscardWorkspaceEdits(locateAsset = false, switchTab = false) {
  const dialog = $('#discard-workspace-dialog');
  $('#discard-workspace-description').textContent = locateAsset
    ? '定位另一项资产会丢弃当前资产的编辑草稿。'
    : switchTab ? '切换标签页会丢弃当前资产的编辑草稿。' : '切换工作空间会丢弃当前资产的编辑草稿。';
  $('#discard-workspace-confirm').textContent = locateAsset ? '放弃并定位' : '放弃并切换';
  dialog.returnValue = '';
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'discard'), {once: true});
    dialog.showModal();
  });
}
function selected(){return assetsById.get(state.selected);}
function isTeamAsset(asset) { return Boolean(asset?.id.startsWith('team:')); }
function collectionScope() {
  if (team.active) return `team:${team.info.team.id}:${team.info.member.id}`;
  return personalWorkspace.id === 'personal' ? 'personal' : 'personal:' + personalWorkspace.id;
}
function currentCollection() {
  return state.collections.find(collection => collection.id === state.collection);
}
function currentLibrary() {
  return state.libraries.find(library => library.id === state.library);
}
function baseAssets() {
  const searchScope = effectiveAssetSearchScope();
  if (searchScope === 'workspace') return state.assets;
  const library = currentLibrary();
  if (searchScope === 'library' && library) return assetsByLibrary.get(library.id) || [];
  const collection = currentCollection();
  const assets = library ? assetsByLibrary.get(library.id) || [] : state.assets;
  const inFolder = library && (state.folder || !state.recursive)
    ? createFolderMatcher(library, state.folder, state.recursive)
    : null;
  if (state.view !== 'favorites' && state.view !== 'recent' && !inFolder && !collection) return assets;
  const members = collection ? new Set(collection.assetIds) : null;
  const now = Date.now();
  return assets.filter(asset =>
    (state.view !== 'favorites' || favoriteExpiry.matches(asset,now)) &&
    (state.view !== 'recent' || isRecentlyAdded(asset.added, now)) &&
    (!inFolder || inFolder(asset)) &&
    (!members || members.has(asset.id))
  );
}
function assetView(base, omit = null) {
  const terms = state.search.split(/\s+/).filter(Boolean);
  const filterFormat = omit !== 'format' && (state.formatIncludes.length || state.formatExcludes.length);
  const filterTags = omit !== 'tags' && (state.tag || state.tagIncludes.length || state.tagExcludes.length);
  const filterRating = omit !== 'rating' && state.rating;
  const filterFileCheck = currentFileCheckMatcher();
  const filter = filterFormat || filterTags || filterRating || state.workflow || filterFileCheck || terms.length;
  const candidates = filter ? base.filter(asset => {
    if (filterFileCheck && !filterFileCheck(asset)) return false;
    if (filterFormat && ((state.formatIncludes.length && !state.formatIncludes.includes(asset.ext)) ||
        state.formatExcludes.includes(asset.ext))) return false;
    if (filterTags && (!matchesTag(asset.tags, state.tag) ||
        (state.tagIncludes.length && !state.tagIncludes.some(tag => matchesTag(asset.tags, tag))) ||
        state.tagExcludes.some(tag => matchesTag(asset.tags, tag)))) return false;
    if (filterRating && (asset.rating || 0) < state.rating) return false;
    if (state.workflow && (asset.workflow || 'unset') !== state.workflow) return false;
    if (!terms.length) return true;
    const fields = [asset.name, asset.subtitle, asset.path, asset.relativePath, asset.ext, asset.notes,
      workflowLabels[asset.workflow], ...asset.tags];
    const haystack = fields.join(' ').toLowerCase().replaceAll('\\', '/');
    return terms.every(term => haystack.includes(term));
  }) : base;
  const summary = summarizeQuickFilters(candidates, state, customCovers, Date.now(),
    assetTypePreferences.effectiveKind, assetTypePreferences.enabled);
  if (omit) return summary;
  const {rows} = summary;
  if (state.sort === 'name') rows.sort((a,b) => assetNameOrder.compare(a.name, b.name));
  else if (state.sort === 'size') rows.sort((a,b) => b.size - a.size);
  else if (state.sort === 'rating') rows.sort((a,b) => (b.rating || 0) - (a.rating || 0) || timestamp(b.added) - timestamp(a.added));
  else if (state.sort === favoriteSort) rows.sort((a,b) => timestamp(b.favoriteAt) - timestamp(a.favoriteAt) ||
    timestamp(b.added) - timestamp(a.added) || assetNameOrder.compare(a.name, b.name) || a.id.localeCompare(b.id));
  else rows.sort((a,b) => timestamp(b[state.sort]) - timestamp(a[state.sort]));
  return summary;
}
function filtered(base = baseAssets()) {
  return assetView(base).rows;
}
function folderThumbnailRank(asset) {
  if (isTeamAsset(asset) && !asset.teamMounted) return 0;
  if (asset.thumbnail || customCovers.has(asset.id)) return 3;
  if (asset.kind === 'texture') return 2;
  return Number((native && (asset.kind === 'video' || asset.ext === 'c4d')) ||
    modelThumbnailCapable(asset));
}
function refreshFolderTrees() {
  assetsById = new Map();
  assetsByLibrary = new Map();
  navSummary = null;
  for (const asset of state.assets) {
    assetsById.set(asset.id, asset);
    if (!assetsByLibrary.has(asset.libraryId)) assetsByLibrary.set(asset.libraryId, []);
    assetsByLibrary.get(asset.libraryId).push(asset);
  }
  folderTrees = new Map(state.libraries.map(library => [library.id,
    buildFolderTree(assetsByLibrary.get(library.id) || [], library, folderThumbnailRank)]));
  const library = currentLibrary();
  if (!library) {
    state.library = null;
    state.folder = '';
  } else if (!findFolder(folderTrees.get(library.id), state.folder)) {
    while (state.folder && !findFolder(folderTrees.get(library.id), state.folder)) {
      state.folder = state.folder.split('/').slice(0, -1).join('/');
    }
  }
  for (const id of markedAssets) if (!assetsById.has(id)) markedAssets.delete(id);
  refreshExplorerCatalog();
}
function applyPersonalCatalog({assets,libraries,coverIds=[],hiddenFolders=[],definedTags=[]}) {
  customCovers.clear();
  for (const id of coverIds) customCovers.add(id);
  Object.assign(state, {assets,libraries,hiddenFolders,definedTags});
  refreshFolderTrees();
}
async function refresh({render = true} = {}) {
  const catalog = await api('get_state');
  if (team.active) return;
  const {sessions,jobs} = catalog;
  Object.assign(state,{sessions,jobs});
  applyPersonalCatalog(catalog);
  if (!render) return;
  if (!nativeDragOut) $('#engine-label').textContent = native ? 'RUST CORE' : 'DEV PREVIEW';
  renderNav();
  renderAssets();
  renderConnections();
  c4dDropImport.renderActivity(jobs);
  if (selected()) renderInspector(false);
  setCatalogPreviewStatus(native ? '本地索引已就绪' : '界面开发预览');
}
function setCatalogPreviewStatus(text) {
  if (!nativeDragOut) $('#footer-status').textContent = text;
}
function folderKey(library, path) { return JSON.stringify([library, path]); }
const folderEditToggle = $('#toggle-folder-edit');
let folderEditScope = null;
const canEditFolderStructure = () => native && folderEditScope === collectionScope();

function updateFolderEditToggle() {
  if (folderEditScope !== collectionScope()) folderEditScope = null;
  const editing = canEditFolderStructure();
  folderEditToggle.disabled = !native;
  folderEditToggle.setAttribute('aria-pressed', String(editing));
  folderEditToggle.title = editing ? '关闭文件夹编辑' : '开启文件夹编辑';
  folderEditToggle.querySelector('use').setAttribute('href', editing ? '#i-edit' : '#i-lock');
}

folderEditToggle.addEventListener('click', () => {
  folderEditScope = canEditFolderStructure() ? null : collectionScope();
  updateFolderEditToggle();
  toast(canEditFolderStructure() ? '已开启文件夹编辑' : '已关闭文件夹编辑');
});

function treeRow(library, node, searching = false) {
  const expanded = searching || expandedFolders.has(folderKey(library.id, node.path));
  const active = state.library === library.id && state.folder === node.path && !state.collection;
  const toggle = node.children.length && !searching
    ? `<button class="folder-toggle" data-toggle-library="${escape(library.id)}" data-folder="${escape(node.path)}" aria-expanded="${expanded}" aria-label="${expanded ? '折叠' : '展开'} ${escape(node.name)}">${icon('chevron')}</button>`
    : '<span class="folder-gap" aria-hidden="true"></span>';
  return `<div class="folder-row">${toggle}<button class="nav-item ${active ? 'active' : ''}" data-library="${escape(library.id)}" data-folder="${escape(node.path)}" title="${escape(node.path || library.path || library.name)}">${folderAppearance.icon(library.id, node.path)}<span class="folder-label">${escape(node.name)}</span><span class="nav-count">${node.count}</span></button></div>
    ${expanded && node.children.length ? `<div class="folder-children">${node.children.map(child => treeRow(library, child, searching)).join('')}</div>` : ''}`;
}
function renderLibraryTree() {
  const query = $('#folder-search').value.trim();
  const key = JSON.stringify([query, state.library, state.folder, state.collection, [...expandedFolders]]);
  if (displayedLibraryTree?.data === folderTrees && displayedLibraryTree.key === key &&
      displayedLibraryTree.team === team.active) return;
  displayedLibraryTree = {data:folderTrees, key, team:team.active};
  const rows = [];
  for (const library of state.libraries) {
    const tree = filterFolderTree(folderTrees.get(library.id), query);
    if (tree) rows.push(treeRow(library, tree, Boolean(query)));
  }
  $('#libraries').innerHTML = rows.join('') || (query ? '<p class="folder-search-empty">没有匹配的文件夹</p>' : '');
}
function getNavSummary() {
  if (navSummary) return navSummary;
  let favorites = 0;
  const now = Date.now();
  const tagsByName = new Map(state.definedTags.map(tag => [tag.toLowerCase(), tag]));
  for (const asset of state.assets) {
    if (asset.favorite && !favoriteExpiry.expired(asset,now)) favorites++;
    for (const tag of asset.tags) if (!tagsByName.has(tag.toLowerCase())) tagsByName.set(tag.toLowerCase(), tag);
  }
  navSummary = {favorites, tags:[...tagsByName.values()]};
  return navSummary;
}
function renderJobCount() {
  const activeCount = state.jobs.filter(job => job.status === 'queued' || job.status === 'running').length;
  if (nativeDragOut) fileMaterialToolbar?.setJobCount(activeCount);
  else $('#job-count').textContent = activeCount || '';
}
function renderNav(){
  $('#open-asset-duplicate-review').classList.toggle('hidden',!nativeDragOut || team.active);
  renderFileCollections();
  renderJobCount();
  if (nativeDragOut) return;
  syncAssetSearchToggle();
  favoriteExpiry.render(state.view === 'favorites',state.assets);
  $('#all-count').textContent=state.assets.length;$('#fav-count').textContent=getNavSummary().favorites;
  folderContext.render();
  $$(':is(#main-nav, #workspace-tools-nav) .nav-item').forEach(b=>b.classList.toggle('active',b.dataset.view===state.view&&!state.library&&!state.collection));
  renderLibraryTree();
  $('#collections').innerHTML = state.collections.map(collection =>
    `<button class="nav-item ${state.collection === collection.id ? 'active' : ''}" data-collection="${escape(collection.id)}" title="${escape(collection.name)}">${icon('stack')}<span class="folder-label">${escape(collection.name)}</span><span class="nav-count">${collection.assetIds.filter(id => assetsById.has(id)).length}</span></button>`
  ).join('');
  renderTags();
}

function renderTags() {
  $('#new-tag').classList.toggle('hidden', !native);
  const parent = $('#sidebar-tags');
  const scope = collectionScope();
  if (!openTagGroups.has(scope)) openTagGroups.set(scope, new Set());
  const expanded = openTagGroups.get(scope);
  const search = $('#tag-search').value.trim();
  const tags = getNavSummary().tags;
  const tree = buildTagTree([{tags}], search);
  function renderBranches(branches) {
    return [...branches.values()].sort((a,b) => assetNameOrder.compare(a.name, b.name)).map(branch => {
      const tag = branch.tag
        ? '<button type="button" class="tag-filter' + (state.tag === branch.tag ? ' active' : '') + '" data-tag="' +
            escape(branch.tag) + '" title="' + escape(branch.tag) + '">' + escape(branch.name) + '</button>'
        : '';
      if (!branch.children.size) return tag;
      const path = branch.prefix + '/';
      const open = search || expanded.has(path) || state.tag?.startsWith(path);
      return '<details data-tag-group="' + escape(path) + '"' + (open ? ' open' : '') +
        '><summary>' + escape(branch.name) + '</summary><div class="tag-children">' +
        '<button type="button" data-tag-prefix="' + escape(path) + '" class="tag-filter' +
        (state.tag === path ? ' active' : '') + '">全部子标签</button>' + tag +
        renderBranches(branch.children) + '</div></details>';
    }).join('');
  }
  const markup = renderBranches(tree.children);
  if (parent.dataset.tagMarkup !== markup) {
    parent.dataset.tagMarkup = markup;
    parent.innerHTML = markup;
  }
  const suggestions = native ? suggestAssetTags(tags, search) : [];
  const groups = $('#tag-suggestion-groups');
  const suggestionMarkup = suggestions.map(([name, options]) =>
    '<div class="tag-suggestion-group"><p>' + escape(name) + '</p><div class="tag-suggestion-options">' +
    options.map(tag => '<button class="tag-filter" type="button" data-tag-suggestion="' + escape(tag) +
      '" title="添加标签 ' + escape(tag) + '">' + icon('plus') + escape(tag) + '</button>').join('') +
    '</div></div>'
  ).join('');
  if (groups.dataset.tagMarkup !== suggestionMarkup) {
    groups.dataset.tagMarkup = suggestionMarkup;
    groups.innerHTML = suggestionMarkup;
  }
  $('#tag-suggestions').hidden = !suggestions.length;
  $('#tag-search').classList.toggle('hidden', !tree.children.size && !search && !suggestions.length);
}
function renderLocation() {
  if (nativeDragOut) return;
  const lib = currentLibrary();
  const collection = currentCollection();
  const folders = folderAncestors(state.folder);
  const place = folders.at(-1)?.name || lib?.name || collection?.name || viewLabel(state.view);
  const root = team.active ? team.info.team.name : personalWorkspace.name;
  const parts = [`<button type="button" data-crumb-root title="查看全部资产">${escape(root)}</button>`];
  if (lib && folders.length) {
    parts.push(`<button type="button" data-crumb-folder="">${escape(lib.name)}</button>`);
    for (const folder of folders.slice(0, -1)) {
      parts.push(`<button type="button" data-crumb-folder="${escape(folder.path)}">${escape(folder.name)}</button>`);
    }
  }
  if (collection) parts.push('<span>合集</span>');
  parts.push(`<span aria-current="location">${escape(place)}</span>`);
  $('#breadcrumbs').innerHTML = parts.join(icon('chevron'));
  $('#page-title').textContent = place;
  const location = lib ? diskFolderPath(lib,state.folder) || [root,lib.name,...folders.map(item => item.name)].join(' › ')
    : collection ? [root,'合集',collection.name].join(' › ') : '';
  workbenchTabs.render(place, location);
  const description = lib
    ? (lib.path ? '' : '尚未链接源文件夹')
    : collection ? team.active ? '团队共享合集' : '此合集保存在当前个人库'
    : state.view === 'recent' ? '过去 7 天新加入的资产'
    : '';
  const note = $('#page-description');
  note.textContent = description;
  note.title = description;
  $('#folder-options').classList.toggle('hidden', !lib || effectiveAssetSearchScope() !== 'location');
  $('#edit-collection').classList.toggle('hidden', !collection);
  assetFolderHistory.recordLocation();
}
function renderSubfolders(focusing) {
  const folder = !focusing && state.library && !state.collection && isAssetView()
    ? findFolder(folderTrees.get(state.library), state.folder) : null;
  const grid = $('#subfolder-grid');
  const hasChildren = Boolean(folder?.children.length);
  $('#subfolder-section').classList.toggle('hidden', !hasChildren);
  $('#folder-assets-heading').classList.toggle('hidden', !hasChildren);
  grid.toggleAttribute('data-list', state.layout === 'list');
  if (folder === displayedSubfolder) return;
  displayedSubfolder = folder;
  grid.innerHTML = (folder?.children || []).map(child => {
    const label = escape(child.name);
    const glyph = folderAppearance.icon(state.library, child.path);
    const previews = child.previews?.map(preview => preview.id);
    const image = previews?.length
      ? `<img data-thumb="${escape(previews[0])}" data-thumb-candidates="${escape(JSON.stringify(previews))}" class="hidden" alt="" draggable="false">`
      : '';
    return `<button class="subfolder-card" type="button" data-library="${escape(state.library)}" data-subfolder="${escape(child.path)}" title="${label}">
      <span class="subfolder-cover"><span class="subfolder-placeholder">${glyph}</span>${image}<span class="subfolder-cover-badge">${glyph}</span></span>
      <span class="subfolder-caption"><strong><span>${label}</span></strong><small>${child.count.toLocaleString('zh-CN')} 项资产</small></span>
    </button>`;
  }).join('');
}
let subfolderTitleScroll;
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
$('#subfolder-grid').addEventListener('pointerover', event => {
  const name = event.target.closest('.subfolder-caption strong');
  if (!name || (event.relatedTarget instanceof Node && name.contains(event.relatedTarget)) ||
      event.pointerType === 'touch' || motionPreference.matches) return;
  const distance = name.scrollWidth - name.clientWidth;
  if (distance <= 1) return;
  name.classList.add('scrolling-title');
  subfolderTitleScroll = name.firstElementChild.animate(
    [{transform:'translateX(0)'}, {transform:`translateX(-${distance}px)`}],
    {delay:350, duration: Math.max(650, distance * 26), fill:'forwards'},
  );
});
$('#subfolder-grid').addEventListener('pointerout', event => {
  const name = event.target.closest('.subfolder-caption strong.scrolling-title');
  if (!name || (event.relatedTarget instanceof Node && name.contains(event.relatedTarget))) return;
  subfolderTitleScroll?.cancel();
  name.classList.remove('scrolling-title');
});
$('#subfolder-grid').addEventListener('click', event => {
  const card = event.target.closest('[data-subfolder]');
  if (!card || !state.library) return;
  openFolder(state.library,card.dataset.subfolder);
  if (event.detail === 0) $('#page-title').focus({preventScroll:true});
});
function renderAssets(){
  if (nativeDragOut) return;
  videoHover?.stop();
  renderAssetSort();
  assetTypePreferences.reload(libraryScope());
  if (!assetTypePreferences.categoryEnabled(state.kind)) state.kind = 'all';
  const jobs = state.view === 'jobs';
  $('#jobs-view').classList.toggle('hidden', !jobs);
  const showAssets = isAssetView();
  const navigationParent = jobs ? assetViewNavigationSlot : assetSearchToggle.parentElement;
  let navigationFocus;
  if (assetViewNavigation.parentElement !== navigationParent) {
    if (assetViewNavigation.contains(document.activeElement)) navigationFocus = document.activeElement;
    navigationParent.insertBefore(assetViewNavigation,jobs ? null : assetSearchToggle);
  }
  $('#workspace-asset-controls').hidden = !showAssets;
  syncAssetSearchToggle();
  const browse = currentAssetBrowse();
  const focus = browse?.focus;
  const groupSearch = $('#group-search-locations');
  const canGroupSearch = showAssets && !focus?.linked && Boolean(state.search) && state.layout !== 'masonry';
  const groupByOrigin = canGroupSearch && libraryPreferences.getItem(originGroupPreference) === 'true';
  groupSearch.hidden = !canGroupSearch;
  groupSearch.setAttribute('aria-pressed',String(groupByOrigin));
  navigationFocus?.focus({preventScroll:true});
  $('#asset-grid').classList.toggle('hidden', !showAssets);
  renderLocation();
  renderSubfolders(Boolean(focus) || effectiveAssetSearchScope() !== 'location');
  workspaceNavigation?.render();
  if (!isAssetView()) {
    renderFileCheck();
    videoCardDurations?.refresh();
    assetFilterToolbar.close();
    displayedAssetRows = [];
    if (jobs) renderJobs();
    for (const selector of ['#empty-state','#load-more','#show-earlier-assets','#bulk-bar']) $(selector).classList.add('hidden');
    return [];
  }
  const base = baseAssets();
  const view = assetView(base);
  quickFilters.render(view);
  assetFilterToolbar.render();
  const fileCheckMatcher = currentFileCheckMatcher();
  let candidates = focus?.linked ? linkedAssetRows(base,focus.ids) : view.rows;
  if (focus?.linked && fileCheckMatcher) candidates = candidates.filter(fileCheckMatcher);
  const ordered = browse?.order ? retainAssetOrder(candidates,browse.order) : candidates;
  const rows = focus && !focus.linked ? ordered.filter(asset => focus.ids.has(asset.id)) : ordered;
  assetSearchLocations.update(state.search ? JSON.stringify([libraryScope(),state.library,state.folder,state.view,
    state.collection,effectiveAssetSearchScope(),state.search]) : '',rows);
  renderFileCheck();
  if (focus) {
    const inFocus = new Set(rows.map(asset => asset.id));
    for (const id of markedAssets) if (!inFocus.has(id)) markedAssets.delete(id);
    if (!markedAssets.has(markedAnchor)) markedAnchor = null;
  }
  if (browse?.marker) browse.marker.available = view.rows.some(asset => asset.id === browse.marker.id);
  displayedAssetRows = rows;
  renderAssetBrowseControls(browse,base);
  $('#result-count').textContent = rows.length;
  $('#check-files').classList.toggle('hidden', !native || !rows.length);
  const grid = $('#asset-grid');
  const list = state.layout === 'list';
  const rowGroups = !groupByOrigin && browse?.formats && !focus && state.layout === 'grid' ? assetFormatGroups(rows) : null;
  const origins = groupByOrigin ? assetSearchLocations.groups(rows) : null;
  const anchorOrigin = origins && state.assetWindowAnchor && assetsById.get(state.assetWindowAnchor);
  const anchorGroup = anchorOrigin ? assetSearchLocations.group(anchorOrigin).key : null;
  if (anchorGroup) assetSearchLocations.opened.add(anchorGroup);
  const shownOrigins = origins ? [...origins.values()].slice(0,Math.ceil(state.limit / 60) * 40) : null;
  if (anchorGroup && origins.has(anchorGroup) && !shownOrigins.some(group => group.key === anchorGroup)) shownOrigins.push(origins.get(anchorGroup));
  $('#collapse-search-locations').hidden = !shownOrigins?.some(group => assetSearchLocations.opened.has(group.key));
  if (state.assetWindowAnchor && rowGroups) {
    browse.formats.delete(assetFormatGroup(assetsById.get(state.assetWindowAnchor)));
  }
  const gridRows = shownOrigins ? shownOrigins.flatMap(group => assetSearchLocations.opened.has(group.key) ? group.items : [])
    : rowGroups ? [...rowGroups].flatMap(([format,group]) => browse.formats.has(format) ? [] : group) : rows;
  grid.classList.toggle('list-mode', list);
  grid.classList.toggle('masonry-mode', state.layout === 'masonry');
  grid.toggleAttribute('data-quiet-browse',Boolean(browse?.quiet));
  grid.toggleAttribute('data-alternate-rows',list && libraryPreferences.getItem(alternateAssetRowsKey) === 'true');
  renderAssetBrowseOptions(browse);
  for (const [layout, selector] of Object.entries(assetViewButtons)) {
    const active = layout === state.layout;
    const button = $(selector);
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
    if (active) {
      assetDisplayToggle.querySelector('use').setAttribute('href',button.querySelector('use').getAttribute('href'));
      assetDisplayToggle.title = '视图设置 · ' + button.getAttribute('aria-label');
      assetDisplayToggle.setAttribute('aria-label',assetDisplayToggle.title);
    }
  }
  if (list) grid.setAttribute('role', 'table');
  else grid.removeAttribute('role');
  const anchorIndex = state.assetWindowAnchor ? gridRows.findIndex(asset => asset.id === state.assetWindowAnchor) : -1;
  const offset = anchorIndex >= 60 ? Math.floor(anchorIndex / 60) * 60 : 0;
  const visible = gridRows.slice(offset, offset + state.limit);
  $('#select-visible').disabled = !visible.length;
  const libraries = list ? new Map(state.libraries.map(library => [library.id, library])) : null;
  const focusedCard = document.activeElement?.matches('#asset-grid .asset-card') ? document.activeElement.dataset.id : null;
  grid.innerHTML = shownOrigins ? (list && visible.length ? assetListHeadings : '') + renderAssetOriginGroups(shownOrigins,visible,libraries)
    : rowGroups ? renderAssetFormatGroups(rowGroups,browse.formats,visible)
    : (list && visible.length ? assetListHeadings : '') +
      visible.map(asset => renderAssetCard(asset, libraries?.get(asset.libraryId))).join('');
  renderGridSize();
  videoCardDurations?.refresh();
  if (focusedCard) grid.querySelector(`.asset-card[data-id="${CSS.escape(focusedCard)}"]`)?.focus({preventScroll:true});
  const browsingLocation = effectiveAssetSearchScope() === 'location';
  const emptyCollection = browsingLocation && currentCollection() && !base.length;
  const emptyFolder = browsingLocation && currentLibrary() && !base.length;
  const emptyFavorites = browsingLocation && state.view === 'favorites' && !base.length;
  const emptyTeam = team.active && state.view === 'all' && !emptyCollection && !base.length;
  const showRemoved = emptyTeam && !state.libraries.length && folderContext.hasRemoved();
  $('#empty-heading').textContent = focus?.linked ? '文件夹选区中的资产已不可用'
    : focus ? '当前筛选下没有聚焦的资产' : emptyCollection ? '合集里还没有可用资产'
    : emptyFolder ? (state.recursive ? '此文件夹暂无资产' : '此文件夹暂无直接存放的资产')
    : emptyFavorites ? (favoriteExpiry.history ? '还没有到期的收藏' : '当前范围内没有收藏的资产')
    : showRemoved ? '团队库的文件夹已移除' : emptyTeam ? '团队库暂无资产' : '还没有匹配的资产';
  const description = focus?.linked ? '可返回原资产视图继续浏览。'
    : focus ? '可更改筛选条件或退出聚焦。' : emptyCollection ? '从资产列表把卡片拖到左侧的合集名称。'
    : emptyFavorites ? (favoriteExpiry.history ? '' : '在资产卡片上点击星标即可收藏。')
    : emptyTeam ? (!showRemoved && team.allLibraries.some(library => library.watching)
      ? 'NAS 共享目录里的素材会自动同步。' : '') : emptyFolder ? '' : '可以更改搜索词或筛选条件。';
  $('#empty-description').textContent = description;
  $('#empty-description').classList.toggle('hidden', !description);
  emptyAssetSearch.render({empty:!rows.length && !focus,filtered:Boolean(state.kind !== 'all' || state.rating || state.tag || state.workflow ||
    state.fileNameQuery || state.formatIncludes.length || state.formatExcludes.length || state.tagIncludes.length ||
    state.tagExcludes.length || state.quickFilters.length || fileCheckMatcher)});
  $('#clear-filters').classList.toggle('hidden', Boolean(emptyCollection || emptyFolder || emptyFavorites || emptyTeam || !$('#empty-search-help').hidden));
  $('#view-removed-folders').classList.toggle('hidden', !showRemoved);
  $('#show-earlier-assets').classList.toggle('hidden', offset === 0);
  const moreGroups = origins && shownOrigins.length < origins.size;
  const moreRows = gridRows.length > offset + state.limit;
  $('#empty-state').classList.toggle('hidden',rows.length!==0);
  $('#load-more').classList.toggle('hidden',!moreRows && !moreGroups);
  $('#load-more').textContent = moreGroups && !moreRows ? '加载更多位置' : '加载更多资产';
  loadVisibleThumbs();
  renderBulkBar(focus);
  return rows;
}
function renderAssetFormatGroups(groups,collapsed,visible) {
  const visibleGroups = assetFormatGroups(visible);
  return [...groups].map(([format,assets]) => {
    const closed = collapsed.has(format);
    const label = escape(format || '无扩展名');
    return `<div class="asset-format-group" role="heading" aria-level="3"><button type="button"
      data-asset-format-group="${escape(format)}" aria-expanded="${!closed}">${icon('chevron')}
      <strong>${label}</strong> <span>${assets.length.toLocaleString('zh-CN')} 项</span></button></div>` +
      (visibleGroups.get(format) || []).map(asset => renderAssetCard(asset)).join('');
  }).join('');
}
function renderAssetOriginGroups(groups,visible,libraries) {
  const visibleGroups = assetSearchLocations.groups(visible);
  return groups.map(({key,title,items}) => {
    const list = Boolean(libraries);
    const label = escape(title);
    const marked = items.some(asset => assetSearchLocations.alias(asset));
    const disclosure = `<button type="button" data-asset-origin-group="${escape(key)}" aria-expanded="${assetSearchLocations.opened.has(key)}"
       title="${label}">${icon('chevron')}<strong>${label}</strong><span>${items.length.toLocaleString('zh-CN')} 项</span>${marked ? '<span>有同一 NAS 原件</span>' : ''}</button>`;
    return `<div class="asset-format-group asset-origin-group" ${list ? 'role="row"' : ''}>
      <div class="asset-origin-group-controls" ${list ? 'role="cell"' : ''}>
        <div class="asset-origin-heading" ${list ? '' : 'role="heading" aria-level="3"'}>${disclosure}</div>
      </div>
      </div>` +
      (visibleGroups.get(key)?.items || []).map(asset => renderAssetCard(asset,libraries?.get(asset.libraryId))).join('');
  }).join('');
}
const assetListHeadings = `<div class="asset-list-header" role="row">
  <span class="asset-list-preview-heading" role="columnheader">预览</span>
  <div class="asset-list-columns" role="presentation">
    <span role="columnheader">名称</span><span role="columnheader">格式 / 类型</span><span role="columnheader">大小</span>
    <span role="columnheader" class="list-cell-modified">修改日期</span><span role="columnheader" class="list-cell-folder">文件夹</span>
    <span role="columnheader" class="list-cell-tags">标签</span><span role="columnheader" class="list-cell-added">入库日期</span>
    <span role="columnheader" class="list-cell-status">状态 / 评分</span><span role="columnheader" class="list-cell-notes">备注</span>
  </div>
</div>`;
const listDate = new Intl.DateTimeFormat('zh-CN', {year:'numeric',month:'2-digit',day:'2-digit'});
const listDateDetails = new Intl.DateTimeFormat('zh-CN', {
  year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',
});

function listCell(key, markup, title) {
  const tooltip = title ? ` title="${escape(title)}"` : '';
  return `<span class="list-cell-${key}" role="cell"${tooltip}>${markup || '—'}</span>`;
}

function listDateCell(key, value) {
  const time = new Date(timestamp(value));
  if (!Number.isFinite(+time) || +time <= 0) return listCell(key, '');
  return listCell(key, `<time datetime="${time.toISOString()}">${listDate.format(time)}</time>`, listDateDetails.format(time));
}

function renderAssetListDetails(asset, library) {
  const format = [asset.ext.toUpperCase(), displayAssetType(asset)].filter(Boolean).join(' · ');
  const path = asset.path || '';
  const absoluteParent = path.slice(0, Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
  const relative = relativeAssetPath(asset, library);
  const relativeParent = relative?.split('/').slice(0, -1).join('/') || '';
  const folder = teamMaterialSource(asset,library) || relativeParent || library?.name || absoluteParent;
  const tags = asset.tags.join(' · ');
  const status = workflowLabels[asset.workflow];
  const rating = asset.rating > 0 ? '★ ' + asset.rating : '';
  const notes = asset.notes?.trim() || '';
  return listCell('format', escape(format), format) +
    listCell('size', Number.isFinite(asset.size) && asset.size >= 0 ? bytes(asset.size) : '') +
    listDateCell('modified', asset.modified) +
    listCell('folder', escape(folder), absoluteParent || [library?.name, relativeParent].filter(Boolean).join(' / ')) +
    listCell('tags', escape(tags), tags) +
    listDateCell('added', asset.added) +
    listCell('status',
      (status ? `<span class="workflow-pill" data-status="${escape(asset.workflow)}">${escape(status)}</span>` : '') +
      (rating ? `<span class="rating-value">${escape(rating)}</span>` : ''),
      [status,rating].filter(Boolean).join(' · ')) +
    listCell('notes', escape(notes.replace(/\s+/g, ' ')), notes);
}

function teamMaterialSource(asset,library) {
  if (!team.active || state.view !== 'favorites' && !state.collection) return '';
  library ||= state.libraries.find(item => item.id === asset.libraryId);
  const relative = relativeAssetPath(asset,library);
  return [library?.name, relative?.split('/').slice(0,-1).join('/')].filter(Boolean).join(' / ');
}

function masonryAspectKey(asset) {
  return JSON.stringify([libraryScope(), asset.id, asset.size, asset.modified, Boolean(asset.thumbnail), customCovers.has(asset.id)]);
}

function renderAssetCard(asset, library) {
  const list = state.layout === 'list';
  const id = escape(asset.id);
  const title = escape(asset.name);
  const marked = markedAssets.has(asset.id);
  const focused = asset.id === state.selected;
  const fileState = fileStates.get(asset.id);
  const fileWarning = fileState ? (fileState === 'missing' ? '文件缺失' : '无法访问') : '';
  const nameHeading = `<h3 class="card-name" title="${title}">${title}</h3>`;
  const nameRow = nativeDragOut && explorerAssetFile(asset)
    ? `<div class="asset-card-name-row">${nameHeading}<button type="button" class="icon-button card-source" data-reveal-source="${id}" aria-label="定位原文件 ${title}" title="定位原文件">${icon('locate')}</button></div>`
    : nameHeading;
  const secondaryName = list && (distinctAssetFileName(asset) || asset.subtitle);
  const source = !list && teamMaterialSource(asset,library);
  const sourceLine = source ? `<small class="asset-card-origin" title="${escape(source)}">${escape(source)}</small>` : '';
  const alias = state.search ? assetSearchLocations.alias(asset) : null;
  const aliasBadge = alias ? `<small class="asset-origin-alias" title="${escape(alias.path)}">同一 NAS 原件</small>` : '';
  const format = escape(asset.ext.toUpperCase());
  const cardLabel = escape(assetCardLabel(asset));
  const placeholder = icon(kindIcons[assetTypePreferences.effectiveKind(asset)] || 'box', 'placeholder-icon');
  const thumbnailFallback = list ? placeholder : `<span class="card-thumb-placeholder" aria-hidden="true">
    ${placeholder}${format ? `<span class="card-thumb-format">${format}</span>` : ''}</span>`;
  return `<article class="asset-card ${focused ? 'selected' : ''} ${marked ? 'checked' : ''}" data-id="${id}" data-masonry-aspect-key="${escape(masonryAspectKey(asset))}" ${asset.kind === 'video' ? 'data-video-hover' : ''} tabindex="0" aria-label="${cardLabel}" aria-haspopup="menu" ${focused ? 'aria-current="true"' : ''}${list ? ' role="row"' : ''}>
    <div class="card-thumb"${list ? ' role="cell"' : ''}>
      ${thumbnailFallback}
      <img data-thumb="${id}" alt="" draggable="false" class="hidden">
      ${list ? '' : `<span class="format-badge">${format}</span>`}
      ${fileWarning && !list ? '<span class="file-state">' + fileWarning + '</span>' : ''}
      <button class="icon-button card-favorite ${asset.favorite ? 'is-favorite' : ''}" data-favorite="${id}" title="${asset.favorite ? '取消收藏' : '收藏资产'}">${icon('star')}</button>
      ${native && !list && asset.kind === 'video' && !fileWarning ? `<span class="card-video-duration hidden" data-video-duration="${id}" aria-hidden="true"></span>` : ''}
      <button class="card-check" data-mark="${id}" aria-label="选择 ${title}" aria-pressed="${marked}">${icon('check')}</button>
      ${nativeDragOut && (!isTeamAsset(asset) || asset.teamMounted) ? '<button type="button" class="card-native-drag" data-native-drag title="拖到其他桌面软件" aria-label="拖到其他桌面软件">' + icon('drag-out') + '</button>' : ''}
    </div>
    <div class="card-info"${list ? ' role="presentation"' : ''}>
      ${list ? `<div class="asset-list-name" role="cell">${nameRow}
        ${secondaryName ? `<small title="${escape(secondaryName)}">${escape(secondaryName)}</small>` : ''}
        ${fileWarning ? `<small class="asset-list-file-warning">${fileWarning}</small>` : ''}${aliasBadge}
      </div>${renderAssetListDetails(asset, library)}` : nameRow + sourceLine + aliasBadge}
    </div>
  </article>`;
}
function distinctAssetFileName(asset) {
  const filename = (asset.relativePath || asset.path || '').split(/[/\\]/).pop();
  if (!filename || filename === asset.name || filename.toLowerCase() === (asset.name + '.' + asset.ext).toLowerCase()) return '';
  return filename;
}
function assetCardLabel(asset, duration) {
  const filename = distinctAssetFileName(asset);
  const format = asset.ext.toUpperCase();
  const displayName = filename ? `${asset.name}，文件名 ${filename}` : asset.name;
  const fileState = fileStates.get(asset.id);
  return [displayName,format,duration && `时长 ${duration}`,asset.favorite ? '已收藏' : '未收藏',
    state.search && assetSearchLocations.alias(asset) && '同一 NAS 原件',
    fileState && (fileState === 'missing' ? '文件缺失' : '无法访问')].filter(Boolean).join('，');
}
function renderBulkBar(focus = currentAssetBrowse()?.focus) {
  $('#bulk-bar').classList.toggle('hidden', !markedAssets.size);
  $('#selection-count').textContent = `已选 ${markedAssets.size} 项`;
  $('#focus-marked-assets').hidden = Boolean(focus);
  $('#compare-assets').disabled = markedAssets.size < 2 || markedAssets.size > 4;
  $('#contact-sheet-assets').disabled = markedAssets.size > contactSheetLimit;
  $('#batch-asset-ai').classList.toggle('hidden', !native);
  $('#batch-thumbnails').classList.toggle('hidden', !native);
  $('#remove-from-collection').classList.toggle('hidden', !currentCollection());
}

function currentAssetBrowse(create = false) {
  if (!create && !assetBrowseTabs.size) return null;
  for (const id of assetBrowseTabs.keys()) {
    if (!workbenchTabs.hasTab(id)) assetBrowseTabs.delete(id);
  }
  const tab = workbenchTabs.activeId();
  if (!tab) return null;
  const location = JSON.stringify([collectionScope(),state.view,state.library,state.folder,state.collection]);
  let browse = assetBrowseTabs.get(tab);
  if (browse?.location === location) return browse;
  if (!create) {
    assetBrowseTabs.delete(tab);
    return null;
  }
  browse = {location};
  assetBrowseTabs.set(tab,browse);
  return browse;
}

function assetBrowseCard(id) {
  return id ? $(`#asset-grid .asset-card[data-id="${CSS.escape(id)}"]`) : null;
}

function renderAssetBrowseOptions(browse) {
  $('#asset-freeze-order').setAttribute('aria-pressed',String(Boolean(browse?.order)));
  const grouping = $('#asset-group-formats');
  grouping.disabled = Boolean(browse?.focus) || state.layout !== 'grid';
  grouping.setAttribute('aria-pressed',String(Boolean(browse?.formats) && !grouping.disabled));
  $('#asset-quiet-browse').setAttribute('aria-pressed',String(Boolean(browse?.quiet)));
  $('#asset-alternate-rows').setAttribute('aria-pressed',String(libraryPreferences.getItem(alternateAssetRowsKey) === 'true'));
  const neutralPreview = libraryPreferences.getItem(neutralAssetPreviewKey) === 'true';
  document.documentElement.toggleAttribute('data-neutral-asset-preview',neutralPreview);
  $('#asset-neutral-canvas').setAttribute('aria-pressed',String(neutralPreview));
}

$('#asset-freeze-order').addEventListener('click',() => {
  const browse = currentAssetBrowse(true);
  if (!browse) return;
  if (browse.order) delete browse.order;
  else browse.order = (browse.focus ? filtered() : displayedAssetRows).map(asset => asset.id);
  renderAssets();
});
$('#asset-group-formats').addEventListener('click',() => {
  const browse = currentAssetBrowse(true);
  if (!browse || browse.focus || state.layout !== 'grid') return;
  if (browse.formats) delete browse.formats;
  else browse.formats = new Set();
  renderAssets();
});
$('#asset-quiet-browse').addEventListener('click',() => {
  const browse = currentAssetBrowse(true);
  if (!browse) return;
  browse.quiet = !browse.quiet;
  if (browse.quiet) videoHover?.stop();
  renderAssets();
});
$('#asset-alternate-rows').addEventListener('click',() => {
  libraryPreferences.setItem(alternateAssetRowsKey,String(libraryPreferences.getItem(alternateAssetRowsKey) !== 'true'));
  renderAssets();
});
$('#asset-neutral-canvas').addEventListener('click',() => {
  libraryPreferences.setItem(neutralAssetPreviewKey,String(libraryPreferences.getItem(neutralAssetPreviewKey) !== 'true'));
  renderAssetBrowseOptions(currentAssetBrowse());
});
$('#asset-grid').addEventListener('click',event => {
  const toggle = event.target.closest('[data-asset-format-group]');
  const collapsed = currentAssetBrowse()?.formats;
  if (!toggle || !collapsed) return;
  const format = toggle.dataset.assetFormatGroup;
  if (collapsed.has(format)) collapsed.delete(format);
  else {
    collapsed.add(format);
    if (state.assetWindowAnchor && assetFormatGroup(assetsById.get(state.assetWindowAnchor)) === format) state.assetWindowAnchor = null;
  }
  renderAssets();
  $(`#asset-grid [data-asset-format-group="${CSS.escape(format)}"]`)?.focus({preventScroll:true});
});
$('#group-search-locations').addEventListener('click',event => {
  libraryPreferences.setItem(originGroupPreference,String(event.currentTarget.getAttribute('aria-pressed') !== 'true'));
  state.assetWindowAnchor = null;
  renderAssets();
});
$('#collapse-search-locations').addEventListener('click',() => {
  assetSearchLocations.opened.clear();
  state.assetWindowAnchor = null;
  renderAssets();
  $('#group-search-locations').focus({preventScroll:true});
});
$('#asset-grid').addEventListener('click',event => {
  const toggle = event.target.closest('[data-asset-origin-group]');
  if (!toggle) return;
  const key = toggle.dataset.assetOriginGroup;
  if (!assetSearchLocations.opened.delete(key)) assetSearchLocations.opened.add(key);
  state.assetWindowAnchor = null;
  renderAssets();
  $(`#asset-grid [data-asset-origin-group="${CSS.escape(key)}"]`)?.focus({preventScroll:true});
});

function linkedAssetRows(base,ids) {
  return base.filter(asset => ids.has(asset.id) && assetTypePreferences.enabled(asset));
}

function renderLinkedAssetSelection(browse,base) {
  const button = $('#show-linked-asset-selection');
  const selection = !browse?.focus && browse?.linkedSelection;
  if (!selection) {
    button.hidden = true;
    return;
  }
  const rows = linkedAssetRows(base ?? baseAssets(),selection.ids);
  const displayed = new Set(displayedAssetRows.filter(asset => selection.ids.has(asset.id)).map(asset => asset.id));
  button.hidden = !rows.some(asset => !displayed.has(asset.id));
  if (!button.hidden) button.textContent = `查看文件夹选区（${rows.length}）`;
}

function renderAssetBrowseControls(browse,base) {
  const exit = $('#exit-asset-focus');
  exit.hidden = !browse?.focus;
  const label = browse?.focus?.linked ? '返回原资产视图' : '退出聚焦';
  exit.querySelector('span').textContent = label;
  exit.title = label + ' (Esc)';
  renderLinkedAssetSelection(browse,base);
  const marker = browse?.marker;
  const asset = assetsById.get(marker?.id);
  if (asset === undefined && marker) delete browse.marker;
  $('#asset-browse-marker').hidden = !asset;
  if (!asset) return;
  const markerLabel = '返回标记 · ' + asset.name;
  const button = $('#return-to-asset-marker');
  button.title = marker.available ? markerLabel : markerLabel + '（当前筛选未显示）';
  button.setAttribute('aria-label',button.title);
}

function captureAssetBrowseScroll(scroll) {
  const position = {scrollTop:scroll.scrollTop};
  const top = scroll.getBoundingClientRect().top + scroll.clientTop;
  const bottom = top + scroll.clientHeight;
  for (const card of $$('#asset-grid .asset-card')) {
    const bounds = card.getBoundingClientRect();
    if (bounds.bottom > top && bounds.top < bottom) {
      position.id = card.dataset.id;
      position.offset = bounds.top - top;
      break;
    }
  }
  return position;
}

function startAssetFocus() {
  const ids = new Set(displayedAssetRows.filter(asset => markedAssets.has(asset.id)).map(asset => asset.id));
  if (!ids.size) return toast('当前筛选未显示已选资产');
  const browse = currentAssetBrowse(true);
  if (!browse || browse.focus) return;
  const scroll = $('#browser-scroll');
  browse.focus = {ids, limit:state.limit, anchor:state.assetWindowAnchor, position:captureAssetBrowseScroll(scroll)};
  state.assetWindowAnchor = null;
  renderAssets();
  scroll.scrollTop = 0;
  $('#exit-asset-focus').focus({preventScroll:true});
}

async function showLinkedAssetSelection() {
  const browse = currentAssetBrowse();
  const selection = browse?.linkedSelection;
  if (!selection || browse.focus || !fileWorkspace.hidden) return;
  const rows = linkedAssetRows(baseAssets(),selection.ids);
  const ids = new Set(rows.map(asset => asset.id));
  const id = ids.has(selection.lead) ? selection.lead : rows[0]?.id;
  if (!id) return;
  const previousSelection = state.selected;
  if (editor.saving) throw Error('正在保存资产详情，请稍后再试');
  if (editor.dirty && previousSelection !== id && !await confirmDiscardWorkspaceEdits(true)) return;
  if (!fileWorkspace.hidden || browse !== currentAssetBrowse() || browse.linkedSelection !== selection ||
      browse.focus || editor.saving || state.selected !== previousSelection ||
      !linkedAssetRows(baseAssets(),ids).some(asset => asset.id === id)) return;

  const scroll = $('#browser-scroll');
  browse.focus = {ids,linked:true,limit:state.limit,anchor:state.assetWindowAnchor,
    position:captureAssetBrowseScroll(scroll),selection:{selected:state.selected,marked:[...markedAssets],anchor:markedAnchor}};
  if (state.selected !== id) editor.dirty = false;
  markedAssets.clear();
  if (ids.size > 1) for (const assetId of ids) markedAssets.add(assetId);
  markedAnchor = markedAssets.has(id) ? id : null;
  state.limit = 60;
  state.assetWindowAnchor = id;
  renderAssets();
  scroll.scrollTop = 0;
  if (state.selected !== id) void selectAsset(id).catch(error);
  assetBrowseCard(id)?.scrollIntoView({block:'nearest'});
  $('#exit-asset-focus').focus({preventScroll:true});
}

function leaveAssetFocus(browse) {
  const focus = browse?.focus;
  if (!focus) return null;
  delete browse.focus;
  state.limit = focus.limit;
  state.assetWindowAnchor = focus.anchor;
  if (focus.selection) {
    const {selected,marked,anchor} = focus.selection;
    markedAssets.clear();
    for (const id of marked) if (assetsById.has(id)) markedAssets.add(id);
    markedAnchor = markedAssets.has(anchor) ? anchor : null;
    if (!editor.dirty && !editor.saving) {
      const id = assetsById.has(selected) ? selected : null;
      if (id !== state.selected) void selectAsset(id).catch(error);
    }
  }
  return focus.position;
}

function restoreAssetBrowseScroll(position) {
  const scroll = $('#browser-scroll');
  const card = assetBrowseCard(position.id);
  scroll.scrollTop = position.scrollTop;
  if (card) {
    const top = scroll.getBoundingClientRect().top + scroll.clientTop;
    scroll.scrollTop += card.getBoundingClientRect().top - top - position.offset;
  }
  return card;
}

function exitAssetFocus() {
  const position = leaveAssetFocus(currentAssetBrowse());
  if (!position) return false;
  const exitingByButton = document.activeElement === $('#exit-asset-focus');
  renderAssets();
  const card = restoreAssetBrowseScroll(position);
  if (exitingByButton) {
    (card || $('#asset-grid .asset-card') || assetSearchToggle).focus({preventScroll:true});
  }
  return true;
}

function setAssetBrowseMarker(id) {
  const browse = currentAssetBrowse(true);
  if (!browse || !assetsById.has(id) || !assetBrowseCard(id)) return;
  if (browse.marker?.id === id) delete browse.marker;
  else browse.marker = {id,available:true};
  renderAssetBrowseControls(browse);
}

function returnToAssetBrowseMarker() {
  const browse = currentAssetBrowse();
  const marker = browse?.marker;
  if (!marker?.available) return toast('当前筛选未显示标记资产');
  if (browse.focus && !browse.focus.ids.has(marker.id)) {
    leaveAssetFocus(browse);
    state.assetWindowAnchor = marker.id;
    renderAssets();
  } else if (!assetBrowseCard(marker.id)) {
    state.assetWindowAnchor = marker.id;
    renderAssets();
  }
  const card = assetBrowseCard(marker.id);
  if (!card) return toast('未找到标记资产');
  card.scrollIntoView({block:'nearest'});
  card.focus({preventScroll:true});
  highlightAssetCard(card);
}

$('#focus-marked-assets').addEventListener('click',startAssetFocus);
$('#show-linked-asset-selection').addEventListener('click',() => showLinkedAssetSelection().catch(error));
$('#exit-asset-focus').addEventListener('click',exitAssetFocus);
$('#return-to-asset-marker').addEventListener('click',returnToAssetBrowseMarker);
$('#clear-asset-marker').addEventListener('click',() => {
  const browse = currentAssetBrowse();
  if (!browse?.marker) return;
  const card = assetBrowseCard(browse.marker.id);
  delete browse.marker;
  renderAssetBrowseControls(browse);
  (card || assetSearchToggle).focus({preventScroll:true});
});

const thumbnailViewport = $('#browser-scroll');
const thumbnailMargin = 160;
// The native preview worker runs two image jobs. Avoid queuing extra work behind them.
const thumbnailJobs = native ? 2 : 4;
const thumbQueue = new Set();
let thumbActive=0,thumbPrefetch=0,thumbFrame=0,thumbCacheBytes=0,thumbGeneration=0;
const thumbObserver = new IntersectionObserver(entries => {
  for (const entry of entries) {
    const img = entry.target.querySelector('[data-thumb]');
    if (!img) continue;
    if (entry.isIntersecting) thumbQueue.add(img);
    else thumbQueue.delete(img);
  }
  scheduleThumbs();
}, {root:thumbnailViewport,rootMargin:`${thumbnailMargin}px 0px`});
thumbnailViewport.addEventListener('scroll',scheduleThumbs,{passive:true});
const pendingThumbnails = new Map();
const thumbnailRetry = new Map();
const thumbnailMisses = new Map();
const thumbnailRetryDelay = 20_000;
function resetThumbnails() {
  thumbCache.clear();
  thumbnailRetry.clear();
  thumbnailMisses.clear();
  thumbCacheBytes = 0;
  thumbGeneration++;
  if (!nativeDragOut) assetRepresentationStatus.updateCover(state.selected);
}
function loadVisibleThumbs() {
  thumbObserver.disconnect();
  thumbQueue.clear();
  for (const img of $$('[data-thumb]')) observeThumbnail(img);
}
function unmountedTeamThumbnail(asset) {
  return isTeamAsset(asset) && !asset.teamMounted;
}
function thumbnailCacheOnly(asset) {
  return native && (!state.library || unmountedTeamThumbnail(asset));
}
function thumbnailCoolingDown(asset) {
  const previous = thumbnailRetry.get(asset.id);
  if (!previous) return false;
  if (previewChanged(previous.asset, asset)) {
    thumbnailRetry.delete(asset.id);
    return false;
  }
  return previous.until > performance.now();
}
function observeThumbnail(img, after = null) {
  const ids = img.dataset.thumbCandidates ? JSON.parse(img.dataset.thumbCandidates) : [img.dataset.thumb];
  const start = after === null ? 0 : ids.indexOf(after) + 1;
  for (const id of ids.slice(start)) {
    const asset = assetsById.get(id);
    if (!asset || (!native && unmountedTeamThumbnail(asset))) continue;
    const cached = thumbCache.get(id);
    if (cached === null || (cached === undefined && thumbnailCoolingDown(asset))) continue;
    img.dataset.thumb = id;
    setThumb(img, cached);
    if (cached === undefined) thumbObserver.observe(img.parentElement);
    return;
  }
  setThumb(img, null);
}
function setThumb(img, url) {
  if (url) img.src = url;
  else img.removeAttribute('src');
  img.classList.toggle('hidden', !url);
  img.previousElementSibling?.classList.toggle('hidden', Boolean(url));
}
$('#asset-grid').addEventListener('error', event => {
  const img = event.target;
  if (img.matches('.card-thumb img[data-thumb]') && img.hasAttribute('src')) setThumb(img, null);
}, true);
function scheduleThumbs() {
  if (!thumbFrame && thumbQueue.size) thumbFrame = requestAnimationFrame(() => {
    thumbFrame = 0;
    pumpThumbs();
  });
}

function nextThumbnail(viewport, allowPrefetch) {
  let nearby;
  let nearest = thumbnailMargin;
  for (const img of thumbQueue) {
    if (!img.isConnected) {
      thumbQueue.delete(img);
      continue;
    }
    const bounds = img.parentElement.getBoundingClientRect();
    if (!bounds.height || bounds.left >= viewport.right || bounds.right <= viewport.left) continue;
    if (bounds.top < viewport.bottom && bounds.bottom > viewport.top) return {img,prefetch:false};
    const distance = Math.max(viewport.top - bounds.bottom,bounds.top - viewport.bottom);
    if (allowPrefetch && distance < nearest) {
      nearby = img;
      nearest = distance;
    }
  }
  return nearby && {img:nearby,prefetch:true};
}
function cacheThumb(id,url){thumbCacheBytes-=thumbCache.get(id)?.length||0;thumbCache.set(id,url);thumbCacheBytes+=url?.length||0;while(thumbCache.size>180||thumbCacheBytes>32*1024*1024){const key=thumbCache.keys().next().value;thumbCacheBytes-=thumbCache.get(key)?.length||0;thumbCache.delete(key);}}
function cacheThumbnailResult(asset, url, cacheOnly) {
  const {id} = asset;
  const unmounted = unmountedTeamThumbnail(asset);
  if (asset.kind === 'video' || unmounted) {
    if (!url) {
      const now = performance.now();
      const previous = thumbnailRetry.get(id);
      if (previous && !previewChanged(previous.asset, asset)) {
        if (previous.until <= now) previous.until = now + thumbnailRetryDelay;
        return;
      }
      const retry = {asset, until:now + thumbnailRetryDelay};
      thumbnailRetry.set(id, retry);
      if (thumbnailRetry.size > 180) thumbnailRetry.delete(thumbnailRetry.keys().next().value);
      assetRepresentationStatus.updateCover(id);
      if (unmounted) return;
      setTimeout(() => {
        if (thumbnailRetry.get(id) !== retry || previewChanged(asset, assetsById.get(id))) return;
        const thumbnail = $(`#asset-grid:not(.hidden) .asset-card[data-id="${CSS.escape(id)}"] [data-thumb]`);
        if (thumbnail) observeThumbnail(thumbnail);
      }, thumbnailRetryDelay);
      return;
    }
    thumbnailRetry.delete(id);
  }
  if (!url && cacheOnly) {
    thumbnailMisses.set(id, asset);
    if (thumbnailMisses.size > 180) thumbnailMisses.delete(thumbnailMisses.keys().next().value);
  } else {
    thumbnailMisses.delete(id);
    cacheThumb(id, url || null);
  }
  assetRepresentationStatus.updateCover(id);
}
async function renderModelThumbnail(asset, size, batch = false) {
  const payload = await api('read_preview', {id:asset.id,mode:'mesh_thumbnail',size});
  thumbnailRenderer.fixedSize = {width:size,height:Math.round(size * 234 / 320)};
  loadMesh(thumbnailRenderer, payload, asset);
  const dataUrl = thumbnailRenderer.canvas.toDataURL('image/webp', .84);
  if (native && payload.cacheKey) {
    const store = api('store_model_thumbnail', {id:asset.id,size,cacheKey:payload.cacheKey,dataUrl,batch});
    if (batch) await store;
    else store.catch(() => {});
  } else if (batch) {
    throw Error('模型已改变，未保存缩略图');
  }
  return dataUrl;
}

let videoThumbnails = Promise.resolve();
const pendingVideoThumbnails = new Map();

function waitForVideoFrame(video, event, deadline, change, signal) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timeout);
      video.removeEventListener(event, ready);
      video.removeEventListener('error', failed);
      signal?.removeEventListener('abort', cancelled);
    };
    const ready = () => {
      cleanup();
      resolve();
    };
    const failed = () => {
      cleanup();
      reject(Error('无法读取视频帧'));
    };
    const cancelled = () => {
      cleanup();
      reject(signal.reason);
    };
    const timeout = setTimeout(() => {
      cleanup();
      reject(Error('读取视频帧超时'));
    }, Math.max(0, deadline - performance.now()));
    video.addEventListener(event, ready);
    video.addEventListener('error', failed);
    if (signal?.aborted) return cancelled();
    signal?.addEventListener('abort', cancelled, {once:true});
    try { change?.(); }
    catch (failure) { cleanup(); reject(failure); }
  });
}

async function loadVideoCardDuration(asset, signal) {
  const {path} = await api('asset_video_source', {id:asset.id, pathOnly:true});
  signal.throwIfAborted();
  const video = document.createElement('video');
  video.preload = 'metadata';
  try {
    await waitForVideoFrame(video, 'loadedmetadata', performance.now() + 8_000, () => {
      video.src = window.__TAURI__.core.convertFileSrc(path);
    }, signal);
    return video.duration;
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}

async function captureVideoThumbnail(url, size, deadline) {
  const video = document.createElement('video');
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.playsInline = true;
  try {
    await waitForVideoFrame(video, 'loadeddata', deadline, () => {
      video.src = url;
    });
    if (!video.videoWidth || !video.videoHeight) throw Error('视频没有可显示的画面');
    const scale = Math.min(1, size / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = canvas.getContext('2d');
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    if (Number.isFinite(video.duration) && video.duration > 0.1) {
      try {
        const sampleDeadline = Math.min(deadline, performance.now() + 1_200);
        const sample = Math.min(3, video.duration * 0.12);
        await waitForVideoFrame(video, 'seeked', sampleDeadline, () => { video.currentTime = sample; });
        if (video.readyState >= video.HAVE_CURRENT_DATA) context.drawImage(video, 0, 0, canvas.width, canvas.height);
      } catch {
        // The initial frame stays available when a seek cannot finish.
      }
    }
    return canvas.toDataURL('image/webp', 0.82);
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}

async function loadVideoThumbnailFrame({url, path}, size) {
  const deadline = performance.now() + 12_000;
  if (url) {
    try {
      return await captureVideoThumbnail(url, size, deadline - 3_000);
    } catch {
      // The existing asset protocol is still available when the range stream fails.
    }
  }
  return captureVideoThumbnail(window.__TAURI__.core.convertFileSrc(path), size, deadline);
}

function renderVideoThumbnail(asset, size, batch = false) {
  const scope = collectionScope();
  const coverRevision = coverRevisions.get(asset.id);
  const key = JSON.stringify([scope, asset.id, asset.path, asset.modified, asset.size, coverRevision, size, batch]);
  const pending = pendingVideoThumbnails.get(key);
  if (pending) return pending;
  const stillCurrent = () => scope === collectionScope() && coverRevisions.get(asset.id) === coverRevision &&
    !previewChanged(asset, assetsById.get(asset.id));
  const task = videoThumbnails.then(async () => {
    if (!stillCurrent()) {
      throw Error('视频已从当前目录移除');
    }
    const source = await api('asset_video_source', {id:asset.id,size});
    const {cacheKey} = source;
    if (!cacheKey) throw Error('视频已改变，未保存缩略图');
    let dataUrl;
    try {
      dataUrl = await loadVideoThumbnailFrame(source, size);
    } catch (captureFailure) {
      if (!stillCurrent()) throw captureFailure;
      try {
        const result = await api('generate_system_video_thumbnail', {id:asset.id,size,cacheKey,batch});
        if (result?.url) return result;
      } catch (failure) {
        const message = String(failure?.message || failure);
        throw Error(`${captureFailure.message} · ${message}`);
      }
      throw captureFailure;
    }
    if (!stillCurrent()) throw Error('视频或封面已改变，未保存缩略图');
    const store = api('store_video_thumbnail', {id:asset.id,size,cacheKey,dataUrl,batch});
    const result = await (batch ? store : store.catch(() => null));
    return {url:dataUrl, state:result?.state};
  }).finally(() => pendingVideoThumbnails.delete(key));
  pendingVideoThumbnails.set(key, task);
  videoThumbnails = task.catch(() => {});
  return task;
}

function thumbnailRequestKey(asset, size, cacheOnly, indexedOnly) {
  return JSON.stringify([asset.id, size, thumbGeneration, coverRevisions.get(asset.id),
    asset.path, asset.modified, asset.size, asset.thumbnail, asset.teamMounted, cacheOnly, indexedOnly]);
}

function readThumbnail(asset, size, cacheOnly, indexedOnly = false) {
  const key = thumbnailRequestKey(asset, size, cacheOnly, indexedOnly);
  let request = pendingThumbnails.get(key);
  if (!request) {
    const load = indexedOnly
      ? api('read_preview', {id:asset.id,mode:'thumbnail_cached',size}).then(preview => preview?.url)
      : loadThumbnail(asset, size, cacheOnly);
    request = load.finally(() => pendingThumbnails.delete(key));
    pendingThumbnails.set(key, request);
  }
  return request;
}

async function loadThumbnail(asset, size, cacheOnly) {
  const sharedOnly = cacheOnly && native && isTeamAsset(asset) && asset.teamMounted && asset.kind !== 'video';
  const customCover = customCovers.has(asset.id);
  const readImage = async mode => (await api('read_preview', {id:asset.id,mode,size}).catch(() => null))?.url;
  if (native && ['max', 'ies'].includes(asset.ext)) {
    const local = customCover ? null : await readImage('thumbnail_cached');
    return local || readImage('thumbnail');
  }
  if (native && cacheOnly && (!isTeamAsset(asset) || asset.teamMounted) &&
      ['hip', 'hiplc', 'hipnc'].includes(asset.ext)) {
    return readImage('thumbnail_shared');
  }
  if (sharedOnly && customCover) return readImage('thumbnail_shared');
  if (customCover) cacheOnly = false;
  const existing = await readImage(cacheOnly ? 'thumbnail_cached' : 'thumbnail');
  if (existing) return existing;
  const browseSizeLimit = asset.ext === 'png' ? pngBrowseSizeLimit : rasterBrowseSizeLimit;
  if (cacheOnly && asset.kind === 'texture' && asset.size <= browseSizeLimit &&
      (!isTeamAsset(asset) || asset.teamMounted)) {
    // The native route looks for a NAS thumbnail before decoding the source.
    return readImage('thumbnail');
  }
  if (native && asset.kind === 'video') {
    if (cacheOnly) {
      const located = await readImage('thumbnail');
      if (located) return located;
    }
    return (await renderVideoThumbnail(asset, size)).url;
  }
  if (sharedOnly) {
    const shared = await readImage('thumbnail_shared');
    if (shared) return shared;
  }
  if (!modelThumbnailCapable(asset) || (cacheOnly && !isNativeMeshFile(asset))) return null;
  if (cacheOnly && !sharedOnly) {
    const cover = await readImage('thumbnail');
    if (cover) return cover;
  }
  return renderModelThumbnail(asset, size);
}

function pumpThumbs() {
  const viewport = thumbnailViewport.getBoundingClientRect();
  while (thumbActive < thumbnailJobs && thumbQueue.size) {
    const next = nextThumbnail(viewport,!thumbPrefetch && thumbActive < thumbnailJobs - 1);
    if (!next) return;
    const {img,prefetch} = next;
    thumbQueue.delete(img);
    thumbObserver.unobserve(img.parentElement);
    const id = img.dataset.thumb;
    const before = assetsById.get(id);
    if (!before) continue;
    const cached = thumbCache.get(id);
    if (cached !== undefined || thumbnailCoolingDown(before)) {
      if (cached) setThumb(img, cached);
      else observeThumbnail(img, id);
      continue;
    }
    const coverRevision = coverRevisions.get(id);
    const generation = thumbGeneration;
    const cacheOnly = thumbnailCacheOnly(before);
    const unmounted = unmountedTeamThumbnail(before);
    const request = readThumbnail(before, thumbnailSize, cacheOnly, unmounted).catch(() => null);
    thumbActive++;
    if (prefetch) thumbPrefetch++;
    request.then(url => {
      const current = assetsById.get(id);
      if (generation !== thumbGeneration || cacheOnly !== thumbnailCacheOnly(current) ||
          previewChanged(before, current) || coverRevisions.get(id) !== coverRevision) return;
      const available = url || thumbCache.get(id);
      cacheThumbnailResult(before, available, cacheOnly);
      if (!img.isConnected || img.dataset.thumb !== id) return;
      if (available) setThumb(img, available);
      else observeThumbnail(img, id);
    }).finally(() => {
      thumbActive--;
      if (prefetch) thumbPrefetch--;
      scheduleThumbs();
    });
  }
}

const thumbnailDialog = $('#thumbnail-dialog');
const thumbnailProgress = $('#thumbnail-progress');
const thumbnailCacheLimit = native ? initThumbnailCacheLimit(thumbnailDialog, api) : null;
const thumbnailFolderCacheList = $('#thumbnail-folder-cache-list');
const thumbnailFolderCacheStatus = $('#thumbnail-folder-cache-status');
const thumbnailFolderCacheAdd = $('#thumbnail-folder-cache-add');
const folderPreviewCacheUsage = new Map();
const folderListingCacheQueue = new Map();
const folderListingCacheFailures = new Map();
let activeFolderListingCache;
let folderPreviewCacheUsageRevision = 0;
let thumbnailTargets = new Map();
let thumbnailRun = null;

function renderFolderPreviewCacheSettings() {
  thumbnailFolderCacheList.replaceChildren(...folderPreviewCachePaths.map(path => {
    const row = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = path;
    label.dir = 'ltr';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'button subtle';
    remove.textContent = '移除';
    remove.dataset.thumbnailFolderCacheRemove = path;
    remove.setAttribute('aria-label',`移除 ${path}`);
    const usage = folderPreviewCacheUsage.get(path);
    const active = activeFolderListingCache?.path === path ? activeFolderListingCache : null;
    const queued = folderListingCacheQueue.get(path);
    const clearing = folderPreviewCacheClearing.has(path);
    const busy = clearing || active;
    const details = document.createElement('span');
    details.className = 'muted thumbnail-folder-cache-details';
    const thumbnails = document.createElement('span');
    const size = document.createElement('span');
    size.className = 'thumbnail-folder-cache-size';
    size.textContent = usage ? bytes(usage.usedBytes) + (usage.complete ? '' : '（部分）') : '—';
    thumbnails.append('缩略图 ',size);
    const listing = document.createElement('span');
    listing.dataset.thumbnailFolderListingSize = '';
    const failure = folderListingCacheFailures.get(path);
    if (failure) listing.title = failure.message;
    if (active) listing.textContent = active.rebuild ? '正在更新索引…' : '正在缓存文件列表…';
    else if (queued) listing.textContent = queued.rebuild ? '等待更新索引…' : '等待缓存文件列表…';
    else if (failure?.rebuild) listing.textContent = '索引更新未完成';
    else if (usage?.listingBytes) listing.textContent = '文件列表 ' + bytes(usage.listingBytes);
    else if (failure) listing.textContent = '文件列表缓存失败';
    else listing.textContent = '文件列表尚未缓存';
    details.append(thumbnails,listing);
    const actions = document.createElement('div');
    actions.className = 'thumbnail-folder-cache-actions';
    const update = document.createElement('button');
    update.type = 'button';
    update.className = 'button subtle';
    update.textContent = '更新本机索引';
    update.dataset.thumbnailFolderIndexUpdate = path;
    update.setAttribute('aria-label',`更新 ${path} 的本机索引`);
    update.disabled = Boolean(busy || queued);
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'button subtle';
    clear.textContent = '清理本机缓存';
    clear.dataset.thumbnailFolderCacheClear = path;
    clear.setAttribute('aria-label',`清理 ${path} 的本机缓存`);
    clear.disabled = busy || queued || !(usage?.usedBytes || usage?.listingBytes);
    remove.disabled = Boolean(busy);
    actions.append(update,clear,remove);
    row.append(label,details,actions);
    return row;
  }));
  $('#thumbnail-folder-cache-empty').hidden = folderPreviewCachePaths.length > 0;
}

async function refreshFolderPreviewCacheUsage() {
  if (!native || !folderPreviewCachePaths.length) return;
  const revision = ++folderPreviewCacheUsageRevision;
  const paths = [...folderPreviewCachePaths];
  try {
    for (let offset = 0; offset < paths.length; offset += 64) {
      const folders = paths.slice(offset,offset + 64);
      const rows = await api('folder_thumbnail_cache_usage',{folders});
      if (revision !== folderPreviewCacheUsageRevision || !thumbnailDialog.open) return;
      for (const row of rows) {
        if (!folderPreviewCacheClearing.has(row.path)) folderPreviewCacheUsage.set(row.path,row);
      }
    }
    renderFolderPreviewCacheSettings();
  } catch (failure) {
    if (revision === folderPreviewCacheUsageRevision && thumbnailDialog.open) {
      thumbnailFolderCacheStatus.textContent = String(failure?.message || failure);
    }
  }
}

async function warmFolderListingCaches(paths,{rebuild = false} = {}) {
  for (const path of paths) {
    if (path !== activeFolderListingCache?.path && (rebuild || !folderListingCacheQueue.has(path)))
      folderListingCacheQueue.set(path,{rebuild});
  }
  if (activeFolderListingCache) {
    if (thumbnailDialog.open) renderFolderPreviewCacheSettings();
    return;
  }
  for (const [path,{rebuild}] of folderListingCacheQueue) {
    folderListingCacheQueue.delete(path);
    if (!folderPreviewCachePaths.includes(path)) continue;
    activeFolderListingCache = {path,rebuild};
    folderListingCacheFailures.delete(path);
    if (thumbnailDialog.open) renderFolderPreviewCacheSettings();
    try {
      const listing = await api('list_local_files',{
        address:path,offset:0,materialSubfolders:true,materialCacheFolder:path,materialPreferLive:true,
        ...(rebuild && {refresh:true,materialFacets:true,materialIndexScope:'local'}),
        showHidden:readFileWorkspacePreferences().showHidden,
      });
      if (listing?.truncated || listing?.materialCacheIncomplete)
        throw Error('目录未完整读取。可点击「更新本机索引」再试。');
      const [usage] = await api('folder_thumbnail_cache_usage',{folders:[path]}).catch(failure => {
        if (!rebuild) throw failure;
        return [];
      });
      if (!folderPreviewCachePaths.includes(path)) continue;
      if (usage) folderPreviewCacheUsage.set(path,usage);
      if (!rebuild && !usage?.listingBytes && !listing?.materialFromSharedCache)
        throw Error('文件列表未保存。可点击「更新本机索引」再试。');
      if (rebuild && thumbnailDialog.open) {
        const count = listing?.materialFileCount;
        thumbnailFolderCacheStatus.textContent = Number.isSafeInteger(count)
          ? `本机索引已更新，共 ${count.toLocaleString('zh-CN')} 个文件。` : '本机索引已更新。';
      }
    } catch (failure) {
      if (folderPreviewCachePaths.includes(path)) {
        const message = String(failure?.message || failure);
        folderListingCacheFailures.set(path,{message,rebuild});
        if (rebuild && thumbnailDialog.open) thumbnailFolderCacheStatus.textContent = `索引更新未完成。 ${message}`;
      }
    } finally {
      activeFolderListingCache = undefined;
      if (thumbnailDialog.open) renderFolderPreviewCacheSettings();
    }
  }
}

async function clearFolderPreviewCache(path) {
  if (folderPreviewCacheClearing.has(path)) return;
  folderPreviewCacheClearing.add(path);
  folderPreviewCacheUsageRevision++;
  renderFolderPreviewCacheSettings();
  thumbnailFolderCacheStatus.textContent = '';
  try {
    const row = await api('clear_folder_thumbnail_cache',{folder:path});
    folderPreviewCacheUsage.set(path,row);
    folderListingCacheFailures.delete(path);
    thumbnailFolderCacheStatus.textContent = row.complete ? '已清理该文件夹的本机缩略图和文件列表缓存。' : '部分本机缓存暂时无法清理。';
    void thumbnailCacheLimit?.refresh();
  } catch (failure) {
    thumbnailFolderCacheStatus.textContent = String(failure?.message || failure);
  } finally {
    folderPreviewCacheClearing.delete(path);
    renderFolderPreviewCacheSettings();
    [...thumbnailFolderCacheList.querySelectorAll('[data-thumbnail-folder-cache-remove]')]
      .find(button => button.dataset.thumbnailFolderCacheRemove === path)?.focus({preventScroll:true});
  }
}

thumbnailFolderCacheAdd.addEventListener('click',async () => {
  thumbnailFolderCacheAdd.disabled = true;
  thumbnailFolderCacheStatus.textContent = '';
  try {
    const paths = await api('pick_asset_folders',{purpose:'folder-thumbnail-cache'});
    if (!Array.isArray(paths) || !paths.length) return;
    const next = readFolderPreviewCachePaths();
    const selected = new Map(next.map(path => [explorerPathKey(path),path]));
    const warm = new Set();
    const before = next.length;
    for (const path of paths) {
      const directory = matchFolderAddress(path,[])?.path;
      const key = explorerPathKey(directory);
      if (!key) continue;
      const existing = selected.get(key);
      if (existing) {
        if (!folderPreviewCacheUsage.get(existing)?.listingBytes) warm.add(existing);
      } else {
        selected.set(key,directory);
        next.push(directory);
        warm.add(directory);
      }
    }
    if (next.length === before) {
      if (warm.size) void warmFolderListingCaches(warm);
      else thumbnailFolderCacheStatus.textContent = '所选文件夹已在缓存列表里。';
    } else if (saveFolderPreviewCachePaths(next)) {
      thumbnailFolderCacheStatus.textContent = `已添加 ${next.length - before} 个文件夹。`;
      localExplorer.refreshPreviewCacheSettings?.();
      void warmFolderListingCaches(warm);
    }
  } catch (failure) {
    thumbnailFolderCacheStatus.textContent = String(failure?.message || failure);
  } finally {
    thumbnailFolderCacheAdd.disabled = false;
  }
});

thumbnailFolderCacheList.addEventListener('click',event => {
  const update = event.target.closest('[data-thumbnail-folder-index-update]');
  if (update) {
    if (update.disabled) return;
    thumbnailFolderCacheStatus.textContent = '';
    void warmFolderListingCaches([update.dataset.thumbnailFolderIndexUpdate],{rebuild:true});
    return;
  }
  const clear = event.target.closest('[data-thumbnail-folder-cache-clear]');
  if (clear) {
    void clearFolderPreviewCache(clear.dataset.thumbnailFolderCacheClear);
    return;
  }
  const button = event.target.closest('[data-thumbnail-folder-cache-remove]');
  if (!button) return;
  const key = explorerPathKey(button.dataset.thumbnailFolderCacheRemove);
  const index = [...thumbnailFolderCacheList.children].indexOf(button.closest('li'));
  if (!saveFolderPreviewCachePaths(readFolderPreviewCachePaths().filter(path => explorerPathKey(path) !== key))) return;
  const path = button.dataset.thumbnailFolderCacheRemove;
  folderPreviewCacheUsage.delete(path);
  folderListingCacheQueue.delete(path);
  folderListingCacheFailures.delete(path);
  thumbnailFolderCacheStatus.textContent = '已移除文件夹。';
  const next = thumbnailFolderCacheList.children[Math.min(index,thumbnailFolderCacheList.children.length - 1)];
  (next?.querySelector('[data-thumbnail-folder-cache-remove]') || thumbnailFolderCacheAdd).focus({preventScroll:true});
});

function showThumbnailSettings(ids = [], folder = null, {personal = false} = {}) {
  if (thumbnailRun) {
    openDialog('#thumbnail-dialog');
    return;
  }
  thumbnailDialog.dataset.mode = personal ? 'personal' : 'batch';
  $('#thumbnail-title').textContent = personal ? '本机缓存设置' : '批量生成缩略图';
  $('#thumbnail-description').hidden = personal;
  $('#thumbnail-scope-label').hidden = personal;
  $('#thumbnail-scope').hidden = personal;
  $('#generate-thumbnails').hidden = personal;
  $('#thumbnail-folder-cache').hidden = !personal || !native;
  if (!personal) $('#thumbnail-local-cache').hidden = true;
  thumbnailTargets = new Map();
  if (personal) {
    folderPreviewCachePaths = readFolderPreviewCachePaths();
    thumbnailFolderCacheStatus.textContent = '';
    $('#personal-team-cache-status').textContent = '';
    renderFolderPreviewCacheSettings();
  } else if (folder) {
    const library = state.libraries.find(item => item.id === folder.libraryId);
    const matches = createFolderMatcher(library, folder.path);
    const folderIds = (assetsByLibrary.get(folder.libraryId) || []).filter(matches).map(asset => asset.id);
    if (folderIds.length) thumbnailTargets.set('folder', {label:`「${folder.name}」及子文件夹`, ids:folderIds});
  } else {
    const current = isAssetView() ? filtered().map(asset => asset.id) : [];
    if (ids.length) thumbnailTargets.set('selected', {label:'选中资产', ids});
    if (current.length) thumbnailTargets.set('view', {label:'当前筛选结果', ids:current});
  }
  const scope = $('#thumbnail-scope');
  scope.replaceChildren(...[...thumbnailTargets].map(([key,target]) =>
    new Option(`${target.label}（${target.ids.length.toLocaleString('zh-CN')} 项）`, key)));
  if (!scope.options.length) scope.add(new Option('当前没有可生成的资产'));
  scope.disabled = !thumbnailTargets.size;
  $('#generate-thumbnails').disabled = !thumbnailTargets.size;
  $('#thumbnail-size').value = thumbnailSize;
  $('#thumbnail-description').textContent = team.active
    ? '生成的缩略图保存在团队 NAS，其他电脑可复用。快速预览仍可查看大图。'
    : '生成的缩略图保存在当前工作空间的数据目录。快速预览仍可查看大图。';
  thumbnailProgress.classList.add('hidden');
  openDialog('#thumbnail-dialog');
  if (personal) {
    void refreshFolderPreviewCacheUsage();
    void thumbnailCacheLimit?.refresh();
    void syncConfiguredFileThumbnailCache();
  }
  refreshPersonalTeamCache();
}

function saveThumbnailSize() {
  const input = $('#thumbnail-size');
  if (!input.reportValidity()) return false;
  const next = input.valueAsNumber;
  if (next !== thumbnailSize) {
    thumbnailSize = next;
    libraryPreferences.setItem(thumbnailSizeKey, String(next));
    resetThumbnails();
    if (!thumbnailRun) loadVisibleThumbs();
  }
  return true;
}

$('#thumbnail-settings').classList.toggle('hidden', !native);
$('#thumbnail-settings').addEventListener('click', () => {
  closeTopTools(true);
  showThumbnailSettings([],null,{personal:true});
});
$('#batch-thumbnails').addEventListener('click', () => showThumbnailSettings([...markedAssets]));
$('#save-thumbnail-size').addEventListener('click', () => {
  if (saveThumbnailSize()) thumbnailDialog.close();
});
$('#stop-thumbnails').addEventListener('click', () => { if (thumbnailRun) thumbnailRun.stop = true; });
thumbnailDialog.addEventListener('close', () => {
  if (thumbnailRun) thumbnailRun.stop = true;
  teamThumbnailUsageRequest = null;
});
$('#thumbnail-form').addEventListener('submit', async event => {
  event.preventDefault();
  const target = thumbnailTargets.get($('#thumbnail-scope').value);
  if (thumbnailDialog.dataset.mode !== 'batch' || thumbnailRun || !target?.ids.length) return;
  const run = {scope:collectionScope(),stop:false};
  thumbnailRun = run;
  if (!saveThumbnailSize()) {
    thumbnailRun = null;
    return;
  }
  const size = thumbnailSize;
  const stop = $('#stop-thumbnails');
  const controls = ['#thumbnail-size', '#thumbnail-scope', '#save-thumbnail-size', '#generate-thumbnails'].map($);
  controls.forEach(control => { control.disabled = true; });
  stop.classList.remove('hidden');
  thumbnailProgress.classList.remove('hidden');
  let processed = 0, generated = 0, cached = 0, unsupported = 0, failed = 0, firstError = '';
  const halted = () => run.stop || run.scope !== collectionScope();
  const showProgress = () => { thumbnailProgress.textContent = `正在处理 ${processed} / ${target.ids.length} 项…`; };
  try {
    showProgress();
    for (let offset = 0; offset < target.ids.length && !halted(); offset += 24) {
      const ids = target.ids.slice(offset, offset + 24);
      const result = await api('build_thumbnail_cache', {ids,size});
      generated += result.generated;
      cached += result.cached;
      unsupported += result.unsupported;
      failed += result.failed;
      firstError ||= result.errors?.[0] || '';
      const renderIds = [...result.models, ...(result.videos || [])];
      processed += ids.length - renderIds.length;
      for (const id of renderIds) {
        if (halted()) break;
        try {
          const asset = assetsById.get(id);
          if (!asset) throw Error('资产已从当前目录移除');
          if (asset.kind === 'video') {
            const saved = await renderVideoThumbnail(asset, size, true);
            if (saved.state === 'cached') cached++;
            else generated++;
          } else {
            await renderModelThumbnail(asset, size, true);
            generated++;
          }
        } catch (failure) {
          failed++;
          firstError ||= String(failure?.message || failure);
        }
        processed++;
        showProgress();
      }
      showProgress();
    }
    const summary = `${halted() ? '已停止 · ' : ''}已生成 ${generated} 项 · 已缓存 ${cached} 项` +
      (unsupported ? ` · 暂无预览 ${unsupported} 项` : '') + (failed ? ` · 失败 ${failed} 项` : '');
    thumbnailProgress.textContent = firstError ? summary + '。' + firstError : summary;
    runtimeLog.add(`生成缩略图 · ${thumbnailProgress.textContent}`, failed ? 'error' : 'info', 'preview');
    if (!thumbnailDialog.open) toast(summary, failed > 0);
  } catch (failure) {
    thumbnailProgress.textContent = String(failure?.message || failure);
    runtimeLog.add(`生成缩略图失败 · ${thumbnailProgress.textContent}`, 'error', 'preview');
    if (!thumbnailDialog.open) error(failure);
  } finally {
    thumbnailRun = null;
    stop.classList.add('hidden');
    controls.forEach(control => { control.disabled = false; });
    if (run.scope === collectionScope()) {
      resetThumbnails();
      loadVisibleThumbs();
    }
  }
});
async function selectAsset(id) {
  if (id !== state.selected) clearAssetModeHighlight();
  state.selected = id;
  for (const card of $$('#asset-grid .asset-card')) {
    const active = card.dataset.id === id;
    card.classList.toggle('selected', active);
    if (active) card.setAttribute('aria-current', 'true');
    else card.removeAttribute('aria-current');
  }
  await renderInspector(true);
}
function isNativeMeshFile(asset) {
  return native && (asset.ext === 'obj' || asset.ext === 'fbx');
}
function meshCapable(asset) {
  return isNativeMeshFile(asset) || ['obj', 'stl', 'ply', 'glb', 'gltf'].includes(asset.ext);
}
function modelThumbnailCapable(asset) {
  const maximum = isNativeMeshFile(asset) ? 128 * 1024 * 1024 : 750_000;
  return meshCapable(asset) && asset.size <= maximum;
}
function loadMesh(renderer, payload, asset) {
  return typeof payload.text === 'string'
    ? renderer.load(payload.text, asset.color)
    : renderer.loadBinary(payload.base64, asset.ext, asset.color);
}

async function retryInspectorThumbnail({id}) {
  const asset = selected();
  if (asset?.id !== id) return;
  const scope = collectionScope();
  const generation = thumbGeneration;
  const revision = coverRevisions.get(id);
  const unmounted = unmountedTeamThumbnail(asset);
  const url = await readThumbnail(asset, thumbnailSize, unmounted, unmounted).catch(() => null);
  if (scope !== collectionScope() || generation !== thumbGeneration || revision !== coverRevisions.get(id) ||
      previewChanged(asset, assetsById.get(id))) return;
  const available = url || thumbCache.get(id);
  cacheThumbnailResult(asset, available, unmounted);
  if (!available) return;
  for (const img of $$(`#asset-grid .asset-card[data-id="${CSS.escape(id)}"] img[data-thumb]`)) {
    if (img.dataset.thumb !== id) continue;
    thumbQueue.delete(img);
    thumbObserver.unobserve(img.parentElement);
    setThumb(img, available);
  }
}

const assetRepresentationStatus = initAssetRepresentationStatus({
  panel:$('#inspector'),
  workspace:appRoot,
  current() {
    const asset = selected();
    if (!asset) return null;
    const {id, path, modified} = asset;
    const shared = isTeamAsset(asset);
    const storageState = fileStates.get(id);
    const original = shared && !asset.teamMounted ? '未挂载' : storageState === 'missing' ? '缺失'
      : storageState === 'unavailable' ? '无法访问' : null;
    const thumbnail = thumbCache.get(id);
    const previousMiss = thumbnailRetry.get(id)?.asset || thumbnailMisses.get(id);
    const coverSet = Boolean(asset.thumbnail) || customCovers.has(id);
    const coverUnread = !thumbnail && (thumbnail === null || !previewChanged(previousMiss, asset));
    let cover = coverSet ? '已设置 · 待验证' : '尚未确认';
    if (thumbnail) cover = '缩略图可用';
    else if (coverUnread) cover = coverSet ? '已设置 · 预览未读到' : '本次未读到预览';
    return {id, shared, original, cover, coverUnread, key:JSON.stringify([libraryScope(),team.epoch,id,path,modified,asset.teamMounted])};
  },
  inspectOriginal: native ? ({id, shared}) => api(shared ? 'check_workspace_files' : 'check_asset_files', {ids:[id]}) : null,
  relinkOriginal: native ? ({id}) => showRelinkSuggestions(id,{knownMissing:true}) : null,
  linkDirectory: native ? ({id}) => {
    const asset = assetsById.get(id);
    if (!team.active || !unmountedTeamThumbnail(asset)) return;
    const library = team.allLibraries.find(item => item.id === asset.libraryId);
    showTeamFolderLinkPicker({startDirectory:library?.path || null,navigate:false});
  } : null,
  retryThumbnail: native ? retryInspectorThumbnail : null,
  reportError: error,
});

const inspectorAssetReferences = initExplorerAssetReferences({
  before:$('#asset-metadata'),
  references:(record,scope,stillRequested) => loadAssetReferences(
    assetReferenceContext(record,scope,stillRequested,false),scope),
  openReference:(record,reference,scope,stillRequested) => openAssetReference(
    assetReferenceContext(record,scope,stillRequested,false),reference,scope),
});

async function renderInspector(loadPreview=true){
  if (nativeDragOut) return;
  const a=selected();$('#inspector-empty').classList.toggle('hidden',Boolean(a));$('#inspector-content').classList.toggle('hidden',!a);
  assetRepresentationStatus.render();
  inspectorAssetReferences.update(a && {id:a.id,path:a.path || a.relativePath},collectionScope());
  if(!a){previewSerial++;return;}
  const typeLabel = displayAssetType(a);
  $('#asset-title').textContent=a.name;$('#asset-subtitle').textContent=a.subtitle||a.ext.toUpperCase()+' / '+typeLabel;$('#detail-favorite').classList.toggle('is-favorite',a.favorite);
  $('#asset-tags').innerHTML=a.tags.map(t=>`<span>${escape(t)}</span>`).join('');
  const shared = isTeamAsset(a);
  $('#asset-metadata').innerHTML=`<dt>资产类型</dt><dd>${escape(typeLabel)}</dd><dt>文件格式</dt><dd>${escape(a.ext.toUpperCase())}</dd><dt>文件大小</dt><dd>${bytes(a.size)}</dd>${a.vertices?`<dt>网格统计</dt><dd>${a.vertices} 顶点 / ${a.faces} 面</dd>`:''}<dt>入库时间</dt><dd>${date(a.added)}</dd>${shared ? `<dt>更新者</dt><dd>${escape(a.editedBy)}</dd>` : ''}<dt>文件位置</dt><dd class="path-value">${escape(a.path || a.relativePath)}</dd>`;
  if (editor.id !== a.id || !editor.dirty) {
    $('#asset-name').value=a.name;
    $('#asset-tag-input').value=a.tags.join(', ');
    $('#asset-notes').value=a.notes||'';
    $('#asset-rating').value=String(a.rating||0);
    $('#asset-workflow').value=a.workflow||'unset';
    Object.assign(editor, { id: a.id, revision: a.revision, dirty: false });
  }
  setConflict(shared && editor.dirty && editor.revision !== a.revision
    ? '同事更新了这项资产。你可以先复制草稿，再载入最新资料。' : '');
  $('#save-metadata').disabled = editor.saving;
  $('#reveal-file').disabled = nativeDragOut ? !explorerAssetFile(a) : Boolean(fileStates.get(a.id) || (shared && !a.teamMounted));
  $('#show-asset-folder').disabled = !indexedAssetFolder(a);
  renderSessions();if(!loadPreview)return;
  const serial=++previewSerial;$('#preview-canvas').classList.add('hidden');$('#preview-image').classList.add('hidden');$('#preview-fallback').classList.add('hidden');$('#preview-help').textContent='正在加载预览…';
  if (shared && !a.teamMounted) {
    fallback(a, '请先链接团队共享文件夹');
    return;
  }
  try{
    let meshError;
    if (meshCapable(a)) {
      try {
        const payload = await api('read_preview',{id:a.id,mode:'mesh'});
        if (serial !== previewSerial) return;
        $('#preview-canvas').classList.remove('hidden');
        const stats = loadMesh(preview, payload, a);
        $('#preview-help').textContent = `拖动旋转 · 滚轮缩放 · ${stats.faces.toLocaleString()} 面`;
        $('#preview-badge').textContent = '3D / ' + a.ext.toUpperCase();
        return;
      } catch (e) { meshError = e; }
    }
    if (serial !== previewSerial) return;
    $('#preview-canvas').classList.add('hidden');
    const payload = await api('read_preview',{id:a.id,mode:'preview'});
    if (serial !== previewSerial) return;
    if (payload?.url) {
      $('#preview-image').src = payload.url;
      $('#preview-image').classList.remove('hidden');
      $('#preview-badge').textContent = '图像预览';
      $('#preview-help').textContent = '打开快速预览可查看大图';
    } else {
      fallback(a, meshError ? String(meshError.message || meshError) : '此资产暂无可显示的预览');
    }
  }catch(e){if(serial===previewSerial)fallback(a,String(e.message||e));}
}
function fallback(a,message){$('#preview-canvas').classList.add('hidden');$('#preview-fallback').classList.remove('hidden');$('#preview-fallback').innerHTML=icon('box')+`<span>${escape(a.ext.toUpperCase())}</span>`;$('#preview-badge').textContent='文件';$('#preview-help').textContent=message;}
function renderSessions(){const select=$('#target-session'),previous=select.value;select.innerHTML=state.sessions.length?state.sessions.map(s=>`<option value="${escape(s.id)}">${escape(s.label||dccs[s.dcc]?.name||s.dcc)}</option>`).join(''):'<option value="">暂无在线实例</option>';if(state.sessions.some(s=>s.id===previous))select.value=previous;updateSend();}
function updateSend() {
  const asset = selected();
  const session = state.sessions.find(item => item.id === $('#target-session').value);
  const unmapped = isTeamAsset(asset) && !asset.teamMounted;
  const fileState = fileStates.get(asset?.id);
  const smart = canUseSmartImport(session, asset);
  const restricted = Array.isArray(session?.smartImportFormats);
  const maxSettings = native && asset?.ext === 'max' && (!session || session.dcc === 'c4d');
  const ok = Boolean(asset && session && !unmapped && !fileState && (smart || sessionSupportsAsset(session, asset)));
  const updateBlender = needsBlenderMaxBridge(session, asset);
  const connect = native && asset && !unmapped && !fileState && (updateBlender || (!session &&
    (smartFormats.has(asset.ext) || Object.values(compat).some(formats => formats.includes(asset.ext)))));
  $('#send-asset').disabled = !ok && !connect;
  $('#send-asset-label').textContent = connect ? '打开 DCC 连接中心'
    : smart && restricted && asset.ext !== 'max' ? '智能导入到场景'
    : usesC4dSceneDialog(session, asset) ? '选择导入选项'
    : smart ? '智能导入到场景' : '导入到当前场景';
  const settings = $('#smart-import-settings');
  const settingsName = maxSettings ? 'MAX 导入偏好' : 'Cinema 4D 导入选项';
  settings.classList.toggle('hidden', !maxSettings && (!smart || restricted));
  settings.dataset.importSection = maxSettings ? 'max' : 'general';
  settings.setAttribute('aria-label', settingsName);
  settings.title = settingsName;
  $('#send-hint').textContent = fileState === 'missing' ? '请重新关联缺失的原件'
    : fileState ? '请检查磁盘和 NAS 是否可用'
    : unmapped ? '请先链接团队共享文件夹'
    : updateBlender ? '请查看 Blender 桥接状态，重开 Blender 后即可导入 MAX'
    : connect ? '连接创作软件后即可导入'
    : !session ? '启动创作软件以连接 Nexus'
    : !ok && restricted && smartFormats.has(asset?.ext)
      ? '当前实例支持 ' + session.smartImportFormats.map(ext => ext.toUpperCase()).join(' / ') + ' 智能导入'
    : !ok && session.dcc === 'c4d' && smartFormats.has(asset?.ext) ? '请查看 Cinema 4D 的桥接状态'
    : !ok ? (asset ? '.' + asset.ext + ' 需要先转换为目标软件支持的格式' : '先选择一项资产')
    : '导入 ' + dccs[session.dcc]?.name + ' 当前场景';
}
const teamAvatars = new Map();
const avatarPokes = new WeakMap();

function animateTeamAvatar(id) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const member = $('#online-members').querySelector(`[data-team-member-avatar="${CSS.escape(id || '')}"]`);
  const chip = member?.matches('.online-avatar-chip') ? member : member?.querySelector('.online-avatar-chip');
  if (!chip) return;
  avatarPokes.get(chip)?.cancel();
  avatarPokes.set(chip, chip.animate([
    {transform:'translateY(0)'},
    {transform:'translateY(-5px)', offset:0.32},
    {transform:'translateY(0)', offset:0.61},
    {transform:'translateY(-2px)', offset:0.78},
    {transform:'translateY(0)'},
  ], {duration:380, easing:'ease-in-out'}));
}

function isAvatarUrl(value) {
  return typeof value === 'string' && value.startsWith('data:image/png;base64,') && value.length <= 90_000;
}

function drawAvatar(container, url, fallback) {
  if (!isAvatarUrl(url)) {
    container.textContent = fallback;
    return;
  }
  const image = document.createElement('img');
  image.alt = '';
  image.src = url;
  image.addEventListener('error', () => { if (image.parentElement === container) container.textContent = fallback; }, {once:true});
  container.replaceChildren(image);
}

function fetchTeamAvatar(member) {
  if (!member.avatarRevision) return Promise.resolve(null);
  const epoch = team.epoch;
  let entry = teamAvatars.get(member.id);
  if (entry?.epoch !== epoch || entry?.revision !== member.avatarRevision) {
    entry = {epoch, revision:member.avatarRevision, request:api('team_member_avatar', {memberId:member.id})
      .then(result => result.avatarUrl)
      .catch(() => {
        if (teamAvatars.get(member.id) === entry) teamAvatars.delete(member.id);
        return null;
      })};
    teamAvatars.set(member.id, entry);
    if (teamAvatars.size > 256) teamAvatars.delete(teamAvatars.keys().next().value);
  }
  return entry.request.then(url => team.epoch === epoch && isAvatarUrl(url) ? url : null);
}

function loadTeamAvatar(member, chip) {
  if (chip.querySelector('img')) return;
  fetchTeamAvatar(member).then(url => {
    if (chip.isConnected && url) drawAvatar(chip, url, Array.from(member.name.trim())[0] || '?');
  });
}

function renderTeamPresence(members = team.active ? team.online : [], legacy = team.active) {
  const container = $('#online-members');
  const items = members.map(member => ({
    id:member.id, name:member.name, letters:Array.from(member.name.trim())[0] || '?',
    self:member.self, avatarRevision:member.avatarRevision,
    detail:`${member.self ? '你 · ' : ''}在线 · ${date(member.onlineSince)} 上线`,
  }));
  container.classList.toggle('hidden', !items.length);
  const canShare = legacy && teamAssetMessages.enabled();
  const canPoke = legacy && teamAssetMessages.pokesEnabled();
  const signature = JSON.stringify([items, canShare, canPoke]);
  const visible = items.slice(0, 3);
  if (container.dataset.signature !== signature) {
    container.dataset.signature = signature;
    const details = members => members.map(member => `<strong>${escape(member.name)}</strong><small>${escape(member.detail)}</small>`).join('');
    const recipient = member => canShare && member && !member.self ? ` data-team-message-recipient="${escape(member.id)}"` : '';
    const identity = member => member ? ` data-team-member-avatar="${escape(member.id)}"` : '';
    const avatar = (label, letters, content, tone, member, overflow = false) => `<div class="online-avatar"${overflow && canShare ? ' data-team-message-overflow' : ''}>
      <button type="button" class="online-avatar-chip" aria-label="${escape(label)}" data-tone="${tone}"${member ? ' data-dot' : ''}${member?.self ? ' data-team-profile aria-haspopup="dialog"' : member && canPoke ? ' aria-haspopup="menu"' : ''}${identity(member)}${recipient(member)}>${escape(letters)}</button>
      <div class="online-avatar-card"${overflow && (canShare || canPoke) ? '' : ' role="tooltip"'}><div class="online-avatar-details">${content}</div></div>
    </div>`;
    const extra = items.slice(3);
    const overflowDetails = canShare || canPoke ? extra.map(member => `<div class="online-avatar-overflow-member"${identity(member)}${recipient(member)}>
      <span class="online-avatar-chip" aria-hidden="true">${escape(member.letters)}</span>
      <div>${details([member])}</div>
    </div>`).join('') : details(extra);
    const more = extra.length ? avatar(`另外 ${extra.length} 位成员在线`, '+' + extra.length, overflowDetails, 0, null, true) : '';
    container.innerHTML = visible.map(member => avatar(`${member.name} · ${member.detail}`, member.letters, details([member]),
      [...member.id].reduce((sum, character) => sum + character.codePointAt(0), 0) % 4, member)).join('') + more;
  }
  const chips = container.querySelectorAll('.online-avatar > .online-avatar-chip');
  visible.forEach((member, index) => loadTeamAvatar(member, chips[index]));
}

const usingFileTeamSettings = () => nativeDragOut && !fileWorkspace.hidden;
let fileTeamControlsRequest;
function refreshFileTeamControls({forceThumbnailSettings = false} = {}) {
  if (!usingFileTeamSettings() || !$('#team-dialog').open || !team.configured)
    return Promise.resolve();
  const thumbnailSettings = readFileTeamThumbnailCacheSettings({force:forceThumbnailSettings});
  if (fileTeamControlsRequest) return Promise.all([fileTeamControlsRequest,thumbnailSettings]);
  fileTeamControlsRequest = Promise.all([
    fileTeamOrganizer.refresh(),
    api('team_online_members',{fileWorkspace:true}).catch(() => null),
  ]).then(([snapshot,presence]) => {
    if (!usingFileTeamSettings() || !$('#team-dialog').open || !team.configured) return;
    setTeamSyncStatus(snapshot?.available ? '已同步 · ' + new Date().toLocaleTimeString('zh-CN')
      : snapshot ? '团队服务需要更新' : '暂时无法同步');
    if (presence) renderTeamPresence(presence.members || [],false);
  }).finally(() => { fileTeamControlsRequest = null; });
  return Promise.all([fileTeamControlsRequest,thumbnailSettings]);
}

async function refreshTeamPresence() {
  if (!native || !team.active || team.presenceUnsupported || team.presencePending) return;
  const epoch = team.epoch;
  const task = api('team_online_members');
  team.presencePending = task;
  try {
    const result = await task;
    if (epoch !== team.epoch) return;
    team.presenceUnsupported = result === null;
    team.online = result?.members || [];
  } catch {
    if (epoch !== team.epoch) return;
    team.online = team.online.filter(member => Date.now() - member.lastSeen * 1000 < 30_000);
  } finally {
    if (team.presencePending === task) team.presencePending = null;
  }
  renderTeamPresence();
}

async function jumpToTeamNoticeAsset(id, stillOpen, closeInbox) {
  if (!assetsById.has(id)) await refreshTeam(true);
  if (!stillOpen()) return;
  if (!isTeamAsset(assetsById.get(id))) throw Error('当前团队库找不到这项资产，可能已被移除');
  await jumpToIndexedAsset(id, stillOpen, closeInbox);
}

function indexedAssetFolder(asset) {
  if (!asset) return null;
  const library = state.libraries.find(item => item.id === asset.libraryId);
  const relative = relativeAssetPath(asset, library);
  if (!relative) return null;
  const node = findFolder(folderTrees.get(library.id), relative.split('/').slice(0, -1).join('/'));
  return node ? {libraryId: library.id, folder: node.path} : null;
}

function showFolderTree(libraryId, path) {
  workspaceLayout?.showSidebar();
  sidebarZones.show('folder');
  const filter = folderSearch.value.trim();
  if (filter && !findFolder(filterFolderTree(folderTrees.get(libraryId), filter), path)) {
    folderSearch.value = '';
  }
}

function expandFolderPath(libraryId, path, {includeFolder = true} = {}) {
  const trail = ['', ...folderAncestors(path).map(folder => folder.path)];
  if (!includeFolder) trail.pop();
  for (const ancestor of trail) expandedFolders.add(folderKey(libraryId, ancestor));
}

function centerFolderInTree(libraryId, path) {
  const scroll = $('#libraries');
  const row = scroll.querySelector(`.nav-item[data-library="${CSS.escape(libraryId)}"][data-folder="${CSS.escape(path)}"]`);
  if (!row) return;
  const rowBox = row.getBoundingClientRect();
  scroll.scrollTop += rowBox.top - scroll.getBoundingClientRect().top - scroll.clientTop +
    (rowBox.height - scroll.clientHeight) / 2;
  return row;
}

function locatePinnedFolder(libraryId, path) {
  if (!findFolder(folderTrees.get(libraryId), path)) return;
  if (nativeDragOut && !fileWorkspace.hidden) {
    const library = state.libraries.find(item => item.id === libraryId);
    const directory = library && diskFolderPath(library,path);
    if (directory) void localExplorer.openPath(directory);
    return;
  }
  showFolderTree(libraryId, path);
  expandFolderPath(libraryId, path, {includeFolder:false});
  renderLibraryTree();
  const row = centerFolderInTree(libraryId, path);
  if (!row) return;
  row.classList.add('workspace-located-folder');
  row.addEventListener('blur', () => row.classList.remove('workspace-located-folder'), {once:true});
  row.focus({preventScroll: true});
}

async function jumpToIndexedAsset(id, stillOpen = () => true, beforeOpen = null, onLocated = null) {
  const scope = collectionScope();
  if (nativeDragOut) {
    const file = explorerAssetFile(assetsById.get(id),{retryUnavailable:true});
    if (!file) throw Error('当前无法访问这项资产的原文件');
    if (!stillOpen()) return;
    beforeOpen?.();
    await browseFolderAssets({path:file.path,selectedPath:file.path});
    onLocated?.();
    return;
  }
  if (editor.saving) throw Error('正在保存资产详情，请稍后再试');
  if (editor.dirty && state.selected !== id && !await confirmDiscardWorkspaceEdits(true)) return;
  if (scope !== collectionScope() || !stillOpen()) return;
  const location = indexedAssetFolder(assetsById.get(id));
  if (!location) throw Error('当前资产库找不到这项资产的文件夹');
  if (state.selected !== id) editor.dirty = false;
  beforeOpen?.();
  showFolderTree(location.libraryId, location.folder);
  openFolder(location.libraryId,location.folder,id);
  centerFolderInTree(location.libraryId, location.folder);
  const preview = selectAsset(id);
  const card = $$('#asset-grid .asset-card').find(item => item.dataset.id === id);
  card?.scrollIntoView({block:'nearest'});
  card?.focus({preventScroll:true});
  onLocated?.();
  await preview;
}

const teamAssetMessages = initTeamAssetMessages({
  api,
  context() {
    if (!native || !team.active || !team.info?.team?.id) return null;
    return {teamId:team.info.team.id, key:team.epoch};
  },
  asset: id => assetsById.get(id),
  jump: jumpToTeamNoticeAsset,
  formatDate: date,
  notify: toast,
  onReceive: count => runtimeLog.add(`收到团队消息 · ${count} 条`, 'info', 'team'),
  onPokeReceive: () => animateTeamAvatar(team.online.find(member => member.self)?.id),
  openDccUpdates: () => dccConnections.show(),
  onError: error,
  onAvailabilityChange: renderTeamPresence,
});

function renderConnections(){
  const count = state.sessions.length;
  fileMaterialToolbar?.setConnections(count);
  dccConnections.render();
  if (state.view === 'jobs' || materialJobsDialog.open) renderJobs();
  if (nativeDragOut) return;
  const connectionSummary = $('#connection-summary');
  const placementHosts = onlinePlacementHosts();
  const connectionLabel = `DCC 连接中心，${count} 个创作工具实例在线`;
  connectionSummary.dataset.online = String(count > 0);
  $('#connection-count').textContent = count;
  connectionSummary.setAttribute('aria-label', connectionLabel);
  connectionSummary.title = placementHosts.length
    ? connectionLabel + ' · ' + placementHosts.join('、') + ' 视口放置已就绪'
    : connectionLabel;
  const dock = $('#dcc-drop-dock');
  dock.innerHTML = state.sessions.map(session => '<button type="button" tabindex="-1" class="button subtle" title="' +
    (session.dcc === 'c4d' ? '拖入模型或工程以选择导入选项' : '放在这里将直接导入当前场景') + '" data-drop-session="' +
    escape(session.id) + '">' + icon('link') + escape(session.label || dccs[session.dcc]?.name || session.dcc) + '</button>').join('');
  dock.classList.toggle('hidden', !state.sessions.length || !$('#app').classList.contains('dragging-assets'));
  renderSessions();
}
const jobList = $('#job-list');
const materialJobsDialog = $('#file-material-jobs-dialog');
const materialJobList = materialJobsDialog.querySelector('[data-material-job-list]');
const materialJobFeedback = materialJobsDialog.querySelector('[data-material-job-feedback]');
const jobStatusLabels = {queued:'等待导入',running:'DCC 处理中',done:'导入完成',failed:'导入失败',interrupted:'已中断'};
const jobProjectLabels = {queued:'等待转换',running:'转换中',done:'转换完成',failed:'转换失败'};
let displayedJobsMarkup = '';
let jobClockTimer;
const jobHost = job => dccs[job.dcc]?.name || job.dcc || 'DCC';
const jobStatusLabel = job => (job.projectExport && jobProjectLabels[job.status]) || jobStatusLabels[job.status] || job.status;
const jobFailed = job => job.status === 'failed' || job.status === 'interrupted';

function jobDuration(start, end) {
  const seconds = Math.max(0,Math.floor((end - start) / 1000));
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return `${hours ? `${hours} 小时 ` : ''}${minutes ? `${minutes % 60} 分 ` : ''}${seconds % 60} 秒`;
}

function updateJobClocks() {
  clearTimeout(jobClockTimer);
  if (document.hidden) return;
  const list = materialJobsDialog.open ? materialJobList : state.view === 'jobs' && !appRoot.classList.contains('hidden') ? jobList : null;
  const clocks = list?.querySelectorAll('[data-job-clock]');
  if (!clocks?.length) return;
  const now = Date.now();
  for (const clock of clocks) {
    const duration = jobDuration(Number(clock.dataset.jobClock),now);
    if (clock.textContent !== duration) clock.textContent = duration;
  }
  jobClockTimer = setTimeout(updateJobClocks,1000);
}

function jobElapsedMarkup(job) {
  const start = timestamp(job.started) || timestamp(job.created);
  const finish = timestamp(job.finished);
  if (!start) return '';
  if (job.status === 'queued' || job.status === 'running') {
    const label = job.status === 'queued' ? '已等待' : '已处理';
    return ` · ${label} <span class="job-duration" data-job-clock="${start}"></span>`;
  }
  return finish >= start ? ` · 耗时 <span class="job-duration">${jobDuration(start,finish)}</span>` : '';
}

function jobAction(id, label, glyph) {
  return `<button type="button" class="button subtle" data-job-action="${id}">${icon(glyph)}${label}</button>`;
}

function renderJobs() {
  const markup = state.jobs.length ? state.jobs.map(job => {
    const failed = jobFailed(job);
    const active = job.status === 'queued' || job.status === 'running';
    const glyph = job.status === 'done' ? 'check' : failed ? 'close' : 'download';
    const detail = job.error || job.message;
    const stage = job.progress || (job.status === 'queued' ? `等待 ${jobHost(job)} 接收` : job.status === 'running' ? `${jobHost(job)} 正在处理` : '');
    const project = job.status === 'done' && job.projectPath;
    const meta = escape(jobHost(job)) + (timestamp(job.created) ? ' · ' + date(job.created) : '') + jobElapsedMarkup(job);
    const actions = failed ? jobAction('locate','定位原文件','locate') + jobAction('copy','复制诊断','copy')
      : project ? jobAction('output','打开输出目录','folder') : '';
    return `<div class="job-row" tabindex="0" aria-haspopup="menu" data-job-id="${escape(job.id)}">${icon(glyph)}
      <div class="job-info"><h3>${escape(job.name)}</h3><p class="job-meta">${meta}</p>
      ${stage ? `<p class="job-stage">${failed ? '最后阶段 · ' : ''}${escape(stage)}</p>` : ''}
      ${detail ? `<p class="job-detail${failed ? ' job-detail-error' : ''}">${escape(detail)}</p>` : ''}
      ${project ? `<p class="job-detail">${escape(project)}</p>` : ''}
      ${active && job.dcc === 'c4d' ? '<progress class="c4d-job-meter" aria-label="Cinema 4D 导入进度"></progress>' : ''}
      ${actions ? `<div class="job-actions">${actions}</div>` : ''}</div>
      <span class="job-status ${escape(job.status)}">${escape(jobStatusLabel(job))}</span></div>`;
  }).join('') : '<div class="empty-state"><h3>还没有导入任务</h3><p>连接 DCC，在资产详情中将素材发送到当前场景。</p></div>';
  if (markup !== displayedJobsMarkup) {
    displayedJobsMarkup = markup;
    for (const list of [jobList,materialJobList]) {
      const focused = document.activeElement;
      const focusedId = list.contains(focused) ? focused.closest('[data-job-id]')?.dataset.jobId : null;
      list.innerHTML = markup;
      if (!focusedId) continue;
      const replacement = [...list.children].find(row => row.dataset.jobId === focusedId);
      const action = replacement && [...replacement.querySelectorAll('[data-job-action]')]
        .find(button => button.dataset.jobAction === focused.dataset.jobAction);
      (action || replacement)?.focus({preventScroll:true});
    }
  }
  updateJobClocks();
}

function showJobFeedback(message, failure = false) {
  if (!materialJobsDialog.open) return toast(message,failure);
  materialJobFeedback.textContent = message;
  materialJobFeedback.classList.toggle('job-detail-error',failure);
}

function jobDiagnostics(job) {
  const stage = [job.progress,job.progressStage].filter(Boolean).join(' · ');
  const times = [['提交时间',job.created],['开始时间',job.started],['结束时间',job.finished]]
    .map(([label,value]) => [label,timestamp(value)])
    .filter(([,value]) => value > 0)
    .map(([label,value]) => `${label}：${new Date(value).toISOString()}`);
  return ['Nexus 导入诊断',`任务：${job.name}`,`任务编号：${job.id}`,`目标：${jobHost(job)}`,`状态：${jobStatusLabel(job)}`,
    job.sourceFilePath || job.path ? `原文件：${job.sourceFilePath || job.path}` : '',...times,
    stage ? `最后阶段：${stage}` : '',`错误：${job.error || '任务未返回错误详情'}`].filter(Boolean).join('\n');
}

for (const list of [jobList,materialJobList]) list.addEventListener('click', event => {
  const button = event.target.closest('[data-job-action]');
  if (!button) return;
  const jobId = button.closest('[data-job-id]')?.dataset.jobId;
  const job = state.jobs.find(job => job.id === jobId);
  if (!job) return;
  const notify = failure => showJobFeedback(failure?.message || String(failure),true);
  if (button.dataset.jobAction === 'locate') void locateJobSource(job.id).catch(notify);
  else if (button.dataset.jobAction === 'copy') void copyWorkspaceText(jobDiagnostics(job))
    .then(() => showJobFeedback('诊断已复制')).catch(notify);
  else if (job.projectPath) void api('open_folder_location',{path:assetSourceDirectory(job.projectPath)}).catch(notify);
});
materialJobsDialog.addEventListener('close',updateJobClocks);
document.addEventListener('visibilitychange',updateJobClocks);

async function locateJobSource(jobId) {
  const job = state.jobs.find(item => item.id === jobId);
  if (!job) throw Error('导入记录已更新，请重新选择');
  let asset = assetsById.get(job.assetId);
  const path = job.sourceFilePath || (nativeDragOut ? explorerAssetFile(asset,{retryUnavailable:true})?.path || job.path : '');
  const directory = path && assetSourceDirectory(path);
  if (directory) {
    if (materialJobsDialog.open) materialJobsDialog.close();
    revealFileWorkspace();
    const located = await localExplorer.revealSources([path],{directory,lead:path,keepTabs:true});
    if (!located?.count) throw Error('找不到这项任务的源文件，请检查文件是否已移动。');
    fileMaterialToolbar?.setFavorites(false);
    return;
  }
  if (!asset && typeof job.path === 'string' && job.path) {
    const matches = state.assets.filter(item => item.path === job.path);
    if (matches.length === 1) [asset] = matches;
  }
  if (!indexedAssetFolder(asset)) throw Error('当前资产库找不到这项任务的源素材');
  await jumpToIndexedAsset(asset.id, () => state.view === 'jobs');
}
async function favorite(id, value) {
  const a = assetsById.get(id);
  if (!a) return;
  await setFavorite(a, value ?? !a.favorite);
  renderNav();
  renderAssets();
  if (id === state.selected) renderInspector(false);
}
async function setFavorite(a, value) {
  const scope = collectionScope();
  if (isTeamAsset(a)) {
    await teamOrganization.setFavorite(a.id, value);
  } else {
    const result = await api('patch_asset', {id: a.id, patch: {favorite: value}});
    Object.assign(a, result);
    if (!a.favorite) delete a.favoriteAt;
  }
  if (!value && scope === collectionScope()) favoriteExpiry.remove(a.id);
  navSummary = null;
  refreshExplorerCatalog();
}
function resetFilters(restoreFolder = false, assetWindowAnchor = null, {preserveSearch = false} = {}) {
  Object.assign(state, {kind:'all',tag:null,search:preserveSearch ? state.search : '',limit:60,rating:0,workflow:'',
    formatIncludes:[],formatExcludes:[],tagIncludes:[],tagExcludes:[],quickFilters:[],fileNameQuery:'',fileCheckStatus:'',assetWindowAnchor});
  if (nativeDragOut) return [];
  assetFilterToolbar.close();
  if (restoreFolder) Object.assign(state, quickFilters.remembered());
  else if (!assetWindowAnchor && !preserveSearch) quickFilters.saveIfRemembered();
  if (!preserveSearch) {
    state.searchScope = 'location';
    assetSearchInput.value = '';
    setAssetSearchExpanded(false);
  }
  $('#rating-filter').value = '0';
  $('#workflow-filter').value = '';
  $('#browser-scroll').scrollTop = 0;
  renderNav();
  return renderAssets();
}
function enterLocation(view, library = null, folder = '', collection = null, assetId = null) {
  if ((view === 'favorites') !== (state.view === 'favorites')) state.sort = defaultAssetSort(view);
  Object.assign(state, {view, library, folder, collection});
  markedAssets.clear();
  markedAnchor = null;
  return resetFilters(!assetId, assetId);
}
function setView(view) {
  if (!Object.hasOwn(names,view)) view = 'all';
  const changed = state.view !== view || state.library || state.collection;
  enterLocation(view);
  if (changed) runtimeLog.add(`打开工作区页面 · ${viewLabel(view)}`, 'info', 'folders');
}

function captureWorkbenchPage() {
  const {view, library, folder, collection, recursive, kind, tag, search, searchScope, sort, selected, limit,
    formatIncludes, formatExcludes, tagIncludes, tagExcludes, rating, workflow, quickFilters,
    fileNameQuery, fileCheckStatus, assetWindowAnchor, layout, density, gridZoom} = state;
  return {
    criteria:structuredClone({view, library, folder, collection, recursive, kind, tag, search, searchScope, sort, selected, limit,
      formatIncludes, formatExcludes, tagIncludes, tagExcludes, rating, workflow, quickFilters,
      fileNameQuery, fileCheckStatus, assetWindowAnchor, layout, density, gridZoom}),
    text:assetSearchInput.value,
    searchExpanded:assetSearchToggle.getAttribute('aria-expanded') === 'true',
    marked:[...markedAssets],
    markedAnchor,
    scroll:$('#browser-scroll').scrollTop,
  };
}

function restoreWorkbenchPage(page) {
  const {criteria, scroll} = page;
  if (!Object.hasOwn(names,criteria.view)) { setView('all'); return false; }
  if ((criteria.library && !findFolder(folderTrees.get(criteria.library), criteria.folder)) ||
      (criteria.collection && !state.collections.some(collection => collection.id === criteria.collection))) {
    setView(workspaceOpeningView(libraryPreferences));
    return false;
  }
  editor.dirty = false;
  markedAssets.clear();
  for (const id of page.marked) if (assetsById.has(id)) markedAssets.add(id);
  markedAnchor = markedAssets.has(page.markedAnchor) ? page.markedAnchor : null;
  assetFilterToolbar.close();
  const needsPreview = state.selected !== criteria.selected;
  Object.assign(state, {fileCheckStatus:''}, structuredClone(criteria),
    {searchScope:normalizeAssetSearchScope(criteria.searchScope,criteria.library)});
  if (state.selected && !assetsById.has(state.selected)) state.selected = null;
  if (state.library) expandFolderPath(state.library, state.folder);
  assetSearchInput.value = page.text;
  setAssetSearchExpanded(page.searchExpanded);
  $('#sort').value = state.sort;
  $('#include-descendants').checked = state.recursive;
  $('#rating-filter').value = String(state.rating);
  $('#workflow-filter').value = state.workflow;
  renderNav();
  renderAssets();
  $('#browser-scroll').scrollTop = scroll;
  renderInspector(needsPreview).catch(error);
  return true;
}
function openFolder(libraryId, path = '', assetId = null, {expandTree = true} = {}) {
  const node = findFolder(folderTrees.get(libraryId), path);
  if (!node) return;
  const firstFolder = !state.library;
  const changed = state.library !== libraryId || state.folder !== node.path;
  if (expandTree) expandFolderPath(libraryId, node.path);
  const rows = enterLocation('all', libraryId, node.path, null, assetId);
  if (!assetId && !rows.some(asset => asset.id === state.selected)) selectAsset(rows[0]?.id || null).catch(error);
  if (changed) runtimeLog.add(`打开文件夹 · ${node.name}`, 'info', 'folders');
  if (team.active && firstFolder) refreshTeam().catch(() => {});
}

$('#show-earlier-assets').addEventListener('click', () => {
  state.assetWindowAnchor = null;
  state.limit = 60;
  $('#browser-scroll').scrollTop = 0;
  renderAssets();
});
function applySavedSearch({searchText, searchScope, ...criteria}) {
  assetFilterToolbar.close();
  Object.assign(state, criteria, {searchScope:normalizeAssetSearchScope(searchScope, criteria.library),
    limit:60, assetWindowAnchor:null});
  if (state.library) expandFolderPath(state.library, state.folder);
  markedAssets.clear();
  markedAnchor = null;
  $('#search').value = searchText || state.search;
  $('#sort').value = state.sort;
  $('#include-descendants').checked = state.recursive;
  $('#rating-filter').value = String(state.rating);
  $('#workflow-filter').value = state.workflow;
  $('#browser-scroll').scrollTop = 0;
  renderNav();
  const results = renderAssets();
  if (!results.some(asset => asset.id === state.selected)) selectAsset(results[0]?.id || null).catch(error);
}
function updateMarks() {
  for (const card of $$('#asset-grid .asset-card')) {
    const marked = markedAssets.has(card.dataset.id);
    card.classList.toggle('checked', marked);
    card.querySelector('[data-mark]').setAttribute('aria-pressed', String(marked));
  }
  renderBulkBar();
}
function clearMarkedAssets() {
  markedAssets.clear();
  markedAnchor = null;
  updateMarks();
}
function toggleMark(id, range = false) {
  if (range && markedAnchor) {
    const visible = $$('#asset-grid .asset-card').map(card => card.dataset.id);
    const start = visible.indexOf(markedAnchor);
    const end = visible.indexOf(id);
    if (start >= 0 && end >= 0) {
      for (const id of visible.slice(Math.min(start, end), Math.max(start, end) + 1)) markedAssets.add(id);
      updateMarks();
      return;
    }
  }
  if (markedAssets.has(id)) markedAssets.delete(id);
  else markedAssets.add(id);
  markedAnchor = id;
  updateMarks();
}
for (const navigation of $$('#main-nav, #workspace-tools-nav')) {
  navigation.addEventListener('click', event => {
    const button = event.target.closest('[data-view]');
    if (button) setView(button.dataset.view);
  });
}
const fileWorkspaceButton = $('#open-file-workspace');
fileWorkspaceButton.classList.toggle('hidden', !native || nativeDragOut);
fileWorkspaceButton.addEventListener('click', () => { void showFileWorkspace().catch(error); });
if (native && !nativeDragOut) {
  const returnToCatalogPreview = document.createElement('button');
  returnToCatalogPreview.type = 'button';
  returnToCatalogPreview.className = 'local-explorer-asset-switch';
  returnToCatalogPreview.textContent = '返回';
  returnToCatalogPreview.addEventListener('click', () => void showCatalogPreview().catch(error));
  workspaceBar.querySelector('.local-explorer-workspace-actions').append(returnToCatalogPreview);
}
const folderSearch = $('#folder-search');
folderSearch.addEventListener('input', renderLibraryTree);
const unlinkDialog = $('#team-unlink-dialog');
const unlinkCancel = $('#team-unlink-cancel');
const unlinkSubmit = $('#team-unlink-submit');
const unlinkStatus = $('#team-unlink-status');
let unlinkDraft = null;

function showTeamUnlinkConfirmation({libraryId, folder, name, disconnect = false}) {
  if (!team.active || unlinkDialog.open || unlinkSubmit.disabled) return;
  unlinkDraft = {libraryId, folder, name, disconnect, epoch:team.epoch};
  $('#team-unlink-title').textContent = disconnect ? '从团队库移除文件夹' : '移除文件夹链接记录';
  $('#team-unlink-name').textContent = '「' + name + '」';
  $('#team-unlink-description').textContent = disconnect
    ? '此文件夹及其中的资产将从团队库中移除显示。原文件和索引记录会保留，手动重新链接可恢复。'
    : '此文件夹的链接记录会被移除。团队成员仍可从团队库访问其中的资产。';
  unlinkSubmit.textContent = disconnect ? '确认移出团队库' : '确认移除记录';
  unlinkStatus.textContent = '';
  openDialog('#team-unlink-dialog');
  unlinkCancel.focus();
}
unlinkDialog.addEventListener('cancel', event => { if (unlinkSubmit.disabled) event.preventDefault(); });
$('#team-unlink-form').addEventListener('submit', async event => {
  event.preventDefault();
  const draft = unlinkDraft;
  if (!draft || !team.active || draft.epoch !== team.epoch || unlinkSubmit.disabled) return;
  unlinkCancel.disabled = unlinkSubmit.disabled = true;
  unlinkStatus.textContent = draft.disconnect ? '正在移出团队库…' : '正在移除链接记录…';
  try {
    if (draft.disconnect) {
      await setSharedFolderVisibility({libraryId:draft.libraryId, path:draft.folder, name:draft.name}, true);
      unlinkDialog.close();
      return;
    }
    await api('team_unlink_folder', {libraryId:draft.libraryId, folder:draft.folder});
    unlinkDialog.close();
    if (team.active && draft.epoch === team.epoch) {
      await refreshTeam(true).then(() => toast('已移除文件夹链接记录'),
        () => toast('已移除链接记录，列表将在下次同步后更新'));
    }
  } catch (failure) {
    unlinkStatus.textContent = String(failure?.message || failure);
  } finally {
    unlinkCancel.disabled = unlinkSubmit.disabled = false;
  }
});
$('#libraries').addEventListener('click', event => {
  const disclosure = event.target.closest('[data-toggle-library]');
  if (disclosure) {
    const key = folderKey(disclosure.dataset.toggleLibrary, disclosure.dataset.folder);
    if (expandedFolders.has(key)) expandedFolders.delete(key);
    else expandedFolders.add(key);
    renderNav();
    const replacement = $$('#libraries [data-toggle-library]').find(item =>
      folderKey(item.dataset.toggleLibrary, item.dataset.folder) === key);
    replacement?.focus();
    return;
  }
  const folder = event.target.closest('[data-library]');
  if (folder) openFolder(folder.dataset.library, folder.dataset.folder);
});
$('#breadcrumbs').addEventListener('click', event => {
  if (event.target.closest('[data-crumb-root]')) return setView('all');
  const folder = event.target.closest('[data-crumb-folder]');
  if (folder) openFolder(state.library,folder.dataset.crumbFolder);
});
$('#include-descendants').addEventListener('change', event => {
  state.recursive = event.target.checked;
  libraryPreferences.setItem('nexus-include-descendants',String(state.recursive));
  markedAssets.clear();
  markedAnchor = null;
  const rows = renderAssets();
  if (!rows.some(asset => asset.id === state.selected)) selectAsset(rows[0]?.id || null).catch(error);
});
$('#show-asset-folder').addEventListener('click', () => {
  if (state.selected) jumpToIndexedAsset(state.selected).catch(error);
});
$('#sidebar-tags').addEventListener('click', event => {
  const button = event.target.closest('[data-tag], [data-tag-prefix]');
  if (!button) return;
  const tag = button.dataset.tag || button.dataset.tagPrefix;
  state.tag = state.tag === tag ? null : tag;
  state.tagIncludes = [];
  state.tagExcludes = [];
  state.limit = 60;
  renderNav();
  renderAssets();
});
$('#sidebar-tags').addEventListener('toggle', event => {
  const path = event.target.dataset?.tagGroup;
  if (!path || $('#tag-search').value.trim()) return;
  const expanded = openTagGroups.get(collectionScope());
  if (event.target.open) expanded?.add(path);
  else expanded?.delete(path);
}, true);
$('#tag-search').addEventListener('input', renderTags);
const quickFilters = initQuickFilters({
  getState: () => state,
  getScope: collectionScope,
  kindLabel: assetTypePreferences.label,
  categoryEnabled: assetTypePreferences.categoryEnabled,
  onError: error,
  onChange(change) {
    Object.assign(state, change, {limit: 60});
    $('#browser-scroll').scrollTop = 0;
    renderAssets();
  },
});
const assetFilterToolbar = initAssetFilterToolbar({
  preferences: libraryPreferences,
  getState: () => state,
  getFacetAssets: facet => assetView(baseAssets(), facet).rows,
  onChange(criteria) {
    Object.assign(state, criteria, {limit:60, assetWindowAnchor:null});
    if ('search' in criteria) assetSearchInput.value = state.search;
    if ('rating' in criteria) $('#rating-filter').value = String(state.rating);
    if ('workflow' in criteria) $('#workflow-filter').value = state.workflow;
    $('#browser-scroll').scrollTop = 0;
    if ('tag' in criteria || 'search' in criteria) renderNav();
    renderAssets();
    if ('kind' in criteria || 'quickFilters' in criteria || 'fileNameQuery' in criteria) quickFilters.saveIfRemembered();
  },
  onError: error,
});
assetSearchInput.addEventListener('input', event => {
  state.search = event.target.value.trim().toLowerCase().replaceAll('\\','/');
  state.limit = 60;
  state.assetWindowAnchor = null;
  if (!isAssetView()) state.view = 'all';
  renderNav();
  renderAssets();
});
for (const control of [assetSearchScope, assetSearchResultsScope]) {
  control.addEventListener('change', () => {
    const scope = normalizeAssetSearchScope(control.value, state.library);
    if (state.searchScope === scope) return;
    state.searchScope = scope;
    if (!state.search) {
      syncAssetSearchToggle();
      return;
    }
    state.limit = 60;
    state.assetWindowAnchor = null;
    $('#browser-scroll').scrollTop = 0;
    const rows = renderAssets();
    if (!rows.some(asset => asset.id === state.selected)) selectAsset(rows[0]?.id || null).catch(error);
  });
}
assetSort.addEventListener('change', () => {
  state.sort = assetSort.value;
  libraryPreferences.setItem(sortPreferenceKey(state.view), state.sort);
  state.assetWindowAnchor = null;
  $('#browser-scroll').scrollTop = 0;
  renderAssets();
});
$('#rating-filter').addEventListener('change', event => {
  state.rating = Number(event.target.value);
  state.limit = 60;
  renderAssets();
});
$('#workflow-filter').addEventListener('change', event => {
  state.workflow = event.target.value;
  state.limit = 60;
  renderAssets();
});
function clearAssetModeHighlight() {
  clearTimeout(assetModeHighlightTimer);
  assetModeHighlight?.classList.remove('asset-view-located');
  assetModeHighlight = null;
}
function highlightAssetCard(card) {
  clearAssetModeHighlight();
  assetModeHighlight = card;
  card.classList.add('asset-view-located');
  assetModeHighlightTimer = setTimeout(clearAssetModeHighlight,1600);
}
function selectMode(layout) {
  if (state.layout === layout || !isAssetView()) return;
  clearAssetModeHighlight();
  const id = state.selected;
  const grid = $('#asset-grid');
  const cardSelector = id ? `.asset-card[data-id="${CSS.escape(id)}"]` : null;
  if (cardSelector && !grid.querySelector(cardSelector) && displayedAssetRows.some(asset => asset.id === id)) {
    state.assetWindowAnchor = id;
  }
  state.layout = layout;
  libraryPreferences.setItem(assetLayoutKey, layout);
  renderAssets();
  const card = cardSelector && grid.querySelector(cardSelector);
  if (!card) return;
  const scroll = $('#browser-scroll');
  const box = card.getBoundingClientRect();
  scroll.scrollTop += box.top - scroll.getBoundingClientRect().top - scroll.clientTop +
    (box.height - scroll.clientHeight) / 2;
  highlightAssetCard(card);
}
for (const [layout, selector] of Object.entries(assetViewButtons)) {
  $(selector).addEventListener('click', () => selectMode(layout));
}
function renderGridSize(options) {
  const grid = $('#asset-grid');
  const control = $('#view-density');
  const custom = control.querySelector('[value="custom"]');
  grid.dataset.density = state.density;
  grid.classList.toggle('custom-zoom', Boolean(state.gridZoom));
  grid.style.setProperty('--grid-zoom-width', state.gridZoom ? `${state.gridZoom}px` : '');
  custom.textContent = state.gridZoom ? `自定 · ${Math.round(state.gridZoom)} px` : '自定';
  control.value = state.gridZoom ? 'custom' : state.density;
  control.disabled = state.layout === 'list';
  renderAssetThumbnailFit();
  assetMasonry.sync(options);
}
function renderAssetThumbnailFit() {
  const control = $('#asset-thumbnail-fit');
  control.value = state.thumbnailFit;
  control.disabled = state.layout === 'list';
  $('#asset-grid').dataset.thumbnailFit = state.thumbnailFit;
}
$('#asset-thumbnail-fit').addEventListener('change', event => {
  state.thumbnailFit = event.target.value;
  libraryPreferences.setItem(assetThumbnailFitKey,state.thumbnailFit);
  renderAssetThumbnailFit();
});
$('#view-density').addEventListener('change', event => {
  if (event.target.value === 'custom') return;
  state.density = event.target.value;
  state.gridZoom = 0;
  libraryPreferences.setItem('nexus-grid-density', state.density);
  libraryPreferences.removeItem(gridZoomKey);
  renderGridSize();
});
$('#browser-scroll').addEventListener('wheel', event => {
  if ((!event.ctrlKey && !event.metaKey) || state.layout === 'list' || !isAssetView()) return;
  event.preventDefault();
  if (!event.deltaY) return;
  const scroll = event.currentTarget;
  const card = event.target.closest('.asset-card');
  const grid = $('#asset-grid');
  const previous = state.gridZoom || grid.firstElementChild?.getBoundingClientRect().width
    || parseFloat(getComputedStyle(grid).getPropertyValue('--card-min'));
  const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 120 : 1);
  const scale = Math.exp(Math.min(.35, Math.max(-.35, -delta / 1100)));
  const width = Math.min(gridZoomLimits.max, Math.max(gridZoomLimits.min, previous * scale));
  if (width === state.gridZoom) return;
  const anchor = card?.getBoundingClientRect();
  state.gridZoom = width;
  renderGridSize({preserveAnchor:!anchor});
  if (anchor) scroll.scrollTop += card.getBoundingClientRect().top - anchor.top;
  libraryPreferences.setItem(gridZoomKey, String(width));
}, {passive: false});
$('#asset-grid').addEventListener('click', event => {
  if (event.target.closest('[data-native-drag]')) {
    toast('按住这个手柄，把资产拖到其他桌面软件');
  }
});
$('#asset-grid').addEventListener('click', event => {
  const source = event.target.closest('[data-reveal-source]');
  if (source) return openAssetSourceInFolder(source.dataset.revealSource).catch(error);
  const star = event.target.closest('[data-favorite]');
  if (star) return favorite(star.dataset.favorite).catch(error);
  const checkbox = event.target.closest('[data-mark]');
  if (checkbox) return toggleMark(checkbox.dataset.mark, event.shiftKey);
  const card = event.target.closest('[data-id]');
  if (!card) return;
  if (event.shiftKey || event.ctrlKey || event.metaKey) return toggleMark(card.dataset.id, event.shiftKey);
  selectAsset(card.dataset.id).catch(error);
});
$('#asset-grid').addEventListener('dblclick', event => {
  if (event.target.closest('button')) return;
  const card = event.target.closest('[data-id]');
  if (card) showQuickPreview(card.dataset.id);
});
$('#asset-grid').addEventListener('keydown', event => {
  if (event.target.closest('button') || !['Enter',' '].includes(event.key)) return;
  const card = event.target.closest('[data-id]');
  if (!card) return;
  event.preventDefault();
  selectAsset(card.dataset.id).catch(error);
  showQuickPreview(card.dataset.id);
});
$('#select-visible').addEventListener('click', () => {
  for (const card of $$('#asset-grid .asset-card')) markedAssets.add(card.dataset.id);
  updateMarks();
});
$('#clear-selection').addEventListener('click', clearMarkedAssets);
$('#detail-favorite').addEventListener('click',()=>favorite(state.selected).catch(error));$('#clear-filters').addEventListener('click',()=>resetFilters());$('#load-more').addEventListener('click',()=>{state.limit+=60;renderAssets();});
for (const id of ['#asset-name', '#asset-tag-input', '#asset-notes', '#asset-rating', '#asset-workflow']) {
  $(id).addEventListener('input', () => { editor.dirty = true; });
}

function setConflict(message) {
  $('#team-edit-conflict-message').textContent = message;
  $('#team-edit-conflict').classList.toggle('hidden', !message);
  $('#team-reload-asset').hidden = !selected();
}

async function writeMetadata(asset, patch, revision = asset.revision, expectedMetadata) {
  if (!isTeamAsset(asset)) {
    Object.assign(asset, await api('patch_asset', {id: asset.id, patch, expectedMetadata}));
    navSummary = null;
    refreshExplorerCatalog();
    return;
  }
  const result = await api('team_edit', {id: asset.id, patch: {...patch, revision}});
  const current = assetsById.get(asset.id);
  if (current && current.revision <= result.revision) {
    const {name, tags, notes, rating, workflow, revision: serverRevision, editedBy} = result;
    Object.assign(current, {name, tags, notes, rating, workflow, revision: serverRevision, editedBy});
    navSummary = null;
    refreshExplorerCatalog();
  }
  if ((patch.rating !== undefined && (result.rating || 0) !== patch.rating) ||
      (patch.workflow !== undefined && (result.workflow || 'unset') !== patch.workflow)) {
    if (editor.id === asset.id) editor.revision = result.revision;
    throw Error('团队服务需要更新到 0.5 才支持评分和工作流状态，其余填写项已同步');
  }
}

$('#save-metadata').addEventListener('click', async () => {
  const asset = selected();
  if (!asset) return;
  const button = $('#save-metadata');
  button.disabled = true;
  editor.saving = true;
  const fields = ['#asset-name', '#asset-tag-input', '#asset-notes'].map($);
  fields.forEach(field => { field.readOnly = true; });
  const choiceFields = ['#asset-rating', '#asset-workflow'].map($);
  choiceFields.forEach(field => { field.disabled = true; });
  const patch = {
    name: $('#asset-name').value,
    tags: $('#asset-tag-input').value.split(/[,，]/),
    notes: $('#asset-notes').value,
    rating: Number($('#asset-rating').value),
    workflow: $('#asset-workflow').value,
  };
  try {
    await writeMetadata(asset, patch, editor.revision);
    if (editor.id === asset.id) editor.dirty = false;
    renderNav();
    renderAssets();
    renderInspector(false);
    toast(isTeamAsset(asset) ? '已保存到团队资产库' : '资产信息已保存');
  } catch (e) {
    const message = String(e?.message || e);
    if (isTeamAsset(asset) && message.includes('同事已更新')) {
      setConflict('同事更新了这项资产。你可以先复制草稿，再载入最新资料。');
    }
    error(e);
  } finally {
    editor.saving = false;
    button.disabled = !selected();
    fields.forEach(field => { field.readOnly = false; });
    choiceFields.forEach(field => { field.disabled = false; });
  }
});
$('#wireframe').addEventListener('click',()=>{preview.wire=!preview.wire;$('#wireframe').classList.toggle('active',preview.wire);preview.draw();});$('#fit-preview').addEventListener('click',()=>preview.reset());
$('#target-session').addEventListener('change',updateSend);
$('#send-asset').addEventListener('click', async () => {
  const asset = selected();
  const session = state.sessions.find(item => item.id === $('#target-session').value);
  if (!asset) return;
  if (!session || needsBlenderMaxBridge(session, asset)) {
    dccConnections.show(session ? '桥接同步完成后，重开 Blender 即可导入 MAX。' : undefined);
    return;
  }
  if (usesC4dSceneDialog(session, asset)) {
    try { c4dDropImport.show([asset.id], session.id); }
    catch (failure) { error(failure); }
    return;
  }
  $('#send-asset').disabled = true;
  try {
    const job = await queueAsset(asset, session);
    if (!state.jobs.some(item => item.id === job.id)) state.jobs.unshift(job);
    renderNav();
    toast('已发送到 DCC，等待实际导入结果');
  } catch (failure) { error(failure); }
  finally { updateSend(); }
});
const smartMapKeywords = initSmartMapKeywords();
const c4dImportPreferences = initC4dImportPreferences({
  api, native, scope:libraryScope,
  openCacheSettings: () => {
    showSmartImportSettings();
    $('#c4d-import-clear-cache').scrollIntoView({block:'nearest'});
  },
});
const smartImportDialog = $('#smart-import-dialog');
const smartImportForm = $('#smart-import-form');
let savingSmartImport = false;

function showSmartImportSettings(section = 'general') {
  const options = smartOptions();
  for (const [name, selector] of Object.entries(smartFields)) $(selector).value = options[name] ?? '';
  smartMapKeywords.load(options.map_keywords);
  openDialog('#smart-import-dialog');
  c4dImportPreferences.open(section);
  return smartImportDialog;
}

$('#smart-import-settings').addEventListener('click', event => showSmartImportSettings(event.currentTarget.dataset.importSection));
smartImportDialog.addEventListener('cancel', event => {
  if (savingSmartImport) event.preventDefault();
});
smartImportForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (savingSmartImport) return;
  const {valid, keywords} = smartMapKeywords.read();
  if (!valid) {
    c4dImportPreferences.showSection('pbr');
    smartImportForm.querySelector('[aria-invalid="true"]')?.focus();
    return;
  }
  const options = Object.fromEntries(Object.entries(smartFields).map(([name, selector]) => [name, $(selector).value]));
  if (keywords) options.map_keywords = keywords;
  savingSmartImport = true;
  const controls = [...smartImportForm.querySelectorAll('button, input, select, textarea')].filter(control => !control.disabled);
  controls.forEach(control => { control.disabled = true; });
  try {
    await c4dImportPreferences.save();
    libraryPreferences.setItem(smartKey, JSON.stringify(options));
    smartImportDialog.close();
  } catch (failure) { c4dImportPreferences.showError(failure); }
  finally {
    savingSmartImport = false;
    controls.forEach(control => { control.disabled = false; });
    if (smartImportDialog.open) $('#smart-import-save').focus({preventScroll:true});
  }
});
$('#reveal-file').addEventListener('click',()=>openAssetSourceInFolder(state.selected).catch(error));
const dccConnections = initDccConnections({
  hosts: dccs,
  native,
  viewportPlacement: nativeDragOut,
  api,
  getSessions: () => state.sessions,
  escape,
  icon,
  open: () => openDialog('#connections-dialog'),
  openImportSettings: showSmartImportSettings,
});
if (!detachedWindow) void dccConnections.refresh();
const assetToolbarTools = $('#top-tools');
const fileWorkspaceMenu = $('#file-workspace-menu');
const topTools = nativeDragOut ? fileWorkspaceMenu : assetToolbarTools;
const topToolsTrigger = topTools.querySelector('summary');
if (nativeDragOut) {
  fileWorkspaceMenu.append(assetToolbarTools.querySelector('.workspace-tools-panel'));
  const logButton = $('#open-runtime-log');
  logButton.className = 'nav-item';
  logButton.addEventListener('click', () => closeTopTools(true));
  fileWorkspaceMenu.querySelector('[data-workspace-tools-section="application"] .workspace-tools-section-actions').append(logButton);
  assetToolbarTools.hidden = true;
  fileWorkspaceMenu.hidden = false;
}
function closeTopTools(restoreFocus = false) {
  if (!topTools.open) return;
  topTools.open = false;
  if (restoreFocus) topToolsTrigger.focus({preventScroll:true});
}
initFolderSystemIntegration({api,enabled:nativeDragOut,closeMenu:() => closeTopTools(true)});
const filePreferences = initFileWorkspacePreferences({
  apply:preferences => {
    if (nativeDragOut) renderNewTabPreference(preferences.newTabAction);
    const result = localExplorer.applyPreferences?.(preferences);
    fileMaterialToolbar?.stateChanged();
    return result;
  },
  resetSidebar:() => fileSidebar?.reset(),
  clearFrequent:() => localExplorer.clearRecentFolders(),
  openDefaultManager:() => $('#folder-system-integration').click(),
  focusNewTabControl:() => (newTabMenu.hidden ? newTabTrigger : newTabMenu).focus({preventScroll:true}),
  report:toast,
});
initFilePreferenceTransfer({controller:filePreferences, closeMenu:() => closeTopTools(true)});
const favoriteExpiry = initFavoriteExpiry({scope:collectionScope,
  async ensureFavorite(id,scope) {
    const asset = assetsById.get(id);
    if (!asset || scope !== collectionScope()) throw Error('资产所在工作区已切换');
    if (!asset.favorite) await setFavorite(asset,true);
  },
  refresh() {
    navSummary = null;
    renderNav();
    if (state.view === 'favorites') renderAssets();
  },
});
const workspaceNetworkPath = (path,toLocal) => nativeDragOut
  ? api('workspace_network_path',{path,toLocal}).then(value => typeof value === 'string' && value ? value : path,() => path)
  : Promise.resolve(path);
initWorkspaceSettingsSearch(topTools);
const formatHelp = initFormatHelp({
  api,native,kindName:kind => kinds[kind],
  async context({file,kind,extension}) {
    if (file) await ensureAssetCatalog().catch(() => {});
    const loaded = Boolean(assetCatalogReady) && !appRoot.classList.contains('app-starting');
    const asset = file && loaded ? indexedExplorerFile(file.path) : null;
    return {
      name:team.active ? team.info.team.name : personalWorkspace.name,
      team:team.active, loaded, indexed:Boolean(asset),
      hiddenFormat:Boolean(loaded && kind && !assetTypePreferences.enabled(asset || {kind,ext:extension})),
    };
  },
});
initWorkspaceGuide(topTools, closeTopTools, {openFormatHelp:formatHelp.show});
const exrChannelViewer = initExrChannelViewer({api});
const renderSequenceViewer = initRenderSequenceViewer({api,onCompareExr:exrChannelViewer.show,
  previewFrame:native ? args => readExplorerPreview('render_sequence_frame_preview',args) : undefined});
const renderSequenceExport = nativeDragOut ? initRenderSequenceExport({api,notify:toast,
  listenProgress:handler => window.__TAURI__.event.listen('render-sequence-export-progress',({payload}) => handler(payload)),
}) : undefined;
const projectDependencies = initProjectDependencies({api,async reveal(path) {
  revealFileWorkspace();
  await localExplorer.openPath(path);
}});
const projectCleanup = initProjectCleanup({api,reveal:path => localExplorer.openPath(path)});
fileWorkspaceMenu.addEventListener('click', async event => {
  const button = event.target.closest('button[data-asset-workspace-required]');
  if (!button || (assetCatalogReady && !appRoot.classList.contains('app-starting'))) return;
  event.stopPropagation();
  closeTopTools(true);
  try {
    await ensureAssetCatalog();
    if (!$('dialog[open]') && !button.hidden && !button.classList.contains('hidden')) button.click();
  } catch (failure) { error(failure); }
}, {capture:true});
fileWorkspaceMenu.addEventListener('click',async event => {
  const command = event.target.closest('[data-file-workspace-command]')?.dataset.fileWorkspaceCommand;
  if (!command) return;
  closeTopTools(true);
  try {
    switch (command) {
      case 'shortcut':
        toast(await invoke('create_desktop_shortcut'));
        break;
      case 'feedback':
        await api('open_external_url',{url:'https://github.com/Jugui-Lin/nexus-assets/issues/new'});
        break;
      case 'updates':
        openDialog('#about-dialog');
        nexusUpdater.checkNow();
        showTeamServiceVersion();
        break;
      case 'preferences':
        filePreferences?.open();
        break;
      case 'tab-preferences':
        filePreferences?.openTabSettings(() => topToolsTrigger.focus({preventScroll:true}));
        break;
    }
  } catch (failure) { error(failure); }
});
document.addEventListener('pointerdown', event => {
  if (!topTools.contains(event.target)) closeTopTools();
});
topTools.addEventListener('focusout', event => {
  if (event.relatedTarget && !topTools.contains(event.relatedTarget)) closeTopTools();
});
topTools.addEventListener('toggle', () => {
  if (!topTools.open) {
    for (const section of topTools.querySelectorAll('.workspace-tools-section[open]')) section.open = false;
  }
});
topTools.addEventListener('keydown', event => {
  if (event.key === 'Escape' && topTools.open) {
    event.preventDefault();
    event.stopPropagation();
    closeTopTools(true);
  }
});
$('#browser-capture-settings').addEventListener('click', () => closeTopTools(true));
$('#asset-type-preferences').addEventListener('click', () => {
  closeTopTools(true);
  assetTypePreferences.show();
});
for (const selector of ['#settings', '#connection-summary']) {
  $(selector).addEventListener('click', () => {
    closeTopTools(true);
    dccConnections.show();
  });
}
const releaseNotes = initNexusReleaseNotes({
  dialog:$('#nexus-release-notes'),button:$('#about-release-notes'),openWebsite,
});
const nexusUpdater = initNexusUpdater({
  api, enabled:native, panel:$('#nexus-updater'),
  ProgressChannel:window.__TAURI__?.core.Channel,
  saveWorkspace:nativeDragOut ? localExplorer.persistTabSession : undefined,
  indicators:[topToolsTrigger,$('#about-button'),$('#sidebar-version')],
  rememberReleaseNotes:releaseNotes.remember,
  canRestart() {
    return !pendingNativeRequests && !editor.dirty && !editor.saving &&
      !fileInspector?.hasUnsavedChanges?.() &&
      !folderScan && !ingestBusy && !publishing &&
      !workbenchTabs?.busy() &&
      !$('dialog[open]:not(#about-dialog), .asset-menu:not(.hidden), #files-drop-overlay:not(.hidden), .dragging-assets, .marquee-selecting');
  },
});
let aboutTeamVersionRequest = 0;
for (const id of ['#about-button', '#sidebar-version']) {
  $(id).addEventListener('click', () => {
    closeTopTools(true);
    openDialog('#about-dialog');
    nexusUpdater.opened();
    showTeamServiceVersion();
  });
}
$('#about-github-repository').addEventListener('click', event => {
  event.preventDefault();
  openWebsite(event.currentTarget.href);
});
async function showTeamServiceVersion() {
  const request = ++aboutTeamVersionRequest;
  const teamId = native && team.active ? team.info?.team?.id : null;
  const epoch = team.epoch;
  const row = $('#about-team-version-row');
  const value = $('#about-team-version');
  row.hidden = !teamId;
  value.textContent = teamId ? '正在读取…' : '';
  if (!teamId) return;
  let version;
  try {
    const result = await api('team_service_info', {teamId});
    version = result?.serverVersion || '服务未提供版本号';
  } catch {
    version = '暂时无法读取';
  }
  if (request !== aboutTeamVersionRequest) return;
  if (!team.active || team.epoch !== epoch || team.info?.team?.id !== teamId) {
    row.hidden = true;
    return;
  }
  value.textContent = version;
}
async function showClientVersion() {
  const version = $('#about-version');
  if (!native) {
    version.textContent = '开发预览';
    return;
  }
  try {
    const number = await window.__TAURI__.app.getVersion();
    version.textContent = number;
    if (!nativeDragOut) $('#sidebar-version').textContent = '版本 ' + number;
    return number;
  } catch {
    version.textContent = '无法读取版本号';
  }
}
const clientVersion = showClientVersion();
$('#add-library-small').addEventListener('click', () => {
  if (!team.active || !native) return showAssetImport();
  showTeamFolderLinkPicker();
});

function showTeamFolderLinkPicker({startDirectory = teamFolderPickerStart(), navigate = true} = {}) {
  if (!team.active || ingestBusy || $('dialog[open]')) return;
  const scope = collectionScope();
  const epoch = team.epoch;
  folderBrowser.show([], startDirectory, {
    title:'链接文件夹', actionLabel:'链接',
    onChoose(paths) {
      if (team.active && team.epoch === epoch && scope === collectionScope()) void linkTeamFolders(paths,navigate).catch(error);
    },
  });
}
$$('.close-modal').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));
let pickedFolderPaths = null;
let folderScan = null;
let teamImportDraft = null;

function setTeamImportPaths(paths) {
  teamImportDraft.paths = paths;
  $('#team-import-path').value = paths.join('\n');
  updateImportSubmit();
}

function showAssetImport(paths = []) {
  const inTeam = team.active;
  $('#import-title').textContent = inTeam ? '导入或链接文件夹' : '导入资产';
  $('#team-import-source-fields').classList.toggle('hidden', !inTeam);
  $('#personal-import-fields').classList.toggle('hidden', inTeam);
  $('#import-cloud-mounts').classList.toggle('hidden', inTeam);
  $('#choose-files').classList.toggle('hidden', inTeam);
  $('#library-path').required = !inTeam;
  $('#team-import-path').required = inTeam;
  $('#scan-submit-label').textContent = inTeam ? '选择导入方式' : '添加文件夹';
  $('#import-description').textContent = inTeam
    ? '选择本地或 NAS 文件夹，然后选择复制素材或链接 NAS 目录。'
    : '将磁盘或已挂载 NAS 的文件夹加入资产库，保留原始文件位置和目录层级。';
  const status = $('#team-link-status');
  teamImportDraft = null;
  status.classList.add('hidden');
  if (inTeam) {
    teamImportDraft = {scope:collectionScope(), paths:[]};
    setTeamImportPaths(paths);
  }
  updateImportSubmit();
  openDialog('#import-dialog');
}

function updateImportSubmit() {
  $('#scan-submit').disabled = teamImportDraft
    ? ingestBusy || !$('#team-import-path').value.trim()
    : Boolean(folderScan);
}

$('#team-import-path').addEventListener('input', () => {
  if (teamImportDraft) teamImportDraft.paths = null;
  updateImportSubmit();
});
const folderBrowser = initFolderBrowser({
  api,
  onSelect(paths) {
    if (team.active) {
      if (teamImportDraft?.scope === collectionScope()) setTeamImportPaths(paths);
      return;
    }
    pickedFolderPaths = paths;
    $('#library-path').value = paths.join('\n');
  },
});
initBaiduCloud({
  api,
  native,
  closeMenu: () => closeTopTools(true),
  copy: copyWorkspaceText,
  log: runtimeLog.add,
  workspace: () => ({scope:collectionScope(), teamId:team.active ? team.info.team.id : null}),
  icon,
});
const cloudMounts = initCloudMounts({
  api,
  enabled: native,
  onBrowse(directory) {
    cloudMounts.close();
    $('#library-source').value = 'mounted';
    showAssetImport();
    if (native) folderBrowser.show(team.active || directory ? [] : folderPaths(), directory);
    else $('#library-path').focus();
  },
});
$('#cloud-mounts').addEventListener('click', () => {
  closeTopTools(true);
  cloudMounts.show();
});
$('#import-cloud-mounts').addEventListener('click', cloudMounts.show);
function readImportLines(value) {
  return [...new Set(value.split('\n').map(path => path.trim()).filter(Boolean))];
}
function folderPaths() {
  return pickedFolderPaths || readImportLines($('#library-path').value);
}
function showFolderScan(message) {
  if (!folderScan) return;
  $('#import-progress').textContent = message;
  if (folderScan.scope === collectionScope()) setCatalogPreviewStatus(message);
}
function importLocation(library = state.library, folder = state.folder) {
  return JSON.stringify([state.view, library, folder, state.collection, state.recursive,
    state.search, state.kind, state.formatIncludes, state.formatExcludes, state.sort, state.tag,
    state.tagIncludes, state.tagExcludes, state.rating, state.workflow,
    state.fileNameQuery, state.quickFilters]);
}

function duplicateImportMessage(result) {
  return result.duplicates ? `已跳过 ${result.duplicates} 个内容重复的文件` : '';
}

$('#library-path').addEventListener('input', () => { pickedFolderPaths = null; });
function teamFolderPickerStart() {
  const library = currentLibrary();
  return library?.path ? diskFolderPath(library, state.folder) : state.libraries.find(item => item.watching && item.path)?.path;
}
$('#choose-folder').addEventListener('click', () => {
  if (native) {
    folderBrowser.show(teamImportDraft ? teamImportDraft.paths ?? [] : folderPaths(), teamImportDraft ? teamFolderPickerStart() : null);
  }
  else $('#library-path').focus();
});
$('#choose-files').addEventListener('click', async () => {
  if (team.active) return;
  try {
    const result = await api('import_files');
    const duplicateMessage = duplicateImportMessage(result);
    if (result.found || duplicateMessage) $('#import-dialog').close();
    if (result.found) await refresh();
    const report = [result.found ? `已索引 ${result.found} 个资产文件` : '', duplicateMessage];
    if (result.failed) report.push(`${result.failed} 个文件无法读取`, result.errors?.[0]);
    const message = report.filter(Boolean).join(' · ');
    if (message) toast(message, Boolean(result.failed));
  } catch (e) { error(e); }
});
$('#import-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (team.active) {
    if (teamImportDraft?.scope !== collectionScope()) return;
    const paths = teamImportDraft.paths ?? readImportLines($('#team-import-path').value);
    if (paths.length) await handleTeamDrop(paths, {fromPicker:true}).catch(error);
    return;
  }
  const button = $('#scan-submit');
  const progress = $('#import-progress');
  const paths = folderPaths();
  if (folderScan || !paths.length) return;
  const name = paths.length === 1 ? $('#library-name').value.trim() || null : null;
  const source = $('#library-source').value;
  const scope = collectionScope();
  const location = importLocation();
  folderScan = {scope};
  const importControls = [button, $('#choose-folder'), $('#choose-files')];
  importControls.forEach(control => { control.disabled = true; });
  progress.classList.remove('hidden');
  showFolderScan('后台索引 · 正在读取 ' + paths.length + ' 个文件夹…');
  $('#import-dialog').close();
  try {
    let result;
    if (native) {
      result = await api('scan_selected_libraries', {paths, name, source});
    } else {
      result = {found:0, errors:[], libraries:[]};
      for (const path of paths) {
        try {
          const scanned = await api('scan_library', {path, name, source});
          result.found += scanned.found;
          result.errors.push(...scanned.errors);
          result.libraries.push(scanned.library);
        } catch (e) { result.errors.push(String(e?.message || e)); }
      }
    }
    if (!result.libraries.length) throw Error(result.errors[0] || '无法导入所选文件夹');
    if (scope === collectionScope()) {
      showFolderScan('后台索引 · 正在更新 ' + result.found.toLocaleString('zh-CN') + ' 项资产…');
      await refresh({render:false});
      if (scope === collectionScope()) {
        if (location === importLocation()) {
          for (const library of result.libraries) expandedFolders.add(folderKey(library.id, ''));
          openFolder(result.libraries[0].id);
        } else {
          renderNav();
          renderAssets();
          if (selected()) renderInspector(false);
        }
        renderConnections();
        if ($('#import-dialog').open) $('#import-dialog').close();
      }
    }
    toast('已加入 ' + result.libraries.length + ' 个文件夹 · ' + result.found + ' 项资产' +
      (result.errors.length ? ' · ' + result.errors[0] : ''), Boolean(result.errors.length));
  } catch (e) {
    progress.textContent = String(e?.message || e);
    error(e);
  } finally {
    folderScan = null;
    importControls.forEach(control => { control.disabled = false; });
    progress.classList.add('hidden');
    if (scope === collectionScope()) setCatalogPreviewStatus(native ? '本地索引已就绪' : '界面开发预览');
  }
});

// The browser preview has a separate local store; the desktop uses SQLite.
async function collectionRequest(command, args = {}, scope = collectionScope()) {
  if (native && scope.startsWith('team:')) {
    if (scope !== collectionScope()) throw Error('团队工作空间已切换');
    return teamOrganization.request(command, args);
  }
  if (native) return api(command, {scope: scope.startsWith('personal:') ? 'personal' : scope, ...args});
  const key = 'nexus-preview-collections';
  const items = JSON.parse(localStorage.getItem(key) || '[]');
  const item = items.find(collection => collection.id === args.id);
  const name = args.name?.trim();
  let result;
  if (command === 'list_collections') return items;
  if (command === 'create_collection' || command === 'rename_collection') {
    if (!name || name.length > 100) throw Error('输入 1 至 100 个字符的合集名称');
    if (items.some(other => other.id !== args.id && other.name.toLowerCase() === name.toLowerCase())) throw Error('已存在同名合集');
  }
  if (command === 'create_collection') {
    result = {id:crypto.randomUUID(),name,assetIds:[]};
    items.push(result);
  } else {
    if (!item) throw Error('合集不存在');
    if (command === 'rename_collection') item.name = name;
    if (command === 'delete_collection') items.splice(items.indexOf(item), 1);
    if (command === 'set_collection_membership') {
      const ids = new Set(item.assetIds);
      for (const id of args.assetIds) {
        if (args.include) ids.add(id);
        else ids.delete(id);
      }
      item.assetIds = [...ids];
    }
    if (command === 'replace_collection_member') {
      if (!item.assetIds.includes(args.previousId)) {
        if (item.assetIds.includes(args.replacementId)) return item;
        throw Error('原引用已从合集移除');
      }
      if (!assetsById.has(args.replacementId)) throw Error('所选文件未建立索引');
      if (args.previousId !== args.replacementId) {
        item.assetIds = item.assetIds
          .filter(id => id !== args.replacementId)
          .map(id => id === args.previousId ? args.replacementId : id);
      }
    }
    result = command === 'delete_collection' ? null : item;
  }
  localStorage.setItem(key, JSON.stringify(items));
  return result;
}
async function loadCollections() {
  const scope = collectionScope();
  if (native && team.active) return teamOrganization.refresh();
  const items = await collectionRequest('list_collections', {}, scope);
  if (scope !== collectionScope()) return;
  state.collections = items;
  if (!currentCollection()) state.collection = null;
  renderNav();
  renderAssets();
}
function openCollection(id) {
  if (!state.collections.some(item => item.id === id)) return;
  const rows = enterLocation('all', null, '', id);
  if (!rows.some(asset => asset.id === state.selected)) selectAsset(rows[0]?.id || null).catch(error);
}

let collectionDialog = null;
function updateCollectionForm() {
  const {mode} = collectionDialog;
  const choosing = mode === 'add' && state.collections.length > 0;
  const creating = mode === 'new' || mode === 'add' && (!choosing || !$('#collection-picker').value);
  $('#collection-picker-field').classList.toggle('hidden', !choosing);
  $('#collection-name-field').classList.toggle('hidden', !(creating || mode === 'edit'));
  $('#collection-name').required = creating || mode === 'edit';
  $('#collection-submit').textContent = mode === 'edit' ? '保存名称' : mode === 'new' ? '创建合集' : creating ? '创建并加入' : '加入合集';
}
function showCollectionDialog(mode, ids = [], collection = currentCollection(), files, onComplete) {
  if (mode === 'edit' && !collection) return;
  collectionDialog = {mode, ids, scope:collectionScope(), id:collection?.id, files, onComplete, fromFiles:!fileWorkspace.hidden};
  const skipped = files ? files.total - ids.length - files.pending.length : 0;
  $('#collection-dialog-title').textContent = mode === 'add' ? '加入合集' : mode === 'edit' ? '管理合集' : '新建合集';
  $('#collection-dialog-description').textContent = files
    ? `已选 ${files.total} 个文件，${ids.length} 个已有索引。${files.pending.length ? team.active
      ? `${files.pending.length} 个新文件将复制到所选团队目录后加入合集。`
      : `将尝试在原路径为 ${files.pending.length} 个文件建立索引。` : ''}${skipped > 0 ? `本次跳过其中 ${skipped} 个文件。` : ''}`
    : mode === 'add'
    ? `将 ${ids.length} 项资产的引用加入${team.active ? '团队' : ''}合集。`
    : team.active ? '团队成员可以一起整理和使用这些合集。' : '在本机整理来自不同文件夹的资产。';
  $('#collection-status').textContent = '';
  $('#collection-name').value = mode === 'edit' ? collection.name : '';
  $('#collection-picker').innerHTML = state.collections.map(item =>
    `<option value="${escape(item.id)}">${escape(item.name)}</option>`
  ).join('') + '<option value="">新建合集…</option>';
  const importField = $('#collection-import-target-field');
  const importTarget = $('#collection-import-target');
  const targets = files?.targets || [];
  const needsTarget = Boolean(team.active && files?.pending.length);
  importField.classList.toggle('hidden', !needsTarget);
  importTarget.required = needsTarget;
  importTarget.disabled = !needsTarget;
  importTarget.replaceChildren(new Option('选择团队目录',''), ...targets.map(({label},index) => new Option(label,index)));
  importTarget.value = files?.preferred ?? '';
  $('#collection-delete-confirm').classList.add('hidden');
  $('#delete-collection').classList.toggle('hidden', mode !== 'edit');
  updateCollectionForm();
  openDialog('#collection-dialog');
  $('#collection-dialog').querySelector(mode === 'add' && state.collections.length ? '#collection-picker' : '#collection-name').focus();
}
$('#collections').addEventListener('click', event => {
  const item = event.target.closest('[data-collection]');
  if (item) openCollection(item.dataset.collection);
});
$('#new-collection').addEventListener('click', () => showCollectionDialog('new'));
$('#edit-collection').addEventListener('click', () => showCollectionDialog('edit'));
$('#add-to-collection').addEventListener('click', () => showCollectionDialog('add', [...markedAssets]));
$('#collect-asset').addEventListener('click', () => {
  if (selected()) showCollectionDialog('add', [state.selected]);
});
$('#collection-picker').addEventListener('change', updateCollectionForm);
$('#collection-form').addEventListener('submit', async event => {
  event.preventDefault();
  const draft = collectionDialog;
  const {mode, scope, id, files} = draft;
  if (scope !== collectionScope()) return;
  const button = $('#collection-submit');
  if (button.disabled) return;
  const dialog = $('#collection-dialog');
  const controls = [...dialog.querySelectorAll('button, input, select')].filter(control => !control.disabled);
  const cancelClose = event => event.preventDefault();
  dialog.addEventListener('cancel',cancelClose);
  for (const control of controls) control.disabled = true;
  let completedAddition = false;
  try {
    const name = $('#collection-name').value.trim();
    if ($('#collection-name').required && !name) throw Error('请输入合集名称');
    const ids = files?.pending.length ? await resolveExplorerCollectionFiles(draft) : draft.ids;
    if (scope !== collectionScope() || collectionDialog !== draft) return;
    if (mode === 'edit') {
      await collectionRequest('rename_collection', {id,name}, scope);
    } else {
      let target = mode === 'add' && state.collections.length ? $('#collection-picker').value : '';
      if (!target) {
        const created = await collectionRequest('create_collection', {name}, scope);
        target = created.id;
        if (mode === 'add') {
          await loadCollections();
          if (scope !== collectionScope()) return;
          const option = new Option(created.name, created.id);
          $('#collection-picker').prepend(option);
          $('#collection-picker').value = created.id;
          updateCollectionForm();
        }
      }
      if (mode === 'add') {
        await collectionRequest('set_collection_membership', {id:target,assetIds:ids,include:true}, scope);
        const skipped = files ? files.total - ids.length : 0;
        toast(`已加入 ${ids.length} 项资产${skipped > 0 ? `，${skipped} 个文件未加入` : ''}`, skipped > 0);
        markedAssets.clear();
        completedAddition = !skipped;
      }
      if (mode === 'new' && !draft.fromFiles) {
        await loadCollections();
        if (scope === collectionScope()) openCollection(target);
      }
    }
    await loadCollections();
    dialog.close();
    if (completedAddition && scope === collectionScope() && collectionDialog === draft) draft.onComplete?.();
  } catch (e) { $('#collection-status').textContent = String(e?.message || e); }
  finally {
    for (const control of controls) control.disabled = false;
    dialog.removeEventListener('cancel',cancelClose);
  }
});
$('#delete-collection').addEventListener('click', () => $('#collection-delete-confirm').classList.remove('hidden'));
$('#confirm-delete-collection').addEventListener('click', async event => {
  const button = event.currentTarget;
  const {scope,id} = collectionDialog;
  if (scope !== collectionScope()) return;
  button.disabled = true;
  try {
    await collectionRequest('delete_collection', {id}, scope);
    if (scope !== collectionScope()) return;
    if (state.collection === id) setView('all');
    await loadCollections();
    $('#collection-dialog').close();
  } catch (e) { $('#collection-status').textContent = String(e?.message || e); }
  finally { button.disabled = false; }
});
const tagDialog = $('#tag-dialog');
let tagDraft = null;
function showTagDialog(mode, name = '') {
  const deleting = mode === 'delete';
  tagDraft = {mode, name, scope:collectionScope()};
  $('#tag-dialog-title').textContent = mode === 'create' ? '新建标签' : mode === 'rename' ? '重命名标签' : '删除标签';
  $('#tag-name-field').classList.toggle('hidden', deleting);
  $('#tag-name').required = !deleting;
  $('#tag-name').value = name;
  $('#tag-description').classList.toggle('hidden', !deleting);
  $('#tag-description').textContent = deleting ? `从资产库及使用此标签的资产上移除「${name}」。源文件会保留。` : '';
  $('#tag-status').textContent = '';
  $('#tag-submit').textContent = mode === 'create' ? '创建标签' : mode === 'rename' ? '保存名称' : '删除标签';
  $('#tag-submit').classList.toggle('primary', !deleting);
  $('#tag-submit').classList.toggle('danger', deleting);
  openDialog('#tag-dialog');
  if (deleting) tagDialog.querySelector('.modal-footer .close-modal').focus();
  else $('#tag-name').select();
}
$('#new-tag').addEventListener('click', () => showTagDialog('create'));
$('#tag-suggestion-groups').addEventListener('click', async event => {
  const button = event.target.closest('button[data-tag-suggestion]');
  const groups = event.currentTarget;
  if (!native || !button || groups.disabled) return;
  const name = button.dataset.tagSuggestion;
  const draft = {mode:'create', name:'', scope:collectionScope()};
  const restoreFocus = document.activeElement === button;
  groups.disabled = true;
  try {
    await saveTag(draft, name);
  } catch (failure) {
    error(failure);
  } finally {
    groups.disabled = false;
    if (restoreFocus && draft.scope === collectionScope() && document.activeElement === document.body) {
      const created = $$('#sidebar-tags [data-tag]').find(item => item.dataset.tag === name);
      (created || groups.querySelector('button') || $('#new-tag')).focus();
    }
  }
});

async function saveTag(draft, nextName) {
  const {mode, name, scope} = draft;
  const command = team.active ? `team_${mode}_tag` : `${mode}_local_tag`;
  const result = await api(command, mode === 'create' ? {name:nextName} : mode === 'rename' ? {name,newName:nextName} : {name});
  if (scope !== collectionScope()) return;
  if (state.tag === name) state.tag = mode === 'rename' ? result.name : null;
  if (mode !== 'create') {
    const previous = name.toLowerCase();
    for (const field of ['tagIncludes', 'tagExcludes']) {
      state[field] = [...new Set(state[field].flatMap(tag => tag !== previous ? [tag]
        : mode === 'rename' ? [result.name.toLowerCase()] : []))];
    }
  }
  if (mode !== 'delete' && result.name) {
    const parts = result.name.split('/');
    const expanded = openTagGroups.get(scope);
    if (expanded) for (let i = 1; i < parts.length; i++) expanded.add(parts.slice(0, i).join('/') + '/');
    if (!result.name.toLocaleLowerCase().includes($('#tag-search').value.trim().toLocaleLowerCase())) $('#tag-search').value = '';
  }
  if (tagDraft === draft) tagDialog.close();
  if (mode === 'create' && result.name) {
    const key = result.name.toLowerCase();
    state.definedTags = [...state.definedTags.filter(tag => tag.toLowerCase() !== key), result.name];
    navSummary = null;
    renderTags();
  } else {
    await (team.active ? refreshTeam(true) : refresh());
  }
  if (scope === collectionScope()) toast(mode === 'delete' ? '已删除标签' : mode === 'rename' ? '已重命名标签' : result.created === false ? '此标签已存在' : '已创建标签');
}

$('#tag-form').addEventListener('submit', async event => {
  event.preventDefault();
  const draft = tagDraft;
  const button = $('#tag-submit');
  if (!draft || draft.scope !== collectionScope() || button.disabled) return;
  const {mode} = draft;
  const nextName = $('#tag-name').value.trim();
  const status = $('#tag-status');
  status.textContent = '';
  if (mode !== 'delete' && (!nextName || Array.from(nextName).length > 40)) {
    status.textContent = '请输入 1–40 个字符的标签名称';
    return;
  }
  button.disabled = true;
  try {
    await saveTag(draft, nextName);
  } catch (failure) {
    if (tagDraft === draft && tagDialog.open) status.textContent = String(failure?.message || failure);
    else error(failure);
  } finally { button.disabled = false; }
});

$('#remove-from-collection').addEventListener('click', async event => {
  const collection = currentCollection();
  if (!collection || !markedAssets.size) return;
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const scope = collectionScope();
    await collectionRequest('set_collection_membership', {id:collection.id,assetIds:[...markedAssets],include:false}, scope);
    if (scope !== collectionScope()) return;
    markedAssets.clear();
    await loadCollections();
    if (state.collection === collection.id && !filtered().some(asset => asset.id === state.selected)) {
      await selectAsset(filtered()[0]?.id || null);
    }
  } catch (e) { error(e); }
  finally { button.disabled = false; }
});

let quickSequence = 0;
let quickItems = [];
let quickFileVideos = null;
let quickIndex = 0;
const quickVideo = $('#quick-preview-video');
const quickVideoPlayer = $('#quick-video-player');
const quickVideoBackground = $('#quick-video-background');
quickVideo.addEventListener('loadedmetadata',() => { quickVideoBackground.hidden = !quickVideo.videoWidth; });
quickVideo.addEventListener('emptied',() => { quickVideoBackground.hidden = true; });
quickVideoBackground.addEventListener('change',() => { quickVideoPlayer.dataset.background = quickVideoBackground.value; });
const quickVideoControls = initVideoControls(quickVideoPlayer, quickVideo);
const quickPlayer = $('#quick-open-player');
const quickMessage = $('#quick-preview-message');
const quickDialog = $('#quick-preview-dialog');
const quickTitle = $('#quick-preview-title');
const quickImageBackground = $('#quick-image-background');
const quickImagePreview = initQuickImagePreview({viewport:$('#quick-preview-image-viewport'), image:$('#quick-preview-image'),
  background:quickImageBackground,toolbar:$('#quick-image-tools')});
const quickVideoFraming = initVideoFraming({video:quickVideo,player:quickVideoPlayer,dialog:quickDialog});
const quickVideoRange = initVideoRangeLoop(quickVideoPlayer,quickVideo);
const quickVideoExport = initVideoClipExport({
  dialog:quickDialog,range:quickVideoRange,invoke,notify:toast,
  onExportFinished:(saved,source) => {
    const folder = saved && assetSourceDirectory(saved);
    localExplorer.refreshAfterTransfer({directories:[
      assetSourceDirectory(source),folder,folder && assetSourceDirectory(folder),
    ]});
  },
  listenProgress:handler => window.__TAURI__.event.listen('video-clip-export-progress',({payload}) => handler(payload)),
  openFolder:async path => {
    const folder = assetSourceDirectory(path);
    if (!folder) throw Error('无法访问导出文件夹');
    await invoke('open_folder_location',{path:folder});
  },
});
const quickOriginalImageFormats = new Set(['png','jpg','jpeg','jfif','webp','bmp']);
const hasOriginalImagePreview = asset => asset.kind === 'texture' && quickOriginalImageFormats.has(asset.ext.toLowerCase());
let quickVideoFallback;
let quickBufferTimer;
let quickVideoStart = 0;
function resetQuickVideo() {
  clearTimeout(quickBufferTimer);
  quickVideoFallback = null;
  quickVideoStart = 0;
  quickVideoPlayer.classList.add('hidden');
  quickPlayer.classList.add('hidden');
  quickVideoBackground.hidden = true;
  quickVideoFraming.reset();
  quickVideoExport.setSource(null);
  quickVideoRange.reset();
  quickVideo.removeAttribute('poster');
  if (quickVideo.hasAttribute('src')) {
    quickVideo.pause();
    quickVideo.removeAttribute('src');
    quickVideo.load();
  }
  quickVideoControls.reset();
}
function playQuickVideo(url) {
  quickVideo.src = url;
  quickVideoPlayer.classList.remove('hidden');
  quickVideoControls.refresh();
  // The open action is user-initiated. Keep the controls usable if autoplay is blocked.
  quickVideo.play().catch(() => {});
}

const preparedFileVideoSources = new Map();
function prepareFileVideoSource(path) {
  const key = explorerPathKey(path);
  const now = performance.now();
  const cached = preparedFileVideoSources.get(key);
  if (cached && now - cached.started < 15_000) return cached.result;
  const playbackPath = path.startsWith('\\\\') ? workspaceNetworkPath(path,true) : Promise.resolve(path);
  const result = playbackPath.then(path => invoke('local_explorer_video_source',{path})).then(source => {
    const fallbackUrl = source.path && window.__TAURI__.core.convertFileSrc(source.path);
    const url = source.url || fallbackUrl;
    if (!url) throw Error('无法读取此视频。');
    return {...source,url,fallbackUrl:source.url && source.url !== fallbackUrl ? fallbackUrl : null};
  }).catch(failure => {
    if (preparedFileVideoSources.get(key)?.result === result) preparedFileVideoSources.delete(key);
    throw failure;
  });
  preparedFileVideoSources.delete(key);
  preparedFileVideoSources.set(key,{result,started:now});
  if (preparedFileVideoSources.size > 24) preparedFileVideoSources.delete(preparedFileVideoSources.keys().next().value);
  return result;
}

function videoFileDescriptor(entry) {
  const {path,poster} = entry;
  const name = entry.name || path.split(/[\\/]/).at(-1);
  return {id:'file-video:'+explorerPathKey(path),fileVideoPath:path,path,name,poster,
    ext:name.split('.').at(-1).toLowerCase(),kind:'video',size:entry.size || 0};
}

function quickVideoAsset() {
  return quickFileVideos?.[quickIndex] || assetsById.get(quickItems[quickIndex]);
}

function showFileVideoQuickPreview(entry,{startTime = 0,poster} = {}) {
  if (!native || !isFileMaterialVideo(entry) || $('dialog[open]:not(#quick-preview-dialog)')) return false;
  const current = videoFileDescriptor({...entry,poster:poster || entry.poster});
  const entries = fileMaterialFavorites?.isVisible() ? fileMaterialFavorites.getVisibleEntries() : localExplorer.getVisibleFileEntries();
  quickFileVideos = entries.filter(isFileMaterialVideo).map(videoFileDescriptor);
  quickIndex = quickFileVideos.findIndex(video => video.id === current.id);
  if (quickIndex < 0) {
    quickFileVideos = [current];
    quickIndex = 0;
  } else quickFileVideos[quickIndex] = current;
  quickItems = [];
  runtimeLog.add('打开快速预览 · ' + current.name,'info','preview');
  fileMaterialVideo?.stop();
  renderQuickPreview(startTime);
  openDialog('#quick-preview-dialog');
  return true;
}

function showQuickPreview(id, queue, {startTime = 0} = {}) {
  const asset = assetsById.get(id);
  if (!asset) return;
  quickFileVideos = null;
  quickItems = queue ? [...new Set(queue)].filter(id => assetsById.has(id)) : displayedAssetRows.map(item => item.id);
  quickIndex = quickItems.indexOf(id);
  if (quickIndex < 0) {
    quickItems = [id];
    quickIndex = 0;
  }
  runtimeLog.add('打开快速预览 · ' + asset.name, 'info', 'preview');
  videoHover?.stop();
  renderQuickPreview(startTime);
  openDialog('#quick-preview-dialog');
}
async function renderQuickPreview(startTime = 0) {
  const serial = ++quickSequence;
  const asset = quickVideoAsset();
  const canvas = $('#quick-preview-canvas');
  const message = $('#quick-preview-message');
  canvas.classList.add('hidden');
  quickImagePreview.reset();
  resetQuickVideo();
  quickVideoStart = startTime;
  quickMeshTools.reset();
  const total = quickFileVideos?.length ?? quickItems.length;
  $('#quick-position').textContent = `${quickIndex+1} / ${total}`;
  $('#quick-previous').disabled = quickIndex === 0;
  $('#quick-next').disabled = quickIndex === total - 1;
  quickTitle.textContent = asset?.name || '资产已不在当前索引';
  $('#quick-preview-caption').textContent = asset ? [asset.ext.toUpperCase(), displayAssetType(asset),
    (!asset.fileVideoPath || asset.size > 0) && bytes(asset.size)].filter(Boolean).join(' · ') : '';
  const active = document.activeElement;
  if (quickDialog.open && (!quickDialog.contains(active) || active.closest('[hidden], .hidden') || active.matches(':disabled'))) {
    quickTitle.focus({preventScroll:true});
  }
  if (!asset || isTeamAsset(asset) && !asset.teamMounted) {
    message.textContent = asset ? '请先链接团队共享文件夹' : '可以预览其他资产';
    return;
  }
  message.textContent = '正在加载预览…';
  if (asset.kind === 'video' && native) {
    quickPlayer.classList.remove('hidden');
    quickVideoPlayer.classList.remove('hidden');
    const poster = asset.poster || thumbCache.get(asset.id);
    if (poster) quickVideo.poster = poster;
    try {
      const source = await (asset.fileVideoPath ? prepareFileVideoSource(asset.fileVideoPath) : prepareVideoSource(asset));
      if (serial !== quickSequence) return;
      const fallback = asset.fileVideoPath ? source.fallbackUrl : window.__TAURI__.core.convertFileSrc(source.path);
      quickVideoFallback = source.url && source.url !== fallback ? fallback : null;
      quickVideoExport.setSource(source.path);
      playQuickVideo(source.url || fallback);
    } catch (failure) {
      if (serial === quickSequence) message.textContent = String(failure?.message || failure);
    }
    return;
  }
  let meshError;
  if (meshCapable(asset)) {
    try {
      const payload = await api('read_preview', {id:asset.id,mode:'mesh'});
      if (serial !== quickSequence) return;
      canvas.classList.remove('hidden');
      const stats = loadMesh(quickRenderer, payload, asset);
      $('#quick-preview-caption').textContent += ` · ${stats.faces.toLocaleString()} 面 · 拖动旋转，滚轮缩放`;
      quickMeshTools.show(stats);
      message.textContent = '';
      return;
    } catch (e) { meshError = e; }
  }
  if (serial !== quickSequence) return;
  canvas.classList.add('hidden');
  try {
    const payload = await api('read_preview', {id:asset.id,mode:'large'});
    if (serial !== quickSequence) return;
    if (payload?.url) {
      const original = hasOriginalImagePreview(asset);
      quickImagePreview.show(payload.url,{
        original:native && original ? () => api('read_preview',{id:asset.id,mode:'original_pixels'}) : undefined,
        originalDisplayed:!native && original,
      });
      $('#quick-preview-caption').textContent += ' · 滚轮缩放，按住中键平移';
      message.textContent = '';
    } else {
      message.textContent = meshError ? String(meshError?.message || meshError) : '此资产暂无可显示的预览';
    }
  } catch (e) {
    if (serial === quickSequence) message.textContent = String(e?.message || e);
  }
}
function nextQuick(step) {
  const next = quickIndex + step;
  if (next < 0 || next >= (quickFileVideos?.length ?? quickItems.length)) return;
  quickIndex = next;
  renderQuickPreview();
}
$('#open-preview').addEventListener('click', () => showQuickPreview(state.selected));
$('#preview-marked-assets').addEventListener('click', () => {
  if (!isAssetView()) return;
  const ids = [...markedAssets].filter(id => assetsById.has(id));
  if (ids.length) showQuickPreview(ids.includes(state.selected) ? state.selected : ids[0], ids);
});
const assetContactSheet = initAssetContactSheet({readThumbnail:asset => {
  const cached = thumbCache.get(asset.id);
  if (cached) return cached;
  if (fileStates.has(asset.id) || isTeamAsset(asset) && !asset.teamMounted) return null;
  return readThumbnail(asset,512,false);
}});
$('#contact-sheet-assets').addEventListener('click', () => {
  if (isAssetView()) void assetContactSheet.show([...markedAssets].map(id => assetsById.get(id)).filter(Boolean));
});
let quickBackdropPress = false;
function isQuickBackdrop(event) {
  if (event.target !== quickDialog || event.button !== 0) return false;
  const bounds = quickDialog.getBoundingClientRect();
  return event.clientX < bounds.left || event.clientX >= bounds.right ||
    event.clientY < bounds.top || event.clientY >= bounds.bottom;
}
quickDialog.addEventListener('pointerdown', event => { quickBackdropPress = isQuickBackdrop(event); });
quickDialog.addEventListener('pointercancel', () => { quickBackdropPress = false; });
quickDialog.addEventListener('click', event => {
  const close = quickBackdropPress && isQuickBackdrop(event);
  quickBackdropPress = false;
  if (close) quickDialog.close();
});
quickDialog.addEventListener('close', () => {
  quickSequence++;
  quickBackdropPress = false;
  quickImagePreview.reset();
  quickMeshTools.reset();
  resetQuickVideo();
  quickFileVideos = null;
});
quickDialog.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !event.isComposing && !event.defaultPrevented &&
      !document.fullscreenElement && $('dialog[open]:not(#quick-preview-dialog)')) {
    event.preventDefault();
    event.stopPropagation();
    quickDialog.close();
    return;
  }
  if (event.target === quickTitle && event.key === ' ' && !event.altKey && !event.ctrlKey && !event.metaKey) {
    event.preventDefault();
    if (!event.repeat) quickVideoControls.togglePlay();
    return;
  }
  if (quickVideoPlayer.contains(event.target) || event.target.closest('select')) return;
  if (!['ArrowLeft','ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  nextQuick(event.key === 'ArrowLeft' ? -1 : 1);
});
$('#quick-previous').addEventListener('click', () => nextQuick(-1));
$('#quick-next').addEventListener('click', () => nextQuick(1));
quickPlayer.addEventListener('click', () => {
  const asset = quickVideoAsset();
  if (asset?.fileVideoPath) invoke('open_local_file',{path:asset.fileVideoPath}).catch(error);
  else if (asset?.kind === 'video') api('open_asset_video', {id:asset.id}).catch(error);
});
function clearQuickBuffer() {
  clearTimeout(quickBufferTimer);
  if (quickVideo.hasAttribute('src') && !quickVideo.error) quickMessage.textContent = '';
}
for (const event of ['loadeddata', 'canplay', 'playing', 'pause']) {
  quickVideo.addEventListener(event, clearQuickBuffer);
}
quickVideo.addEventListener('loadedmetadata',() => {
  if (quickVideoStart > 0 && Number.isFinite(quickVideo.duration)) {
    quickVideo.currentTime = Math.min(quickVideoStart,Math.max(0,quickVideo.duration - .001));
  }
});
quickVideo.addEventListener('waiting', () => {
  clearTimeout(quickBufferTimer);
  if (!quickVideo.currentTime || quickVideo.paused) return;
  quickBufferTimer = setTimeout(() => { quickMessage.textContent = '正在缓冲视频…'; }, 280);
});
quickVideo.addEventListener('error', () => {
  if (!quickVideo.hasAttribute('src')) return;
  clearTimeout(quickBufferTimer);
  if (quickVideoFallback) {
    const fallback = quickVideoFallback;
    quickVideoFallback = null;
    playQuickVideo(fallback);
    return;
  }
  quickVideoPlayer.classList.add('hidden');
  quickVideoExport.setSource(null);
  quickVideoRange.reset();
  quickVideoControls.reset();
  quickMessage.textContent = '无法在这里播放，请用系统播放器打开';
});

let appliedLibraryScope;
function loadLibraryPreferences() {
  const scope = libraryScope();
  if (appliedLibraryScope === scope) return;
  appliedLibraryScope = scope;
  c4dImportPreferences.checkCacheSize();
  const resolution = Number(libraryPreferences.getItem(thumbnailSizeKey));
  thumbnailSize = Number.isInteger(resolution) && resolution >= 128 && resolution <= 1024 ? resolution : 256;
  resetThumbnails();
  if (nativeDragOut) {
    assetTypePreferences.reload(scope);
    return;
  }
  workbenchTabs?.resetScope();
  const zoom = Number(libraryPreferences.getItem(gridZoomKey));
  const density = libraryPreferences.getItem('nexus-grid-density');
  state.layout = preferredAssetLayout(libraryPreferences);
  state.thumbnailFit = preferredAssetThumbnailFit(libraryPreferences);
  state.density = ['compact', 'normal', 'large'].includes(density) ? density : 'normal';
  state.gridZoom = zoom >= gridZoomLimits.min && zoom <= gridZoomLimits.max ? zoom : 0;
  state.sort = defaultAssetSort(state.view);
  state.recursive = libraryPreferences.getItem('nexus-include-descendants') !== 'false';
  $('#sort').value = state.sort;
  $('#include-descendants').checked = state.recursive;
  folderSearch.value = '';
  $('#tag-search').value = '';
  expandedFolders.clear();
  workspaceLayout?.reload?.();
  sidebarZones?.reload?.();
  assetFilterToolbar.reload?.();
}

function updateWorkspaceLabel() {
  $('#workspace-badge').textContent = '团队设置';
  $('#team-sync-controls').classList.toggle('hidden', !team.active);
  $('#team-profile-option').classList.toggle('hidden', !team.active && !team.configured);
  if (nativeDragOut) return;
  updateFolderEditToggle();
  const folderAction = $('#add-library-small');
  folderAction.title = team.active ? '链接文件夹' : '添加资产目录';
  folderAction.setAttribute('aria-label', folderAction.title);
  folderAction.setAttribute('aria-controls', team.active && native ? 'folder-browser-dialog' : 'import-dialog');
  folderAction.querySelector('use').setAttribute('href', team.active ? '#i-link' : '#i-plus');
  const favoriteTab = $('#main-nav [data-view="favorites"]');
  favoriteTab.title = viewLabel('favorites');
  favoriteTab.setAttribute('aria-label', favoriteTab.title);
  favoriteTab.querySelector('.folder-label').textContent = favoriteTab.title;
}

const profileDialog = $('#team-profile-dialog');
const profileName = $('#team-profile-name');
const profileStatus = $('#team-profile-status');
let profileDraft = null;
const hasTeamConnection = () => team.configured || team.active;
const teamMembersSection = $('#team-members-settings');
const teamMembersList = $('#team-members-list');
const teamMemberRoleDialog = $('#team-member-role-dialog');
const teamRoleLabels = {admin:'管理员', member:'普通成员'};
let teamMemberRoster;
let teamMemberRosterRequest;
let teamMemberRoleDraft;

const currentTeamMemberRoster = () => teamMemberRoster?.epoch === team.epoch ? teamMemberRoster : null;
const teamMembersVisible = () => $('#team-dialog').open && !teamMembersSection.classList.contains('hidden');
const teamMemberAvatarObserver = new IntersectionObserver(entries => {
  const roster = currentTeamMemberRoster();
  for (const {target,isIntersecting} of entries) {
    if (!isIntersecting) continue;
    teamMemberAvatarObserver.unobserve(target);
    const member = roster?.members.get(target.dataset.memberAvatar);
    if (member && target.isConnected) loadTeamAvatar(member, target);
  }
}, {root:teamMembersList});

function knownOwnTeamMember() {
  if (team.active && team.info) return team.info.member;
  if (fileTeamThumbnailCacheSettings?.epoch === team.epoch) return fileTeamThumbnailCacheSettings.data.member;
  return null;
}

function renderTeamMemberRoster() {
  const roster = currentTeamMemberRoster();
  const ownMember = knownOwnTeamMember();
  const selfId = roster?.selfId || ownMember?.id;
  const rows = roster ? [...roster.members.values()] : [];
  if (ownMember?.id === selfId && ownMember && !roster?.members.has(selfId)) {
    rows.push({...ownMember, role:roster?.selfRole || ownMember.role});
  }
  rows.sort((a,b) => Number(b.id === selfId) - Number(a.id === selfId) ||
    Number(b.role === 'admin') - Number(a.role === 'admin') || a.name.localeCompare(b.name, 'zh-CN'));
  const fetching = Boolean(roster && teamMemberRosterRequest?.roster === roster);
  const canManage = roster?.supported && roster.selfRole === 'admin';
  const memberHint = roster?.supported && roster.selfRole === 'member'
    ? '你当前是普通成员。请由团队管理员在此页修改成员权限。' : '';
  const status = $('#team-members-status');
  status.textContent = roster?.error || (fetching && !roster.members.size ? '正在读取成员…'
    : roster?.supported === false ? '查看完整名单和管理角色需要更新团队服务。' : memberHint);
  teamMemberAvatarObserver.disconnect();
  const scroll = teamMembersList.scrollTop;
  teamMembersList.innerHTML = rows.map(member => {
    const self = member.id === selfId;
    const role = teamRoleLabels[member.role];
    const avatar = escape(Array.from(member.name.trim())[0] || '?');
    const action = member.role === 'admin' ? '取消管理员' : '设为管理员';
    return `<li class="team-member-row">
      <span class="team-profile-avatar" aria-hidden="true"${member.avatarRevision ? ` data-member-avatar="${escape(member.id)}"` : ''}>${avatar}</span>
      <div class="team-member-details"><strong>${escape(member.name)}${self ? '（你）' : ''}</strong><small>${role}</small></div>
      ${canManage && !self ? `<button type="button" class="text-button" data-team-role-member="${escape(member.id)}" aria-label="${escape(action + ' · ' + member.name)}" aria-haspopup="dialog" aria-controls="team-member-role-dialog">${action}</button>` : ''}
    </li>`;
  }).join('');
  teamMembersList.scrollTop = scroll;
  for (const avatar of teamMembersList.querySelectorAll('[data-member-avatar]')) teamMemberAvatarObserver.observe(avatar);
  const more = $('#team-members-more');
  more.classList.toggle('hidden', !roster?.nextCursor);
  more.disabled = fetching;
}

function loadTeamMemberRoster({append = false, force = false} = {}) {
  if (!teamMembersVisible() || !hasTeamConnection()) return Promise.resolve();
  const epoch = team.epoch;
  if (!force && teamMemberRosterRequest?.roster.epoch === epoch) return teamMemberRosterRequest.result;
  const previous = currentTeamMemberRoster();
  if (append && !previous?.nextCursor) return Promise.resolve();
  const roster = append ? previous : {epoch, members:new Map()};
  roster.error = '';
  teamMemberRoster = roster;
  const request = teamMemberRosterRequest = {roster};
  const teamId = roster.teamId || team.info?.team.id || null;
  const current = () => teamMembersVisible() && currentTeamMemberRoster() === roster && teamMemberRosterRequest === request;
  renderTeamMemberRoster();
  request.result = api('team_list_members', {teamId, cursor:append ? roster.nextCursor : null}).then(data => {
    if (!current()) return;
    if (!data?.teamId || !Array.isArray(data.members) || (teamId && data.teamId !== teamId))
      throw Error('无法读取当前团队的成员。');
    Object.assign(roster, {teamId:data.teamId, selfId:data.selfId, selfRole:data.selfRole,
      supported:data.supported !== false, nextCursor:data.nextCursor});
    for (const member of data.members) roster.members.set(member.id, member);
  }).catch(failure => {
    if (current()) roster.error = String(failure?.message || failure);
  }).finally(() => {
    const visible = current();
    if (teamMemberRosterRequest === request) teamMemberRosterRequest = undefined;
    if (visible) renderTeamMemberRoster();
  });
  return request.result;
}

$('#team-members-more').addEventListener('click', () => loadTeamMemberRoster({append:true}));
teamMembersList.addEventListener('click', event => {
  const roster = currentTeamMemberRoster();
  const id = event.target.closest('[data-team-role-member]')?.dataset.teamRoleMember;
  const member = roster?.members.get(id);
  if (!member || roster.selfRole !== 'admin' || member.id === roster.selfId || teamMemberRoleDialog.open) return;
  const role = member.role === 'admin' ? 'member' : 'admin';
  teamMemberRoleDraft = {roster, id, role, busy:false};
  $('#team-member-role-description').textContent = `将「${member.name}」的角色改为${teamRoleLabels[role]}？`;
  $('#team-member-role-status').textContent = '';
  openDialog('#team-member-role-dialog');
});
teamMemberRoleDialog.addEventListener('cancel', event => {
  if (teamMemberRoleDraft?.busy) event.preventDefault();
});
teamMemberRoleDialog.addEventListener('close', () => { teamMemberRoleDraft = null; });
$('#team-member-role-form').addEventListener('submit', async event => {
  event.preventDefault();
  const draft = teamMemberRoleDraft;
  if (!draft || draft.busy || draft.roster !== currentTeamMemberRoster()) return;
  const current = () => teamMemberRoleDialog.open && teamMemberRoleDraft === draft &&
    draft.roster === currentTeamMemberRoster();
  const status = $('#team-member-role-status');
  const buttons = teamMemberRoleDialog.querySelectorAll('button');
  draft.busy = true;
  buttons.forEach(button => { button.disabled = true; });
  status.textContent = '';
  try {
    const {roster,id,role} = draft;
    const member = await api('team_set_member_role', {teamId:roster.teamId, memberId:id, role});
    if (!current()) return;
    if (member?.id !== id || member.role !== role) throw Error('无法确认角色更新。');
    roster.members.set(id, member);
    teamMemberRoleDialog.close();
    renderTeamMemberRoster();
    teamMembersList.querySelector(`[data-team-role-member="${CSS.escape(id)}"]`)?.focus();
    toast('成员角色已更新');
  } catch (failure) {
    if (current()) status.textContent = String(failure?.message || failure);
  } finally {
    draft.busy = false;
    buttons.forEach(button => { button.disabled = false; });
  }
});

function currentProfile(draft) {
  return profileDialog.open && draft === profileDraft && hasTeamConnection() && draft.epoch === team.epoch;
}

function renderProfile() {
  const draft = profileDraft;
  if (!draft) return;
  const ready = draft.ready && !draft.busy;
  profileName.disabled = !ready;
  $('#team-profile-pick').disabled = !ready;
  $('#team-profile-clear').disabled = !ready;
  $('#team-profile-clear').classList.toggle('hidden', !draft.avatarUrl);
  $('#team-profile-save').disabled = !ready;
  drawAvatar($('#team-profile-avatar'), draft.avatarUrl, Array.from(profileName.value.trim())[0] || '?');
}

async function showTeamProfile() {
  if (!native || !hasTeamConnection() || profileDialog.open) return;
  closeTopTools(true);
  const ownMember = knownOwnTeamMember();
  const roster = currentTeamMemberRoster();
  const ownRole = $('#team-profile-role');
  const role = teamRoleLabels[roster?.selfRole || ownMember?.role];
  ownRole.textContent = role || '';
  ownRole.hidden = !role;
  const draft = {epoch:team.epoch, memberId:roster?.selfId || ownMember?.id,
    avatarUrl:null, avatarAction:'keep', ready:false, busy:false};
  profileDraft = draft;
  profileName.value = ownMember?.name || '';
  profileStatus.textContent = '正在读取资料…';
  renderProfile();
  openDialog('#team-profile-dialog');
  try {
    const data = await api('team_get_profile');
    if (!currentProfile(draft)) return;
    profileName.value = data.name;
    draft.avatarUrl = data.avatarUrl;
    draft.ready = true;
    profileStatus.textContent = '';
    renderProfile();
    profileName.focus();
  } catch (failure) {
    if (currentProfile(draft)) profileStatus.textContent = String(failure?.message || failure);
  }
}

$('#team-profile-option').addEventListener('click', showTeamProfile);
$('#online-members').addEventListener('click', event => { if (event.target.closest('[data-team-profile]')) showTeamProfile(); });
profileDialog.addEventListener('close', () => { profileDraft = null; });
profileName.addEventListener('input', () => {
  if (profileDraft && !profileDraft.avatarUrl) renderProfile();
});
$('#team-profile-pick').addEventListener('click', async () => {
  const draft = profileDraft;
  if (!draft?.ready || draft.busy || !currentProfile(draft)) return;
  draft.busy = true;
  profileStatus.textContent = '';
  renderProfile();
  try {
    const avatarUrl = await api('team_pick_avatar');
    if (!currentProfile(draft) || !avatarUrl) return;
    if (!isAvatarUrl(avatarUrl)) throw Error('无法读取选中的头像');
    draft.avatarUrl = avatarUrl;
    draft.avatarAction = 'replace';
  } catch (failure) {
    if (currentProfile(draft)) profileStatus.textContent = String(failure?.message || failure);
  } finally {
    draft.busy = false;
    if (currentProfile(draft)) renderProfile();
  }
});
$('#team-profile-clear').addEventListener('click', () => {
  if (!profileDraft?.ready || profileDraft.busy) return;
  Object.assign(profileDraft, {avatarUrl:null, avatarAction:'remove'});
  renderProfile();
});
$('#team-profile-form').addEventListener('submit', async event => {
  event.preventDefault();
  const draft = profileDraft;
  if (!draft?.ready || draft.busy || !currentProfile(draft)) return;
  const name = profileName.value.trim();
  if (!name) { profileStatus.textContent = '请输入团队昵称'; profileName.focus(); return; }
  draft.busy = true;
  profileStatus.textContent = '正在保存资料…';
  renderProfile();
  try {
    const result = await api('team_save_profile', {name, avatarAction:draft.avatarAction,
      avatarUrl:draft.avatarAction === 'replace' ? draft.avatarUrl : null});
    if (!currentProfile(draft)) return;
    const member = knownOwnTeamMember();
    if (member) member.name = result.name;
    if (draft.memberId) teamAvatars.delete(draft.memberId);
    profileDialog.close();
    toast('团队资料已保存');
    void loadTeamMemberRoster({force:true});
    if (usingFileTeamSettings()) return await refreshFileTeamControls();
    if (team.presencePending) await team.presencePending.catch(() => {});
    if (team.epoch === draft.epoch) await refreshTeamPresence();
  } catch (failure) {
    if (currentProfile(draft)) profileStatus.textContent = String(failure?.message || failure);
  } finally {
    draft.busy = false;
    if (currentProfile(draft)) renderProfile();
  }
});

let teamSetupMode = 'join';
let teamSettingsPage = 'connection';
let hostedTeam;
let hostedTeamBusy = false;
let hostedStatusRequest = 0;
let nasTeamBusy = false;
let nasExportDirectory = null;
let teamThumbnailCacheBusy = false;
let teamThumbnailCacheMutation = 0;
let teamThumbnailUsageRequest = null;
let teamFolderIndexRun = false;
let fileTeamThumbnailCacheSettings;
let fileTeamThumbnailCacheRequest;
let fileTeamConnectionRequest;
let fileTeamThumbnailCacheNextPoll;
let fileTeamThumbnailCacheSyncError;
const fileTeamThumbnailCacheInterval = 30_000;
const teamSettingsTabs = [...$('#team-settings-tabs').querySelectorAll('[role="tab"]')];
const teamCacheSettings = initTeamCacheSettings({
  api,
  getShowHidden:() => readFileWorkspacePreferences().showHidden,
  onBusyChange:busy => {
    teamFolderIndexRun = busy;
    renderTeamThumbnailCache();
  },
});

function selectTeamSettingsPage(button) {
  if (button.disabled) return;
  teamSettingsPage = button.dataset.teamSettingsPage;
  renderTeamSettings();
  if (teamSettingsPage === 'members') void loadTeamMemberRoster();
}

for (const tab of teamSettingsTabs) tab.addEventListener('click',() => selectTeamSettingsPage(tab));
$('#team-settings-tabs').addEventListener('keydown',event => {
  if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
  const available = teamSettingsTabs.filter(tab => !tab.disabled);
  const current = available.indexOf(event.target);
  if (current < 0) return;
  event.preventDefault();
  const next = event.key === 'Home' ? available[0] : event.key === 'End' ? available.at(-1)
    : available[(current + (event.key === 'ArrowRight' ? 1 : -1) + available.length) % available.length];
  selectTeamSettingsPage(next);
  next.focus({preventScroll:true});
});

async function readHostedTeam() {
  const request = ++hostedStatusRequest;
  try {
    const status = await api('hosted_team_status');
    if (request === hostedStatusRequest) hostedTeam = status;
  } catch (e) {
    if (request === hostedStatusRequest && teamSetupMode !== 'join') {
      $('#team-dialog-status').textContent = String(e?.message || e);
    }
  }
  if (request === hostedStatusRequest && $('#team-dialog').open) renderTeamSettings();
}

function openTeamDialog() {
  if (!native) {
    toast('请使用 Nexus Windows 或 macOS 桌面端连接团队。');
    return;
  }
  $('#team-dialog-status').textContent = '';
  $('#team-thumbnail-cache-status').textContent = '';
  teamSetupMode = 'join';
  renderTeamSettings();
  openDialog('#team-dialog');
  if (teamSettingsPage === 'members') void loadTeamMemberRoster();
  if (teamSettingsPage === 'cache') renderTeamThumbnailCache();
  if (usingFileTeamSettings()) {
    renderTeamPresence([],false);
    void refreshFileTeamControls({forceThumbnailSettings:true});
  }
  if (!team.rememberedIdentity) void readConfiguredTeamStatus().then(() => {
    if ($('#team-dialog').open) renderTeamSettings();
  }).catch(() => {});
  readHostedTeam();
}
$('#team-dialog').addEventListener('close', () => {
  if ($('#team-dialog').open) return;
  teamMemberRosterRequest = undefined;
  teamMemberRoster = undefined;
  teamMemberAvatarObserver.disconnect();
  renderTeamThumbnailCache();
});

function linkedTeamFolderName(library, folder) {
  return folder.split('/').at(-1) || library.name;
}

function renderTeamFolderRow(library, folder, {linked, hidden, canDisconnect, canRescan}) {
  const name = linkedTeamFolderName(library, folder);
  const path = diskFolderPath(library, folder) || folder || '尚未链接源文件夹';
  const detail = hidden ? ' · 已移出团队库' : folder ? '' : library.watching ? ' · 服务端定期扫描' : ' · 手动重扫';
  const rowAttrs = `data-team-library="${escape(library.id)}" data-folder="${escape(folder)}"`;
  return `<div class="team-library-row ${folder ? 'team-library-child' : ''}">
    <div class="team-library-info"><strong>${escape(name)}</strong><small>${escape(path + detail)}</small></div>
    <div class="team-library-actions">
      ${findFolder(folderTrees.get(library.id), folder) ? `<button type="button" class="button subtle" ${rowAttrs} data-open-team-folder aria-label="打开 ${escape(name)}">打开</button>` : ''}
      ${canRescan ? `<button type="button" class="button subtle" data-rescan-library="${escape(library.id)}">重扫共享库</button>` : ''}
      ${linked ? `<button type="button" class="button subtle" ${rowAttrs} data-remove-team-link aria-label="移除链接记录 ${escape(name)}">移除记录</button>` : ''}
      ${canDisconnect ? `<button type="button" class="button subtle" data-disconnect-team-library="${escape(library.id)}" aria-label="移出团队库 ${escape(name)}">移出团队库</button>` : ''}
    </div>
  </div>`;
}

function teamThumbnailCacheState() {
  const fileWorkspace = usingFileTeamSettings();
  if (!fileWorkspace) return team.active
    ? {fileWorkspace,teamId:team.info.team.id,member:team.info.member,data:team} : null;
  if (!team.configured || fileTeamThumbnailCacheSettings?.epoch !== team.epoch) return null;
  const {data} = fileTeamThumbnailCacheSettings;
  return {fileWorkspace,teamId:data.team.id,member:data.member,data};
}

function canSetTeamThumbnailCache(context, personal) {
  return Boolean(context && (personal ? !context.data.thumbnailCacheShared
    : context.data.thumbnailCacheShared && context.member.role === 'admin'));
}

function fileTeamThumbnailCacheTarget(data) {
  const root = data?.thumbnailCacheRoot;
  if (!root || data.thumbnailCacheNeedsTrust || data.thumbnailCacheUnsupportedPlatform) return null;
  return JSON.stringify([data.team?.id,data.member?.id,root,data.thumbnailCacheShared === true]);
}

function applyFileTeamThumbnailCacheSettings(data) {
  const previous = fileTeamThumbnailCacheTarget(fileTeamThumbnailCacheSettings?.data);
  const target = fileTeamThumbnailCacheTarget(data);
  fileTeamThumbnailCacheSettings = data ? {epoch:team.epoch,data} : undefined;
  if (personalCacheOpen()) refreshPersonalTeamCache();
  if (previous === target) return;
  localExplorer.refreshPreviewCacheSettings();
  if (target && data.thumbnailCacheShared) void shareExistingFolderIndexes(target);
}

async function shareExistingFolderIndexes(target) {
  const showHidden = readFileWorkspacePreferences().showHidden;
  for (const path of [...folderPreviewCachePaths]) {
    if (target !== fileTeamThumbnailCacheTarget(fileTeamThumbnailCacheSettings?.data)) return;
    if (folderPreviewCacheClearing.has(path) || !folderPreviewCachePaths.includes(path)) continue;
    await api('list_local_files',{
      address:path,offset:0,materialSubfolders:true,materialCacheFolder:path,
      materialPreferLive:true,materialCacheOnly:true,showHidden,
    }).catch(() => {});
  }
}

function resetFileTeamThumbnailCacheSettings() {
  fileTeamThumbnailCacheRequest = undefined;
  fileTeamThumbnailCacheNextPoll = undefined;
  fileTeamThumbnailCacheSyncError = undefined;
  applyFileTeamThumbnailCacheSettings(undefined);
}

function applyRememberedTeamIdentity(saved) {
  team.rememberedIdentity = saved?.rememberedIdentity === true;
  team.rememberedUrl = team.rememberedIdentity ? saved.rememberedUrl || null : null;
  const url = $('#team-url');
  if (!saved?.configured && team.rememberedUrl && !url.value.trim()) {
    url.value = team.rememberedUrl;
    $('#team-allow-lan').checked = saved.rememberedAllowLanHttp === true;
  }
}

function readConfiguredTeamStatus() {
  const epoch = team.epoch;
  if (fileTeamConnectionRequest?.epoch === epoch) return fileTeamConnectionRequest.result;
  const request = fileTeamConnectionRequest = {epoch};
  request.result = api('team_status').then(saved => {
    if (fileTeamConnectionRequest !== request || team.epoch !== epoch) return;
    applyRememberedTeamIdentity(saved);
    if (team.active) return;
    team.configured = Boolean(saved?.configured);
    $('#team-profile-option').classList.toggle('hidden', !team.configured);
    const known = fileTeamThumbnailCacheSettings?.data;
    const identityChanged = known && ((saved?.teamId && saved.teamId !== known.team.id) ||
      (saved?.memberId && saved.memberId !== known.member.id));
    if (!team.configured || identityChanged) resetFileTeamThumbnailCacheSettings();
    if (team.configured) {
      $('#team-url').value = saved.url;
      $('#team-allow-lan').checked = saved.allowLanHttp;
    }
  }).finally(() => {
    if (fileTeamConnectionRequest === request) fileTeamConnectionRequest = undefined;
  });
  return request.result;
}

async function syncConfiguredFileThumbnailCache({force = false} = {}) {
  if (!usingFileTeamSettings() || document.hidden) return;
  if (!team.active) await readConfiguredTeamStatus().catch(() => {});
  await readFileTeamThumbnailCacheSettings({force});
}

function readFileTeamThumbnailCacheSettings({force = false} = {}) {
  if (!usingFileTeamSettings() || !team.configured || teamThumbnailCacheBusy)
    return Promise.resolve();
  const epoch = team.epoch;
  if (fileTeamThumbnailCacheRequest?.epoch === epoch) return fileTeamThumbnailCacheRequest.result;
  const now = performance.now();
  if (!force && fileTeamThumbnailCacheNextPoll?.epoch === epoch && now < fileTeamThumbnailCacheNextPoll.at)
    return Promise.resolve();
  fileTeamThumbnailCacheNextPoll = {epoch,at:now + fileTeamThumbnailCacheInterval};
  const request = {epoch};
  const mutation = teamThumbnailCacheMutation;
  fileTeamThumbnailCacheRequest = request;
  const current = () => fileTeamThumbnailCacheRequest === request && team.configured && team.epoch === epoch &&
    mutation === teamThumbnailCacheMutation;
  const visible = () => $('#team-dialog').open && usingFileTeamSettings() && teamSettingsPage === 'cache';
  if (visible() && fileTeamThumbnailCacheSettings?.epoch !== epoch) renderTeamThumbnailCache();
  request.result = api('team_thumbnail_cache_settings').then(data => {
    if (!current()) return;
    if (typeof data?.team?.id !== 'string' || typeof data?.member?.id !== 'string')
      throw Error('无法读取当前团队的缓存设置。');
    applyFileTeamThumbnailCacheSettings(data);
    const status = $('#team-thumbnail-cache-status');
    if (status.textContent === fileTeamThumbnailCacheSyncError?.message) status.textContent = '';
    fileTeamThumbnailCacheSyncError = undefined;
  }).catch(failure => {
    if (current()) {
      const message = String(failure?.message || failure);
      fileTeamThumbnailCacheSyncError = {epoch,message};
      if (visible() && (force || fileTeamThumbnailCacheSettings?.epoch !== epoch))
        $('#team-thumbnail-cache-status').textContent = message;
    }
  }).finally(() => {
    if (fileTeamThumbnailCacheRequest !== request) return;
    fileTeamThumbnailCacheRequest = undefined;
    if (visible()) renderTeamThumbnailCache();
  });
  return request.result;
}

function updateTeamThumbnailCache(data) {
  const root = data.thumbnailCacheRoot || null;
  const shared = data.thumbnailCacheShared === true;
  const unsupported = shared && data.thumbnailCacheUnsupportedPlatform === true;
  const needsTrust = shared && !unsupported && Boolean(root) && data.thumbnailCacheNeedsTrust === true;
  const changed = root !== team.thumbnailCacheRoot || shared !== team.thumbnailCacheShared ||
    needsTrust !== team.thumbnailCacheNeedsTrust || unsupported !== team.thumbnailCacheUnsupportedPlatform;
  team.thumbnailCacheRoot = root;
  team.thumbnailCacheShared = shared;
  team.thumbnailCacheNeedsTrust = needsTrust;
  team.thumbnailCacheUnsupportedPlatform = unsupported;
  if (changed) resetThumbnails();
  if (personalCacheOpen()) refreshPersonalTeamCache();
  return changed;
}

function personalCacheOpen() {
  return thumbnailDialog.open && thumbnailDialog.dataset.mode === 'personal';
}

async function readTeamThumbnailCacheUsage() {
  const context = teamThumbnailCacheState();
  if (!personalCacheOpen() || !context) return;
  const epoch = team.epoch;
  const {teamId,fileWorkspace} = context;
  if (teamThumbnailUsageRequest?.epoch === epoch && teamThumbnailUsageRequest.teamId === teamId &&
      teamThumbnailUsageRequest.fileWorkspace === fileWorkspace) return;
  const request = {epoch,teamId,fileWorkspace};
  teamThumbnailUsageRequest = request;
  const current = () => personalCacheOpen() && team.epoch === epoch &&
    teamThumbnailCacheState()?.teamId === teamId && usingFileTeamSettings() === fileWorkspace &&
    teamThumbnailUsageRequest === request;
  const path = $('#team-thumbnail-cache-local-path');
  const usage = $('#team-thumbnail-cache-local-usage');
  path.textContent = path.title = '';
  usage.textContent = '正在统计占用…';
  try {
    const result = await api('team_thumbnail_cache_usage', {teamId,...(fileWorkspace && {fileWorkspace})});
    if (!current()) return;
    if (typeof result?.path !== 'string') throw Error('无法读取缓存占用');
    path.textContent = path.title = result.path;
    if (!Number.isSafeInteger(result.bytes) || result.bytes < 0) {
      usage.textContent = '无法读取缓存占用';
      return;
    }
    const note = result.complete ? '' : '（部分未读取）';
    usage.textContent = '已用 ' + bytes(result.bytes) + note;
  } catch {
    if (current()) usage.textContent = '无法读取缓存占用';
  }
}

function refreshPersonalTeamCache() {
  const context = personalCacheOpen() ? teamThumbnailCacheState() : null;
  $('#personal-team-cache-settings').hidden = !context;
  if (!context) {
    teamThumbnailUsageRequest = null;
    return;
  }
  const {thumbnailCacheRoot:root,thumbnailCacheShared:shared,thumbnailCacheNeedsTrust:needsTrust,
    thumbnailCacheUnsupportedPlatform:unsupported} = context.data;
  $('#team-thumbnail-cache-local-label').textContent = shared && root && !needsTrust && !unsupported
    ? '备用缓存' : '默认缓存';
  $('#personal-team-cache-override').hidden = shared;
  const path = $('#personal-team-cache-path');
  path.textContent = path.title = !shared && root ? root : '';
  $('#personal-team-cache-pick').disabled = teamThumbnailCacheBusy;
  const reset = $('#personal-team-cache-reset');
  reset.classList.toggle('hidden', !root);
  reset.disabled = teamThumbnailCacheBusy;
  void readTeamThumbnailCacheUsage();
}

function canUpdateTeamFolderIndex(context) {
  const data = context?.data;
  return Boolean(data?.thumbnailCacheShared && fileTeamThumbnailCacheTarget(data));
}

function renderTeamThumbnailCache() {
  const context = teamThumbnailCacheState();
  const {thumbnailCacheRoot:root, thumbnailCacheShared:shared, thumbnailCacheNeedsTrust:needsTrust,
    thumbnailCacheUnsupportedPlatform:unsupported} = context?.data || {};
  const canSet = canSetTeamThumbnailCache(context, false);
  $('#team-thumbnail-cache-help').textContent = !context ? '' : shared
    ? '管理员设置共享目录后，团队 NAS 文件夹的缩略图和文件列表索引会自动共享，其他成员可直接复用。'
    : '当前团队服务未提供共享缓存设置。';
  const path = $('#team-thumbnail-cache-path');
  path.hidden = !shared || !root;
  path.textContent = path.title = !path.hidden ? root : '';
  let mode = '';
  if (!context) {
    mode = fileTeamThumbnailCacheRequest ? '正在读取缓存设置…'
      : usingFileTeamSettings() && fileTeamThumbnailCacheSyncError?.epoch === team.epoch ? '暂时无法读取团队缓存设置。' : '';
  } else if (unsupported) mode = '团队共享路径目前由 Windows 客户端使用。';
  else if (needsTrust) mode = '允许此共享路径后，此电脑可使用团队缓存。';
  if (context?.data.thumbnailCacheSettingsStale) mode += (mode ? ' · ' : '') + '使用上次同步的设置';
  $('#team-thumbnail-cache-mode').textContent = mode;
  const pick = $('#team-thumbnail-cache-pick');
  pick.classList.toggle('hidden', !canSet || unsupported);
  pick.disabled = teamThumbnailCacheBusy || teamFolderIndexRun;
  const reset = $('#team-thumbnail-cache-reset');
  reset.classList.toggle('hidden', !canSet || !root);
  reset.disabled = teamThumbnailCacheBusy || teamFolderIndexRun;
  const trust = $('#team-thumbnail-cache-trust');
  trust.classList.toggle('hidden', !needsTrust);
  trust.disabled = teamThumbnailCacheBusy || teamFolderIndexRun;
  const scope = canUpdateTeamFolderIndex(context) ? {
    teamId:context.teamId,fileWorkspace:context.fileWorkspace,
    key:JSON.stringify([team.epoch,context.fileWorkspace,fileTeamThumbnailCacheTarget(context.data)]),
  } : undefined;
  teamCacheSettings.sync(scope,$('#team-dialog').open && teamSettingsPage === 'cache',teamThumbnailCacheBusy);
}

function renderTeamSettings() {
  const creating = teamSetupMode === 'create';
  const nas = teamSetupMode === 'nas';
  const joining = teamSetupMode === 'join';
  const fileTeam = usingFileTeamSettings();
  const connected = fileTeam ? team.configured : team.active;
  if (!connected) teamSettingsPage = 'connection';
  for (const tab of teamSettingsTabs) {
    const page = tab.dataset.teamSettingsPage;
    const active = page === teamSettingsPage;
    tab.disabled = page !== 'connection' && !connected;
    tab.tabIndex = active ? 0 : -1;
    tab.setAttribute('aria-selected',String(active));
  }
  $('#team-settings-connection').hidden = teamSettingsPage !== 'connection';
  $('#team-join-mode').textContent = connected ? '当前团队' : '加入已有团队';
  $('#team-sync-controls').classList.toggle('hidden', !connected);
  $('#team-join-mode').setAttribute('aria-pressed', String(joining));
  $('#team-create-mode').setAttribute('aria-pressed', String(creating));
  $('#team-nas-mode').setAttribute('aria-pressed', String(nas));
  for (const id of ['#team-join-mode', '#team-create-mode', '#team-nas-mode', '#team-host-create', '#team-host-start', '#team-host-share']) {
    $(id).disabled = hostedTeamBusy || nasTeamBusy;
  }
  $('#team-open-existing').classList.toggle('hidden', fileTeam || !joining || !team.configured || team.active);
  $('#team-disconnect').classList.toggle('hidden', !team.configured);
  $('#team-disconnect').disabled = nasTeamBusy || hostedTeamBusy;
  const identityHelp = $('#team-remembered-help');
  identityHelp.hidden = !joining || !team.rememberedIdentity;
  identityHelp.textContent = team.configured
    ? '此 Windows 帐户已保存团队身份，重装后可继续使用原成员资料。'
    : '再次连接原团队地址，即可继续使用已保存的成员身份。';
  $('#team-forget-identity').hidden = !team.rememberedIdentity || team.configured;
  $('#team-connect-form').classList.toggle('hidden', !joining || connected);
  $('#team-manage').classList.toggle('hidden', fileTeam || !joining || !team.active);
  teamMembersSection.classList.toggle('hidden', teamSettingsPage !== 'members' || !hasTeamConnection());
  $('#team-thumbnail-cache-settings').classList.toggle('hidden', teamSettingsPage !== 'cache' || !connected);
  $('#team-nas-setup').classList.toggle('hidden', !nas);
  $('#team-nas-export').disabled = nasTeamBusy || !hostedTeam;
  $('#team-nas-join-option').classList.toggle('hidden', !hostedTeam);
  $('#team-nas-connect').disabled = nasTeamBusy || !team.configured;
  $('#team-nas-open-export').classList.toggle('hidden', !nasExportDirectory);
  $('#team-host-setup').classList.toggle('hidden', !creating);
  $('#team-host-form').classList.toggle('hidden', Boolean(hostedTeam));
  $('#team-host-existing').classList.toggle('hidden', !hostedTeam);
  if (hostedTeam) {
    $('#team-host-details').textContent = hostedTeam.teamName + ' · ' + hostedTeam.url +
      (hostedTeam.running ? ' · 运行中' : ' · 未启动');
    $('#team-host-start').textContent = hostedTeam.running ? '进入本机团队' : '启动并进入团队';
  }
  renderTeamThumbnailCache();
  if (fileTeam || !joining || !team.active) return;
  const {member} = team.info;
  const canPublishSnapshot = member.role === 'admin' && !team.allLibraries.some(library => library.watching);
  const hiddenRoots = new Set(team.sharedHiddenFolders.filter(rule => !rule.folder).map(rule => rule.libraryId));
  const linkedByLibrary = new Map();
  for (const {libraryId, folder} of team.linkedFolders) {
    if (!linkedByLibrary.has(libraryId)) linkedByLibrary.set(libraryId, new Set());
    linkedByLibrary.get(libraryId).add(folder);
  }
  const canDisconnect = canManageSharedFolders();
  $('#team-member').textContent = member.name;
  $('#team-publish-form').classList.toggle('hidden', !canPublishSnapshot);
  $('#team-library-list').innerHTML = team.allLibraries.flatMap(library => {
    const hidden = hiddenRoots.has(library.id);
    const links = linkedByLibrary.get(library.id);
    const rows = [];
    if (!hidden || links?.size) {
      rows.push(renderTeamFolderRow(library, '', {linked:links?.has(''), hidden,
        canDisconnect:!hidden && canDisconnect, canRescan:!hidden && canPublishSnapshot && library.path}));
    }
    for (const folder of links || []) {
      if (folder) rows.push(renderTeamFolderRow(library, folder, {linked:true, hidden}));
    }
    return rows;
  }).join('') || '<p class="modal-description">还没有连接团队文件夹。</p>';
}

function setTeamSyncStatus(message) {
  if ($('#team-sync-status').textContent !== message) $('#team-sync-status').textContent = message;
  if (team.active) setCatalogPreviewStatus(message);
}

function previewChanged(before, after) {
  return !before || !after || before.path !== after.path || before.modified !== after.modified ||
    before.size !== after.size || before.thumbnail !== after.thumbnail || before.teamMounted !== after.teamMounted;
}

function invalidateCover(id) {
  const asset = assetsById.get(id);
  if (asset) assetMasonry.forgetAspect(masonryAspectKey(asset));
  coverRevisions.set(id, (coverRevisions.get(id) || 0) + 1);
  thumbCacheBytes -= thumbCache.get(id)?.length || 0;
  thumbCache.delete(id);
  thumbnailRetry.delete(id);
  thumbnailMisses.delete(id);
}

async function refreshTeamCovers() {
  if (!team.active || team.coversPending) return;
  const epoch = team.epoch;
  const task = api('team_cover_revisions');
  team.coversPending = task;
  try {
    const next = new Map(Object.entries(await task));
    if (epoch !== team.epoch) return;
    const affected = new Set([...next.keys(), ...team.covers.keys()]);
    let changed = false;
    let selectedChanged = false;
    for (const id of affected) {
      if (next.get(id) === team.covers.get(id) && next.has(id) === customCovers.has(id)) continue;
      if (next.has(id)) customCovers.add(id);
      else customCovers.delete(id);
      invalidateCover(id);
      changed = true;
      selectedChanged ||= state.selected === id;
    }
    team.covers = next;
    if (changed) renderAssets();
    if (selectedChanged) renderInspector().catch(error);
  } catch {
    // Preserve previously known covers while the shared volume is unavailable.
  } finally {
    if (team.coversPending === task) team.coversPending = null;
  }
}

function updateTeamCatalog(data, force = false) {
  if (!data.assets) return;
  state.definedTags = data.definedTags || [];
  for (const asset of data.assets) {
    if (force || previewChanged(assetsById.get(asset.id), asset)) {
      thumbCacheBytes -= thumbCache.get(asset.id)?.length || 0;
      thumbCache.delete(asset.id);
    }
    if (force && unmountedTeamThumbnail(asset)) thumbnailRetry.delete(asset.id);
  }
  team.catalog = {assets: data.assets, libraries: data.libraries};
  team.allLibraries = data.allLibraries || data.libraries;
  team.sharedHiddenFolders = data.hiddenFolders || [];
  team.linkedFolders = data.linkedFolders || [];
}

function showRemovedAssetDraft(message) {
  setConflict(message);
  $('#save-metadata').disabled = true;
  $('#send-asset').disabled = true;
  $('#reveal-file').disabled = true;
}

function applyTeamCatalog(data, { force = false, entering = false, applyThumbnailCache = true } = {}) {
  const previousRevision = team.revision;
  const previousName = team.info?.team.name;
  const previousMember = team.info?.member;
  const previousScope = collectionScope();
  const oldSelected = selected();
  team.info = { team: data.team, member: data.member };
  team.revision = data.revision;
  team.folderVisibility = data.folderVisibility === true;
  const scopeChanged = previousScope !== collectionScope();
  if (scopeChanged) {
    loadLibraryPreferences();
    team.removedFolders = readTeamFolderRemovals();
    teamOrganization.refresh();
    workspaceNavigation.refreshTeamQuickAccess();
  }

  const thumbnailCacheChanged = applyThumbnailCache && updateTeamThumbnailCache(data);
  updateTeamCatalog(data,force);
  const catalogChanged = team.catalog && (data.assets || scopeChanged);
  if (catalogChanged) {
    refreshVisibleTeamCatalog();
    // Keep a removed asset's draft on screen until the member switches selection.
    const asset = selected();
    if (!asset && editor.dirty && editor.id === state.selected) {
      showRemovedAssetDraft('这项资产已从团队目录移除。你可以复制草稿。');
    } else {
      if (!asset) state.selected = state.library ? filtered()[0]?.id || null : null;
      renderInspector(Boolean(state.library) && (force || previewChanged(oldSelected, selected()))).catch(error);
    }
    renderNav();
    renderAssets();
    teamAssetMessages.render();
  } else if (thumbnailCacheChanged && isAssetView()) loadVisibleThumbs();
  if (!entering && $('#team-dialog').open) {
    if (catalogChanged || previousMember?.role !== data.member.role || previousMember?.name !== data.member.name) {
      renderTeamSettings();
    } else if (thumbnailCacheChanged) renderTeamThumbnailCache();
  }
  updateWorkspaceLabel();
  if (previousName !== data.team.name) {
    localStorage.setItem('nexus-team-name', data.team.name);
    renderLocation();
  }
  if (!entering && previousRevision !== null && previousRevision !== data.revision) {
    setTeamSyncStatus('团队库已更新 · ' + new Date().toLocaleTimeString('zh-CN'));
  } else if (entering || force || team.fromLocalIndex || $('#team-sync-status').dataset.offline === 'yes') {
    setTeamSyncStatus('已同步 · ' + new Date().toLocaleTimeString('zh-CN'));
  }
  $('#team-sync-status').dataset.offline = 'no';
}

function enterTeam(data, {cached = false} = {}) {
  priorTeamOrganization = null;
  team.active = true;
  team.configured = true;
  team.epoch++;
  teamAssetMessages.reset();
  team.online = [];
  team.presencePending = null;
  team.presenceUnsupported = false;
  team.covers = new Map();
  team.coversPending = null;
  customCovers.clear();
  renderTeamPresence();
  team.revision = null;
  team.fromLocalIndex = cached;
  state.selected = null;
  state.collections = [];
  state.definedTags = [];
  team.info = {team:data.team,member:data.member};
  team.catalog = null;
  team.allLibraries = [];
  team.sharedHiddenFolders = [];
  team.linkedFolders = [];
  team.folderVisibility = false;
  team.removedFolders = readTeamFolderRemovals();
  editor.dirty = false;
  loadLibraryPreferences();
  setView(workspaceOpeningView(libraryPreferences));
  applyTeamCatalog(data, { force: true, entering: true });
  refreshTeamCovers();
  if (cached) {
    setTeamSyncStatus('已加载本地索引');
    runtimeLog.add(`加载团队本地索引完成 · ${data.assets?.length || 0} 项资产`, 'info', 'team');
  }
  refreshTeamPresence();
  teamAssetMessages.refresh();
  workspaceNavigation.refreshTeamQuickAccess();
  loadCollections().catch(error);
  localStorage.setItem('nexus-workspace', 'team');
  localStorage.setItem('nexus-team-name', data.team.name);
  $('#team-dialog').close();
}

async function readTeamWorkspace() {
  const cached = await api('team_cached_catalog').catch(() => null);
  return cached ? {catalog:cached, cached:true} : {catalog:await api('team_catalog', {since:null})};
}

async function openTeamWorkspace() {
  const saved = await readTeamWorkspace();
  enterTeam(saved.catalog, saved);
}

async function openPersonal() {
  team.active = false;
  team.epoch++;
  teamAssetMessages.reset();
  team.online = [];
  renderTeamPresence();
  team.catalog = null;
  team.allLibraries = [];
  team.sharedHiddenFolders = [];
  team.linkedFolders = [];
  team.folderVisibility = false;
  team.removedFolders = [];
  editor.dirty = false;
  state.selected = null;
  state.collections = [];
  state.definedTags = [];
  teamOrganization.refresh();
  loadLibraryPreferences();
  updateWorkspaceLabel();
  setView(workspaceOpeningView(libraryPreferences));
  localStorage.setItem('nexus-workspace', 'local');
  if (!nativeDragOut || fileWorkspace.hidden) {
    await refresh();
    await loadCollections();
    await renderInspector(false);
  } else {
    assetCatalogReady = null;
  }
  $('#team-dialog').close();
}

async function refreshTeam(force = false) {
  if (!team.active) return;
  if (team.pending) {
    if (!force) return team.pending;
    await team.pending.catch(() => {});
    if (team.pending) return refreshTeam(force);
  }
  if (!team.active) return;
  const epoch = team.epoch;
  const thumbnailCacheMutation = teamThumbnailCacheMutation;
  const task = (async () => {
    try {
      const data = await api('team_catalog', {since: force ? null : team.revision});
      if (team.active && team.epoch === epoch) {
        const revisionChanged = data.revision !== team.revision;
        applyTeamCatalog(data, {force, applyThumbnailCache:thumbnailCacheMutation === teamThumbnailCacheMutation});
        team.fromLocalIndex = false;
        if (revisionChanged && !force) refreshTeamCovers();
      }
    } catch (e) {
      if (team.active && team.epoch === epoch) {
        $('#team-sync-status').dataset.offline = 'yes';
        setTeamSyncStatus('同步失败 · 显示上次同步的资产');
        if (force) {
          for (const [id,{asset}] of thumbnailRetry) {
            if (unmountedTeamThumbnail(asset)) thumbnailRetry.delete(id);
          }
          if (isAssetView()) loadVisibleThumbs();
          error(e);
        }
      }
      throw e;
    }
  })();
  team.pending = task;
  try { await task; } finally {
    if (team.pending === task) team.pending = null;
  }
}

async function refreshCurrentWorkspace() {
  closeAssetMenu(true);
  if (team.active) {
    await refreshTeam(true).catch(() => {});
    await refreshTeamCovers();
    await Promise.all([workspaceNavigation.refreshTeamQuickAccess(), teamOrganization.refresh()]);
    if (team.presenceUnsupported) {
      team.presenceUnsupported = false;
      refreshTeamPresence();
    }
  } else await refresh().catch(error);
}

$('#team-link-directory').addEventListener('click', () => {
  $('#team-dialog').close();
  showAssetImport();
});

async function changeTeamThumbnailCache(action, personal = false) {
  const context = teamThumbnailCacheState();
  if (!context || teamThumbnailCacheBusy || (!personal && teamFolderIndexRun)) return;
  const trust = action === 'trust';
  const pick = action === 'pick';
  if (trust ? !context.data.thumbnailCacheNeedsTrust : !canSetTeamThumbnailCache(context,personal)) return;
  if (pick && context.data.thumbnailCacheUnsupportedPlatform) return;
  const {teamId,fileWorkspace} = context;
  const epoch = team.epoch;
  const current = () => team.epoch === epoch && usingFileTeamSettings() === fileWorkspace &&
    teamThumbnailCacheState()?.teamId === teamId;
  const prefix = personal ? '#personal-team-cache' : '#team-thumbnail-cache';
  const dialog = personal ? thumbnailDialog : $('#team-dialog');
  const status = $(prefix+'-status');
  teamThumbnailCacheBusy = true;
  status.textContent = '';
  renderTeamThumbnailCache();
  refreshPersonalTeamCache();
  try {
    const purpose = personal ? 'personal-team-cache' : 'team-thumbnail-cache';
    const path = pick ? await api('pick_folder',{purpose}) : trust ? context.data.thumbnailCacheRoot : null;
    if (!current() || (pick && !path)) return;
    if (!trust && !canSetTeamThumbnailCache(teamThumbnailCacheState(),personal)) throw Error('缓存设置已变更，请重新打开后再试。');
    if (pick && teamThumbnailCacheState().data.thumbnailCacheUnsupportedPlatform) return;
    status.textContent = trust ? '正在确认共享路径…' : '正在保存缓存位置…';
    const result = await api(trust ? 'team_trust_thumbnail_cache_root' : 'team_set_thumbnail_cache_root',
      {teamId,path,...(!trust && {expectedShared:!personal}),...(fileWorkspace && {fileWorkspace})});
    if (!current()) return;
    teamThumbnailCacheMutation++;
    if (fileWorkspace) applyFileTeamThumbnailCacheSettings({...context.data,...result});
    else if (updateTeamThumbnailCache(result) && isAssetView()) loadVisibleThumbs();
    const {thumbnailCacheRoot,thumbnailCacheShared} = teamThumbnailCacheState().data;
    status.textContent = trust ? '此电脑已允许使用共享缓存路径'
      : thumbnailCacheRoot ? (thumbnailCacheShared ? '团队缓存目录已保存' : '此电脑的缓存目录已保存')
      : '已恢复默认缓存位置';
  } catch (failure) {
    if (current()) status.textContent = String(failure?.message || failure);
  } finally {
    teamThumbnailCacheBusy = false;
    renderTeamThumbnailCache();
    refreshPersonalTeamCache();
    if (current() && dialog.open && (personal || teamSettingsPage === 'cache') && document.activeElement === document.body) {
      const pickButton = $(prefix+'-pick');
      const fallback = personal ? $('#thumbnail-size') : $('#team-settings-cache-tab');
      (pickButton.getClientRects().length ? pickButton : fallback).focus({preventScroll:true});
    }
  }
}

$('#team-thumbnail-cache-pick').addEventListener('click', () => changeTeamThumbnailCache('pick'));
$('#team-thumbnail-cache-reset').addEventListener('click', () => changeTeamThumbnailCache('reset'));
$('#team-thumbnail-cache-trust').addEventListener('click', () => changeTeamThumbnailCache('trust'));
$('#personal-team-cache-pick').addEventListener('click', () => changeTeamThumbnailCache('pick',true));
$('#personal-team-cache-reset').addEventListener('click', () => changeTeamThumbnailCache('reset',true));
$('#team-refresh').addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const roster = loadTeamMemberRoster();
    if (usingFileTeamSettings()) await Promise.all([roster, refreshFileTeamControls({forceThumbnailSettings:true})]);
    else await Promise.all([roster, refreshCurrentWorkspace(), teamAssetMessages.refresh()]);
    teamCacheSettings.refresh(true);
  }
  finally { button.disabled = false; }
});
$('#team-open-existing').addEventListener('click', async () => {
  const button = $('#team-open-existing');
  button.disabled = true;
  try { await openTeamWorkspace(); }
  catch (e) { $('#team-dialog-status').textContent = String(e?.message || e); }
  finally { button.disabled = false; }
});
function acceptTeamSettings(data) {
  if (!data.fileWorkspace) return enterTeam(data);
  team.configured = true;
  team.active = false;
  team.epoch++;
  resetFileTeamThumbnailCacheSettings();
  team.info = null;
  assetCatalogReady = null;
  localStorage.setItem('nexus-workspace','team');
  localStorage.setItem('nexus-team-name',data.team.name);
  fileTeamOrganizer.reset();
  fileMaterialFavorites?.reset();
  renderTeamSettings();
  void readConfiguredTeamStatus().then(() => {
    if ($('#team-dialog').open) renderTeamSettings();
  }).catch(() => {});
  void loadTeamMemberRoster();
  void readFileTeamThumbnailCacheSettings({force:true});
  void refreshFileTeamControls();
}

$('#team-disconnect').addEventListener('click', async () => {
  try {
    await api('team_disconnect');
    team.configured = false;
    localStorage.removeItem('nexus-team-name');
    try {
      await openPersonal();
    } finally {
      team.info = null;
      resetFileTeamThumbnailCacheSettings();
      fileTeamOrganizer.reset();
      fileMaterialFavorites?.reset();
    }
    await readConfiguredTeamStatus().catch(() => {});
  } catch (e) { error(e); }
});

const forgetTeamIdentityDialog = $('#team-forget-identity-dialog');
const forgetTeamIdentityConfirm = $('#team-forget-identity-confirm');
const forgetTeamIdentityCancel = $('#team-forget-identity-cancel');
const forgetTeamIdentityStatus = $('#team-forget-identity-status');
$('#team-forget-identity').addEventListener('click', () => {
  if (team.configured || !team.rememberedIdentity) return;
  forgetTeamIdentityStatus.hidden = true;
  forgetTeamIdentityStatus.textContent = '';
  openDialog('#team-forget-identity-dialog');
});
forgetTeamIdentityDialog.addEventListener('cancel', event => {
  if (forgetTeamIdentityConfirm.disabled) event.preventDefault();
});
forgetTeamIdentityConfirm.addEventListener('click', async () => {
  if (team.configured || !team.rememberedIdentity || forgetTeamIdentityConfirm.disabled) return;
  const rememberedUrl = team.rememberedUrl;
  forgetTeamIdentityConfirm.disabled = forgetTeamIdentityCancel.disabled = true;
  try {
    await api('team_forget_saved_identity');
    fileTeamConnectionRequest = undefined;
    applyRememberedTeamIdentity(null);
    const url = $('#team-url');
    if (url.value === rememberedUrl) {
      url.value = '';
      $('#team-allow-lan').checked = false;
    }
    forgetTeamIdentityDialog.close();
    renderTeamSettings();
    if ($('#team-dialog').open) {
      $('#team-dialog-status').textContent = '已忘记此电脑保存的团队身份。';
      url.focus({preventScroll:true});
    }
  } catch (e) {
    forgetTeamIdentityStatus.textContent = String(e?.message || e);
    forgetTeamIdentityStatus.hidden = false;
  } finally {
    forgetTeamIdentityConfirm.disabled = forgetTeamIdentityCancel.disabled = false;
  }
});

$('#team-connect-form').addEventListener('submit', async event => {
  event.preventDefault();
  const button = $('#team-connect-button');
  button.disabled = true;
  $('#team-dialog-status').textContent = '正在连接…';
  try {
    const url = $('#team-url').value.trim();
    const token = $('#team-token').value.trim();
    const allowLanHttp = $('#team-allow-lan').checked;
    const name = $('#team-join-name').value.trim() || null;
    const fileWorkspace = usingFileTeamSettings();
    const data = token
      ? await api('team_connect', {url, token, allowLanHttp,fileWorkspace})
      : await api('team_join_by_address', {url, name, allowLanHttp,fileWorkspace});
    $('#team-token').value = '';
    acceptTeamSettings(data);
    toast('已连接 ' + data.team.name);
  } catch (e) { $('#team-dialog-status').textContent = String(e?.message || e); }
  finally { button.disabled = false; }
});

$('#team-join-mode').addEventListener('click', () => {
  teamSetupMode = 'join';
  $('#team-dialog-status').textContent = '';
  renderTeamSettings();
  void loadTeamMemberRoster();
  void refreshFileTeamControls();
});
$('#team-create-mode').addEventListener('click', () => {
  teamSetupMode = 'create';
  $('#team-dialog-status').textContent = '';
  renderTeamSettings();
  readHostedTeam();
});
$('#team-nas-mode').addEventListener('click', () => {
  teamSetupMode = 'nas';
  $('#team-dialog-status').textContent = '';
  $('#team-nas-details').textContent = nasExportDirectory || '';
  renderTeamSettings();
  readHostedTeam();
});

async function runNasTeam(operation) {
  if (nasTeamBusy) return;
  nasTeamBusy = true;
  const status = $('#team-dialog-status');
  status.textContent = '';
  renderTeamSettings();
  try { await operation(status); }
  catch (failure) { status.textContent = String(failure?.message || failure); }
  finally {
    nasTeamBusy = false;
    renderTeamSettings();
  }
}
$('#team-nas-export').addEventListener('click', () => {
  if (!$('#team-nas-form').reportValidity() || !hostedTeam) return;
  const url = $('#team-nas-url').value.trim();
  const addressJoin = $('#team-nas-address-join').checked;
  runNasTeam(async status => {
    status.textContent = '正在导出团队数据库和 NAS 部署文件…';
    const result = await api('export_team_for_nas', {teamId: hostedTeam.teamId, url, addressJoin});
    status.textContent = result ? '已导出。请在 NAS 的 Docker 中部署，再回来切换地址。' : '';
    if (result) {
      nasExportDirectory = result.directory;
      $('#team-nas-details').textContent = result.directory;
      $('#team-nas-url').value = result.url;
      $('#team-nas-allow-lan').checked = true;
    }
  });
});
$('#team-nas-open-export').addEventListener('click', () => {
  if (nasExportDirectory) api('open_folder_location', {path: nasExportDirectory}).catch(error);
});
$('#team-nas-form').addEventListener('submit', event => {
  event.preventDefault();
  const url = $('#team-nas-url').value.trim();
  const allowLanHttp = $('#team-nas-allow-lan').checked;
  runNasTeam(async status => {
    status.textContent = '正在验证 NAS 上的团队和成员身份…';
    const data = await api('team_reconnect_nas', {url, allowLanHttp,fileWorkspace:usingFileTeamSettings()});
    $('#team-url').value = url;
    $('#team-allow-lan').checked = allowLanHttp;
    teamSetupMode = 'join';
    acceptTeamSettings(data);
    toast('已切换到 NAS 团队「' + data.team.name + '」');
  });
});

async function enterHostedTeam(command, args = {}) {
  if (hostedTeamBusy) return;
  hostedTeamBusy = true;
  ++hostedStatusRequest;
  renderTeamSettings();
  const status = $('#team-dialog-status');
  status.textContent = command === 'create_hosted_team' ? '正在创建团队并启动服务…' : '正在启动本机团队服务…';
  try {
    const local = await api(command, args);
    const catalog = await api('team_connect', {url:local.url, token:local.token, allowLanHttp:local.allowLanHttp,fileWorkspace:usingFileTeamSettings()});
    $('#team-url').value = local.url;
    $('#team-allow-lan').checked = local.allowLanHttp;
    $('#team-token').value = '';
    teamSetupMode = 'join';
    acceptTeamSettings(catalog);
    toast('已进入团队「' + catalog.team.name + '」');
  } catch (e) {
    status.textContent = String(e?.message || e);
  } finally {
    hostedTeamBusy = false;
    renderTeamSettings();
    readHostedTeam();
  }
}

$('#team-host-form').addEventListener('submit', event => {
  event.preventDefault();
  enterHostedTeam('create_hosted_team', {
    teamName: $('#team-host-name').value.trim(),
    adminName: $('#team-host-admin').value.trim(),
    listen: $('#team-host-listen').value.trim() || null,
  });
});
$('#team-host-start').addEventListener('click', () => enterHostedTeam('start_hosted_team'));
$('#team-host-share').addEventListener('click', () => {
  if (!hostedTeam) return;
  copyWorkspaceText(hostedTeam.url).then(() => toast('已复制团队地址')).catch(error);
});

let publishLibrary = null;
let publishing = false;
$('#team-library-list').addEventListener('click', event => {
  if (!team.active) return;
  const button = event.target.closest('[data-team-library]');
  if (button) {
    const {teamLibrary:libraryId, folder} = button.dataset;
    const library = team.allLibraries.find(item => item.id === libraryId);
    if (!library) return;
    if (button.hasAttribute('data-open-team-folder')) {
      if (!findFolder(folderTrees.get(libraryId), folder)) return;
      $('#team-dialog').close();
      openFolder(libraryId, folder);
    } else if (team.linkedFolders.some(link => link.libraryId === libraryId && link.folder === folder)) {
      showTeamUnlinkConfirmation({libraryId, folder, name:linkedTeamFolderName(library, folder)});
    }
    return;
  }
  const disconnect = event.target.closest('[data-disconnect-team-library]');
  if (disconnect && canManageSharedFolders()) {
    const library = team.allLibraries.find(item => item.id === disconnect.dataset.disconnectTeamLibrary);
    if (library) showTeamUnlinkConfirmation({libraryId:library.id, folder:'', name:library.name, disconnect:true});
    return;
  }
  const rescan = event.target.closest('[data-rescan-library]');
  if (rescan && !publishing) {
    const library = team.allLibraries.find(item => item.id === rescan.dataset.rescanLibrary);
    if (library?.path) publishTeamLibrary(library.id, library.name, library.path).catch(error);
  }
});
$('#team-pick-publish').addEventListener('click', async () => {
  try { const path = await api('pick_folder'); if (path) $('#team-publish-path').value = path; }
  catch (e) { error(e); }
});

async function publishTeamLibrary(id, name, path) {
  if (publishing) return;
  publishing = true;
  const button = $('#team-publish-save');
  button.disabled = true;
  $('#team-publish-progress').textContent = '正在扫描共享文件夹…';
  try {
    const result = await api('team_publish', {libraryId: id, name, path});
    await refreshTeam(true);
    const suffix = result.skipped ? `，跳过 ${result.skipped} 项` : '';
    $('#team-dialog-status').textContent = `已扫描 ${result.found} 项资产${suffix}`;
    $('#team-publish-progress').textContent = '发布相对路径和元数据，素材保留在共享目录。';
  } catch (e) {
    $('#team-publish-progress').textContent = String(e?.message || e);
    throw e;
  } finally {
    button.disabled = false;
    publishing = false;
  }
}
$('#team-publish-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (publishing) return;
  const name = $('#team-publish-name').value.trim();
  const path = $('#team-publish-path').value.trim();
  if (!name || !path) return;
  if (!publishLibrary || publishLibrary.path !== path) publishLibrary = { id: crypto.randomUUID(), path };
  try {
    await publishTeamLibrary(publishLibrary.id, name, path);
    publishLibrary = null;
    $('#team-publish-form').reset();
  } catch (e) { error(e); }
});
$('#team-reload-asset').addEventListener('click', async () => {
  if (!editor.dirty || !selected()) return;
  try {
    await refreshTeam(true);
    if (!selected()) return;
    editor.dirty = false;
    $('#save-metadata').disabled = false;
    await renderInspector(false);
  } catch { /* Keep the draft when the refresh fails. */ }
});
if (native) {
  window.__TAURI__.event.listen('team-scan-progress', event => {
    $('#team-publish-progress').textContent = `已扫描 ${event.payload} 项，正在建立共享索引…`;
  });
  setInterval(() => {
    if (team.active && !document.hidden) {
      refreshTeam().catch(() => {});
      teamAssetMessages.refresh();
      workspaceNavigation.refreshTeamQuickAccess();
      teamOrganization.refresh();
    }
  }, 8000);
  setInterval(refreshTeamPresence, 10_000);
  document.addEventListener('visibilitychange', () => {
    if (team.active && !document.hidden) {
      refreshTeam().catch(() => {});
      refreshTeamPresence();
      teamAssetMessages.refresh();
      workspaceNavigation.refreshTeamQuickAccess();
      teamOrganization.refresh();
    }
  });
}

function draggedIds(id) {
  return (markedAssets.has(id) ? [...markedAssets] : [id]).filter(assetId => assetsById.has(assetId));
}

async function copyAssetOriginals(ids,{names = false,format} = {}) {
  const remaining = new Set(ids);
  const ordered = $$('#asset-grid .asset-card').map(card => card.dataset.id).filter(id => remaining.delete(id));
  const selected = [...ordered,...remaining].map(id => assetsById.get(id)).filter(Boolean);
  const values = selected.map(asset => names ? assetFilename(asset) : explorerAssetFile(asset)?.path).filter(Boolean);
  if (!values.length) return toast(names ? '所选资产没有可复制的原文件名' : '所选资产没有本机可用的原件路径',true);
  await copyWorkspaceText(formatExplorerPaths(values,format));
  const skipped = selected.length - values.length;
  toast(`已复制 ${values.length} 个原${names ? '文件名' : '件路径'}${skipped ? `，${skipped} 项不可用` : ''}`);
}

async function batchAssets(ids, operation, label) {
  const scope = collectionScope();
  const outcomes = [];
  const assets = assetsById;
  for (const id of ids) {
    if (scope !== collectionScope()) {
      outcomes.push({id,name:'',failure:'工作空间已切换'});
      break;
    }
    const asset = assets.get(id);
    if (!asset) {
      outcomes.push({id,name:'未找到的资产',failure:'资产已不在当前索引'});
      continue;
    }
    try {
      await operation(asset);
      outcomes.push({id,name:asset.name,failure:null});
    } catch (e) {
      outcomes.push({id,name:asset.name,failure:String(e?.message || e)});
    }
  }
  if (label) {
    const failures = outcomes.filter(outcome => outcome.failure !== null);
    const first = failures[0];
    toast(label + ' ' + (outcomes.length - failures.length) + ' 项' +
      (first ? '，' + failures.length + ' 项未处理 · ' + [first.name,first.failure].filter(Boolean).join(' · ') : ''), Boolean(first));
  }
  return outcomes;
}

async function copyFiles(ids) {
  if (!native) return;
  const scope = collectionScope();
  const inTeam = team.active;
  const result = await api(inTeam ? 'copy_workspace_files' : 'copy_asset_files', {ids});
  if (!result) return;
  if (result.indexed && scope === collectionScope()) {
    if (inTeam) await refreshTeam(true).catch(() => {});
    else await refresh();
  }
  const warning = result.indexErrors?.[0];
  toast('已复制 ' + result.copied + ' 个文件到 ' + result.folder + (warning ? ' · 索引失败 ' + warning : ''), Boolean(warning));
}

function fileCheckLocation() {
  return JSON.stringify([state.view,state.library,state.folder,state.collection]);
}

function currentFileCheck() {
  const report = lastFileCheck;
  return report?.scope === collectionScope() && report.epoch === team.epoch &&
    report.location === fileCheckLocation() ? report : null;
}

function currentFileCheckMatcher() {
  const report = currentFileCheck();
  const status = state.fileCheckStatus;
  return report && status ? asset => report.issues.has(asset.id) && fileStates.get(asset.id) === status : null;
}

function changeFileCheckFilter(status) {
  Object.assign(state,{fileCheckStatus:status,limit:60,assetWindowAnchor:null});
  $('#browser-scroll').scrollTop = 0;
  renderAssets();
}

const fileCheckDialog = $('#asset-file-check-dialog');
const fileCheckUi = initAssetFileCheck({
  summary:$('#asset-file-check'),
  dialog:fileCheckDialog,
  group:rows => assetSearchLocations.groups(rows),
  changeFilter:changeFileCheckFilter,
  closeReport() {
    lastFileCheck = null;
    changeFileCheckFilter('');
    $('#page-title').focus({preventScroll:true});
  },
  retry:ids => checkFiles(ids,{retry:true}),
  onError:error,
});
fileCheckUi.onOpen(() => {
  if (!currentFileCheck() || $('dialog[open]')) return;
  fileCheckDialog.showModal();
  renderFileCheck();
});

function renderFileCheck() {
  const report = isAssetView() && currentFileCheck();
  const issues = [];
  if (report) for (const id of report.issues) {
    const asset = assetsById.get(id);
    const status = fileStates.get(id);
    if (asset && status) issues.push({asset,status});
  }
  fileCheckUi.render({report,checkedCount:report?.checked,issues,filter:state.fileCheckStatus,busy:Boolean(fileCheckInFlight)});
}

async function checkFiles(ids,{retry = false} = {}) {
  if (!native || !ids.length || fileCheckInFlight) return;
  const scope = collectionScope();
  const epoch = team.epoch;
  const sameScope = () => scope === collectionScope() && epoch === team.epoch;
  const report = retry ? currentFileCheck() : {scope,epoch,location:fileCheckLocation(),issues:new Set(),checked:0};
  if (!report) return;
  const assets = [...new Set(ids)].map(id => assetsById.get(id)).filter(asset =>
    asset && (!retry || (report.issues.has(asset.id) && fileStates.has(asset.id))));
  if (!assets.length) return;
  const command = team.active ? 'check_workspace_files' : 'check_asset_files';
  const button = $('#check-files');
  fileCheckInFlight = report;
  button.disabled = true;
  renderFileCheck();
  let checked = 0;
  try {
    let missing = 0;
    let unavailable = 0;
    let fingerprints = 0;
    for (let offset = 0; offset < assets.length; offset += 250) {
      const batch = assets.slice(offset, offset + 250).filter(asset => !retry || fileStates.has(asset.id));
      if (!batch.length) continue;
      const result = await api(command, {ids:batch.map(asset => asset.id),
        ...(command === 'check_asset_files' && !retry && offset === 0 && {recordContent:true})});
      if (!sameScope()) return;
      const accepted = new Set(batch.filter(asset => {
        const current = assetsById.get(asset.id);
        return current && current.path === asset.path && current.libraryId === asset.libraryId && current.teamMounted === asset.teamMounted;
      }).map(asset => asset.id));
      const missingIds = result.missing.filter(id => accepted.has(id));
      const unavailableIds = result.unavailable.filter(id => accepted.has(id));
      for (const id of accepted) fileStates.delete(id);
      for (const [status,group] of [['missing',missingIds],['unavailable',unavailableIds]]) {
        for (const id of group) {
          fileStates.set(id,status);
          report.issues.add(id);
        }
      }
      for (const id of accepted) if (!fileStates.has(id)) report.issues.delete(id);
      assetRepresentationStatus.recordOriginalCheck([...accepted], {missing:missingIds,unavailable:unavailableIds});
      checked += accepted.size;
      if (!retry && accepted.size) {
        report.checked += accepted.size;
        lastFileCheck = report;
      }
      missing += missingIds.length;
      unavailable += unavailableIds.length;
      fingerprints += result.fingerprints || 0;
    }
    if (!checked) return;
    const summary = `${retry ? '重查了' : '检查了'} ${checked} 项 · ${missing} 项缺失 · ${unavailable} 项无法访问` +
      (fingerprints ? ` · 已记录 ${fingerprints} 项内容校验` : '');
    runtimeLog.add(summary, 'info', 'folders');
    toast(summary, Boolean(missing || unavailable));
  } catch (failure) {
    if (sameScope()) throw failure;
  } finally {
    fileCheckInFlight = null;
    button.disabled = false;
    if (sameScope() && checked) {
      renderAssets();
      renderInspector(false);
    } else renderFileCheck();
  }
}

async function relinkFile(id, candidatePath) {
  if (!native || team.active) return;
  const result = await api('relink_asset_file', {id,...(candidatePath && {candidatePath})});
  if (!result) return;
  fileStates.delete(id);
  thumbCacheBytes -= thumbCache.get(id)?.length || 0;
  thumbCache.delete(id);
  if (!team.active) {
    await refresh();
    if (!team.active && state.selected === id) await renderInspector();
  }
  toast('已重新关联「' + result.name + '」');
  return true;
}

let relinkDraft;
const relinkDialog = $('#asset-relink-dialog');
const relinkCandidates = $('#asset-relink-candidates');
const relinkStatus = $('#asset-relink-status');
const relinkSubmit = $('#asset-relink-submit');
const relinkPick = $('#asset-relink-pick');
const relinkClose = relinkDialog.querySelector('.close-modal');

async function showRelinkSuggestions(id, {knownMissing = false} = {}) {
  const asset = assetsById.get(id);
  if (!asset || team.active || relinkDialog.open) return;
  if (!knownMissing && fileStates.get(id) !== 'missing') return relinkFile(id);
  const draft = relinkDraft = {id,scope:collectionScope(),candidates:[]};
  $('#asset-relink-original').textContent = asset.path;
  relinkCandidates.replaceChildren();
  relinkCandidates.disabled = true;
  relinkSubmit.disabled = true;
  relinkStatus.textContent = '正在查找可能的新位置…';
  relinkDialog.showModal();
  try {
    const {candidates,truncated,hasContentFingerprint} = await api('suggest_asset_relinks', {id});
    if (relinkDraft !== draft || !relinkDialog.open) return;
    draft.candidates = candidates;
    relinkCandidates.replaceChildren(...candidates.map(({name,path,matchFactors},index) => {
      const label = document.createElement('label');
      const choice = document.createElement('input');
      choice.type = 'radio';
      choice.name = 'replacement';
      choice.value = String(index);
      const info = document.createElement('span');
      const title = document.createElement('strong');
      const location = document.createElement('small');
      const evidence = document.createElement('small');
      title.textContent = name;
      location.textContent = path;
      evidence.textContent = matchFactors.join(' · ');
      info.append(title,location,evidence);
      label.append(choice,info);
      return label;
    }));
    relinkCandidates.disabled = !candidates.length;
    relinkStatus.textContent = candidates.length
      ? (hasContentFingerprint ? '候选文件通过 SHA-256 内容校验，请核对路径后确认关联。'
        : '原文件暂无内容校验记录，请按路径和匹配依据确认。') + (truncated ? '已显示限定范围内的结果。' : '')
      : (hasContentFingerprint ? '未在限定范围内找到通过内容校验的文件' : '未在限定范围内找到候选') + '，可手动选择文件。';
  } catch (failure) {
    if (relinkDraft === draft && relinkDialog.open) relinkStatus.textContent = String(failure?.message || failure);
  }
}

relinkCandidates.addEventListener('change', () => {
  relinkSubmit.disabled = !relinkCandidates.querySelector(':checked');
});
relinkDialog.addEventListener('cancel',event => {
  if (relinkDraft?.saving) event.preventDefault();
});
relinkPick.addEventListener('click', () => {
  const draft = relinkDraft;
  relinkDialog.close();
  if (draft?.scope === collectionScope()) void relinkFile(draft.id).catch(error);
});
$('#asset-relink-form').addEventListener('submit', async event => {
  event.preventDefault();
  const draft = relinkDraft;
  const selection = relinkCandidates.querySelector(':checked');
  const path = selection && draft?.candidates[Number(selection.value)]?.path;
  if (!path || draft.scope !== collectionScope() || relinkSubmit.disabled) return;
  draft.saving = true;
  relinkSubmit.disabled = relinkPick.disabled = relinkCandidates.disabled = relinkClose.disabled = true;
  try {
    if (await relinkFile(draft.id,path) && relinkDraft === draft) relinkDialog.close();
  } catch (failure) {
    if (relinkDraft === draft) relinkStatus.textContent = String(failure?.message || failure);
  } finally {
    draft.saving = false;
    relinkSubmit.disabled = relinkPick.disabled = relinkCandidates.disabled = relinkClose.disabled = false;
  }
});

async function changeCover(id, clear) {
  if (!native) return;
  const result = await api('change_asset_cover', {id, clear});
  if (result === null) return;
  await updateCover(id, result);
}

async function updateCover(id, result) {
  const asset = assetsById.get(id);
  if (!asset) return;
  if (result) customCovers.add(id);
  else customCovers.delete(id);
  invalidateCover(id);
  if (!state.library) {
    const revision = coverRevisions.get(id);
    const url = await readThumbnail(asset, thumbnailSize, false).catch(() => null);
    if (coverRevisions.get(id) !== revision || previewChanged(asset, assetsById.get(id))) return;
    cacheThumbnailResult(asset, url, false);
  }
  renderAssets();
  if (state.selected === id) await renderInspector();
  if (team.active) refreshTeamCovers();
  toast(result ? '资产封面已更新' : '已恢复自动封面');
}
const screenshotCover = initScreenshotCover({api, windows: nativeDragOut, onSaved: id => updateCover(id, true)});

const versionsDialog = $('#versions-dialog');
const versionClose = versionsDialog.querySelector('.close-modal');
let versionAsset = null;
let explorerVersionRequest = null;

function canCreateAssetVersion(asset) {
  return Boolean(asset && !(isTeamAsset(asset) && !asset.teamMounted) && !fileStates.get(asset.id));
}

async function loadVersions(asset) {
  const versions = await api('list_asset_versions', {id: asset.id});
  if (asset !== versionAsset || !versionsDialog.open) return;
  $('#versions-list').innerHTML = versions.map(version => '<li><div class="version-description"><strong>版本 ' +
    escape(version.version) + (version.note ? ' · ' + escape(version.note) : '') + '</strong><span>' +
    date(version.created) + ' · ' + bytes(version.size) + '</span></div><button type="button" class="button subtle" data-export-version="' +
    escape(version.id) + '">另存副本</button></li>').join('');
  $('#version-status').textContent = versions.length ? '' : '暂无已保存的文件版本';
}

async function showVersions(id) {
  if (!native || versionAsset) return;
  const asset = assetsById.get(id);
  if (!asset || (isTeamAsset(asset) && !asset.teamMounted)) return;
  openAssetVersionDialog(asset);
  await loadVersions(asset);
}

function openAssetVersionDialog(asset, request = null) {
  versionAsset = asset;
  explorerVersionRequest = request;
  $('#version-asset-name').textContent = asset.name;
  const list = $('#versions-list');
  list.replaceChildren();
  list.hidden = Boolean(request);
  $('#version-note').value = '';
  $('#version-status').textContent = request ? '' : '正在加载文件版本…';
  $('#create-version').disabled = !canCreateAssetVersion(asset);
  openDialog('#versions-dialog');
  if (request) $('#version-note').focus({preventScroll:true});
}

versionsDialog.addEventListener('cancel', event => {
  if (explorerVersionRequest?.busy) event.preventDefault();
});
versionsDialog.addEventListener('close', () => {
  const request = explorerVersionRequest;
  explorerVersionRequest = null;
  versionAsset = null;
  versionClose.disabled = false;
  request?.resolve(request.saved);
});
$('#versions-form').addEventListener('submit', async event => {
  event.preventDefault();
  const asset = versionAsset;
  const request = explorerVersionRequest;
  const button = $('#create-version');
  if (!asset || button.disabled) return;
  button.disabled = true;
  if (request) versionClose.disabled = request.busy = true;
  $('#version-status').textContent = '正在保存文件版本…';
  try {
    const source = request ? verifyExplorerVersionSelection(request.record,request.scope) : asset;
    if (!canCreateAssetVersion(source)) throw Error('当前文件不可用，无法保存版本。');
    await api('create_asset_version', {id: source.id, note: $('#version-note').value});
    if (asset === versionAsset) {
      if (request) {
        request.saved = true;
        versionsDialog.close();
        return;
      }
      $('#version-note').value = '';
      await loadVersions(asset);
    }
  } catch (e) {
    if (asset === versionAsset) $('#version-status').textContent = String(e?.message || e);
  } finally {
    if (asset === versionAsset) {
      button.disabled = !canCreateAssetVersion(asset);
      if (request) versionClose.disabled = request.busy = false;
    }
  }
});
$('#versions-list').addEventListener('click', async event => {
  const button = event.target.closest('[data-export-version]');
  const asset = versionAsset;
  if (!button || !asset) return;
  button.disabled = true;
  try {
    const result = await api('export_asset_version', {id: asset.id, versionId: button.dataset.exportVersion});
    if (result) toast('已另存版本到 ' + result.path);
  } catch (e) {
    error(e);
  } finally {
    button.disabled = false;
  }
});

$('#check-files').addEventListener('click', () => checkFiles(
  markedAssets.size ? [...markedAssets] : displayedAssetRows.map(asset => asset.id)
).catch(error));

function compareAssets(ids) {
  const set = new Set(ids);
  assetCompare.show(state.assets.filter(asset => set.has(asset.id)));
}

async function assetAIImage(asset) {
  if (isTeamAsset(asset) && !asset.teamMounted || fileStates.has(asset.id)) return;
  const url = thumbCache.get(asset.id) || await readThumbnail(asset, 512, false);
  if (typeof url !== 'string' || url.length > 2 * 1024 * 1024 || !/^data:image\/(jpeg|png|webp);base64,/.test(url)) return;
  const image = new Image();
  image.src = url;
  await image.decode();
  const scale = Math.min(1, 512 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d', {alpha:false});
  if (!context) return;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', .84);
}

const assetAI = initAssetAI({
  dialog:$('#asset-ai-dialog'), api,
  getAsset:id => assetsById.get(id),
  scope:collectionScope,
  getImage:assetAIImage,
  async apply(asset, patch) {
    if (editor.id === asset.id && (editor.dirty || editor.saving)) throw Error('请先保存详情中的编辑');
    await writeMetadata(asset, patch);
  },
  onApplied() {
    renderNav();
    renderAssets();
    if (!editor.dirty && !editor.saving) renderInspector(false).catch(error);
  },
  openDownload:() => api('open_external_url', {url:'https://ollama.com/download'}),
  log:runtimeLog.add,
});
$('#batch-asset-ai').addEventListener('click', () => assetAI.show([...markedAssets]));

let batchEdit;
const batchDialog = $('#batch-metadata-dialog');
const batchForm = $('#batch-metadata-form');
const batchResults = $('#batch-metadata-results');
const batchList = $('#batch-metadata-result-list');
const batchResultSize = 60;

function showBatchMetadata(ids) {
  if (!ids.length || batchEdit?.pending) return;
  batchEdit = {ids:[...new Set(ids)], scope:collectionScope(), filter:'all', limit:batchResultSize, outcomes:new Map()};
  $('#batch-metadata-count').textContent = '将更改应用到所选的 ' + ids.length + ' 项资产。新增标签会保留现有标签。';
  batchForm.reset();
  batchForm.hidden = false;
  batchResults.hidden = true;
  batchList.replaceChildren();
  openDialog('#batch-metadata-dialog');
}

function renderBatchOutcomes(edit) {
  const all = [...edit.outcomes.values()];
  const failures = all.filter(item => item.failure !== null);
  const success = all.filter(item => item.failure === null);
  const filters = {all:all, success, failure:failures};
  for (const button of batchResults.querySelectorAll('[data-batch-result-filter]')) {
    const filter = button.dataset.batchResultFilter;
    button.setAttribute('aria-pressed',String(filter === edit.filter));
    button.querySelector('span').textContent = filters[filter].length.toLocaleString('zh-CN');
  }
  const entries = filters[edit.filter];
  batchList.replaceChildren(...entries.slice(0,edit.limit).map(item => {
    const row = document.createElement('li');
    const detail = document.createElement('span');
    const name = document.createElement('strong');
    name.textContent = item.name;
    const status = document.createElement('small');
    status.textContent = item.failure ?? '已更新';
    detail.append(name,status);
    row.append(detail);
    if (item.failure !== null) {
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'button subtle';
      retry.dataset.batchRetry = item.id;
      retry.textContent = '重试';
      retry.setAttribute('aria-label','重试「' + item.name + '」');
      retry.disabled = edit.pending;
      row.append(retry);
    }
    return row;
  }));
  $('#batch-metadata-count').textContent = `已更新 ${success.length} 项 · ${failures.length} 项失败`;
  $('#batch-metadata-result-status').textContent = edit.pending ? '正在重试…' : entries.length ? '' : '没有符合条件的结果';
  $('#batch-metadata-result-more').hidden = entries.length <= edit.limit;
}

async function runBatchMetadata(edit, ids) {
  if (edit.pending || edit.scope !== collectionScope()) return;
  edit.pending = true;
  const {tags,rating,workflow} = edit.patch;
  const submit = $('#batch-metadata-submit');
  submit.disabled = true;
  if (!batchResults.hidden) renderBatchOutcomes(edit);
  try {
    const completed = await batchAssets(ids,async asset => {
      if (editor.id === asset.id && (editor.dirty || editor.saving)) throw Error('请先保存详情中的编辑');
      const patch = {};
      if (tags.length) patch.tags = [...new Set([...asset.tags,...tags])];
      if (rating) patch.rating = Number(rating);
      if (workflow) patch.workflow = workflow;
      await writeMetadata(asset,patch);
    });
    for (const item of completed) edit.outcomes.set(item.id,item);
    if (edit.scope !== collectionScope()) return;
    renderNav();
    renderAssets();
    if (!editor.dirty && !editor.saving) await renderInspector(false);
  } finally {
    edit.pending = false;
    submit.disabled = false;
    if (batchEdit === edit && edit.scope === collectionScope() && batchDialog.open) {
      batchForm.hidden = true;
      batchResults.hidden = false;
      renderBatchOutcomes(edit);
      const retry = ids.length === 1 && batchList.querySelector(`[data-batch-retry="${CSS.escape(ids[0])}"]`);
      (retry || batchResults.querySelector('[aria-pressed="true"]'))?.focus({preventScroll:true});
    }
  }
}

$('#compare-assets').addEventListener('click', () => compareAssets([...markedAssets]));
$('#batch-metadata').addEventListener('click', () => showBatchMetadata([...markedAssets]));
batchForm.addEventListener('submit', event => {
  event.preventDefault();
  if (!batchEdit || batchEdit.pending || batchEdit.scope !== collectionScope()) return;
  const tags = $('#batch-tags').value.split(/[,，]/).map(tag => tag.trim()).filter(Boolean);
  const rating = $('#batch-rating').value;
  const workflow = $('#batch-workflow').value;
  if (!tags.length && !rating && !workflow) return toast('填写一个标签、评分或工作流状态');
  batchEdit.patch = {tags,rating,workflow};
  runBatchMetadata(batchEdit,batchEdit.ids).catch(error);
});
batchResults.addEventListener('click',event => {
  const edit = batchEdit;
  if (!edit || edit.pending || edit.scope !== collectionScope()) return;
  const filter = event.target.closest('[data-batch-result-filter]');
  const retry = event.target.closest('[data-batch-retry]');
  if (filter) {
    edit.filter = filter.dataset.batchResultFilter;
    edit.limit = batchResultSize;
    renderBatchOutcomes(edit);
  } else if (retry) {
    runBatchMetadata(edit,[retry.dataset.batchRetry]).catch(error);
  } else if (event.target.id === 'batch-metadata-result-more') {
    edit.limit += batchResultSize;
    renderBatchOutcomes(edit);
  }
});

async function sendAssets(ids, sessionId, {validate,exactSources = false} = {}) {
  const session = state.sessions.find(item => item.id === sessionId);
  if (!session) throw Error('目标 DCC 实例已离线');
  if (ids.some(id => usesC4dSceneDialog(session, assetsById.get(id)))) {
    return c4dDropImport.show(ids, sessionId, {validate,exactSources});
  }
  await batchAssets(ids, async asset => {
    const {asset:source,session:target} = validate ? validate(asset.id,sessionId) : {asset,session};
    if (!canUseSmartImport(target, source) && !sessionSupportsAsset(target, source)) throw Error('不支持 .' + source.ext);
    const job = await queueAsset(source, target);
    if (!state.jobs.some(item => item.id === job.id)) state.jobs.unshift(job);
  }, '已进入 ' + (dccs[session.dcc]?.name || session.dcc) + ' 导入队列');
  renderNav();
  if (state.view === 'jobs') renderJobs();
}

async function addAssetTag(asset, tag) {
  if (asset.tags.includes(tag)) return;
  if (editor.id === asset.id && (editor.dirty || editor.saving)) {
    throw Error('请先保存详情中的编辑');
  }
  await writeMetadata(asset, {tags: [...asset.tags, tag]});
}

async function dropAssets(target, ids, scope) {
  if (!ids.length) return;
  if (target.dataset.teamMessageRecipient || target.hasAttribute('data-team-message-overflow')) {
    const member = team.active && team.online.find(item => item.id === target.dataset.teamMessageRecipient && !item.self);
    if (member) await teamAssetMessages.send(member, ids);
    return;
  }
  if (target.id === 'new-collection') return showCollectionDialog('add', ids);
  if (target.dataset.collection) {
    const id = target.dataset.collection;
    const collection = state.collections.find(item => item.id === id);
    if (!collection) return;
    await collectionRequest('set_collection_membership', {id, assetIds: ids, include: true}, scope);
    if (scope === collectionScope()) await loadCollections();
    toast('已将 ' + ids.length + ' 项资产加入「' + collection.name + '」');
    return;
  }
  if (target.dataset.dropSession) return sendAssets(ids, target.dataset.dropSession);
  if (target.dataset.tag) {
    const tag = target.dataset.tag;
    await batchAssets(ids, asset => addAssetTag(asset, tag), '已归入标签「' + tag + '」');
  } else {
    await batchAssets(ids, asset => asset.favorite ? undefined : setFavorite(asset, true), '已收藏');
  }
  if (scope !== collectionScope()) return;
  renderNav();
  renderAssets();
  renderInspector(false);
}

function onlinePlacementHosts(assetIds = null) {
  if (!nativeDragOut) return [];
  const assets = assetIds?.map(id => assetsById.get(id));
  const names = new Set();
  for (const session of state.sessions) {
    if (session.placement !== true || !dccs[session.dcc]) continue;
    if (assets && !assets.every(asset => asset && !fileStates.has(asset.id) && sessionSupportsAsset(session, asset) &&
      (!isTeamAsset(asset) || asset.teamMounted))) continue;
    names.add(dccs[session.dcc].name);
  }
  return [...names];
}

const c4dDropImport = initC4dDropImport({
  asset: id => assetsById.get(id),
  assets: library => assetsByLibrary.get(library) || [],
  session: id => state.sessions.find(item => item.id === id),
  isUsable: asset => !fileStates.has(asset.id) && (!isTeamAsset(asset) || asset.teamMounted),
  supports: (asset, target) => canUseSmartImport(target, asset) || compat.c4d.includes(asset.ext),
  canUseSmartImport,
  scope: collectionScope,
  defaultRenderer: () => smartOptions().renderer,
  readMaxMaterialRenderer: native ? c4dImportPreferences.readMaxMaterialRenderer : null,
  openMaxPreferences: native ? () => new Promise(resolve => {
    showSmartImportSettings('max').addEventListener('close', resolve, {once:true});
  }) : null,
  fileKey: explorerPathKey,
  async queue(asset, sessionId, scene, options) {
    const session = state.sessions.find(item => item.id === sessionId);
    if (!session) throw Error('目标 Cinema 4D 已离线');
    const job = await queueAsset(asset, session, scene, options);
    if (!state.jobs.some(item => item.id === job.id)) state.jobs.unshift(job);
    renderJobCount();
    if (state.view === 'jobs') renderJobs();
    return job;
  },
  notify: toast,
  showJobs: () => setView('jobs'),
  showConnections: () => dccConnections.show(),
  openWeb: openWebsite,
});

const workspaceDrag = initWorkspaceDrag({
  dropSelector: '#collections [data-collection], #new-collection, #main-nav [data-view="favorites"], #sidebar-tags [data-tag], [data-drop-session], [data-team-message-recipient], [data-team-message-overflow]',
  scope: collectionScope,
  allowExternalDrag: nativeDragOut,
  waitForExternalDrag: () => api('wait_asset_drag_exit'),
  draggedIds,
  outgoingHint(ids) {
    const c4dOptions = state.sessions.some(session => ids.some(id => usesC4dSceneDialog(session, assetsById.get(id))));
    const hosts = onlinePlacementHosts(ids).filter(host => !c4dOptions || host !== dccs.c4d.name);
    return [c4dOptions ? '拖到 Cinema 4D 后选择导入选项' : '',
      hosts.length ? '拖到 ' + hosts.join(' / ') + ' 视口放置' : ''].filter(Boolean).join(' · ');
  },
  marked: () => new Set(markedAssets),
  mark(ids) {
    if (ids.size === markedAssets.size && [...ids].every(id => markedAssets.has(id))) return;
    markedAssets.clear();
    for (const id of ids) markedAssets.add(id);
    markedAnchor = null;
    updateMarks();
  },
  async dragOut(assetIds) {
    closeAssetMenu();
    if (!nativeDragOut || !assetIds.length) return;
    const scope = collectionScope();
    const result = await api('start_asset_drag', {assetIds});
    if (result.bridgeRequired) {
      if (scope === collectionScope()) {
        runtimeLog.add(result.bridgeRequired, 'error', 'transfer');
        dccConnections.show(result.bridgeRequired);
      }
      return;
    }
    const messages = [];
    if (result.placement === true) {
      const host = dccs[result.placementHost]?.name || 'DCC';
      messages.push(host + ' 视口已接收。按视口提示调整资产，左键放置。');
    }
    if (result.skipped.length) {
      const first = result.skipped[0];
      const name = assetsById.get(first.id)?.name;
      messages.push('跳过 ' + result.skipped.length + ' 项 · ' + (name ? name + ' · ' : '') + first.error);
    }
    if (result.c4dImport) {
      if (scope !== collectionScope()) throw Error('工作空间已切换，请重新拖动资产');
      const {sessionId, assetIds: reachedIds} = result.c4dImport;
      c4dDropImport.show(reachedIds, sessionId);
      if (messages.length) runtimeLog.add(messages.join(' · '), 'error', 'transfer');
    } else if (messages.length) {
      toast(messages.join(' · '), Boolean(result.skipped.length));
    } else if (result.releasedBeforeStart && assetIds.some(id => assetsById.get(id)?.ext === 'max')) {
      error('文件刚准备好，拖放已结束。请重新拖动，或从资产详情导入。');
    }
  },
  drop: dropAssets,
  onError: error,
});

const assetRecycle = initAssetRecycle({
  api,
  context() {
    if (!native) return null;
    const teamId = team.active ? team.info?.team?.id : null;
    if (team.active && !teamId) return null;
    return {
      scope: collectionScope(),
      epoch: team.epoch,
      workspace: teamId ?? personalWorkspace.id,
      teamId,
      name: teamId ? team.info.team.name : personalWorkspace.name,
    };
  },
  asset: id => assetsById.get(id),
  validateMove(ids) {
    if (ids.includes(editor.id) && (editor.dirty || editor.saving)) throw Error('请先保存资产详情中的编辑');
  },
  async refreshCatalog(context, ids) {
    if (!assetRecycle.current(context)) return;
    if (context.teamId) {
      await team.pending?.catch(() => {});
      if (assetRecycle.current(context)) await refreshTeam();
    } else {
      await refresh();
    }
    if (assetRecycle.current(context) && ids.includes(state.selected) && !selected()) await selectAsset(null);
  },
  notify: toast,
});
const recycleBinButton = $('#open-recycle-bin');
recycleBinButton.classList.toggle('hidden', !native);
recycleBinButton.addEventListener('click', () => {
  closeTopTools(true);
  assetRecycle.openBin();
});
const duplicateReview = initDuplicateReview({
  api,
  context:() => nativeDragOut && !team.active ? collectionScope() : null,
  preview(id,queue) {
    if (!assetsById.has(id)) { toast('资产已变化，请重新检查',true); return; }
    showQuickPreview(id,queue);
  },
  reveal:openAssetSourceInFolder,
  validateMove(ids) {
    if (ids.includes(editor.id) && (editor.dirty || editor.saving)) throw Error('请先保存资产详情中的编辑');
  },
  async refresh(ids) {
    await refresh();
    if (ids.includes(state.selected) && !selected()) await selectAsset(null);
  },
  notify:toast,
});
$('#open-asset-duplicate-review').addEventListener('click', () => {
  closeTopTools(true);
  duplicateReview.show();
});

const assetMenu = $('#asset-menu');
const pinterestLens = $('#pinterest-lens-dialog');
const pinterestLensImage = $('#pinterest-lens-image');
let pinterestLensRequest = 0;
let menuCard = null;
let workspaceMenuActions = null;
let menuView = null;
function closeAssetMenu(restoreFocus = false) {
  assetMenu.classList.add('hidden');
  if (restoreFocus) {
    const anchor = menuCard?.isConnected ? menuCard : menuCard?.matches('.asset-card')
      ? $$('#asset-grid .asset-card').find(card => card.dataset.id === menuCard.dataset.id) : null;
    anchor?.focus({preventScroll:true});
  }
  menuCard = null;
  workspaceMenuActions = null;
  menuView = null;
}

function renderAssetMenuRows(preferredAction) {
  const {sections, context, label, section, query, x, y} = menuView;
  const term = value => value.normalize('NFKC').toLowerCase();
  const terms = term(query.trim()).split(/\s+/).filter(Boolean);
  const submenus = context?.submenus || {};
  const active = terms.length ? [...sections, ...Object.values(submenus).map(group => group.section)]
    : section ? [submenus[section].section] : sections;
  const result = [];
  for (const [name, entries] of active) {
    const matching = terms.length ? entries.filter(([action, , text]) =>
      !action.startsWith('group:') && terms.every(part => term(name + ' ' + text).includes(part))) : entries;
    if (matching.length) result.push([name, matching]);
  }
  const itemCount = result.reduce((count, [, entries]) => count + entries.length, 0);
  // Reserve the header, search and paging rows, including the group dividers.
  const pageSize = Math.max(1, Math.min(12, Math.floor((innerHeight - 105) / 35)));
  const pageCount = Math.max(1, Math.ceil(itemCount / pageSize));
  if (preferredAction) {
    const index = result.flatMap(([,entries]) => entries).findIndex(([action]) => action === preferredAction);
    if (index >= 0) menuView.page = Math.floor(index / pageSize);
  }
  menuView.page = Math.min(menuView.page, pageCount - 1);
  let offset = menuView.page * pageSize;
  let remaining = pageSize;
  const groups = [];
  for (const [name, entries] of result) {
    const visible = entries.slice(offset, offset + remaining);
    offset = Math.max(0, offset - entries.length);
    remaining -= visible.length;
    if (visible.length) groups.push([name, visible]);
    if (!remaining) break;
  }
  const rows = groups.map(([name, entries]) =>
    `<div class="asset-menu-group" role="group"${name ? ` aria-label="${escape(name)}"` : ''}>${
      entries.map(([action, glyph, text, shortcut, disabled]) =>
        `<button type="button" role="menuitem" tabindex="-1" data-action="${escape(action)}" title="${escape(text)}"${
          shortcut ? ` aria-keyshortcuts="${escape(shortcut)}"` : ''}${disabled ? ' disabled' : ''}${
          action.startsWith('group:') ? ' aria-haspopup="menu"' : ''}>${
          icon(glyph)}<span class="asset-menu-label">${escape(text)}</span>${
          shortcut ? `<kbd aria-hidden="true">${escape(shortcut)}</kbd>`
            : action.startsWith('group:') ? icon('chevron', 'asset-menu-chevron') : ''}</button>`).join('')
    }</div>`).join('');
  const items = assetMenu.querySelector('.asset-menu-items');
  items.setAttribute('aria-label', section && !terms.length ? submenus[section].title : label);
  items.innerHTML = rows;
  const subtitle = assetMenu.querySelector('.asset-menu-context span');
  if (subtitle) {
    subtitle.textContent = section && !terms.length ? submenus[section].title : context.name;
    assetMenu.querySelector('[data-menu-back]').hidden = !section;
  }
  assetMenu.querySelector('.asset-menu-empty')?.classList.toggle('hidden', Boolean(rows));
  const pager = assetMenu.querySelector('.asset-menu-pager');
  pager.hidden = pageCount <= 1;
  pager.querySelector('span').textContent = `${menuView.page + 1} / ${pageCount}`;
  pager.querySelector('[data-menu-page="-1"]').disabled = menuView.page === 0;
  pager.querySelector('[data-menu-page="1"]').disabled = menuView.page === pageCount - 1;

  const margin = 6;
  assetMenu.style.left = Math.max(margin, Math.min(x, innerWidth - assetMenu.offsetWidth - margin)) + 'px';
  const top = menuView.top ?? (y + assetMenu.offsetHeight > innerHeight - margin
    && y - assetMenu.offsetHeight >= margin ? y - assetMenu.offsetHeight : y);
  menuView.top = Math.max(margin, Math.min(top, innerHeight - assetMenu.offsetHeight - margin));
  assetMenu.style.top = menuView.top + 'px';
}

function focusAssetMenuItem(action) {
  const items = [...assetMenu.querySelectorAll('[role="menuitem"]:not(:disabled)')];
  (items.find(item => item.dataset.action === action) || items[0])?.focus({preventScroll:true});
}

function showAssetMenu(sections, x, y, label, context) {
  if (!sections.some(([, entries]) => entries.length)) return;
  menuView = {sections, context, label, x, y, query:'', section:'', page:0};
  assetMenu.classList.toggle('has-context', Boolean(context));
  assetMenu.innerHTML = (context ? `<div class="asset-menu-context"><button type="button" data-menu-back hidden aria-label="返回上一级" title="返回上一级">${icon('chevron')}</button>${icon(context.glyph)}<span title="${escape(context.detail)}"></span></div>
    <label class="asset-menu-search">${icon('search')}<input id="asset-menu-search" type="search" placeholder="搜索操作…" aria-label="搜索右键操作" aria-keyshortcuts="/" autocomplete="off" spellcheck="false"></label>` : '') +
    '<div class="asset-menu-items" role="menu"></div>' +
    (context ? '<p class="asset-menu-empty hidden" role="status">没有匹配的操作</p>' : '') +
    '<div class="asset-menu-pager" hidden><button type="button" data-menu-page="-1" aria-label="上一页">上一页</button>' +
    '<span aria-live="polite"></span><button type="button" data-menu-page="1" aria-label="下一页">下一页</button></div>';
  assetMenu.classList.remove('hidden');
  renderAssetMenuRows();
  focusAssetMenuItem();
}

function showWorkspaceActions(actions, x, y, label) {
  const scope = collectionScope();
  const {sections, context, submenus, available} = Array.isArray(actions) ? {sections:[['', actions]]} : actions;
  workspaceMenuActions = [];
  const rows = entries => entries.map(([glyph, name, run, shortcut, disabled]) => {
    if (typeof run === 'string') return ['group:' + run, glyph, name];
    const index = workspaceMenuActions.push(() => {
      if (scope === collectionScope() && (!available || available())) return run();
    }) - 1;
    return ['workspace-action:' + index, glyph, name, shortcut, disabled];
  });
  const menuContext = context && {...context, submenus:Object.fromEntries(Object.entries(submenus || {}).map(
    ([id, [title, entries]]) => [id, {title, section:[title, rows(entries)]}]
  ))};
  showAssetMenu(sections.map(([name, entries]) => [name, rows(entries)]), x, y, label, menuContext);
}

function showOrganizeMenu(event) {
  const collectionRow = event.target.closest('#collections [data-collection]');
  const tagRow = event.target.closest('#sidebar-tags [data-tag]');
  const shortcutRow = event.target.closest('#sidebar-shortcuts .workspace-shortcut-row');
  if (!collectionRow && !tagRow && !shortcutRow) return;
  const entries = [];
  let label;
  if (collectionRow) {
    const collection = state.collections.find(item => item.id === collectionRow.dataset.collection);
    if (!collection) return;
    label = '合集操作';
    entries.push(['stack', '打开合集', () => openCollection(collection.id)],
      ['sliders', '重命名合集…', () => showCollectionDialog('edit', [], collection)],
      ['close', '删除合集…', () => {
        showCollectionDialog('edit', [], collection);
        $('#delete-collection').click();
        $('#delete-collection').focus();
      }]);
  } else if (tagRow) {
    const {tag} = tagRow.dataset;
    label = '标签操作';
    entries.push(['tag', '按此标签筛选', () => { if (state.tag !== tag) tagRow.click(); }]);
    if (native) entries.push(['sliders', '重命名标签…', () => showTagDialog('rename', tag)],
      ['close', '删除标签…', () => showTagDialog('delete', tag)]);
  } else {
    const open = shortcutRow.querySelector('.nav-item');
    const remove = shortcutRow.querySelector('.workspace-shortcut-remove');
    const {pinnedLibrary, pinnedFolder, pinnedFileFolder} = shortcutRow.dataset;
    const folderShortcut = Boolean(pinnedLibrary || pinnedFileFolder);
    label = folderShortcut ? '快速访问操作' : '已保存搜索操作';
    if (!open.disabled) {
      let action = '运行搜索';
      if (pinnedFileFolder) action = '打开文件夹';
      else if (pinnedLibrary) action = !fileWorkspace.hidden && !fileAssetWorkspaceActive ? '在文件列表中打开' : '在资产库中打开';
      entries.push([folderShortcut ? 'folder' : 'search', action, () => open.click()]);
    }
    if (folderShortcut && !open.disabled) {
      if (pinnedLibrary) entries.push(['locate', '在文件夹树中定位', () => locatePinnedFolder(pinnedLibrary, pinnedFolder)]);
      const library = state.libraries.find(item => item.id === pinnedLibrary);
      const diskPath = pinnedFileFolder || library && diskFolderPath(library, pinnedFolder);
      if (diskPath) {
        if (native) entries.push(['drag-out', '在文件管理器中显示', () => api('open_folder_location', {path:diskPath})]);
        entries.push(['link', '复制文件夹路径', () => copyFolderPath({diskPath})]);
      }
    }
    entries.push(['close', folderShortcut ? '取消固定' : '删除已保存搜索', () => remove.click()]);
  }
  event.preventDefault();
  closeAssetMenu();
  menuCard = collectionRow || tagRow || shortcutRow.querySelector('button:not(:disabled)');
  const rect = menuCard.getBoundingClientRect();
  showWorkspaceActions(entries,
    event.clientX || rect.left + 8, event.clientY || rect.bottom, label);
}

for (const organizePane of $$('.sidebar-organize-content')) {
  organizePane.addEventListener('contextmenu', showOrganizeMenu);
  organizePane.addEventListener('keydown', event => {
    if (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10') showOrganizeMenu(event);
  });
}

function showJobMenu(event) {
  const row = event.target.closest('.job-row[data-job-id]');
  if (!row || $('dialog[open]')) return;
  event.preventDefault();
  closeAssetMenu();
  menuCard = row;
  const rect = row.getBoundingClientRect();
  showAssetMenu([['', [['locate-job-source', 'locate', '定位素材']]]],
    event.clientX || rect.left + 8, event.clientY || rect.top + 8, '导入任务操作');
}

function showTeamAvatarMenu(event) {
  if (!teamAssetMessages.pokesEnabled() || $('dialog[open]')) return;
  const avatar = event.target.closest('[data-team-member-avatar]');
  const member = team.online.find(item => item.id === avatar?.dataset.teamMemberAvatar && !item.self);
  if (!member) return;
  event.preventDefault();
  closeAssetMenu();
  menuCard = avatar;
  const epoch = team.epoch;
  const rect = avatar.getBoundingClientRect();
  showWorkspaceActions([['mail', '拍一拍', async () => {
    if (epoch === team.epoch && await teamAssetMessages.poke(member)) animateTeamAvatar(member.id);
  }]], event.clientX || rect.left + 6, event.clientY || rect.bottom, '团队成员操作');
}

function supportsPinterestLens(asset) {
  return native && asset?.path && !asset.demo && (!isTeamAsset(asset) || asset.teamMounted)
    && !fileStates.has(asset.id) && ['jpg', 'jpeg', 'png', 'webp'].includes(asset.ext.toLowerCase());
}

function showPinterestLens(asset) {
  if (!supportsPinterestLens(asset)) return;
  const current = ++pinterestLensRequest;
  const path = $('#pinterest-lens-path');
  path.value = asset.path;
  path.title = asset.path;
  $('#pinterest-lens-status').textContent = '';
  pinterestLensImage.classList.add('hidden');
  pinterestLensImage.removeAttribute('src');
  openDialog('#pinterest-lens-dialog');
  Promise.resolve(thumbCache.get(asset.id) || readThumbnail(asset, 512, false)).then(url => {
    if (url && current === pinterestLensRequest && pinterestLens.open) {
      pinterestLensImage.src = url;
      pinterestLensImage.classList.remove('hidden');
    }
  }).catch(() => {});
}

pinterestLens.addEventListener('close', () => {
  pinterestLensRequest++;
  pinterestLensImage.removeAttribute('src');
});
$('#pinterest-lens-open').addEventListener('click', async event => {
  const button = event.currentTarget;
  const current = pinterestLensRequest;
  const status = $('#pinterest-lens-status');
  button.disabled = true;
  try {
    await copyWorkspaceText($('#pinterest-lens-path').value);
    if (current !== pinterestLensRequest || !pinterestLens.open) return;
    await api('open_external_url', {url:'https://www.pinterest.com/'});
    if (current === pinterestLensRequest && pinterestLens.open) status.textContent = '路径已复制。请在 Pinterest 的图片上传窗口粘贴。';
  } catch (failure) {
    if (current === pinterestLensRequest && pinterestLens.open) status.textContent = String(failure?.message || failure);
  } finally { button.disabled = false; }
});

$('#online-members').addEventListener('contextmenu', showTeamAvatarMenu);
$('#online-members').addEventListener('keydown', event => {
  if (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10') showTeamAvatarMenu(event);
});

jobList.addEventListener('contextmenu', showJobMenu);
jobList.addEventListener('keydown', event => {
  if (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10') showJobMenu(event);
});

function showAssetCardMenu(event) {
  const card = event.target.closest('.asset-card');
  if (!card || $('dialog[open]')) return;
  const asset = assetsById.get(card.dataset.id);
  if (!asset) return;
  event.preventDefault();
  closeAssetMenu();
  menuCard = card;
  const ids = draggedIds(asset.id);
  const local = native && (!isTeamAsset(asset) || asset.teamMounted);
  const preview = [['preview', asset.kind === 'video' ? 'play' : 'eye', '快速预览', 'Space']];
  if (ids.length === 1 && assetRenderSequencePath(asset)) {
    preview.push(['inspect-render-sequence','stack','检查渲染序列…']);
  }
  if (native && ids.length === 1 && asset.ext === 'exr' && explorerAssetFile(asset)) {
    preview.push(['exr-channels','compare','EXR 通道对照…']);
  }
  const organize = [
    ['collect', 'stack', '加入合集'],
  ];
  organize.push(['favorite', 'star', asset.favorite ? '取消收藏' : '收藏资产']);
  if (ids.length === 1) organize.push(['set-favorite-expiry','clock','收藏期限与项目…']);
  const files = [];
  const covers = [];
  const send = [];
  const remove = [];
  const sourceInfo = [];
  const selection = ids.map(id => assetsById.get(id));
  if (selection.some(asset => assetFilename(asset))) sourceInfo.push(['copy-source-names','copy','复制原文件名']);
  if (selection.some(explorerAssetFile)) {
    sourceInfo.push(['copy-source-path','copy','复制原件路径','Ctrl+Shift+C'],
      ...explorerPathFormats.map(([format,label]) => ['copy-source-path:' + format,'copy',label]));
  }

  if (ids.length >= 2 && ids.length <= 4) preview.push(['compare', 'compare', '并排对比']);
  preview.push(['return-marker','pin',currentAssetBrowse()?.marker?.id === asset.id ? '清除返回标记' : '设为返回标记']);
  if (indexedAssetFolder(asset)) preview.push(['jump-folder', 'locate', '跳转到文件夹']);
  if (local && !fileStates.has(asset.id)) {
    if (nativeDragOut && explorerAssetFile(asset)) preview.push(['file-workspace-reveal', 'locate', '定位原文件']);
    preview.push(['reveal', 'folder', '在系统资源管理器中显示']);
  }
  if (ids.length === 1 && supportsPinterestLens(asset)) preview.push(['pinterest-lens', 'search', 'Pinterest 以图找图…']);
  if (ids.length > 1) organize.push(['batch', 'sliders', '批量整理']);
  if (native) {
    organize.push(['asset-ai', 'sparkles', 'AI 自动整理…']);
    files.push(['copy', 'copy', '复制到文件夹…'], ['check', 'check', '检查文件']);
    covers.push(['thumbnails', 'picture', '生成缩略图…']);
  }
  if (local) {
    covers.push(['cover', 'picture', '选择封面…'], ['cover-screenshot', 'camera', '截图作为封面…']);
    if (customCovers.has(asset.id)) covers.push(['cover-reset', 'refresh', '恢复自动封面']);
    covers.push(['versions', 'clock', '文件版本…']);
    if (fileStates.has(asset.id) && !isTeamAsset(asset)) files.push(['relink', 'link', '重新关联文件…']);
    if (nativeDragOut && ids.length === 1 && asset.ext === 'gltf' && !isTeamAsset(asset) && explorerAssetFile(asset)) {
      files.push(['project-dependencies', 'link', '检查与替换 glTF 依赖…']);
    }
  }
  if (local && !fileStates.has(asset.id)) {
    if (asset.ext === 'max') {
      send.push(['c4d-project:direct', 'download', '直接解析 MAX 并保存 C4D…']);
      if (nativeDragOut) send.push(['c4d-project:application', 'download', '调用 3ds Max 保存 C4D…']);
    } else if (asset.ext === 'blend') {
      send.push(['c4d-project:application', 'download', '调用 Blender 保存 C4D…']);
    }
  }
  for (const session of isTeamAsset(asset) && !asset.teamMounted ? [] : state.sessions) {
    const smart = canUseSmartImport(session, asset);
    if (smart || sessionSupportsAsset(session, asset)) {
      send.push(['send:' + session.id, 'drag-out', (smart ? '智能导入到 ' : '导入到 ') + (session.label || dccs[session.dcc]?.name || session.dcc)]);
    }
  }
  if (native) {
    remove.push(['recycle', 'trash', '移到回收站']);
    if (ids.every(id => {
      const item = assetsById.get(id);
      return item?.path && !item.demo && (!isTeamAsset(item) ||
        (item.teamMounted && state.libraries.some(library => library.id === item.libraryId && library.watching)));
    })) remove.push(['delete-source', 'trash', '永久删除源文件…']);
  }
  const rect = card.getBoundingClientRect();
  const x = event.clientX || rect.left + 8;
  const y = event.clientY || rect.top + 8;
  const other = [['group:files', 'notes', '文件与封面']];
  if (send.length) other.push(['group:dcc', 'drag-out', 'DCC 导入']);
  if (!files.length && !covers.length) other.shift();
  if (sourceInfo.length) other.push(['group:copy-source','copy','复制原件信息']);
  showAssetMenu([['预览与定位', preview], ['整理', organize], ['更多操作', other], ['删除', remove]], x, y, '资产操作', {
    name:ids.length > 1 ? `已选 ${ids.length} 项资产` : asset.name,
    detail:ids.length > 1 ? '' : [asset.name, asset.path || asset.relativePath].filter(Boolean).join('\n'),
    glyph:ids.length > 1 ? 'stack' : kindIcons[assetTypePreferences.effectiveKind(asset)] || 'box',
    submenus:{
      files:{title:'文件与封面', section:['文件与封面', [...files, ...covers]]},
      dcc:{title:'DCC 导入', section:['DCC 导入', send]},
      'copy-source':{title:'复制原件信息',section:['复制原件信息',sourceInfo]},
    },
  });
}
$('#asset-grid').addEventListener('contextmenu', showAssetCardMenu);
$('#asset-grid').addEventListener('keydown', event => {
  if (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10') showAssetCardMenu(event);
});
function showWorkspaceMenu(event) {
  if (!assetWorkspaceVisible() || !appRoot.contains(event.target) || event.defaultPrevented ||
      event.target.closest('input, textarea, [contenteditable="true"]')) return;
  event.preventDefault();
  if (!event.target.closest('.main-content') || $('dialog[open]')) return;
  closeAssetMenu();
  const entries = [['refresh-workspace', 'refresh', '刷新']];
  if (native && isAssetView()) entries.push(['thumbnails-workspace', 'picture', '生成缩略图…']);
  const rect = menuCard?.getBoundingClientRect();
  showAssetMenu([['', entries]], event.clientX || (rect ? rect.left + 8 : 0), event.clientY || (rect ? rect.top + 8 : 0),
    '工作台操作');
}
document.addEventListener('contextmenu', showWorkspaceMenu);
assetMenu.addEventListener('click', event => {
  if (event.target.closest('[data-menu-back]')) return showAssetMenuSection('');
  const pager = event.target.closest('[data-menu-page]');
  if (pager) {
    menuView.page += Number(pager.dataset.menuPage);
    renderAssetMenuRows();
    focusAssetMenuItem();
    return;
  }
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (action?.startsWith('group:')) return showAssetMenuSection(action.slice(6));
  if (action === 'locate-job-source') {
    const jobId = menuCard?.dataset.jobId;
    closeAssetMenu(true);
    if (jobId) locateJobSource(jobId).catch(error);
    return;
  }
  if (action?.startsWith('workspace-action:')) {
    const run = workspaceMenuActions?.[Number(action.slice('workspace-action:'.length))];
    closeAssetMenu(true);
    if (run) Promise.resolve().then(run).catch(error);
    return;
  }
  if (action === 'refresh-workspace') {
    closeAssetMenu(true);
    refreshCurrentWorkspace();
    return;
  }
  if (action === 'thumbnails-workspace') {
    closeAssetMenu(true);
    showThumbnailSettings([...markedAssets]);
    return;
  }
  const id = menuCard?.dataset.id;
  if (!action || !id) return;
  closeAssetMenu(true);
  if (action === 'preview') showQuickPreview(id);
  else if (action === 'set-favorite-expiry') favoriteExpiry.show(assetsById.get(id));
  else if (action === 'return-marker') setAssetBrowseMarker(id);
  else if (action === 'pinterest-lens') showPinterestLens(assetsById.get(id));
  else if (action === 'jump-folder') jumpToIndexedAsset(id).catch(error);
  else if (action === 'collect') showCollectionDialog('add', draggedIds(id));
  else if (action === 'compare') compareAssets(draggedIds(id));
  else if (action === 'batch') showBatchMetadata(draggedIds(id));
  else if (action === 'asset-ai') assetAI.show(draggedIds(id));
  else if (action === 'thumbnails') showThumbnailSettings(draggedIds(id));
  else if (action === 'copy-source-names') copyAssetOriginals(draggedIds(id),{names:true}).catch(error);
  else if (action === 'copy-source-path' || action.startsWith('copy-source-path:'))
    copyAssetOriginals(draggedIds(id),{format:action.split(':')[1]}).catch(error);
  else if (action === 'copy') copyFiles(draggedIds(id)).catch(error);
  else if (action === 'recycle') assetRecycle.confirm(draggedIds(id));
  else if (action === 'delete-source') assetRecycle.confirm(draggedIds(id), 'delete');
  else if (action === 'check') checkFiles(draggedIds(id)).catch(error);
  else if (action === 'relink') showRelinkSuggestions(id).catch(error);
  else if (action === 'inspect-render-sequence') {
    const path = assetRenderSequencePath(assetsById.get(id));
    if (path && draggedIds(id).length === 1) void renderSequenceViewer.show({path,isDirectory:false});
  }
  else if (action === 'exr-channels') {
    const asset = assetsById.get(id);
    if (asset) void exrChannelViewer.show({id,name:asset.name});
  }
  else if (action === 'project-dependencies') {
    const source = explorerAssetFile(assetsById.get(id));
    if (source) void projectDependencies.show(source.path);
  }
  else if (action === 'cover') changeCover(id, false).catch(error);
  else if (action === 'cover-screenshot' && assetsById.has(id)) screenshotCover.show(assetsById.get(id));
  else if (action === 'cover-reset') changeCover(id, true).catch(error);
  else if (action === 'versions') showVersions(id).catch(error);
  else if (action === 'favorite') favorite(id).catch(error);
  else if (action === 'file-workspace-reveal') openAssetSourceInFolder(id).catch(error);
  else if (action === 'reveal') api('reveal_asset', {id}).catch(error);
  else if (action.startsWith('c4d-project:')) queueC4dProject(assetsById.get(id), action.slice('c4d-project:'.length)).catch(error);
  else if (action.startsWith('send:')) sendAssets(draggedIds(id), action.slice(5)).catch(error);
});
function showAssetMenuSection(section) {
  const prior = menuView.section;
  Object.assign(menuView, {section, query:'', page:0});
  assetMenu.querySelector('#asset-menu-search').value = '';
  const returningTo = section ? undefined : 'group:' + prior;
  renderAssetMenuRows(returningTo);
  focusAssetMenuItem(returningTo);
}
function filterAssetMenu(value) {
  Object.assign(menuView, {query:value, page:0});
  renderAssetMenuRows();
}
assetMenu.addEventListener('input', event => {
  if (event.target.id === 'asset-menu-search') filterAssetMenu(event.target.value);
});
assetMenu.addEventListener('keydown', event => {
  if (event.isComposing || !menuView) return;
  const search = assetMenu.querySelector('#asset-menu-search');
  const isSearch = event.target === search;
  if (event.key === 'Escape' && menuView.section && !menuView.query ||
      event.key === 'ArrowLeft' && menuView.section && !isSearch) {
    event.preventDefault();
    showAssetMenuSection('');
    return;
  }
  if (search && event.key === 'Tab' && event.shiftKey && !isSearch) {
    event.preventDefault();
    search.focus();
    return;
  }
  if (isSearch && event.key === 'Tab' && !event.shiftKey && assetMenu.querySelector('[role="menuitem"]')) {
    event.preventDefault();
    focusAssetMenuItem();
    return;
  }
  if (['Escape', 'Tab'].includes(event.key)) {
    if (event.key === 'Escape') event.preventDefault();
    closeAssetMenu(true);
    return;
  }
  const choice = event.target.dataset.action;
  if (event.key === 'ArrowRight' && choice?.startsWith('group:')) {
    event.preventDefault();
    showAssetMenuSection(choice.slice(6));
    return;
  }
  if (event.key === 'PageUp' || event.key === 'PageDown') {
    event.preventDefault();
    assetMenu.querySelector(`[data-menu-page="${event.key === 'PageDown' ? 1 : -1}"]:not(:disabled)`)?.click();
    return;
  }
  if (search && !isSearch && !event.altKey && !event.ctrlKey && !event.metaKey && event.key.length === 1 && event.key !== ' ') {
    event.preventDefault();
    search.focus();
    if (event.key !== '/') {
      search.value += event.key;
      filterAssetMenu(search.value);
    }
    return;
  }
  const steps = ['ArrowUp', 'ArrowDown'];
  if (!steps.includes(event.key) && (isSearch || !['Home', 'End'].includes(event.key))) return;
  event.preventDefault();
  const entries = [...assetMenu.querySelectorAll('[role="menuitem"]:not([hidden]):not(:disabled)')];
  if (!entries.length) return;
  const index = entries.indexOf(document.activeElement);
  const next = event.key === 'Home' || index < 0 && event.key === 'ArrowDown' ? 0
    : event.key === 'End' || index < 0 ? entries.length - 1
    : (index + (event.key === 'ArrowUp' ? -1 : 1) + entries.length) % entries.length;
  entries[next].focus({preventScroll:true});
});
document.addEventListener('pointerdown', event => {
  if (!assetMenu.contains(event.target)) closeAssetMenu();
});
window.addEventListener('blur', () => closeAssetMenu());
window.addEventListener('resize', () => {
  if (menuView) closeAssetMenu(true);
});

let ingestBusy = false;
const filesOverlay = $('#files-drop-overlay');
const filesLabel = $('#files-drop-label');
const teamDropDialog = $('#team-drop-dialog');
let teamDropDraft = null;

async function linkTeamFolders(paths, navigate = true) {
  if (!team.active || ingestBusy || !paths.length) return;
  const scope = collectionScope();
  const epoch = team.epoch;
  const sameWorkspace = () => team.active && team.epoch === epoch && scope === collectionScope();
  const previousLibrary = state.library;
  const location = importLocation();
  const clearedLocation = importLocation(null, '');
  const dialog = $('#import-dialog');
  const status = $('#team-link-status');
  ingestBusy = true;
  updateImportSubmit();
  if (dialog.open) {
    status.textContent = '正在链接共享文件夹…';
    status.classList.remove('hidden');
  } else {
    filesLabel.textContent = '正在链接共享文件夹…';
    filesOverlay.classList.remove('hidden');
  }
  try {
    const result = await api('team_link_folders', {paths});
    const linked = result.linked + result.existing;
    const merged = mergedTeamFolderMap(result.mergedLibraries);
    let pending = Boolean(result.indexPending);
    if (!sameWorkspace()) return;
    if (linked) {
      const wasAtOriginalLocation = location === importLocation();
      const removals = team.removedFolders;
      const rebasedRemovals = removals.some(rule => merged.has(rule.libraryId)) ? removals.map(rule => {
        const target = rebaseMergedTeamFolder(merged, rule.libraryId, rule.path);
        return target ? {libraryId:target.libraryId, path:target.folder} : rule;
      }) : removals;
      const rules = restoreLinkedTeamFolders(rebasedRemovals, result.folders, team.allLibraries);
      const restoredLocally = rules !== team.removedFolders;
      if (restoredLocally) setLocalTeamFolderRules(rules);
      workspaceNavigation.consolidateTeamFolders(scope, merged);
      await refreshTeam(true).catch(() => {
        pending = true;
        if (restoredLocally && sameWorkspace() && team.catalog) {
          refreshVisibleTeamCatalog();
          renderNav();
          renderAssets();
        }
      });
      if (!sameWorkspace()) return;
      const refreshedLocation = importLocation();
      const locationWasCleared = wasAtOriginalLocation && merged.has(previousLibrary) && clearedLocation === refreshedLocation;
      if (navigate && (location === refreshedLocation || locationWasCleared) && result.folders.length === 1) {
        const {libraryId, folder} = result.folders[0];
        openFolder(libraryId, folder);
      }
    }
    const report = [];
    if (result.linked) report.push(`已链接 ${result.linked} 个文件夹`);
    if (result.existing) report.push(`${result.existing} 个文件夹已链接`);
    if (merged.size) report.push(`已合并 ${merged.size} 个原有入口`);
    if (result.failed) report.push(`${result.failed} 个路径无法链接`);
    if (pending && linked) report.push('等待 NAS 索引同步');
    const message = (report.join(' · ') || '没有可链接的文件夹') + (result.errors?.length ? ' · ' + result.errors[0] : '');
    if (dialog.open) {
      if (linked && !result.failed) dialog.close();
      else status.textContent = message;
    }
    toast(message, Boolean(result.failed || !linked));
    return merged;
  } catch (failure) {
    if (sameWorkspace()) {
      if (dialog.open) status.textContent = String(failure?.message || failure);
      else error(failure);
    }
  } finally {
    ingestBusy = false;
    updateImportSubmit();
    filesOverlay.classList.add('hidden');
  }
}

function teamDropTarget() {
  return teamDropDraft?.targets[Number($('#team-drop-target').value)];
}

function updateTeamDropActions() {
  if (!teamDropDraft) return;
  const target = teamDropTarget();
  const {files, folders} = teamDropDraft;
  $('#team-drop-import').disabled = !target;
  $('#team-drop-link').disabled = Boolean(files.length && !target);
  const copy = target ? `复制到「${target.label}」` : '复制到选定的团队目录';
  $('#team-drop-import-detail').textContent =
    `${copy}，会占用 NAS 空间。团队成员可以访问副本。${folders.length ? '保留子目录结构。' : ''}`;
}

function showTeamDropChoice(draft) {
  teamDropDraft = draft;
  const {files, folders, targets, preferred} = draft;
  const target = $('#team-drop-target');
  target.replaceChildren(new Option('请选择团队文件夹', '-1'), ...targets.map((item, index) => new Option(item.label, index)));
  target.value = String(preferred);
  $('#team-drop-target-field').classList.toggle('hidden', !targets.length || targets.length === 1 && preferred === 0);
  $('#team-drop-link').classList.toggle('hidden', !folders.length);
  $('#team-drop-title').textContent = folders.length ? '选择文件夹的导入方式' : '确认导入团队素材';
  $('#team-drop-summary').textContent = folders.length
    ? `已选 ${folders.length} 个文件夹。${files.length ? `另有 ${files.length} 个文件会复制到所选团队目录。` : ''}`
    : `已选 ${files.length} 个文件。`;
  $('#team-drop-status').textContent = targets.length ? '' : '导入前，请先链接一个可写入的 NAS 文件夹。';
  updateTeamDropActions();
  teamDropDialog.showModal();
  (preferred < 0 && targets.length ? target : teamDropDialog.querySelector('.modal-footer .close-modal'))?.focus();
}

async function importTeamDrop(paths, target, scope) {
  if (!target || !paths.length || scope !== collectionScope() || ingestBusy) return;
  ingestBusy = true;
  filesLabel.textContent = '正在导入团队素材…';
  filesOverlay.classList.remove('hidden');
  try {
    const result = await api('team_import_paths', {
      teamId:team.info.team.id, libraryId:target.libraryId, folder:target.folder, paths,
    });
    if (scope !== collectionScope()) return;
    const report = [];
    if (result.copied) report.push(`已导入 ${result.copied} 个文件`);
    if (result.directoriesCreated) report.push(`已添加 ${result.directoriesCreated} 个文件夹`);
    if (result.existing) report.push(`${result.existing} 个文件已在目标位置`);
    if (result.duplicates) report.push(duplicateImportMessage(result));
    const skipped = result.skipped - (result.duplicates || 0);
    if (skipped > 0) report.push(`跳过 ${skipped} 项`);
    if (result.conflicts) report.push(`${result.conflicts} 项同名冲突`);
    if (result.failed) report.push(`${result.failed} 项导入失败`);
    if (result.indexPending) report.push('等待 NAS 索引同步');
    toast((report.join(' · ') || '没有可导入的素材') + (result.errors?.length ? ' · ' + result.errors[0] : ''), Boolean(result.failed || result.conflicts));
    if (result.copied || result.existing || result.directoriesCreated) await refreshTeam(true).catch(() => {});
  } finally {
    ingestBusy = false;
    filesOverlay.classList.add('hidden');
  }
}

async function handleTeamDrop(paths, {fromPicker = false} = {}) {
  if (!team.active || ingestBusy) return;
  const scope = collectionScope();
  ingestBusy = true;
  updateImportSubmit();
  if (fromPicker) $('#team-link-status').classList.add('hidden');
  let result;
  try { result = await api('classify_team_drop', {paths}); }
  finally {
    ingestBusy = false;
    updateImportSubmit();
  }
  if (scope !== collectionScope() || fromPicker && !$('#import-dialog').open) return;
  const {files, folders, errors, localPaths} = result;
  if (errors.length) {
    if (fromPicker) {
      const status = $('#team-link-status');
      status.textContent = errors[0];
      status.classList.remove('hidden');
    } else toast(errors[0], true);
  }
  if (!files.length && !folders.length) return;
  const library = currentLibrary();
  const targets = state.libraries.filter(item => item.watching && item.path).map(item => ({libraryId:item.id, folder:'', label:item.name}));
  let preferred = -1;
  if (library?.watching && library.path) {
    preferred = targets.findIndex(target => target.libraryId === library.id);
    if (state.folder) {
      targets.unshift({libraryId:library.id, folder:state.folder, label:`${library.name} / ${state.folder}`});
      preferred = 0;
    }
  } else if (!library && targets.length === 1) preferred = 0;
  if (!folders.length && !fromPicker && preferred >= 0 && localPaths?.length === 0) {
    return importTeamDrop(files, targets[preferred], scope);
  }
  if (!folders.length && !targets.length) return toast('请先打开可写入的团队文件夹，再拖入素材', true);
  showTeamDropChoice({scope, files, folders, targets, preferred, fromPicker, localPaths});
}

$('#team-drop-target').addEventListener('change', updateTeamDropActions);
teamDropDialog.addEventListener('close', () => { if (!teamDropDialog.open) teamDropDraft = null; });
$('#team-drop-import').addEventListener('click', () => {
  if (!teamDropDraft) return;
  const {files, folders, scope, fromPicker} = teamDropDraft;
  const target = teamDropTarget();
  teamDropDialog.close();
  if (fromPicker) $('#import-dialog').close();
  importTeamDrop([...folders, ...files], target, scope).catch(error);
});
$('#team-drop-link').addEventListener('click', async () => {
  if (!teamDropDraft) return;
  const {files, folders, scope, localPaths} = teamDropDraft;
  if (folders.length && folders.every(folder => localPaths?.includes(folder))) {
    $('#team-drop-status').textContent = '团队成员看不到本地磁盘上的文件夹。可以选择「导入素材」，将副本保存到团队 NAS。';
    return;
  }
  const target = teamDropTarget();
  teamDropDialog.close();
  if (scope !== collectionScope()) return;
  const merged = await linkTeamFolders(folders, !files.length);
  const rebased = merged && target && rebaseMergedTeamFolder(merged, target.libraryId, target.folder);
  if (files.length) await importTeamDrop(files, rebased ? {...target, ...rebased} : target, scope).catch(error);
});

async function onFileDrop({payload}) {
  if (!fileWorkspace.hidden) {
    if (!$('dialog[open]')) await explorerFileDrop?.handleNative(payload);
    return;
  }
  if (workspaceDrag.isDraggingOut() || $('dialog[open]:not(#import-dialog)')) return;
  const {type, paths} = payload;
  if (type === 'leave' && !ingestBusy) filesOverlay.classList.add('hidden');
  if (type === 'enter' && !ingestBusy && paths?.length) {
    videoHover?.stop();
    filesLabel.textContent = team.active ? '放下以导入素材或链接文件夹' : '放下文件或文件夹，添加到本地资产库';
    filesOverlay.classList.remove('hidden');
  }
  if (type !== 'drop' || !paths?.length || ingestBusy) return;
  filesOverlay.classList.add('hidden');
  if (team.active) return handleTeamDrop(paths);
  return ingestLocalPaths(paths);
}

async function ingestLocalPaths(paths) {
  if (ingestBusy) return;
  const scope = collectionScope();
  const libraryId = state.library;
  ingestBusy = true;
  filesLabel.textContent = '正在索引拖入的资产…';
  filesOverlay.classList.remove('hidden');
  try {
    const result = await api('ingest_drop', {paths, libraryId});
    if (scope === collectionScope() && (result.found || result.libraries.length)) {
      await refresh();
      if (scope === collectionScope() && !libraryId && result.libraries.length === 1 && !state.library && !state.collection) {
        openFolder(result.libraries[0].id);
      }
    }
    const skipped = result.skipped ? ' · 跳过 ' + result.skipped + ' 个不支持或重复的路径' : '';
    const duplicateMessage = duplicateImportMessage(result);
    const failed = result.failed ? ' · ' + result.failed + ' 个路径读取失败' : '';
    const folders = result.libraries.length ? ' · ' + result.libraries.length + ' 个文件夹' : '';
    toast('已索引 ' + result.found + ' 项' + folders + (duplicateMessage ? ' · ' + duplicateMessage : '') + skipped + failed +
      (result.errors?.length ? ' · ' + result.errors[0] : ''), Boolean(result.failed));
  } finally {
    ingestBusy = false;
    filesOverlay.classList.add('hidden');
  }
}

if (native) {
  window.__TAURI__.webview.getCurrentWebview().onDragDropEvent(event => onFileDrop(event).catch(error)).catch(error);
  window.__TAURI__.event.listen('nexus-personal-catalog-changed', ({payload}) => {
    if (!assetCatalogReady || team.active) return;
    void assetCatalogReady.then(() => {
      if (team.active) return;
      if (payload) {
        const {libraryId,from,to} = payload;
        workspaceNavigation.relocateFolder(libraryId,from,to);
        folderAppearance.move(libraryId,from,to);
      }
      return refresh();
    }).catch(error);
  }).catch(error);
  window.__TAURI__.event.listen('nexus-team-catalog-changed', ({payload}) => {
    if (!team.active || team.info?.team.id !== payload) return;
    void refreshTeam(true).catch(error);
  }).catch(error);
  window.__TAURI__.event.listen('drop-ingest-progress', ({payload}) => {
    if (ingestBusy) filesLabel.textContent = '正在索引 · 已处理 ' + payload + ' 项资产';
  }).catch(error);
  window.__TAURI__.event.listen('team-import-progress', ({payload}) => {
    if (ingestBusy) filesLabel.textContent = '正在导入团队素材 · 已处理 ' + payload + ' 个文件';
  }).catch(error);
}

const workspaceLayout = nativeDragOut ? null : initWorkspaceLayout(libraryPreferences);
if (nativeDragOut) {
  $('#workspace-layout-presets').remove();
  $('#workspace-layout-presets-dialog').remove();
} else initWorkspaceLayoutPresets({
  preferences:libraryPreferences, scope:libraryScope, closeMenu:() => closeTopTools(true),
  enabled:() => fileWorkspace.hidden && isAssetView() && Boolean(workspaceLayout),
  capture(includeSearch) {
    return {panels:workspaceLayout.snapshot(),view:state.layout,fit:state.thumbnailFit,density:state.density,zoom:state.gridZoom,
      ...(includeSearch ? {search:{query:assetSearchInput.value.slice(0,1024),scope:state.searchScope,
        expanded:assetSearchToggle.getAttribute('aria-expanded') === 'true'}} : {})};
  },
  apply(preset) {
    if (!Object.hasOwn(assetViewButtons,preset.view) || !['compact','normal','large'].includes(preset.density) ||
        !['contain','cover','scale-down'].includes(preset.fit)) throw Error('此布局的显示设置无效');
    const zoom = Number.isFinite(preset.zoom) && preset.zoom >= gridZoomLimits.min && preset.zoom <= gridZoomLimits.max ? preset.zoom : 0;
    workspaceLayout.applySnapshot(preset.panels);
    libraryPreferences.setItem(assetLayoutKey,preset.view);
    libraryPreferences.setItem(assetThumbnailFitKey,preset.fit);
    libraryPreferences.setItem('nexus-grid-density',preset.density);
    if (zoom) libraryPreferences.setItem(gridZoomKey,String(zoom));
    else libraryPreferences.removeItem(gridZoomKey);
    Object.assign(state,{layout:preset.view,density:preset.density,thumbnailFit:preset.fit,gridZoom:zoom});
    if (typeof preset.search?.query === 'string' && preset.search.query.length <= 1024) {
      assetSearchInput.value = preset.search.query;
      state.search = preset.search.query.trim().toLowerCase().replaceAll('\\','/');
      state.searchScope = normalizeAssetSearchScope(preset.search.scope,state.library);
      state.limit = 60;
      state.assetWindowAnchor = null;
      setAssetSearchExpanded(preset.search.expanded === true);
    }
    renderAssets();
  },
  notify:toast,
});
const sidebarZones = initSidebarZones(libraryPreferences);
const fileLocalShortcuts = $('#file-local-shortcuts');
fileTeamOrganizer = initFileTeamOrganizer({
  root:fileAssetDock,
  request:api,
  networkPaths:paths => invoke('search_network_paths',{paths}),
  resolvePath:resolveMaterialFavoritePath,
  getDirectory:() => localExplorer.getCurrentDirectory(),
  loadCollections:loadFileCollections,
  updateCollectionSelection:renderFileCollectionSelection,
  selectedFile() {
    if (fileMaterialFavorites?.isVisible()) {
      const entry = fileMaterialFavorites.getSelectedEntry();
      return entry?.path ? entry : null;
    }
    const entries = localExplorer.getSelectedEntries();
    return entries.length === 1 && !entries[0].isDirectory ? entries[0] : null;
  },
  openFolder:async path => localExplorer.openPath(await workspaceNetworkPath(path,true)),
  async revealFile(path) {
    const source = await workspaceNetworkPath(path,true);
    const directory = assetSourceDirectory(source);
    const result = await localExplorer.revealSources([source],{directory,lead:source,keepTabs:true});
    if (result?.count) fileMaterialToolbar?.setFavorites(false);
    else toast('当前目录中未找到这个文件',true);
  },
  notify:toast,
});
if (nativeDragOut) {
  setInterval(() => {
    if (!fileAssetDock.hidden && !document.hidden) void fileTeamOrganizer.refresh();
    if ($('#team-dialog').open && !document.hidden) void refreshFileTeamControls();
  },10000);
  setInterval(syncConfiguredFileThumbnailCache,fileTeamThumbnailCacheInterval);
  document.addEventListener('visibilitychange',() => void syncConfiguredFileThumbnailCache());
}

if (nativeDragOut) {
  fileMaterialVideo = initFileMaterialVideo({
    root:fileWorkspace,
    async getSource(path) {
      if (fileMaterialFavorites?.isVisible()) {
        path = await workspaceNetworkPath(path,true);
        if (!/^[a-z]:[\\/]/i.test(path)) return null;
      }
      return prepareFileVideoSource(path);
    },
    getMetadataSource:path => invoke('local_explorer_video_thumbnail_source',{path}),
    getSurface(target) {
      const thumb = target.closest('.file-material-favorite-preview');
      const entry = thumb && fileMaterialFavorites?.entryForElement(thumb);
      return entry ? {thumb,entry} : null;
    },
    isActive:() => !fileWorkspace.hidden && !fileAssetWorkspace.hidden,
  });
  fileMaterialFavorites = initFileMaterialFavorites({
    host:$('#file-material-favorites-page'),
    organizer:fileTeamOrganizer,
    loadLegacy:readLegacyMaterialFavorites,
    readThumbnail:readMaterialFavoriteThumbnail,
    openEntry:openMaterialFavorite,
    canonicalPath:explorerCatalogAddress,
    resolvePath:resolveMaterialFavoritePath,
    removeLegacy:removeLegacyMaterialFavorite,
    onContextMenu:showMaterialFavoriteContextMenu,
    onBack:() => fileMaterialToolbar?.setFavorites(false),
    onCount:count => fileMaterialToolbar?.setFavoriteCount(count),
    onMembershipChange:() => localExplorer.refreshMaterialFavorites(),
    onSelectionChange() {
      fileInspector.refresh();
      fileTeamOrganizer.selectionChanged();
      fileMaterialToolbar?.stateChanged();
    },
    notify:toast,
  });
  fileMaterialToolbar = initFileMaterialToolbar({
    root:$('#file-material-toolbar'),
    explorer:localExplorer,
    organizer:fileTeamOrganizer,
    favorites:fileMaterialFavorites,
    getStackSequences:() => filePreferences.get().stackSequences,
    setStackSequences:value => filePreferences.replace({stackSequences:value}),
    onFavoritesChange(visible) {
      fileWorkspaceContent.hidden = visible;
      fileMaterialVideo.refresh();
      fileInspector.refresh();
      fileTeamOrganizer.selectionChanged();
      fileMaterialBulk?.refresh();
    },
    networkPaths:paths => invoke('search_network_paths',{paths}),
    searchInput:fileWorkspace.querySelector('[data-explorer-search]'),
    inspector:{
      pane:$('#file-explorer-inspector'),
      toggle:() => $('#file-explorer-inspector').hidden ? fileInspector.showDetails() : fileInspector.hide(),
    },
    showJobs() {
      materialJobFeedback.textContent = '';
      openDialog('#file-material-jobs-dialog');
      renderJobs();
    },
    showConnections:() => dccConnections.show(),
    openFolder:path => api('open_folder_location',{path}).catch(error),
    notify:error,
  });
  fileMaterialBulk = initFileMaterialBulk({
    bar:$('#file-material-bulk'),
    tagDialog:$('#file-material-bulk-tag-dialog'),
    getEntries:() => fileWorkspace.hidden || fileAssetWorkspace.hidden || fileMaterialFavorites.isVisible()
      ? [] : selectedFileCollectionEntries(),
    getTab:() => localExplorer.getTabIdentity(),
    clearSelection:() => localExplorer.clearSelection(),
    addTags:fileTeamOrganizer.addTags,
    addToCollection:(entries,onComplete) => addMaterialSelectionToCollection(entries,onComplete),
    addFavorites:fileMaterialFavorites.addFavorites,
    notify:toast,
    focusFallback:() => fileMaterialViewSwitch.focus({preventScroll:true}),
  });
  fileMaterialToolbar.setConnections(state.sessions.length);
  renderJobCount();
}

fileAssetWorkspaceSwitch.addEventListener('click',() => void leaveMaterialFolder().catch(error));
fileMaterialViewSwitch.addEventListener('click',toggleMaterialFolder);
fileOrganizerToggle.addEventListener('click',() => {
  fileAssetDockOpen = !fileAssetDockOpen;
  try { localStorage.setItem(fileAssetDockHiddenKey,fileAssetDockOpen ? '0' : '1'); } catch {}
  renderFileOrganizerDock();
});
fileMaterialModeControls.hidden = !nativeDragOut;

function toggleMaterialFolder() {
  if (fileAssetWorkspaceActive) void leaveMaterialFolder().catch(error);
  else showMaterialFolder();
}

function showMaterialFolder() {
  if (!nativeDragOut || fileMaterialModeControls.hasAttribute('aria-busy')) return;
  if (fileWorkspace.hidden) void showFileWorkspace().catch(error);
  const wasIntegrated = fileAssetWorkspaceActive;
  fileAssetWorkspaceActive = true;
  renderFileAssetDock();
  if (!wasIntegrated) localExplorer.refreshFolderTree?.();
}

async function leaveMaterialFolder() {
  if (!fileAssetWorkspaceActive || fileMaterialModeControls.hasAttribute('aria-busy')) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || fileAssetWorkspace.hidden) {
    await showIntegratedFileList();
    return;
  }
  fileMaterialModeControls.setAttribute('aria-busy','true');
  try {
    await transitionFileList(fileWorkspace,showIntegratedFileList);
  } finally {
    fileMaterialModeControls.removeAttribute('aria-busy');
    await showIntegratedFileList();
  }
}

function renderFileOrganizerDock() {
  const dockWasOpen = !fileAssetDock.hidden;
  const open = nativeDragOut && fileAssetDockOpen && !fileWorkspace.hidden;
  if (!open && dockWasOpen && !fileWorkspace.hidden &&
      (fileAssetDock.contains(document.activeElement) || document.activeElement === fileAssetDockDivider)) {
    fileOrganizerToggle.focus({preventScroll:true});
  }
  fileAssetDock.hidden = fileAssetDockDivider.hidden = !open;
  fileOrganizerToggle.setAttribute('aria-expanded',String(open));
  fileOrganizerToggle.title = open ? '隐藏整理面板' : '显示整理面板';
  sidebarZones.setOrganizeHost(open ? fileLocalShortcuts : null,{quickAccessOnly:true});
  fileTeamOrganizer.setVisible(open);
  if (open !== dockWasOpen) workspaceNavigation.render();
}

function renderFileAssetDock() {
  renderFileOrganizerDock();
  const wasIntegrated = !fileAssetWorkspace.hidden;
  const integrate = nativeDragOut && !fileWorkspace.hidden && fileAssetWorkspaceActive;
  const listingUpdate = localExplorer.setMaterialFolderView(integrate, () => {
    fileWorkspace.toggleAttribute('data-showing-asset-workspace',integrate);
    fileWorkspace.toggleAttribute('data-showing-material-folder',integrate);
    fileAssetWorkspace.hidden = !integrate;
    if (integrate && fileWorkspaceContent.parentElement !== fileAssetWorkspace) {
      fileAssetWorkspace.insertBefore(fileWorkspaceContent,$('#file-material-favorites-page'));
      fileAssetWorkspace.insertBefore(fileInspectorPane,$('#file-material-bulk'));
    } else if (!integrate && fileWorkspaceContent.parentElement === fileAssetWorkspace) {
      fileContentHome.after(fileWorkspaceContent);
      fileInspectorHome.after(fileInspectorPane);
    }
  });
  fileMaterialToolbar?.setVisible(integrate);
  fileMaterialBulk?.refresh();
  if (integrate && !wasIntegrated && fileMaterialFavorites) {
    fileMaterialFavorites.warm();
    const directory = localExplorer.getCurrentDirectory();
    if (directory) void resolveMaterialFavoritePath(directory).catch(() => {});
  }
  fileInspector?.refresh();
  fileAssetWorkspaceSwitch.setAttribute('aria-pressed',String(!integrate));
  fileMaterialViewSwitch.setAttribute('aria-pressed',String(integrate));
  if (!integrate) finishFileAssetEntry();
  else if (!wasIntegrated && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    fileAssetWorkspace.setAttribute('data-file-integration-entering','');
    const animation = fileAssetWorkspace.getAnimations().find(item => item.animationName === 'enter-file-asset-workspace');
    fileAssetEntryAnimation = animation;
    if (animation) {
      const finish = () => { if (fileAssetEntryAnimation === animation) finishFileAssetEntry(); };
      void animation.finished.then(finish,finish);
    } else finishFileAssetEntry();
  }
  if (integrate !== wasIntegrated) {
    fileDockDirectory = localExplorer.getCurrentDirectory();
    workspaceNavigation.render();
  }
  return listingUpdate;
}

function finishFileAssetEntry() {
  fileAssetEntryAnimation = undefined;
  fileAssetWorkspace.removeAttribute('data-file-integration-entering');
}

function showIntegratedFileList() {
  if (!fileAssetWorkspaceActive) return;
  fileAssetWorkspaceActive = false;
  return renderFileAssetDock();
}


let priorTeamOrganization = null;
const teamOrganization = initTeamOrganization({
  api,
  notify: toast,
  context: () => team.active ? {teamId:team.info.team.id, key:collectionScope()} : null,
  onChange(snapshot) {
    if (!team.active) return;
    const key = collectionScope();
    const favorites = JSON.stringify([snapshot.favoriteIds, snapshot.favoriteTimes]);
    const collections = JSON.stringify(snapshot.collections);
    const favoritesChanged = priorTeamOrganization?.key !== key || priorTeamOrganization.favorites !== favorites;
    const collectionsChanged = priorTeamOrganization?.key !== key || priorTeamOrganization.collections !== collections;
    if (fileCollectionsView?.scope === key) {
      fileCollectionsView = {scope:key, writable:snapshot.available, message:snapshot.message};
    }
    if (collectionsChanged) state.collections = snapshot.collections;
    renderFileCollections();
    if (!favoritesChanged && !collectionsChanged) return;
    priorTeamOrganization = {key, favorites, collections};
    if (favoritesChanged) teamOrganization.applyFavorites(state.assets);
    refreshExplorerCatalog();
    navSummary = null;
    if (state.collection && !currentCollection()) setView('all');
    else {
      renderNav();
      if ((favoritesChanged && isAssetView()) || (collectionsChanged && state.collection)) renderAssets();
    }
    if (favoritesChanged && selected() && !editor.dirty) renderInspector(false).catch(error);
  },
});
function openWebsite(url) {
  if (native) return api('open_external_url', {url}).catch(error);
  window.open(url, '_blank', 'noopener,noreferrer');
}
initBrowserCapture({
  native, api, copyText:copyWorkspaceText, log:runtimeLog.add,
  async workspaces() {
    const [personal, shared] = await Promise.all([
      api('personal_workspaces'),
      team.configured ? readTeamWorkspace().catch(() => null) : null,
    ]);
    const workspaces = new Map();
    for (const item of [personal?.current, ...(personal?.workspaces || [])]) {
      if (item?.id) workspaces.set('personal:' + item.id, {key:'personal:' + item.id, kind:'personal', id:item.id, name:item.name});
    }
    const catalog = shared?.catalog;
    if (catalog?.team?.id) {
      const {id, name} = catalog.team;
      const entries = team.active && team.info?.team.id === id ? state.libraries : catalog.libraries;
      workspaces.set('team:' + id, {
        key:'team:' + id, kind:'team', id, name:name + '（团队）',
        libraries:(entries || []).filter(library => library.watching && library.path),
      });
    }
    return [...workspaces.values()];
  },
  libraries: workspace => workspace.kind === 'team' ? workspace.libraries
    : api('browser_capture_personal_libraries', {workspaceId:workspace.id}),
  active:() => ({
    key:team.active ? 'team:' + team.info?.team.id : 'personal:' + personalWorkspace.id,
    libraryId:state.library || '', folder:state.folder || '',
  }),
  async onImported(target, result) {
    if (!(result.found || result.copied)) return;
    if (target.kind === 'team' && team.active && team.info?.team.id === target.teamId) await refreshTeam(true).catch(() => {});
    else if (target.kind === 'personal' && !team.active && personalWorkspace.id === target.workspaceId) await refresh().catch(error);
  },
});
function c4dCanReceiveAsset(session,asset) {
  return session.dcc === 'c4d' && !fileStates.has(asset.id) && (!isTeamAsset(asset) || asset.teamMounted) &&
    (sessionSupportsAsset(session,asset) || canUseSmartImport(session,asset));
}

const chooseExplorerC4dTarget = initExplorerC4dSend($('#explorer-c4d-send'), {
  openMaxPreferences: () => showSmartImportSettings('max'),
});

function explorerC4dSource(path) {
  const name = path.split(/[\\/]/).at(-1);
  const dot = name.lastIndexOf('.');
  const key = explorerPathKey(path);
  if (dot <= 0 || !key) return null;
  const ext = name.slice(dot + 1).toLowerCase();
  return smartFormats.has(ext) ? {id:'file:' + key, name, ext, path, filePath:path} : null;
}

function inspectExplorerC4dSources(files, scenesOnly = false) {
  return files.map(({path,name}) => {
    const source = explorerC4dSource(path);
    if (source && (!scenesOnly || isC4dSceneAsset(source))) return {path,name,asset:source};
    return {path,name,reason:'Cinema 4D 不支持此文件格式'};
  });
}

function planExplorerC4dSend(rows,session) {
  const ready = [];
  const excluded = [];
  const seen = new Set();
  for (const {path,name,asset,reason} of rows) {
    if (!asset) excluded.push({name,reason});
    else if (!session) excluded.push({name,reason:'暂无可接收的实例'});
    else if (!c4dCanReceiveAsset(session,asset)) excluded.push({name,reason:'目标实例不支持此格式'});
    else if (seen.has(asset.id)) excluded.push({name,reason:'与另一项指向同一资产'});
    else {
      seen.add(asset.id);
      ready.push({path,id:asset.id});
    }
  }
  return {ready,excluded};
}

async function refreshExplorerC4dSessions() {
  const activity = await api('get_activity');
  if (!Array.isArray(activity?.sessions)) throw Error('无法读取在线实例，请重试。');
  const changed = connectionSnapshot(activity.sessions) !== connectionSnapshot(state.sessions);
  state.sessions = activity.sessions;
  if (changed) renderConnections();
  return activity.sessions.filter(session => session.dcc === 'c4d');
}

async function sendExplorerFilesToC4d({files,stillSelected}) {
  if (!stillSelected() || $('dialog[open]')) return;
  const scope = collectionScope();
  const checkSelection = () => {
    if (!stillSelected() || scope !== collectionScope()) throw Error('文件选择或工作空间已变化，请重新发送。');
  };
  const online = await refreshExplorerC4dSessions();
  checkSelection();
  if ($('dialog[open]')) return;
  const sources = inspectExplorerC4dSources(files);
  const inspect = session => planExplorerC4dSend(sources,session);
  const sessions = online.filter(session => sources.some(({asset}) => asset && c4dCanReceiveAsset(session,asset)))
    .map(session => ({...session,label:session.label || session.name || 'Cinema 4D'}));
  const chosen = await chooseExplorerC4dTarget({sessions,inspect,hasMax:files.some(file => /\.max$/i.test(file.name || file.path)),
    empty:sessions.length ? '' : online.length ? '在线实例暂不支持所选文件格式。' : '启动或连接 Cinema 4D 后重试。',
    async prepare({session,ready}) {
      checkSelection();
      const target = (await refreshExplorerC4dSessions()).find(item => item.id === session.id);
      checkSelection();
      if (!target) throw Error('所选 Cinema 4D 实例已离线。');
      const paths = new Map(ready.map(({id,path}) => [id,path]));
      const current = planExplorerC4dSend(inspectExplorerC4dSources(files),target).ready;
      if (current.length !== ready.length || current.some(({id,path}) => paths.get(id) !== path))
        throw Error('文件来源或目标支持的格式已变化，请关闭后重新确认。');
      return {sessionId:target.id,paths};
    },
  });
  if (!chosen) return;
  return sendExplorerC4dPlan(chosen,checkSelection);
}

async function dragExplorerFilesOut({paths,entries}) {
  const scope = collectionScope();
  const result = await invoke('start_local_file_drag',{paths});
  if (fileWorkspace.hidden || scope !== collectionScope()) return;
  if (result?.bridgeRequired) {
    runtimeLog.add(result.bridgeRequired,'error','transfer');
    dccConnections.show(result.bridgeRequired);
    return;
  }
  const sessionId = result?.c4dSessionId;
  if (!sessionId || $('dialog[open]')) return;
  const checkSelection = () => {
    if (fileWorkspace.hidden || scope !== collectionScope()) {
      throw Error('工作空间已切换，请重新拖动文件。');
    }
  };
  checkSelection();
  const session = (await refreshExplorerC4dSessions()).find(item => item.id === sessionId);
  checkSelection();
  if (!session) throw Error('接收文件的 Cinema 4D 实例已离线。');
  if ($('dialog[open]')) return;
  const files = entries?.filter(item => !item.isDirectory) ??
    paths.map(path => ({path,name:path.split(/[\\/]/).at(-1)}));
  const sources = inspectExplorerC4dSources(files,true);
  const {ready,excluded} = planExplorerC4dSend(sources,session);
  if (!ready.length) throw Error('所选文件无法导入当前 Cinema 4D 实例。' + (excluded.length ? ' ' + excluded[0].name + ' · ' + excluded[0].reason : ''));
  if (excluded.length) toast('已跳过 ' + excluded.length + ' 项 · ' + excluded[0].name + ' · ' + excluded[0].reason,true);
  const sourcePaths = new Map(ready.map(({id,path}) => [id,path]));
  return sendExplorerC4dPlan({sessionId,paths:sourcePaths},checkSelection);
}

function sendExplorerC4dPlan(chosen,checkSelection) {
  checkSelection();
  const sourceFor = id => {
    const path = chosen.paths.get(id);
    return path ? explorerC4dSource(path) : null;
  };
  const validate = (id,sessionId) => {
    checkSelection();
    const asset = sourceFor(id);
    if (asset?.id !== id) throw Error('所选文件来源已变化。');
    const session = state.sessions.find(item => item.id === sessionId && item.dcc === 'c4d');
    if (!session) throw Error('所选 Cinema 4D 实例已离线。');
    if (!c4dCanReceiveAsset(session,asset)) throw Error('目标实例不再支持此文件。');
    return {asset,session};
  };
  return c4dDropImport.show([...chosen.paths.keys()],chosen.sessionId,{validate,exactSources:true,sourceFor});
}

async function openTeamSettingsFromHeader() {
  if (native && !team.active) {
    try { await readConfiguredTeamStatus(); }
    catch (failure) { error(failure); }
  }
  openTeamDialog();
}

const workspacePicker = initWorkspacePicker({api,native,onTeam:openTeamSettingsFromHeader});
async function scanWorkspaceLibrary(library) {
  const scope = collectionScope();
  if (team.active) {
    await api('team_refresh_library', {teamId:team.info.team.id,libraryId:library.id});
    if (scope === collectionScope()) await refreshTeam(true);
    return {found:assetsByLibrary.get(library.id)?.length || 0};
  }
  const result = await api('scan_library', {path:library.path,name:library.name,source:library.source || 'local'});
  if (scope === collectionScope()) await refresh();
  return result;
}

async function refreshCurrentAssetsView() {
  if (!fileWorkspace.hidden || !state.library || !isAssetView()) return;
  const scope = collectionScope();
  const shared = team.active;
  const epoch = team.epoch;
  const location = () => JSON.stringify([workbenchTabs.activeId(),state.view,state.library,state.folder,state.collection]);
  const requestedLocation = location();
  const data = await api(shared ? 'team_cached_catalog' : 'get_state');
  if (!fileWorkspace.hidden || scope !== collectionScope() || epoch !== team.epoch || requestedLocation !== location()) return;

  const previous = selected();
  if (!shared) applyPersonalCatalog(data);
  else if (data?.team?.id === team.info.team.id && data.member?.id === team.info.member.id &&
      data.assets && data.revision >= team.revision) {
    updateTeamCatalog(data);
    refreshVisibleTeamCatalog();
  }
  renderNav();
  const rows = renderAssets();
  const asset = selected();
  if (!asset && state.selected && editor.dirty && editor.id === state.selected) {
    showRemovedAssetDraft('这项资产已从当前索引移除。你可以复制草稿。');
    return;
  }
  if (state.selected && !editor.dirty && !editor.saving && !rows.some(item => item.id === state.selected)) {
    await selectAsset(null);
    return;
  }
  await renderInspector(Boolean(asset && previewChanged(previous,asset)));
}

let folderMovePending = false;
const inFolderBranch = (path, root) => path === root || path.startsWith(root + '/');

function canMoveFolder(libraryId, folder, targetLibraryId, targetFolder) {
  if (!canEditFolderStructure() || folderMovePending || !folder || libraryId !== targetLibraryId || inFolderBranch(targetFolder, folder) ||
      folder.split('/').slice(0, -1).join('/') === targetFolder) return false;
  const library = state.libraries.find(item => item.id === libraryId);
  const tree = folderTrees.get(libraryId);
  return Boolean(library?.path && (!team.active || library.watching) && findFolder(tree, folder) && findFolder(tree, targetFolder));
}

async function updateFolderPath(libraryId, folder, targetFolder, newName = null) {
  if (folderMovePending) throw Error('另一项文件夹操作正在进行，请稍后重试');
  const scope = collectionScope();
  const wasTeam = team.active;
  const location = importLocation();
  const viewedFolder = state.library === libraryId && inFolderBranch(state.folder, folder) ? state.folder : null;
  folderMovePending = true;
  try {
    const result = await api(wasTeam ? 'team_move_folder' : 'move_library_folder', {
      ...(wasTeam ? {teamId:team.info.team.id} : {}), libraryId, folder, targetFolder,
      ...(newName === null ? {} : {newName}),
    });
    if (scope !== collectionScope()) return;
    workspaceNavigation.relocateFolder(libraryId, folder, result.folder);
    folderAppearance.move(libraryId, folder, result.folder);
    if (wasTeam) {
      team.removedFolders = team.removedFolders.map(rule => rule.libraryId === libraryId && inFolderBranch(rule.path, folder)
        ? {...rule, path:result.folder + rule.path.slice(folder.length)} : rule);
      try { localStorage.setItem(teamFolderRemovalsKey(), JSON.stringify(team.removedFolders)); }
      catch { /* The active view can still refresh. */ }
    }
    const followed = viewedFolder !== null && location === importLocation();
    expandedFolders.add(folderKey(libraryId, ''));
    for (const ancestor of folderAncestors(targetFolder)) expandedFolders.add(folderKey(libraryId, ancestor.path));
    for (const key of [...expandedFolders]) {
      const [library, path] = JSON.parse(key);
      if (library !== libraryId || !inFolderBranch(path, folder)) continue;
      expandedFolders.delete(key);
      expandedFolders.add(folderKey(libraryId, result.folder + path.slice(folder.length)));
    }
    await (wasTeam ? refreshTeam(true) : refresh()).catch(() => {});
    if (scope !== collectionScope()) return;
    const indexed = findFolder(folderTrees.get(libraryId), result.folder);
    if (followed && indexed) openFolder(libraryId, result.folder + viewedFolder.slice(folder.length));
    const message = newName === null ? '文件夹已移动' : '文件夹已重命名';
    toast(indexed ? message + (result.quickAccessError ? '，团队快速访问路径暂未更新' : '')
      : message + '，等待索引更新', Boolean(result.quickAccessError));
  } finally {
    folderMovePending = false;
  }
}

async function moveFolder(libraryId, folder, targetFolder) {
  if (!canMoveFolder(libraryId, folder, libraryId, targetFolder)) return;
  const scope = collectionScope();
  try { await updateFolderPath(libraryId, folder, targetFolder); }
  catch (failure) { if (scope === collectionScope()) error(failure); }
}

const workspaceNavigation = initWorkspaceNavigation({
  getScope: collectionScope,
  getState: () => state,
  fileFoldersOnly: () => nativeDragOut && !fileWorkspace.hidden,
  teamQuickAccess: {
    context: () => (fileWorkspace.hidden || !nativeDragOut) && team.active && team.info?.team?.id
      ? {teamId:team.info.team.id, epoch:team.epoch, links:team.linkedFolders} : null,
    list: teamId => api('team_quick_access', {teamId}),
    set: (teamId, libraryId, folder, pinned) => api('team_set_quick_access', {teamId, libraryId, folder, pinned}),
  },
  findFolder: (libraryId, path) => findFolder(folderTrees.get(libraryId), path),
  fileFolders:nativeDragOut ? {
    key:explorerPathKey,
    activePath:() => !fileWorkspace.hidden && !assetWorkspaceVisible() ? localExplorer.getCurrentDirectory() : null,
    open(path) {
      if (fileWorkspace.hidden) revealFileWorkspace();
      void localExplorer.openPath(path);
    },
  } : undefined,
  onOpenPinnedFolder(libraryId, path) {
    const scroll = $('#libraries');
    const {scrollTop} = scroll;
    openFolder(libraryId, path, null, {expandTree:false});
    scroll.scrollTop = scrollTop;
  },
  onLocatePinnedFolder: locatePinnedFolder,
  onApplySearch:applySavedSearch,
  onNotify: toast,
  onRefreshAssets: refreshCurrentAssetsView,
  canMoveFolder,
  moveFolder,
});
const assetFolderHistory = !nativeDragOut && initAssetFolderHistory({
  getLocation: () => ({
    scope: `${collectionScope()}:${workbenchTabs.activeId()}`,
    libraryId: state.library,
    folder: state.folder,
    hidden: !assetWorkspaceVisible() || !isAssetView(),
  }),
  findFolder: (id, path) => findFolder(folderTrees.get(id), path),
  openFolder:openFolder,
  goHome: () => setView('all'),
});
if (!nativeDragOut) workbenchTabs = initWorkspaceTabs({
  getScope: collectionScope,
  canDetachActive:() => !editor.dirty && !editor.saving,
  capture: captureWorkbenchPage,
  restore: restoreWorkbenchPage,
  onPaneLayout: context => workspaceLayout?.setInspectorContext(context),
  async thumbnail(id) {
    const cached = thumbCache.get(id);
    if (cached !== undefined) return cached;
    const asset = assetsById.get(id);
    if (!asset) return null;
    const generation = thumbGeneration;
    const revision = coverRevisions.get(id);
    const result = await api('read_preview', {id, mode:'thumbnail_cached', size:thumbnailSize}).catch(() => null);
    if (generation !== thumbGeneration || coverRevisions.get(id) !== revision || previewChanged(asset, assetsById.get(id))) return null;
    return result?.url;
  },
  beforeSwitch() {
    if (editor.saving) {
      toast('资产信息正在保存，请稍后切换标签页');
      return false;
    }
    return !editor.dirty || confirmDiscardWorkspaceEdits(false, true);
  },
  onDuplicate(sourceTab) {
    const browse = assetBrowseTabs.get(sourceTab);
    if (!browse) return assetFolderHistory.recordLocation();
    const focus = browse.focus;
    if (focus) {
      state.limit = focus.limit;
      state.assetWindowAnchor = focus.anchor;
    }
    renderAssets();
    if (focus) restoreAssetBrowseScroll(focus.position);
  },
  goHome(view = 'all') {
    editor.dirty = false;
    state.selected = null;
    setView(view);
    renderInspector(false).catch(error);
  },
  icon,
  onError: error,
});
shouldConfirmDesktopClose = () => fileInspector?.hasUnsavedChanges?.()
  ? '文件预览窗格里有尚未保存的资产编辑。要关闭这个窗口吗？'
  : filePreferences?.get().confirmCloseTabs && localExplorer.getTabCount() > 1;

function renderNewTabPreference(action) {
  const choice = newTabOptions.querySelector('[data-new-tab="'+action+'"]');
  const label = choice ? '新建标签页 · ' + choice.textContent.trim() : '新建标签页';
  newTabTrigger.title = label + ' (Ctrl+T)';
  newTabTrigger.setAttribute('aria-label',label);
  if (choice) newTabTrigger.removeAttribute('popovertarget');
  else newTabTrigger.setAttribute('popovertarget',newTabOptions.id);
  newTabMenu.hidden = !choice;
}

if (nativeDragOut) {
  const originalAddFile = workspaceBar.querySelector('[data-explorer-add-tab]');
  initWorkspaceTabManagement({bar:workspaceBar,files:localExplorer,onError:error});
  const filesOption = newTabOptions.querySelector('[data-new-tab="files"]');
  const currentOption = newTabOptions.querySelector('[data-new-tab="current"]');
  initWorkspaceTabOverview(workspaceBar);
  const canDuplicateCurrent = () => localExplorer.canDuplicateActive();
  renderNewTabPreference(filePreferences.get().newTabAction);
  newTabOptions.addEventListener('beforetoggle',event => {
    if (event.newState !== 'open') return;
    newTabOptions.style.setProperty('--new-tab-left',newTabTrigger.getBoundingClientRect().left + 'px');
    filesOption.disabled = originalAddFile.disabled;
    currentOption.hidden = !localExplorer.getTabCount();
    currentOption.disabled = !canDuplicateCurrent();
  });
  async function openNewTab(action) {
    if (action === 'settings') {
      filePreferences.openTabSettings();
      return;
    }
    if (action === 'files') {
      revealFileWorkspace();
      await localExplorer.addTab();
      return;
    }
    if (action === 'current' && canDuplicateCurrent()) localExplorer.duplicateActive();
  }
  newTabTrigger.addEventListener('click',() => {
    const action = filePreferences.get().newTabAction;
    if (action === 'menu') return;
    if ((action === 'files' && originalAddFile.disabled) ||
        (action === 'current' && !canDuplicateCurrent())) newTabMenu.click();
    else void openNewTab(action).catch(error);
  });
  newTabOptions.addEventListener('click',event => {
    const option = event.target.closest('[data-new-tab]');
    if (!option || option.disabled) return;
    newTabOptions.hidePopover();
    void openNewTab(option.dataset.newTab).catch(error);
  });
  window.addEventListener('keydown',event => {
    if (event.defaultPrevented || event.isComposing || event.shiftKey || event.altKey ||
        !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 't' ||
        $('dialog[open], .local-explorer-context-menu:not([hidden])')) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) newTabTrigger.click();
  },{capture:true});
}

let lastWorkspaceWheel = -Infinity;
if (nativeDragOut) workspaceBar.addEventListener('wheel',event => {
  if (!filePreferences?.get().wheelSwitchTabs || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
      !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY) ||
      !event.target.closest('[data-explorer-tabs]')) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.timeStamp - lastWorkspaceWheel < 140) return;
  const tabs = [...workspaceBar.querySelectorAll('.local-explorer-tab-select')]
    .filter(tab => tab.getClientRects().length);
  const selected = workspaceBar.querySelector('.local-explorer-tab-select[aria-current="page"]');
  const index = tabs.indexOf(selected);
  const next = index < 0 ? null : tabs[index + Math.sign(event.deltaY)];
  if (next) {
    lastWorkspaceWheel = event.timeStamp;
    next.click();
  }
},{capture:true,passive:false});

function diskFolderPath(library, path) {
  if (!library.path || !path) return library.path || null;
  const separator = /^[a-z]:|^\\/i.test(library.path) ? '\\' : '/';
  return library.path.replace(/[\\/]+$/, '') + separator + path.replaceAll('/', separator);
}

function teamFolderRemovalsKey() {
  return 'nexus-hidden-folders-v1:' + collectionScope();
}

function readTeamFolderRemovals() {
  try {
    const stored = JSON.parse(localStorage.getItem(teamFolderRemovalsKey()));
    return Array.isArray(stored) ? stored.filter(rule =>
      typeof rule?.libraryId === 'string' && typeof rule.path === 'string') : [];
  } catch {
    return [];
  }
}

function refreshVisibleTeamCatalog() {
  const {assets, libraries} = applyTeamFolderVisibility(team.catalog, team.removedFolders);
  teamOrganization.applyFavorites(assets);
  Object.assign(state, {assets, libraries});
  refreshFolderTrees();
}

function canManageSharedFolders() {
  return native && team.active && team.folderVisibility;
}

function updateLocalTeamFolderVisibility(folder, hidden) {
  const rules = team.removedFolders.filter(rule => rule.libraryId !== folder.libraryId || rule.path !== folder.path);
  if (hidden) rules.push({libraryId:folder.libraryId, path:folder.path});
    setLocalTeamFolderRules(rules);
}

function setLocalTeamFolderRules(rules) {
  localStorage.setItem(teamFolderRemovalsKey(), JSON.stringify(rules));
  team.removedFolders = rules;
}

function checkFolderCanBeHidden(folder, library, hidden) {
  const current = selected();
  if (hidden && current && (editor.dirty || editor.saving) && createFolderMatcher(library, folder.path)(current)) {
    throw Error('请先保存或取消当前资产的编辑，再移除文件夹');
  }
}

async function setSharedFolderVisibility(folder, hidden, promote = false) {
  if (!canManageSharedFolders()) throw Error('当前团队服务不支持同步移除或恢复文件夹');
  const library = team.allLibraries.find(item => item.id === folder.libraryId);
  if (!library) throw Error('团队目录目前不可用');
  checkFolderCanBeHidden(folder, library, hidden);
  const scope = collectionScope();
  const epoch = team.epoch;
  await api('team_set_folder_visibility', {libraryId:folder.libraryId, folder:folder.path, hidden});
  if (team.epoch !== epoch || scope !== collectionScope()) return;
  await refreshTeam(true);
  if (team.epoch !== epoch || scope !== collectionScope()) return;
  if (promote && team.sharedHiddenFolders.some(rule => rule.libraryId === folder.libraryId && rule.folder === folder.path)) {
    updateLocalTeamFolderVisibility(folder, false);
    refreshVisibleTeamCatalog();
    renderNav();
    renderAssets();
  }
  toast(hidden ? '已从团队资产库移除「' + folder.name + '」，原文件已保留'
    : '已恢复团队文件夹「' + folder.name + '」');
}

async function setFolderVisibility(folder, hidden) {
  if (!native) return;
  const inTeam = team.active;
  if (inTeam) {
    const library = team.allLibraries.find(item => item.id === folder.libraryId);
    if (!library) throw Error('团队目录目前不可用');
    checkFolderCanBeHidden(folder, library, hidden);
    updateLocalTeamFolderVisibility(folder, hidden);
    refreshVisibleTeamCatalog();
  } else {
    const scope = collectionScope();
    await api('set_library_folder_hidden', {libraryId:folder.libraryId, folder:folder.path, hidden});
    if (scope !== collectionScope()) return;
    await refresh({render:false});
    if (scope !== collectionScope()) return;
  }
  renderNav();
  const rows = renderAssets() || [];
  const removedSelection = state.selected && (inTeam
    ? !assetsById.has(state.selected)
    : !rows.some(asset => asset.id === state.selected));
  const keepDraft = inTeam && removedSelection && editor.dirty && editor.id === state.selected;
  if (!keepDraft) {
    if (removedSelection) await selectAsset(rows[0]?.id || null);
    else await renderInspector(false);
  }
  toast(hidden
    ? '已将「' + folder.name + '」从' + (inTeam ? '本机团队库视图' : '资产库') + '移除，原文件已保留'
    : '已恢复「' + folder.name + '」');
}

async function copyWorkspaceText(text) {
  try {
    if (!navigator.clipboard) throw Error('剪贴板不可用');
    await navigator.clipboard.writeText(text);
  } catch {
    const previousFocus = document.activeElement;
    const field = document.createElement('textarea');
    field.value = text;
    field.className = 'folder-clipboard';
    ($('dialog[open]') || document.body).append(field);
    try {
      field.select();
      if (!document.execCommand('copy')) throw Error('无法写入剪贴板');
    } finally {
      field.remove();
      previousFocus?.focus({preventScroll:true});
    }
  }
}

async function copyFolderPath(folder) {
  if (!folder.diskPath) return;
  await copyWorkspaceText(folder.diskPath);
  toast('文件夹路径已复制');
}

const removeFolderDialog = $('#remove-folder-dialog');
const removeFolderFiles = $('#remove-folder-files');
const removeFolderSubmit = $('#remove-folder-submit');
const removeFolderStatus = $('#remove-folder-status');
let folderToRemove = null;

function showRemoveFolder(folder) {
  if (!canEditFolderStructure()) return;
  folderToRemove = {...folder, scope:collectionScope()};
  $('#remove-folder-path').textContent = folder.diskPath || folder.name;
  $('#remove-folder-files-label').textContent = team.active ? '同时删除 NAS 上的文件夹和文件' : '同时删除磁盘上的文件夹和文件';
  removeFolderFiles.checked = false;
  removeFolderFiles.disabled = !folder.canDelete;
  removeFolderStatus.textContent = folder.canDelete ? '' : '这个位置仅能从资产库移除。';
  updateFolderRemoveAction();
  openDialog('#remove-folder-dialog');
}

function updateFolderRemoveAction() {
  const deleteFiles = removeFolderFiles.checked;
  removeFolderSubmit.textContent = deleteFiles ? '确认删除文件夹' : '仅从资产库移除';
  removeFolderSubmit.classList.toggle('danger', deleteFiles);
  removeFolderSubmit.classList.toggle('primary', !deleteFiles);
  $('#remove-folder-warning').classList.toggle('hidden', !deleteFiles);
}

removeFolderFiles.addEventListener('change', updateFolderRemoveAction);
removeFolderDialog.addEventListener('cancel', event => { if (removeFolderSubmit.disabled) event.preventDefault(); });
$('#remove-folder-form').addEventListener('submit', async event => {
  event.preventDefault();
  const folder = folderToRemove;
  if (!folder || !canEditFolderStructure() || folder.scope !== collectionScope() || removeFolderSubmit.disabled) return;
  const deleteFiles = folder.canDelete && removeFolderFiles.checked;
  const buttons = [...removeFolderDialog.querySelectorAll('button')];
  buttons.forEach(button => { button.disabled = true; });
  removeFolderFiles.disabled = true;
  removeFolderStatus.textContent = deleteFiles ? '正在删除文件夹…' : '正在移除文件夹…';
  try {
    if (!deleteFiles) {
      if (folder.shared) await setSharedFolderVisibility(folder, true);
      else await setFolderVisibility(folder, true);
    } else {
      const library = state.libraries.find(item => item.id === folder.libraryId);
      if (!library || !findFolder(folderTrees.get(folder.libraryId), folder.path)) throw Error('文件夹已变更，请重新选择');
      checkFolderCanBeHidden(folder, library, true);
      const inTeam = team.active;
      const result = await api('delete_workspace_folder', {libraryId:folder.libraryId, folder:folder.path,
        ...(inTeam ? {teamId:team.info.team.id} : {}),
      });
      let pending = result.indexPending;
      if (folder.scope === collectionScope()) {
        if (inTeam) await refreshTeam(true).catch(() => { pending = true; });
        else await refresh().catch(() => { pending = true; });
      }
      toast(pending ? '文件夹已删除，正在等待索引更新' + (result.indexError ? ' · ' + result.indexError : '') : '已删除「' + folder.name + '」', Boolean(result.indexError));
    }
    removeFolderDialog.close();
  } catch (failure) {
    removeFolderStatus.textContent = String(failure?.message || failure);
  } finally {
    buttons.forEach(button => { button.disabled = false; });
    removeFolderFiles.disabled = !folder.canDelete;
  }
});

let newFolderParent = null;
function showNewFolder(folder) {
  if (!canEditFolderStructure()) return;
  newFolderParent = {...folder, scope:collectionScope()};
  $('#new-team-folder-form').reset();
  $('#new-team-folder-parent').textContent = folder.diskPath;
  $('#new-team-folder-status').textContent = '';
  openDialog('#new-team-folder-dialog');
  $('#new-team-folder-name').focus();
}
$('#new-team-folder-form').addEventListener('submit', async event => {
  event.preventDefault();
  const parent = newFolderParent;
  const name = $('#new-team-folder-name').value.trim();
  const button = $('#new-team-folder-submit');
  if (!parent || !canEditFolderStructure() || parent.scope !== collectionScope() || !name || button.disabled) return;
  button.disabled = true;
  const status = $('#new-team-folder-status');
  status.textContent = '';
  try {
    const wasTeam = team.active;
    const result = await api(wasTeam ? 'team_create_folder' : 'create_library_folder', {
      ...(wasTeam ? {teamId:team.info.team.id} : {}), libraryId:parent.libraryId, folder:parent.path, name,
    });
    let pending = Boolean(result.indexPending);
    if (parent.scope === collectionScope()) {
      if (!wasTeam) await refresh();
      else if (!pending) await refreshTeam(true).catch(() => { pending = true; });
      if (parent.scope === collectionScope() && !pending) openFolder(parent.libraryId, result.folder);
    }
    if (parent === newFolderParent) $('#new-team-folder-dialog').close();
    toast(pending ? '已新建文件夹，等待 NAS 索引更新' : '已新建文件夹');
  } catch (failure) {
    if (parent === newFolderParent) status.textContent = String(failure?.message || failure);
  } finally {
    button.disabled = false;
  }
});

const renameFolderDialog = $('#rename-folder-dialog');
const renameFolderName = $('#rename-folder-name');
const renameFolderStatus = $('#rename-folder-status');
const renameFolderSubmit = $('#rename-folder-submit');
let folderToRename;

function showRenameFolder(folder) {
  if (!canEditFolderStructure()) {
    toast('请先解锁文件夹编辑，再重命名');
    return;
  }
  folderToRename = {...folder, scope:collectionScope()};
  $('#rename-folder-path').textContent = folder.diskPath;
  renameFolderName.value = folder.name;
  renameFolderStatus.textContent = '';
  openDialog('#rename-folder-dialog');
  renameFolderName.select();
}

renameFolderDialog.addEventListener('cancel', event => {
  if (renameFolderSubmit.disabled) event.preventDefault();
});
$('#rename-folder-form').addEventListener('submit', async event => {
  event.preventDefault();
  const folder = folderToRename;
  if (!folder || renameFolderSubmit.disabled) return;
  const library = state.libraries.find(item => item.id === folder.libraryId);
  if (!canEditFolderStructure() || folder.scope !== collectionScope() || !library?.path ||
      (team.active && !library.watching) || !findFolder(folderTrees.get(folder.libraryId), folder.path)) {
    renameFolderStatus.textContent = '文件夹已变更或已锁定，请重新选择';
    return;
  }
  const name = renameFolderName.value.trim();
  if (!name || name === folder.name) {
    renameFolderStatus.textContent = '请输入不同的文件夹名称';
    return;
  }
  const controls = [renameFolderName, ...renameFolderDialog.querySelectorAll('button')];
  controls.forEach(control => { control.disabled = true; });
  renameFolderStatus.textContent = '正在重命名文件夹…';
  try {
    const parent = folder.path.split('/').slice(0, -1).join('/');
    await updateFolderPath(folder.libraryId, folder.path, parent, name);
    renameFolderDialog.close();
  } catch (failure) {
    renameFolderStatus.textContent = String(failure?.message || failure);
  } finally {
    controls.forEach(control => { control.disabled = false; });
    if (renameFolderDialog.open) renameFolderName.focus();
  }
});

const folderAppearance = initFolderAppearance({
  scope:collectionScope, icon, notify:toast,
  change() {
    displayedLibraryTree = null;
    renderLibraryTree();
    for (const card of $$('#subfolder-grid .subfolder-card')) {
      const glyph = folderAppearance.icon(card.dataset.library, card.dataset.subfolder);
      for (const target of card.querySelectorAll('.subfolder-placeholder, .subfolder-cover-badge')) target.innerHTML = glyph;
    }
  },
});
const folderContext = initFolderContext({
  appearanceChoices:folderAppearance.choices,
  lookup(libraryId, path) {
    const library = state.libraries.find(item => item.id === libraryId);
    const node = library && findFolder(folderTrees.get(libraryId), path);
    const mounted = native && Boolean(library?.path && (!team.active || library.watching));
    return node && {libraryId, path:node.path, name:node.name, diskPath:diskFolderPath(library, node.path),
      canCreate:mounted && canEditFolderStructure(), canDelete:mounted && canEditFolderStructure(),
      canRename:mounted && Boolean(node.path),
      canRefresh:native && Boolean(team.active ? library.watching : library.path),
      canGenerateThumbnails:native && Boolean(library.path) && node.count > 0,
      shared:canManageSharedFolders()};
  },
  hiddenFolders() {
    if (!native) return [];
    if (team.active) {
      const describe = ({libraryId, path}, shared) => {
        const library = team.allLibraries.find(item => item.id === libraryId);
        if (!library) return [];
        const name = path.split('/').at(-1) || library.name;
        return [{libraryId, path, name, libraryName:library.name, diskPath:diskFolderPath(library, path),
          shared, scopeLabel:shared ? '团队移除' : '本机移除', canPromote:!shared && canManageSharedFolders()}];
      };
      return [
        ...(canManageSharedFolders() ? team.sharedHiddenFolders.flatMap(rule =>
          describe({libraryId:rule.libraryId, path:rule.folder}, true)) : []),
        ...team.removedFolders.flatMap(rule => describe(rule, false)),
      ];
    }
    return state.hiddenFolders.map(folder => ({
      libraryId:folder.libraryId, path:folder.folder, name:folder.name, diskPath:folder.path,
    }));
  },
  canManage: canEditFolderStructure,
  removeLabel: folder => folder.shared ? '从团队资产库中移除'
    : team.active ? '从本机资产库中移除' : '从资产库中移除',
  canOpen: folder => native && Boolean(folder.diskPath),
  isPinned: folder => workspaceNavigation.isPinned(folder.libraryId, folder.path),
  open: folder => openFolder(folder.libraryId, folder.path),
  togglePin: folder => workspaceNavigation.togglePin(folder.libraryId, folder.path),
  copyPath: copyFolderPath,
  browseInExplorer: folder => api('open_folder_location', {path:folder.diskPath}),
  async refreshStructure(folder) {
    const library = state.libraries.find(item => item.id === folder.libraryId);
    if (!library) return;
    const scope = collectionScope();
    toast('正在刷新「' + library.name + '」的文件夹结构…');
    const result = await scanWorkspaceLibrary(library);
    if (scope === collectionScope()) toast(result.errors?.length ? '已刷新，部分文件夹无法读取' : '文件夹结构已刷新', Boolean(result.errors?.length));
  },
  createFolder: showNewFolder,
  rename: showRenameFolder,
  generateThumbnails: folder => showThumbnailSettings([], folder),
  includeChildren(folder) {
    state.recursive = true;
    $('#include-descendants').checked = true;
    openFolder(folder.libraryId, folder.path);
  },
  remove: showRemoveFolder,
  restore: folder => folder.shared ? setSharedFolderVisibility(folder, false) : setFolderVisibility(folder, false),
  promote: folder => setSharedFolderVisibility(folder, true, true),
  notify: toast,
});
$('#show-hidden-folders').addEventListener('click', () => {
  closeTopTools(true);
  folderContext.openRemoved();
});
$('#view-removed-folders').addEventListener('click', folderContext.openRemoved);
const assetCompare = initAssetCompare({
  readPreview: (asset, mode) => api('read_preview', {id: asset.id, mode}),
  originalImage:native ? asset => hasOriginalImagePreview(asset) && api('read_preview',{id:asset.id,mode:'original_pixels'}) : undefined,
  videoSource:native ? async asset => {
    if (asset.fileVideoPath) return (await prepareFileVideoSource(asset.fileVideoPath)).url;
    if (isTeamAsset(asset) && !asset.teamMounted) throw Error('请先连接此资产的团队挂载目录');
    const source = await api('asset_video_source',{id:asset.id});
    return source?.url || (source?.path && window.__TAURI__.core.convertFileSrc(source.path));
  } : undefined,
  meshCapable,
  loadMesh,
  describeAsset: asset => [asset.ext.toUpperCase(), displayAssetType(asset), bytes(asset.size)].filter(Boolean).join(' · '),
});
document.addEventListener('keydown', event => {
  if (!assetWorkspaceVisible() || !fileWorkspace.hidden && !appRoot.contains(event.target) ||
      event.defaultPrevented || event.altKey) return;
  if (event.key === 'F5' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'r')) {
    event.preventDefault();
    if (!event.repeat && !$('dialog[open]')) {
      refreshCurrentWorkspace();
    }
    return;
  }
  const active = document.activeElement;
  const editing = active?.matches('input, textarea, select, [contenteditable="true"]');
  if ($('dialog[open]')) return;
  if (event.ctrlKey || event.metaKey) {
    if (event.key.toLowerCase() === 'f') {
      if (focusWorkspaceSearch({select:true})) event.preventDefault();
    } else if (event.key.toLowerCase() === 'a' && active?.closest('#asset-grid')) {
      event.preventDefault();
      $('#select-visible').click();
    } else if (event.key.toLowerCase() === 'c' && event.shiftKey && !editing && isAssetView() &&
        active?.closest('#asset-grid') && assetMenu.classList.contains('hidden') && document.getSelection()?.isCollapsed) {
      const ids = markedAssets.size ? [...markedAssets] : [active.closest('.asset-card')?.dataset.id || state.selected].filter(Boolean);
      if (ids.length) {
        event.preventDefault();
        if (!event.repeat) copyAssetOriginals(ids).catch(error);
      }
    }
    return;
  }
  if (editing) return;
  if (event.key === '/' && focusWorkspaceSearch()) event.preventDefault();
  if (!isAssetView()) return;
  if (event.key === 'Escape') {
    if (workspaceDrag.cancelActive()) {
      event.preventDefault();
      return;
    }
    clearAssetModeHighlight();
    if (!event.repeat && assetMenu.classList.contains('hidden') && exitAssetFocus()) {
      event.preventDefault();
      return;
    }
    if (!event.repeat && markedAssets.size && assetMenu.classList.contains('hidden')) {
      event.preventDefault();
      clearMarkedAssets();
    }
    return;
  }
  if (event.key === ' ' && !active?.matches('button, a') && selected()) {
    event.preventDefault();
    showQuickPreview(state.selected);
  }
  if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key) && !active?.matches('button, a')) {
    const cards = $$('#asset-grid .asset-card');
    const index = cards.findIndex(card => card.dataset.id === state.selected);
    const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown';
    const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
    const rowSize = state.layout !== 'grid' || !cards.length ? 1
      : cards.filter(card => card.offsetTop === cards[0].offsetTop).length;
    const offset = (forward ? 1 : -1) * (vertical ? rowSize : 1);
    const next = state.layout === 'masonry' && cards[index]
      ? assetMasonry.cardAtDirection(cards[index], event.key)
      : cards[Math.max(0,Math.min(cards.length - 1, index + offset))];
    if (next && !active?.closest('.inspector, .sidebar, .workspace-divider, .workspace-pane-divider')) {
      event.preventDefault();
      selectAsset(next.dataset.id).catch(error);
      next.focus();
    }
  }
});
if (native) window.__TAURI__.event.listen('scan-progress', ({payload}) => {
  if (folderScan && payload > 0) showFolderScan('后台索引 · 已处理 ' + payload.toLocaleString('zh-CN') + ' 项资产');
});
let activityBusy = false;
const connectionSnapshot = sessions => JSON.stringify(sessions.map(session =>
  [session.id, session.dcc, session.label, session.placement, session.maxImport, session.smartImport, session.sceneImportOptions,
    session.smartImportFormats, session.projectExport, session.maxMaterialPreferences, session.maxOctaneMaterials])
    .sort((a, b) => a[0].localeCompare(b[0])));
const jobSnapshot = jobs => JSON.stringify(jobs.map(job =>
  [job.id, job.status, job.progress, job.progressStage, job.error, job.message, job.projectPath, job.started, job.finished]));
setInterval(async () => {
  if (activityBusy || (document.hidden && !c4dDropImport.pending())) return;
  activityBusy = true;
  try {
    const data = await api('get_activity');
    const sessionsChanged = connectionSnapshot(data.sessions) !== connectionSnapshot(state.sessions);
    const jobsChanged = jobSnapshot(data.jobs) !== jobSnapshot(state.jobs);
    const previous = jobsChanged ? new Map(state.jobs.map(job => [job.id, job.status])) : null;
    state.sessions = data.sessions;
    state.jobs = data.jobs;
    c4dDropImport.renderActivity(data.jobs);
    if (sessionsChanged) renderConnections();
    else if (jobsChanged && (state.view === 'jobs' || materialJobsDialog.open)) renderJobs();
    if (!jobsChanged) return;
    renderJobCount();
    if (state.jobs.some(job => job.dcc === 'c4d' && previous.get(job.id) !== job.status &&
        ['done', 'failed'].includes(job.status))) c4dImportPreferences.checkCacheSize();
    for (const job of state.jobs) {
      if (previous.get(job.id) === job.status) continue;
      runtimeLog.jobResult(job);
      if (previous.has(job.id) && ['done', 'failed'].includes(job.status)) {
        toast(job.status === 'done'
          ? `${job.name} 已成功导入 ${dccs[job.dcc]?.name}`
          : `${job.name} 导入失败：${job.error}`, job.status === 'failed');
      }
    }
  } catch {
  } finally {
    activityBusy = false;
  }
}, 2500);
async function loadAssetCatalog() {
  if (native) {
    const restoreTeam = localStorage.getItem('nexus-workspace') === 'team';
    const [workspace, saved] = await Promise.all([
      workspacePicker.read().catch(e => { error(e); return null; }),
      api('team_status').catch(e => { error(e); return null; }),
    ]);
    if (workspace) personalWorkspace = workspace;
    team.configured = Boolean(saved?.configured);
    applyRememberedTeamIdentity(saved);
    if (team.configured) {
      $('#team-url').value = saved.url;
      $('#team-allow-lan').checked = saved.allowLanHttp;
      if (restoreTeam) {
        try {
          const [savedWorkspace, activity] = await Promise.all([
            readTeamWorkspace(), api('get_activity').catch(() => null),
          ]);
          if (activity) Object.assign(state, {sessions:activity.sessions, jobs:activity.jobs});
          enterTeam(savedWorkspace.catalog, savedWorkspace);
          renderConnections();
          c4dDropImport.renderActivity(state.jobs);
          return;
        } catch (e) {
          toast('无法打开上次使用的团队库，已切到个人库 · ' + (e?.message || e), true);
        }
      }
    }
  }
  loadLibraryPreferences();
  updateWorkspaceLabel();
  setView(workspaceOpeningView(libraryPreferences));
  await refresh();
  await loadCollections();
  await renderInspector(false);
}

function ensureAssetCatalog() {
  if (!assetCatalogReady) {
    if (fileWorkspace.hidden) startupStatus.classList.remove('hidden');
    assetCatalogReady = loadAssetCatalog().catch(failure => {
      assetCatalogReady = null;
      setCatalogPreviewStatus('加载工作台失败');
      throw failure;
    }).finally(() => {
      appRoot.classList.remove('app-starting');
      startupStatus.classList.add('hidden');
      if (assetCatalogReady) refreshExplorerCatalog();
    });
  }
  return assetCatalogReady;
}

function assetWorkspaceVisible() {
  return !nativeDragOut && fileWorkspace.hidden;
}

async function showCatalogPreview() {
  if (nativeDragOut) return;
  const returningFromFiles = !fileWorkspace.hidden;
  fileWorkspace.hidden = true;
  renderWorkspaceMode();
  appRoot.classList.remove('hidden');
  if (appRoot.classList.contains('app-starting')) startupStatus.classList.remove('hidden');
  workbenchTabs.ensureOpen();
  await ensureAssetCatalog();
  if (returningFromFiles && fileWorkspace.hidden) $('#page-title').focus({preventScroll:true});
}

function explorerAssetFile(asset,{retryUnavailable = false} = {}) {
  if (!asset?.path || asset.demo || !retryUnavailable && fileStates.has(asset.id) || isTeamAsset(asset) && !asset.teamMounted) return null;
  return matchFolderAddress(asset.path,[]) ? asset : null;
}

function assetRenderSequencePath(asset) {
  const path = nativeDragOut ? explorerAssetFile(asset)?.path : null;
  return path && isExplorerRenderFrame(path.split(/[\\/]/).at(-1)) ? path : null;
}

async function readExplorerDriveDetails(path) {
  const details = await invoke('local_explorer_drive_details',{path});
  const drive = /^[a-z]:/i.exec(path)?.[0].toLowerCase();
  rememberExplorerDriveAlias(drive,details?.label);
  return details;
}

function rememberExplorerDriveAlias(drive,address) {
  const share = matchFolderAddress(address,[])?.path;
  if (drive && share?.startsWith('\\\\') && explorerDriveAliases.get(drive) !== share) {
    explorerDriveAliases.set(drive,share);
    notifyExplorerDriveAliasChange(drive);
  }
}

function notifyExplorerDriveAliasChange(drive) {
  explorerAssetPathIndexScope = null;
  fileMaterialFavorites?.aliasesChanged();
  if (localExplorer.materialDriveAliasChanged(drive)) fileMaterialToolbar?.stateChanged();
}

function explorerCatalogAddress(path) {
  const normal = path && matchFolderAddress(path,[])?.path;
  if (!normal) return null;
  const remote = explorerDriveAliases.get(normal.slice(0,2).toLowerCase());
  return remote ? remote + normal.slice(2) : normal;
}

function explorerPathKey(path) {
  const normal = explorerCatalogAddress(path);
  return normal && (/^[a-z]:|^\\\\/i.test(normal) ? normal.replace(/\\+$/,'').toLowerCase() : normal);
}

function readFolderPreviewCachePaths() {
  try {
    const stored = JSON.parse(localStorage.getItem(folderPreviewCacheKey) || '[]');
    return Array.isArray(stored) ? stored.filter(path => typeof path === 'string') : [];
  } catch {
    return [];
  }
}

function folderPreviewCachePath(path) {
  const key = explorerPathKey(path);
  return key ? folderPreviewCachePaths.find(folder => explorerPathKey(folder) === key &&
    !folderPreviewCacheClearing.has(folder)) : undefined;
}

function saveFolderPreviewCachePaths(next) {
  try {
    localStorage.setItem(folderPreviewCacheKey,JSON.stringify(next));
  } catch {
    thumbnailFolderCacheStatus.textContent = '无法保存缓存文件夹设置。';
    return false;
  }
  folderPreviewCachePaths = next;
  renderFolderPreviewCacheSettings();
  return true;
}

function readExplorerPreview(command,args) {
  const directory = command === 'local_explorer_folder_thumbnail' ? args.path : assetSourceDirectory(args.path);
  const cacheFolder = folderPreviewCachePath(directory);
  return invoke(command,{...args,persist:Boolean(cacheFolder),...(cacheFolder && {cacheFolder})});
}

async function readExplorerListing(command,args) {
  const address = matchFolderAddress(args.address,[])?.path;
  let materialCacheFolder = folderPreviewCachePath(address);
  if (nativeDragOut && address && !materialCacheFolder && folderPreviewCachePaths.length) {
    const driveOf = path => /^[a-z]:/i.exec(path)?.[0].toLowerCase();
    const requestedDrive = driveOf(address);
    const drives = new Set();
    for (const configured of folderPreviewCachePaths) {
      const folder = matchFolderAddress(configured,[])?.path;
      if (!folder) continue;
      const configuredDrive = driveOf(folder);
      if (requestedDrive === configuredDrive) continue;
      if (requestedDrive) drives.add(requestedDrive);
      if (configuredDrive) drives.add(configuredDrive);
    }
    const now = Date.now();
    const unknown = [...drives].filter(drive => !explorerDriveAliases.has(drive) &&
      (folderCacheDriveChecks.get(drive)?.validUntil ?? 0) <= now);
    if (unknown.length) {
      const ready = invoke('search_network_paths',{paths:unknown.map(drive => drive+'\\')})
        .then(values => unknown.forEach((drive,index) => rememberExplorerDriveAlias(drive,values?.[index])))
        .catch(() => {});
      for (const drive of unknown) folderCacheDriveChecks.set(drive,{ready,validUntil:now+30_000});
    }
    await Promise.all([...drives].map(drive => folderCacheDriveChecks.get(drive)?.ready));
    materialCacheFolder = folderPreviewCachePath(address);
  }
  return invoke(command,{...args,...(materialCacheFolder && {materialCacheFolder})});
}

function readLegacyMaterialFavorites({refresh,teamId,memberId}) {
  return refresh ? api('material_favorites_refresh',{teamId,memberId}) : api('material_favorites_cached');
}

async function resolveMaterialFavoritePath(path) {
  const drive = /^[a-z]:/i.exec(path)?.[0].toLowerCase();
  if (!drive) return explorerCatalogAddress(path);
  const now = Date.now();
  let check = materialFavoriteDriveChecks.get(drive);
  if (!check || check.expires <= now) {
    const ready = invoke('search_network_paths',{paths:[drive+'\\']}).then(values => {
      if (!Array.isArray(values)) throw Error('无法识别素材所在的磁盘。');
      if (values[0]) rememberExplorerDriveAlias(drive,values[0]);
      else if (explorerDriveAliases.delete(drive)) notifyExplorerDriveAliasChange(drive);
    }).catch(error => {
      materialFavoriteDriveChecks.delete(drive);
      throw error;
    });
    check = {ready,expires:now+30_000};
    materialFavoriteDriveChecks.set(drive,check);
  }
  await check.ready;
  return explorerCatalogAddress(path);
}

async function removeLegacyMaterialFavorite(entry,teamId) {
  const result = isTeamAsset({id:entry.legacyId})
    ? await api('team_set_favorite',{teamId,id:entry.legacyId,favorite:false})
    : await api('patch_asset',{id:entry.legacyId,patch:{favorite:false}});
  if (result?.favorite !== false) throw Error('收藏未取消，请重试。');
}

async function readMaterialFavoriteThumbnail(entry,{size,signal}) {
  if (entry.id) {
    const image = await api('read_preview',{id:entry.id,mode:'thumbnail',size}).catch(() => null);
    if (signal?.aborted || image?.url) return image?.url;
  }
  if (signal?.aborted || !entry.path) return null;
  const path = await workspaceNetworkPath(entry.path,true);
  // Shared records may come from another member. A mapped path avoids reaching an unfamiliar host just to draw a card.
  if (signal?.aborted || !/^[a-z]:[\\/]/i.test(path)) return null;
  return readExplorerThumbnail({path,size});
}

async function openMaterialFavorite(entry) {
  if (!entry.path) throw Error('请先连接此素材所在的共享文件夹。');
  if (isFileMaterialVideo(entry)) return showFileVideoQuickPreview(entry,{startTime:fileMaterialVideo.getStartTime(entry)});
  const path = await workspaceNetworkPath(entry.path,true);
  const directory = assetSourceDirectory(path);
  const result = await localExplorer.revealSources([path],{directory,lead:path,keepTabs:true});
  if (!result?.count) throw Error('找不到收藏的文件，请检查共享文件夹是否可访问。');
  fileMaterialToolbar.setFavorites(false);
  return true;
}

async function showMaterialFavoriteContextMenu(entry,position,stillCurrent,anchor) {
  const {path,name} = entry;
  const video = isFileMaterialVideo(entry);
  const items = [];
  const actions = new Map();
  const canRun = () => stillCurrent() && !fileWorkspace.hidden;
  const separator = {separator:true};
  function add(id,label,run) {
    items.push({id,label,disabled:!run});
    if (run) actions.set(id,run);
  }
  async function copyText(text,message) {
    await copyWorkspaceText(text);
    toast(message);
  }
  const open = video ? () => openMaterialFavorite(entry) : () => invoke('open_local_file',{path});
  add('open',video ? '在素材工作区播放' : '打开',path ? open : null);
  if (path) {
    add('open-with','打开方式…',() => openExplorerFileWith(path));
    add('locate-asset','在素材工作区查看',() => browseFolderAssets({path,selectedPath:path}));
    if (nativeDragOut && explorerC4dSource(path)) {
      add('send-to-c4d','发送到 Cinema 4D…',() => sendExplorerFilesToC4d({files:[entry],stillSelected:canRun}));
      const conversion = explorerC4dProjectMenu(path);
      if (conversion) {
        items.push(conversion);
        for (const {id} of conversion.children) {
          actions.set(id,() => queueC4dProject(explorerC4dSource(path),id.split(':')[1],canRun));
        }
      }
    }
    items.push(separator);
    add('cut','剪切',() => invoke('local_explorer_clipboard',{action:'cut',path}));
    add('copy','复制',() => invoke('local_explorer_clipboard',{action:'copy',path}));
    add('copy-path','复制路径',() => copyText(path,'路径已复制。'));
    const children = explorerPathFormats.map(([format,label]) => {
      const id = 'copy-path:' + format;
      actions.set(id,() => copyText(formatExplorerPaths([path],format),'路径已复制。'));
      return {id,label};
    });
    items.push({id:'copy-path-formats',label:'复制路径为',children});
  }
  add('copy-names',path ? '复制原文件名' : '复制素材名称',
    () => copyText(path?.split(/[\\/]/).at(-1) || name,'名称已复制。'));
  if (path) {
    items.push(separator);
    add('reveal','在资源管理器中显示',() => invoke('reveal_local_file',{path}));
    add('properties','属性',() => invoke('local_explorer_file_action',{action:'properties',path}));
    if (entry.shared || entry.local || entry.legacyId)
      add('unfavorite','取消收藏',() => fileMaterialFavorites.changeFavorite(entry,false));
  }
  if (path && nativeDragOut) items.push(separator,{id:'system-menu',label:'显示系统菜单…'});
  let action;
  do {
    action = await explorerContextMenu({...position,items});
    if (!canRun()) return;
    if (action !== 'system-menu') break;
    action = await localExplorer.showExternalEntrySystemMenu({path,anchor,position,stillCurrent:canRun});
  } while (action === 'nexus-actions' && canRun());
  if (canRun()) await actions.get(action)?.();
}

const explorerMeshFormats = new Set(['obj','fbx','stl','ply','glb','gltf']);
const explorerVideoFormats = new Set(['mp4','m4v','mov','webm','mkv','avi','mpeg','mpg','wmv']);
let explorerVideoThumbnails = Promise.resolve();
async function readExplorerThumbnail({teamAssetId,...args}) {
  if (teamAssetId?.startsWith('team:')) {
    for (const size of new Set([args.size,thumbnailSize])) {
      const cached = await invoke('read_preview',{id:teamAssetId,mode:'thumbnail_cached',size}).catch(() => null);
      if (cached?.url?.startsWith('data:image/')) return cached.url;
    }
    const settings = teamThumbnailCacheState()?.data;
    if (settings?.thumbnailCacheShared && fileTeamThumbnailCacheTarget(settings)) {
      const shared = await invoke('read_preview',{id:teamAssetId,mode:'thumbnail_shared',size:args.size}).catch(() => null);
      if (shared?.url?.startsWith('data:image/')) return shared.url;
    }
  }
  const cover = await readExplorerPreview('local_explorer_thumbnail',args).catch(() => null);
  if (cover || !fileAssetWorkspaceActive || fileWorkspace.hidden) return cover;
  const ext = args.path.split('.').at(-1).toLowerCase();
  if (explorerMeshFormats.has(ext)) {
    const payload = await readExplorerPreview('local_explorer_mesh_thumbnail_data',args);
    if (!payload) return null;
    if (payload.url) return payload.url;
    thumbnailRenderer.fixedSize = {width:args.size,height:Math.round(args.size * 234 / 320)};
    loadMesh(thumbnailRenderer,payload,{ext:payload.ext});
    const dataUrl = thumbnailRenderer.canvas.toDataURL('image/webp',.84);
    if (payload.cacheKey)
      void readExplorerPreview('store_local_explorer_mesh_thumbnail',{...args,dataUrl,cacheKey:payload.cacheKey}).catch(() => {});
    return dataUrl;
  }
  if (explorerVideoFormats.has(ext)) {
    const next = explorerVideoThumbnails.then(async () => {
      if (!fileAssetWorkspaceActive || fileWorkspace.hidden) return null;
      const source = await readExplorerPreview('local_explorer_video_thumbnail_source',args);
      if (!source?.url) return null;
      const dataUrl = await captureVideoThumbnail(source.url,args.size,performance.now() + 8_000);
      if (dataUrl && source.cacheKey) {
        void readExplorerPreview('store_local_explorer_video_thumbnail',{...args,dataUrl,cacheKey:source.cacheKey}).catch(() => {});
      }
      return dataUrl;
    });
    explorerVideoThumbnails = next.catch(() => {});
    return next;
  }
  return null;
}

let explorerAssetPathIndex;
let explorerAssetPathIndexScope;
let explorerAmbiguousPaths;
function indexedExplorerFile(path, {unique = false} = {}) {
  if (explorerAssetPathIndexScope !== assetsById) {
    explorerAssetPathIndexScope = assetsById;
    explorerAssetPathIndex = new Map();
    explorerAmbiguousPaths = new Set();
    for (const asset of assetsById.values()) {
      const file = explorerAssetFile(asset);
      if (!file) continue;
      const key = explorerPathKey(file.path);
      if (explorerAssetPathIndex.has(key)) explorerAmbiguousPaths.add(key);
      else explorerAssetPathIndex.set(key,file.id);
    }
  }
  const key = explorerPathKey(path);
  if (unique && explorerAmbiguousPaths.has(key)) return null;
  return explorerAssetFile(assetsById.get(explorerAssetPathIndex.get(key)));
}

function refreshExplorerCatalog() {
  localExplorer.refreshAssetDetails?.();
  fileInspector?.refreshMetadata?.();
  syncIndexedMoveRecovery();
}

if (nativeDragOut) indexedMoveRecovery = initExplorerIndexedRecovery({
  notice:$('[data-indexed-move-recovery-notice]'),dialog:$('#explorer-indexed-move-recovery'),
  inspect:() => invoke('indexed_file_move_recovery_status',{}),
  recover:args => api('recover_indexed_local_file_moves',args),
  onResolved(entries) {
    localExplorer.refreshAfterTransfer({paths:entries.flatMap(({oldPath,path}) => [oldPath,path]),effect:'move'});
  },
});

function syncIndexedMoveRecovery() {
  if (!indexedMoveRecovery) return;
  const awaitingCatalog = !assetCatalogReady || appRoot.classList.contains('app-starting');
  const teamScope = team.active || awaitingCatalog && localStorage.getItem('nexus-workspace') === 'team';
  indexedMoveRecovery.sync(fileWorkspace.hidden || teamScope ? null : collectionScope());
}

function verifyExplorerVersionSource(record, scope) {
  const asset = indexedExplorerFile(record.path, {unique:true});
  if (scope !== collectionScope() || !asset || asset.id !== record.id) throw Error('文件对应的资产已变化');
  return asset;
}

function verifyExplorerVersionSelection(record, scope) {
  if (fileWorkspace.hidden || explorerPathKey(localExplorer.getSelectedPath()) !== explorerPathKey(record.path))
    throw Error('文件选择已变化，请重新选择文件。');
  return verifyExplorerVersionSource(record,scope);
}

function assetReferenceContext(record,scope,stillRequested,fromFiles) {
  const epoch = team.epoch;
  const sameWorkspace = () => scope === collectionScope() && epoch === team.epoch;
  const current = () => sameWorkspace() && stillRequested() && (fromFiles
    ? !fileWorkspace.hidden && $('#file-explorer-inspector').checkVisibility()
    : fileWorkspace.hidden && isAssetView() && selected()?.id === record.id && $('#inspector').checkVisibility());
  const source = () => {
    if (fromFiles) return verifyExplorerVersionSource(record, scope);
    const asset = selected();
    if (asset?.id !== record.id || (asset.path || asset.relativePath) !== record.path) throw Error('当前资产已变化');
    return asset;
  };
  return {source,current,sameWorkspace,fromFiles};
}

async function loadAssetReferences({source,current}) {
  if (!current()) return [];
  const asset = source();
  return state.collections.filter(collection => collection.assetIds.includes(asset.id))
    .map(({id,name}) => ({kind:'collection',id,name}));
}

let assetReferenceNavigation = 0;
async function openAssetReference({source,current,sameWorkspace,fromFiles},reference,scope) {
  const navigation = ++assetReferenceNavigation;
  const sameRequest = () => navigation === assetReferenceNavigation && sameWorkspace();
  if (!current()) return;
  if (editor.saving || editor.dirty && !await confirmDiscardWorkspaceEdits(true)) return;
  if (!current() || !sameRequest()) return;
  const asset = source();
  const found = reference.kind === 'collection' && state.collections.some(collection => collection.id === reference.id && collection.assetIds.includes(asset.id));
  if (!current() || !sameRequest() || editor.saving) return;
  if (!found) throw Error('这条引用已移除');
  source();
  editor.dirty = false;
  if (fromFiles) showFileCollectionReference(reference.id);
  else openCollection(reference.id);
}

function selectedFileCollectionEntries() {
  if (fileMaterialFavorites?.isVisible()) {
    const entry = fileMaterialFavorites.getSelectedEntry();
    return entry?.path ? [entry] : [];
  }
  return localExplorer.getSelectedEntries().filter(entry => !entry.isDirectory && entry.path);
}

function renderFileCollectionSelection() {
  const writable = fileCollectionsView?.scope === collectionScope() && fileCollectionsView.writable;
  fileCollectionNew.disabled = !writable;
  fileCollectionAdd.disabled = !writable || !selectedFileCollectionEntries().length;
}

function renderFileCollections(message) {
  if (fileAssetDock.hidden || fileCollectionsPanel.hidden) return;
  const view = fileCollectionsView?.scope === collectionScope() ? fileCollectionsView : null;
  const items = view ? state.collections : [];
  const status = message || view?.message || (view && !items.length ? '暂无合集' : '');
  if (fileCollectionsStatus.textContent !== status) fileCollectionsStatus.textContent = status;
  fileCollectionsStatus.hidden = !status;
  const markup = items.map(collection => {
    const id = escape(collection.id);
    const name = escape(collection.name);
    return '<div class="file-team-file-row">' +
      '<button type="button" class="button subtle file-team-button" data-open-file-collection="' + id + '" title="' + name + '">' +
      name + '<small class="file-team-collection-count">' + collection.assetIds.length + '</small></button>' +
      '<button type="button" class="button subtle file-team-collection-manage" data-edit-file-collection="' + id +
      '" aria-label="管理合集 ' + name + '"' + (view.writable ? '' : ' disabled') + '>' + icon('more') + '</button></div>';
  }).join('');
  if (markup !== fileCollectionsMarkup) {
    fileCollectionsMarkup = markup;
    fileCollectionsList.innerHTML = markup;
  }
  renderFileCollectionSelection();
}

async function loadFileCollections() {
  const request = ++fileCollectionsLoad;
  fileCollectionsView = null;
  renderFileCollections('正在读取合集…');
  try {
    await ensureAssetCatalog();
    if (request !== fileCollectionsLoad) return;
    const scope = collectionScope();
    const result = await loadCollections();
    if (request !== fileCollectionsLoad || scope !== collectionScope()) return;
    fileCollectionsView = {scope, writable:!team.active || result?.available === true, message:result?.message};
    renderFileCollections();
  } catch {
    if (request === fileCollectionsLoad) renderFileCollections('读取合集失败，请重新打开「合集」重试。');
  }
}

async function addMaterialSelectionToCollection(entries,onComplete) {
  const savedScope = assetCatalogReady && !appRoot.classList.contains('app-starting') ? collectionScope() : null;
  const selectedPaths = entries.filter(entry => !entry.isDirectory && entry.path).map(entry => entry.path);
  if (!selectedPaths.length) return;
  await ensureAssetCatalog();
  const scope = collectionScope();
  if (savedScope && savedScope !== scope) throw Error('工作空间已切换，请重新选择文件。');
  const result = await loadCollections();
  if (scope !== collectionScope()) throw Error('工作空间已切换，请重新选择文件。');
  if (team.active && result?.available !== true) throw Error(result?.message || '暂时无法修改团队合集。');
  if ($('#collection-dialog').open) return;

  const paths = [...new Map(selectedPaths.map(path => [explorerPathKey(path),path]).filter(([key]) => key)).values()];
  const indexed = paths.map(path => indexedExplorerFile(path,{unique:true}));
  const ids = [...new Set(indexed.map(asset => asset?.id).filter(Boolean))];
  const pending = team.active ? [] : paths.filter((path,index) => !indexed[index] && !indexedExplorerFile(path));
  if (!ids.length && !pending.length) throw Error('所选文件尚无可加入当前合集的明确索引记录。');
  showCollectionDialog('add',ids,undefined,{total:paths.length,paths,pending},onComplete);
}

fileCollectionNew.addEventListener('click',() => showCollectionDialog('new'));
fileCollectionAdd.addEventListener('click',() => {
  const entries = selectedFileCollectionEntries();
  const ids = [...new Set(entries.map(entry => indexedExplorerFile(entry.path,{unique:true})?.id).filter(Boolean))];
  if (!ids.length) {
    toast('所选文件尚无可加入当前合集的索引记录。',true);
    return;
  }
  if (ids.length < entries.length) toast('将加入其中 ' + ids.length + ' 个已有索引的文件。',true);
  showCollectionDialog('add',ids);
});
fileCollectionsList.addEventListener('click',event => {
  if (fileCollectionsView?.scope !== collectionScope()) return;
  const button = event.target.closest('button');
  if (button?.dataset.openFileCollection) showFileCollectionReference(button.dataset.openFileCollection);
  if (button?.dataset.editFileCollection) {
    const collection = state.collections.find(item => item.id === button.dataset.editFileCollection);
    if (collection) showCollectionDialog('edit',[],collection);
  }
});

const fileCollectionReference = $('#file-collection-reference-dialog');
const fileCollectionReferenceStatus = $('#file-collection-reference-status');
let fileCollectionReferenceDraft;

function currentCollectionReference(draft) {
  return draft === fileCollectionReferenceDraft && fileCollectionReference.open && draft.scope === collectionScope();
}

function setCollectionReferenceStatus(message = '') {
  fileCollectionReferenceStatus.textContent = message;
  fileCollectionReferenceStatus.hidden = !message;
}

function renderCollectionReference(draft, focusId) {
  const collection = state.collections.find(item => item.id === draft.id);
  $('#file-collection-reference-title').textContent = collection?.name || '合集';
  const list = $('#file-collection-reference-files');
  const rows = (collection?.assetIds || []).map((id,index) => {
    const row = document.createElement('div');
    row.className = 'file-collection-reference-row';
    const asset = assetsById.get(id);
    const file = explorerAssetFile(asset,{retryUnavailable:true});
    const unavailable = !file || draft.unavailable.has(id) || fileStates.has(id);
    const label = asset?.name || '原件 ' + (index + 1);
    const open = document.createElement('button');
    open.className = 'nav-item';
    open.type = 'button';
    open.dataset.fileCollectionReference = id;
    open.textContent = label + (unavailable ? ' · 无法访问' : '');
    open.title = file?.path || asset?.relativePath || label;
    open.disabled = !file;
    open.addEventListener('click',() => void openCollectionReferenceFile(draft,id,file));
    row.append(open);
    if (native && unavailable) {
      const relink = document.createElement('button');
      relink.className = 'text-button';
      relink.type = 'button';
      relink.textContent = '重新定位';
      relink.setAttribute('aria-label','重新定位 ' + label);
      relink.addEventListener('click',() => void replaceCollectionReferenceFile(draft,id,asset?.path));
      row.append(relink);
    }
    return row;
  });
  list.replaceChildren(...rows);
  if (!rows.length) list.textContent = collection ? '暂无可显示的资产' : '合集已移除';
  if (focusId !== undefined) {
    const focus = [...list.querySelectorAll('[data-file-collection-reference]')]
      .find(button => button.dataset.fileCollectionReference === focusId);
    (focus?.parentElement.querySelector('.text-button') || focus)?.focus({preventScroll:true});
  }
}

async function collectionOriginalAvailable(id) {
  if (!native) return true;
  const result = await api('check_workspace_files',{ids:[id]});
  return !result.missing.includes(id) && !result.unavailable.includes(id);
}

async function openCollectionReferenceFile(draft,id,file) {
  if (!currentCollectionReference(draft) || draft.busy || !file) return;
  draft.busy = true;
  setCollectionReferenceStatus('正在检查原件…');
  try {
    const available = await collectionOriginalAvailable(id);
    if (!currentCollectionReference(draft)) return;
    if (!available) {
      draft.unavailable.add(id);
      renderCollectionReference(draft,id);
      setCollectionReferenceStatus('原件无法访问。若已改名或移动，可以重新定位。');
      return;
    }
    fileCollectionReference.close();
    await browseFolderAssets({path:file.path,selectedPath:file.path});
  } catch (failure) {
    if (currentCollectionReference(draft)) setCollectionReferenceStatus(String(failure?.message || failure));
    else if (draft.scope === collectionScope()) error(failure);
  } finally { draft.busy = false; }
}

async function replaceCollectionReferenceFile(draft,id,originalPath) {
  if (!currentCollectionReference(draft) || draft.busy) return;
  draft.busy = true;
  setCollectionReferenceStatus('');
  try {
    const path = await api('pick_collection_replacement',originalPath ? {originalPath} : {});
    if (!path || !currentCollectionReference(draft)) return;
    setCollectionReferenceStatus('正在更新合集引用…');
    const network = await workspaceNetworkPath(path,false);
    if (!currentCollectionReference(draft)) return;
    const findReplacement = () => {
      const picked = indexedExplorerFile(path,{unique:true}) || indexedExplorerFile(network,{unique:true});
      const current = explorerAssetFile(assetsById.get(id),{retryUnavailable:true});
      return picked || (current && [path,network].some(location => explorerPathKey(location) === explorerPathKey(current.path)) ? current : null);
    };
    let replacement = findReplacement();
    if (!replacement && team.active) {
      await refreshTeam(true);
      if (!currentCollectionReference(draft)) return;
      replacement = findReplacement();
    }
    if (!replacement) {
      if (team.active || !originalPath) throw Error('当前索引中没有所选文件，请更新所在文件夹的索引后重试。');
      await relinkFile(id,path);
    } else {
      if (!await collectionOriginalAvailable(replacement.id)) throw Error('所选原件目前无法访问。');
      if (!currentCollectionReference(draft)) return;
      await collectionRequest('replace_collection_member',{id:draft.id,previousId:id,replacementId:replacement.id},draft.scope);
      if (draft.scope !== collectionScope()) return;
      await loadCollections();
    }
    if (!currentCollectionReference(draft)) return;
    draft.unavailable.delete(id);
    fileStates.delete(replacement?.id || id);
    renderCollectionReference(draft,replacement?.id || id);
    setCollectionReferenceStatus('已更新合集引用。');
  } catch (failure) {
    if (currentCollectionReference(draft)) setCollectionReferenceStatus(String(failure?.message || failure));
  } finally { draft.busy = false; }
}

function showFileCollectionReference(id) {
  if (!state.collections.some(item => item.id === id)) return;
  const draft = fileCollectionReferenceDraft = {id,scope:collectionScope(),unavailable:new Set(),busy:false};
  setCollectionReferenceStatus('');
  renderCollectionReference(draft);
  openDialog('#file-collection-reference-dialog');
}

function pinExplorerAssetFolders(entries) {
  if (nativeDragOut && !fileWorkspace.hidden) workspaceNavigation.pinFileFolders(entries);
}

async function browseFolderAssets({path,isDirectory,selectedPath,selectedPaths}) {
  const directory = isDirectory ? path : assetSourceDirectory(path);
  if (!directory || fileWorkspace.hidden || fileMaterialModeControls.hasAttribute('aria-busy')) return;
  const fileTab = localExplorer.getTabIdentity();
  const files = isDirectory ? (selectedPaths || []) : [path];
  if (files.length) {
    showMaterialFolder();
    fileMaterialToolbar?.setFavorites(false);
    const located = await localExplorer.locateMaterialFiles(files,{directory,lead:selectedPath || files[0]});
    if (!located && !fileWorkspace.hidden && fileTab === localExplorer.getTabIdentity())
      throw Error('素材工作区未找到所选文件，请检查位置或刷新列表。');
    return;
  }
  if (explorerPathKey(directory) !== explorerPathKey(localExplorer.getCurrentDirectory())) {
    if (!await localExplorer.openPath(directory) || fileTab !== localExplorer.getTabIdentity()) return;
  }
  if (!fileWorkspace.hidden) {
    showMaterialFolder();
    fileMaterialToolbar?.setFavorites(false);
  }
}

if (nativeDragOut) window.addEventListener('keydown',event => {
  if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey || !event.ctrlKey ||
      !event.shiftKey || event.key.toLowerCase() !== 'l' || $('dialog[open]')) return;
  event.preventDefault();
  toggleMaterialFolder();
},{capture:true});

async function resolveExplorerCollectionFiles({scope,files}) {
  if (ingestBusy) throw Error('已有导入任务，请稍后再试');
  const pending = files.paths.filter(path => !indexedExplorerFile(path));
  if (pending.length && !files.receipt) {
    ingestBusy = true;
    $('#collection-status').textContent = team.active ? '正在导入并索引新文件…' : '正在索引新文件…';
    try {
      if (team.active) {
        const select = $('#collection-import-target');
        const target = select.value !== '' && files.targets[Number(select.value)];
        if (!target) throw Error('请选择团队目录');
        const result = await api('team_import_paths', {
          teamId:team.info.team.id,libraryId:target.libraryId,folder:target.folder,paths:pending,
        });
        files.receipt = {libraryId:target.libraryId,paths:result.files || [],errors:result.errors || []};
        $('#collection-import-target-field').classList.add('hidden');
        select.required = false;
      } else {
        const result = await api('ingest_drop', {paths:pending,libraryId:files.libraryId});
        files.receipt = {errors:result.errors || []};
      }
    } finally { ingestBusy = false; }
  }
  if (scope !== collectionScope()) throw Error('工作空间已切换');
  if (files.receipt) {
    if (team.active) await refreshTeam(true);
    else await refresh();
  }
  if (scope !== collectionScope()) throw Error('工作空间已切换');
  const ids = new Set(files.paths.map(path => indexedExplorerFile(path, {unique:true})?.id).filter(Boolean));
  const receipt = files.receipt;
  if (receipt?.paths?.length) {
    const imported = new Set(receipt.paths);
    for (const asset of assetsByLibrary.get(receipt.libraryId) || []) {
      if (imported.has(asset.relativePath)) ids.add(asset.id);
    }
  }
  if (!ids.size) throw Error(receipt?.errors[0] || '未找到可加入合集的资产。如果正在同步，请稍后再试。');
  return [...ids];
}

async function openAssetSourceInFolder(id) {
  if (!nativeDragOut) return api('reveal_asset',{id});
  const asset = explorerAssetFile(assetsById.get(id));
  const directory = asset && assetSourceDirectory(asset.path);
  if (!directory) throw Error('当前无法访问这项资产的原文件');
  revealFileWorkspace();
  await localExplorer.revealSource(asset.path,{directory});
}

function assetSourceDirectory(path) {
  const normalized = matchFolderAddress(path,[])?.path;
  const parent = normalized?.replace(/[\\/][^\\/]+$/,'');
  return parent !== normalized ? matchFolderAddress(parent || '/',[])?.path : null;
}

function revealFileWorkspace() {
  if (!fileWorkspace.hidden) return showIntegratedFileList();
  fileAssetWorkspaceActive = false;
  closeAssetMenu();
  closeTopTools();
  filesOverlay.classList.add('hidden');
  appRoot.classList.add('hidden');
  fileWorkspace.hidden = false;
  if (nativeDragOut) void syncConfiguredFileThumbnailCache({force:true});
  renderWorkspaceMode();
  fileWorkspaceShown = true;
  startupStatus.classList.add('hidden');
}

function renderWorkspaceMode() {
  const files = !fileWorkspace.hidden;
  workspaceBar.hidden = !native || !files;
  workspaceBar.dataset.activeWorkspace = files ? 'files' : '';
  renderFileAssetDock();
  syncIndexedMoveRecovery();
}

async function showFileWorkspace() {
  revealFileWorkspace();
  await localExplorer.show();
}

async function openDetachedTab(tab) {
  const restored = await invoke('open_detached_workspace_tab',{payload:{kind:'files',tab}});
  if (!restored) toast('新窗口未能恢复此标签页，原标签页已保留',true);
  return restored === true;
}

async function restoreDetachedWindow() {
  const payload = await invoke('take_detached_workspace_tab');
  if (!payload) return showFileWorkspace();
  let restored = false;
  try {
    if (payload.kind === 'files') {
      revealFileWorkspace();
      restored = await localExplorer.restoreDetachedTab(payload.tab);
    } else await showFileWorkspace();
  } finally {
    await invoke('finish_detached_workspace_tab',{restored});
  }
}

let folderLaunchesReady = false;
let pendingFolderLaunch = false;
let openingFolderLaunches = false;
async function openShellFolders() {
  if (!nativeDragOut) return;
  pendingFolderLaunch = true;
  if (!folderLaunchesReady || openingFolderLaunches) return;
  openingFolderLaunches = true;
  try {
    while (pendingFolderLaunch) {
      pendingFolderLaunch = false;
      const paths = await invoke('take_shell_folder_launches');
      if (!Array.isArray(paths) || !paths.length) continue;
      revealFileWorkspace();
      for (const path of paths) {
        if (fileWorkspace.hidden) break;
        await localExplorer.openShellPath(path);
      }
    }
  } catch (failure) {
    error(failure);
  } finally {
    openingFolderLaunches = false;
  }
}

// Shared tools have moved into the folder frame. The preview shell is browser/macOS-only.
if (nativeDragOut) appRoot.remove();

if (detachedWindow) {
  await restoreDetachedWindow().catch(error);
} else if (nativeDragOut) {
  const upgradeSession = localExplorer.prepareUpgradeRestore(await clientVersion);
  await window.__TAURI__.event.listen('nexus-local-folder-request', openShellFolders).catch(error);
  folderLaunchesReady = true;
  await openShellFolders();
  if (!fileWorkspaceShown) {
    if (upgradeSession) {
      revealFileWorkspace();
      if (upgradeSession.materialView ?? (filePreferences.get().startWorkspace === 'assets')) showMaterialFolder();
      await localExplorer.show(upgradeSession).catch(error);
    } else {
      await showFileWorkspace().catch(error);
      if (filePreferences.get().startWorkspace === 'assets') showMaterialFolder();
    }
  }
  window.addEventListener('blur',localExplorer.persistTabSession);
  window.addEventListener('pagehide',localExplorer.persistTabSession);
} else await showCatalogPreview().catch(error);
void clientVersion.then(version => { if (version) releaseNotes.activate(version); });
