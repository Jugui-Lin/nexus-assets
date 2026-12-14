import {formatVideoRangePoint} from './video-range-loop.js';

const stages = {
  palette: '正在生成 GIF 调色板…',
  encoding: '正在编码片段…',
  saving: '正在保存片段…',
};

export function initVideoClipExport({dialog,range,invoke,listenProgress,openFolder,notify,onExportFinished}) {
  const trigger = dialog.querySelector('#quick-video-export');
  const options = dialog.querySelector('#quick-video-export-options');
  const summary = options.querySelector('#quick-video-export-range');
  const formats = [...options.querySelectorAll('[data-video-clip-format]')];
  const status = dialog.querySelector('#quick-video-export-status');
  const feedback = dialog.querySelector('#quick-video-export-feedback');
  const progressRow = dialog.querySelector('#quick-video-export-progress-row');
  const progress = dialog.querySelector('#quick-video-export-progress');
  const percentage = dialog.querySelector('#quick-video-export-percentage');
  const reveal = dialog.querySelector('#quick-video-export-reveal');
  let source = null;
  let activeJob = null;
  let savedPath = null;

  const video = dialog.querySelector('#quick-preview-video');
  const save = options.querySelector('#clip-save');
  const estimate = options.querySelector('#clip-estimate');
  const fields = Object.fromEntries([...options.querySelectorAll('select')].map(el => [el.name,el]));
  const key = 'nexus.clip-settings.v1';
  let preferences = {};
  try {
    const data = JSON.parse(localStorage.getItem(key));
    if (data && typeof data === 'object' && !Array.isArray(data)) preferences = data;
  } catch { /* Storage may be disabled. */ }
  let format;

  function settings() {
    const {maxEdge,quality,fps,speed,repeat,audio} = fields;
    return {maxEdge:+maxEdge.value,quality:+quality.value,fps:+fps.value,
      speed:+speed.value,repeat:repeat.value === '1',audio:audio.value === '1'};
  }

  function remember() {
    preferences[format] = settings();
    preferences.format = format;
    try { localStorage.setItem(key,JSON.stringify(preferences)); } catch { /* Keep session settings. */ }
  }

  function selectFormat(next) {
    format = next;
    const gif = format === 'gif';
    const edges = gif ? [480,720,960,1280] : [1280,1920,2560,3840];
    fields.maxEdge.replaceChildren(new Option('原尺寸','0'),...edges.map(n => new Option(n+' px',String(n))));
    const defaults = {maxEdge:gif ? 960 : 0,quality:1,fps:15,speed:1,repeat:1,audio:1};
    for (const [name,field] of Object.entries(fields)) {
      const value = preferences[format]?.[name];
      field.value = String(typeof value === 'boolean' ? +value : value);
      if (field.selectedIndex < 0) field.value = String(defaults[name]);
    }
    for (const label of options.querySelectorAll('[data-for]')) label.hidden = label.dataset.for !== format;
    for (const button of formats) button.setAttribute('aria-pressed',String(button.dataset.videoClipFormat === format));
    save.textContent = '导出 ' + format.toUpperCase();
    render();
  }

  function estimateText(clip) {
    if (!clip) return '';
    const {videoWidth:w,videoHeight:h} = video;
    const {maxEdge,quality,fps,speed,audio} = settings();
    const gif = format === 'gif';
    const seconds = (clip.endSeconds - clip.startSeconds) / (gif ? speed : 1);
    const duration = seconds.toFixed(2) + ' 秒';
    if (!w || !h) return duration;
    const ratio = maxEdge ? Math.min(1,maxEdge/Math.max(w,h)) : 1;
    const pixels = w*h*ratio*ratio;
    // Approximate indexed bytes per pixel or H.264 bits per pixel per second.
    const bytes = seconds * (gif ? pixels*fps*[0.38,0.65,0.8][quality]
      : (pixels*[2,5,10][quality] + (audio ? 192000 : 0))/8);
    const size = bytes < 1048576 ? Math.ceil(bytes/1024)+' KB' : (bytes/1048576).toFixed(1)+' MB';
    return duration + ' · 预估 ' + size;
  }

  function render() {
    const clip = range.getClip();
    trigger.hidden = !source;
    trigger.disabled = Boolean(activeJob);
    trigger.textContent = activeJob ? '导出中…' : '导出片段';
    summary.textContent = clip ? formatVideoRangePoint(clip.startSeconds) + '–' + formatVideoRangePoint(clip.endSeconds)
      : '先拖动时间轴上的入点或出点';
    estimate.textContent = estimateText(clip);
    estimate.hidden = !clip;
    save.disabled = !source || !clip || Boolean(activeJob);
  }

  const current = job => dialog.open && job.source === source;

  function report(message,failed = false) {
    status.hidden = false;
    feedback.toggleAttribute('data-error',failed);
    if (feedback.textContent !== message) feedback.textContent = feedback.title = message;
  }

  function resetFeedback() {
    savedPath = null;
    status.hidden = progressRow.hidden = reveal.hidden = true;
    reveal.disabled = false;
    feedback.textContent = feedback.title = percentage.textContent = '';
    progress.removeAttribute('value');
  }

  async function exportClip(format) {
    const clip = range.getClip();
    if (!source || !clip || activeJob || !dialog.open) return;
    const job = activeJob = {source, id:crypto.randomUUID(), fraction:0,options:settings()};
    options.hidePopover();
    resetFeedback();
    render();
    let unlisten;
    let saved;
    try {
      const sourcePath = job.source.path;
      const destinationPath = await invoke('pick_video_clip_destination',{sourcePath,format});
      if (!destinationPath || !current(job)) return;
      progressRow.hidden = false;
      report('正在准备导出片段…');
      try {
        unlisten = await listenProgress?.(update => {
          if (activeJob !== job || !current(job) || update?.jobId !== job.id || !Object.hasOwn(stages,update.stage)) return;
          const {fraction,stage} = update;
          if (!Number.isFinite(fraction) || fraction < job.fraction || fraction > 1) return;
          job.fraction = progress.value = fraction;
          percentage.textContent = Math.floor(100 * fraction) + '%';
          report(stages[stage]);
        });
      } catch { /* The indeterminate progress indicator remains while exporting. */ }
      saved = await invoke('export_video_clip',{sourcePath,destinationPath,format,...clip,jobId:job.id,options:job.options});
      const message = '片段已保存 · ' + saved;
      if (current(job)) {
        savedPath = saved;
        progressRow.hidden = true;
        reveal.hidden = false;
        report(message);
      } else notify(message);
    } catch (failure) {
      const message = '片段导出失败 · ' + String(failure?.message || failure);
      if (current(job)) {
        progressRow.hidden = true;
        report(message,true);
      } else notify(message,true);
    } finally {
      activeJob = null;
      // Opening the native picker may create the default folder even if saving is cancelled.
      try { onExportFinished?.(saved,job.source.path); }
      catch (error) { console.warn('刷新片段目录失败',error); }
      if (unlisten) void Promise.resolve().then(unlisten).catch(() => {});
      render();
    }
  }

  reveal.addEventListener('click',async () => {
    const path = savedPath;
    if (!path || !dialog.open) return;
    reveal.disabled = true;
    try { await openFolder(path); }
    catch (failure) { notify(String(failure?.message || failure),true); }
    finally { if (path === savedPath) reveal.disabled = false; }
  });

  for (const button of formats) button.addEventListener('click',() => {
    selectFormat(button.dataset.videoClipFormat);
    remember();
  });
  options.addEventListener('change',() => { remember(); render(); });
  save.addEventListener('click',() => void exportClip(format));
  video.addEventListener('resize',render);
  range.subscribe(render);
  selectFormat(preferences.format === 'gif' ? 'gif' : 'mp4');
  return {
    setSource(path) {
      options.hidePopover();
      source = typeof path === 'string' && path ? {path} : null;
      resetFeedback();
      render();
    },
  };
}
