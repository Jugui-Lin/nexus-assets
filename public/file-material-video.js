import {initVideoHoverPreview} from './video-hover-preview.js';
import {initVideoCardDurations} from './video-card-durations.js';

const videoExtension = /\.(?:mp4|m4v|f4p|f4v|webm|mov|mkv|3gp|amv|avi|flv|m2v|mp2|mpe|mpeg|mpg|wmv)$/i;
const videoEntries = new WeakMap();
const metadataTimeout = 8_000;

export function isFileMaterialVideo(entry) {
  return Boolean(entry?.path && !entry.isDirectory && videoExtension.test(entry.path));
}

export function addMaterialVideoCard(entry,button,cell,playIcon) {
  if (!isFileMaterialVideo(entry)) return;
  const owner = button.ownerDocument;
  const surface = owner.createElement('span');
  surface.className = 'file-material-video-surface';
  surface.setAttribute('data-material-video-surface','');
  surface.setAttribute('aria-hidden','true');
  videoEntries.set(surface,entry);

  const duration = owner.createElement('span');
  duration.className = 'card-video-duration hidden';
  duration.dataset.videoDuration = entry.path;
  surface.append(duration);
  button.append(surface);

  const play = owner.createElement('button');
  play.type = 'button';
  play.className = 'file-material-video-open';
  play.setAttribute('data-material-video-open','');
  play.setAttribute('aria-label','播放视频 ' + entry.name);
  play.title = '播放视频';
  play.append(playIcon);
  cell.append(play);
}

function mediaUrls(source) {
  return [...new Set((typeof source === 'string' ? [source] :
    [source?.url,source?.fallbackUrl]).filter(Boolean))];
}

async function videoDuration(owner,media,signal) {
  signal.throwIfAborted();
  const sources = mediaUrls(media);
  if (!sources.length) return;
  const video = owner.createElement('video');
  video.preload = 'metadata';
  video.crossOrigin = 'anonymous';
  return new Promise(resolve => {
    const timeout = setTimeout(() => finish(),metadataTimeout);
    const abort = () => finish();
    function finish(duration) {
      clearTimeout(timeout);
      signal.removeEventListener('abort',abort);
      video.onloadedmetadata = video.onerror = null;
      video.removeAttribute('src');
      video.load();
      resolve(duration);
    }
    function next() {
      if (sources.length) video.src = sources.shift();
      else finish();
    }
    video.onloadedmetadata = () => finish(video.duration);
    video.onerror = next;
    signal.addEventListener('abort',abort,{once:true});
    next();
  });
}

export function initFileMaterialVideo({root,getSource,getMetadataSource = getSource,getSurface,isActive,openPlayer}) {
  const owner = root.ownerDocument;
  const scroller = root.querySelector('.local-explorer-table-scroll');
  const favorites = root.querySelector('#file-material-favorites-page');
  const table = scroller.querySelector('table');
  const rows = table.tBodies[0];
  const positions = new WeakMap();
  function surfaceAt(target) {
    const thumb = target.closest('[data-material-video-surface]');
    const entry = videoEntries.get(thumb);
    return entry ? {thumb,entry} : getSurface?.(target);
  }
  const hover = initVideoHoverPreview({
    grid:root, scrollContainer:scroller,
    targetAt(target) {
      const surface = surfaceAt(target);
      return surface?.thumb && isFileMaterialVideo(surface.entry)
        ? {thumb:surface.thumb,id:surface.entry.path} : null;
    },
    canPreview:() => true,
    source:getSource,
    isBlocked:() => !isActive() || root.hasAttribute('data-file-dragging') ||
      scroller.hasAttribute('data-explorer-marquee-selecting') || Boolean(owner.querySelector('dialog[open]')),
    onPosition:(thumb,time) => positions.set(thumb,time),
  });
  const durations = initVideoCardDurations({
    grid:table, scope:() => 'file-material',
    lookup(_id,badge) {
      if (!isActive() || favorites && !favorites.hidden) return;
      const entry = videoEntries.get(badge.parentElement);
      return entry && {...entry,id:entry.path};
    },
    async measure(entry,signal) {
      const media = await getMetadataSource(entry.path);
      return videoDuration(owner,media,signal);
    },
    onDuration(badge,entry,label) {
      badge.closest('.local-explorer-entry')?.setAttribute('aria-label',entry.name + '，视频时长 ' + label);
    },
  });
  function refresh() {
    hover.stop();
    durations.refresh();
  }

  const observer = new MutationObserver(refresh);
  observer.observe(rows,{childList:true});
  observer.observe(table,{attributes:true,attributeFilter:['data-material-cards','hidden']});
  observer.observe(root,{attributes:true,attributeFilter:['data-showing-material-folder','hidden']});
  if (favorites && getSurface) {
    const favoriteObserver = new MutationObserver(records => {
      if (records.some(record => record.target === favorites ||
        record.target.classList.contains('file-material-favorites-grid'))) refresh();
    });
    favoriteObserver.observe(favorites,{attributes:true,attributeFilter:['hidden'],childList:true,subtree:true});
    favorites.addEventListener('scroll',hover.stop,{passive:true});
  }
  scroller.addEventListener('click',event => {
    const action = event.target.closest('[data-material-video-open]');
    const surface = action?.parentElement.querySelector('[data-material-video-surface]');
    const entry = videoEntries.get(surface);
    if (!entry || !isActive()) return;
    event.preventDefault();
    event.stopPropagation();
    const startTime = hover.positionFor(surface) ?? positions.get(surface) ?? 0;
    hover.stop();
    openPlayer(entry,{startTime});
  },{capture:true});

  refresh();
  return {
    stop:hover.stop,
    refresh,
    getStartTime(entry) {
      const surfaces = favorites && !favorites.hidden
        ? favorites.querySelectorAll('.file-material-favorite-preview')
        : rows.querySelectorAll('[data-material-video-surface]');
      const thumb = [...surfaces].find(candidate => surfaceAt(candidate)?.entry?.path === entry.path);
      return thumb ? hover.positionFor(thumb) ?? positions.get(thumb) ?? 0 : 0;
    },
  };
}
