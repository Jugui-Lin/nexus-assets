import {formatTime} from './video-controls.js';

const minimumRange = .025;

export function formatVideoRangePoint(time) {
  const milliseconds = Math.round(time * 1000);
  return formatTime(Math.floor(milliseconds / 1000)) + '.' + String(milliseconds % 1000).padStart(3,'0');
}

export function initVideoRangeLoop(player,video) {
  const dialog = player.closest('dialog');
  const timeline = player.querySelector('.quick-video-timeline');
  const toggle = timeline.querySelector('#quick-video-loop');
  const start = timeline.querySelector('[data-loop-start]');
  const end = timeline.querySelector('[data-loop-end]');
  const band = timeline.querySelector('#quick-video-loop-band');
  const status = timeline.querySelector('#quick-video-loop-status');
  const changes = new EventTarget();
  const controls = [{input:start,key:'start',label:'循环入点',shortcut:'i'}, {input:end,key:'end',label:'循环出点',shortcut:'o'}];
  let duration = 0;
  let range = null;
  let enabled = false;
  let frame = 0;
  let pointer = null;

  function getClip() {
    if (!range || range.start === 0 && range.end === duration) return null;
    return {startSeconds:range.start,endSeconds:range.end};
  }

  function render() {
    for (const {input,key,label,shortcut} of controls) {
      input.hidden = input.disabled = !range;
      if (!range) continue;
      input.max = String(duration);
      input.value = String(range[key]);
      input.setAttribute('aria-valuemin',String(key === 'start' ? 0 : range.start + minimumRange));
      input.setAttribute('aria-valuemax',String(key === 'end' ? duration : range.end - minimumRange));
      const time = formatVideoRangePoint(range[key]);
      input.setAttribute('aria-valuetext',time);
      input.title = `${label} ${time}（${shortcut.toUpperCase()} 设为当前帧）`;
    }
    toggle.disabled = !range;
    toggle.setAttribute('aria-pressed',String(enabled));
    timeline.toggleAttribute('data-loop-active',enabled);
    toggle.title = (enabled ? '停止区间循环' : '区间循环') + '（L） · 清除入点和出点（Shift + L）';
    band.hidden = !enabled && !getClip();
    if (!band.hidden && range) {
      band.style.left = `${100 * range.start / duration}%`;
      band.style.width = `${100 * (range.end - range.start) / duration}%`;
    }
    changes.dispatchEvent(new Event('change'));
  }

  function stopMonitor() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  }

  function reset() {
    stopMonitor();
    duration = 0;
    range = null;
    enabled = false;
    pointer = null;
    status.textContent = '';
    render();
  }

  function wrapPlayback() {
    if (!enabled || pointer !== null || video.seeking) return;
    if (video.currentTime >= range.end || video.currentTime < range.start - .01)
      video.currentTime = range.start;
  }

  function monitor() {
    frame = 0;
    if (!enabled || video.paused) return;
    wrapPlayback();
    frame = requestAnimationFrame(monitor);
  }

  function onPlay() {
    if (!enabled || video.paused) return;
    wrapPlayback();
    if (!frame) frame = requestAnimationFrame(monitor);
  }

  function updateDuration() {
    const next = video.duration;
    if (!Number.isFinite(next) || next < minimumRange) {
      if (range) reset();
      return;
    }
    if (next === duration) return;
    const marked = getClip();
    duration = next;
    const endTime = marked ? Math.min(duration, Math.max(minimumRange,marked.endSeconds)) : duration;
    range = {start:marked ? Math.min(marked.startSeconds,endTime - minimumRange) : 0,end:endTime};
    render();
  }

  function setPoint(key,value) {
    if (!range || !Number.isFinite(value)) return;
    const lower = key === 'start' ? 0 : range.start + minimumRange;
    const upper = key === 'end' ? duration : range.end - minimumRange;
    range[key] = Math.max(lower,Math.min(upper,Number(value.toFixed(3))));
    render();
    onPlay();
  }

  for (const {input,key} of controls) {
    input.addEventListener('pointerdown',event => { pointer = event.pointerId; });
    input.addEventListener('input',() => setPoint(key,input.valueAsNumber));
  }
  for (const type of ['pointerup','pointercancel']) player.ownerDocument.addEventListener(type,event => {
    if (event.pointerId !== pointer) return;
    pointer = null;
    onPlay();
  });
  dialog.addEventListener('keydown',event => {
    if (!dialog.open || !range || player.classList.contains('hidden') || event.defaultPrevented ||
        event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    const key = event.key.toLowerCase();
    const control = controls.find(({shortcut}) => shortcut === key);
    if (!control && key !== 'l') return;
    if (event.target.isContentEditable || event.target.closest('input:not([type="range"]), textarea, select') ||
        dialog.querySelector('[popover]:popover-open')) return;
    event.preventDefault();
    if (key === 'l') {
      if (!event.shiftKey) {
        toggleLoop();
        return;
      }
      stopMonitor();
      enabled = false;
      range = {start:0,end:duration};
      status.textContent = '已清除入点和出点';
      render();
      return;
    }
    setPoint(control.key,video.currentTime);
    status.textContent = `${control.label}已设为 ${formatVideoRangePoint(range[control.key])}`;
  });
  function toggleLoop() {
    if (!range) return;
    enabled = !enabled;
    if (!enabled) {
      stopMonitor();
      status.textContent = '已停止区间循环';
      render();
      return;
    }
    if (!getClip()) {
      const from = Math.min(video.currentTime,Math.max(0,duration - 2));
      range = {start:from,end:Math.min(duration,from + 2)};
    }
    render();
    status.textContent = '循环 ' + formatVideoRangePoint(range.start) + '–' + formatVideoRangePoint(range.end);
    video.currentTime = range.start;
    onPlay();
    video.play().catch(() => {
      if (enabled) status.textContent = '区间已设定，点击播放开始循环';
    });
  }
  toggle.addEventListener('click',toggleLoop);
  video.addEventListener('loadedmetadata',updateDuration);
  video.addEventListener('durationchange',updateDuration);
  video.addEventListener('play',onPlay);
  video.addEventListener('pause',stopMonitor);
  video.addEventListener('ended',() => {
    if (!enabled || pointer !== null) return;
    video.currentTime = range.start;
    video.play().catch(() => {});
  });
  video.addEventListener('emptied',reset);
  return {reset,getClip,subscribe:listener => changes.addEventListener('change',listener)};
}
