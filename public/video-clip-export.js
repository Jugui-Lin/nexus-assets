import {formatVideoRangePoint} from './video-range-loop.js';

const stages = {
  palette: '正在生成 GIF 调色板…',
  encoding: '正在编码片段…',
  saving: '正在保存片段…',
};

export function initVideoClipExport({dialog,range,invoke,listenProgress,openFolder,notify}) {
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

  function render() {
    const clip = range.getClip();
    trigger.hidden = !source;
    trigger.disabled = Boolean(activeJob);
    trigger.textContent = activeJob ? '导出中…' : '导出片段';
    summary.textContent = clip ? formatVideoRangePoint(clip.startSeconds) + '–' + formatVideoRangePoint(clip.endSeconds)
      : '先拖动时间轴上的入点或出点';
    for (const button of formats) button.disabled = !source || !clip || Boolean(activeJob);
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
    const job = activeJob = {source, id:crypto.randomUUID(), fraction:0};
    options.hidePopover();
    resetFeedback();
    render();
    let unlisten;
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
      const saved = await invoke('export_video_clip',{sourcePath,destinationPath,format,...clip,jobId:job.id});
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

  for (const button of formats) button.addEventListener('click',() => void exportClip(button.dataset.videoClipFormat));
  range.subscribe(render);
  render();
  return {
    setSource(path) {
      options.hidePopover();
      source = typeof path === 'string' && path ? {path} : null;
      resetFeedback();
      render();
    },
  };
}
