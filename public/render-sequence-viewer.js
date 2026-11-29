const batchSize = 24;
const imageCacheSize = 128;
const imageCacheBudget = 64 * 1024 * 1024;
const playbackLookahead = 24;
const frameRatePresets = [12,24,25,30];
const defaultFrameRate = 24;
const frameRateStorageKey = 'nexus.renderSequence.frameRate';

export function analyzeRenderSequence(frames,sizes,completeListing = true) {
  const missing = [];
  const duplicate = [];
  const unreadable = [];
  const counts = new Map();
  let previous = frames[0]?.number - 1;
  for (const frame of frames) {
    if (completeListing && frame.number > previous + 1) missing.push({first:previous + 1,last:frame.number - 1});
    if (frame.number === previous) duplicate.push(frame.number);
    previous = frame.number;
    const size = sizes.get(frame.path);
    if (size?.width && size?.height) {
      const key = `${size.width} × ${size.height}`;
      counts.set(key,(counts.get(key) || 0) + 1);
    } else if (size) unreadable.push(frame.number);
  }
  let reference;
  let maximum = 0;
  for (const [key,count] of counts) if (count > maximum) {
    reference = key;
    maximum = count;
  }
  const mismatched = frames.flatMap(frame => {
    const size = sizes.get(frame.path);
    if (!size?.width || !size?.height) return [];
    const label = `${size.width} × ${size.height}`;
    return label !== reference ? [{number:frame.number,label}] : [];
  });
  return {missing,duplicate,unreadable,reference,mismatched};
}

export function initRenderSequenceViewer({api,onCompareExr,
  previewFrame = options => api('render_sequence_frame_preview',options)}) {
  const dialog = document.createElement('dialog');
  dialog.className = 'modal render-sequence-dialog';
  dialog.setAttribute('aria-labelledby','render-sequence-title');
  dialog.innerHTML = `
    <div class="modal-header"><h2 id="render-sequence-title">渲染序列检查</h2><button type="button" class="icon-button" data-close aria-label="关闭"><svg aria-hidden="true"><use href="#i-close"/></svg></button></div>
    <div class="render-sequence-actions"><label>序列 <select data-groups disabled></select></label><label>预览帧率 <select data-fps></select></label><button type="button" class="button subtle" data-exr-compare hidden>通道对照</button></div>
    <div class="render-sequence-picture"><img data-frame-image alt="当前渲染帧" hidden draggable="false"></div>
    <div class="render-sequence-transport"><button type="button" class="button subtle" data-play disabled>播放</button><label>帧 <input data-seek type="range" min="0" max="0" disabled></label><output data-frame-number></output></div>
    <div class="render-sequence-timeline" data-timeline aria-hidden="true"></div>
    <p data-picture-status role="status"></p><p data-summary role="status"></p><p data-check-status role="status"></p>
    <ul class="render-sequence-issues" data-issues aria-label="异常帧"></ul>`;
  document.body.append(dialog);
  const groups = dialog.querySelector('[data-groups]');
  const image = dialog.querySelector('[data-frame-image]');
  const pictureStatus = dialog.querySelector('[data-picture-status]');
  const summary = dialog.querySelector('[data-summary]');
  const checkStatus = dialog.querySelector('[data-check-status]');
  const issues = dialog.querySelector('[data-issues]');
  const timeline = dialog.querySelector('[data-timeline]');
  const play = dialog.querySelector('[data-play]');
  const seek = dialog.querySelector('[data-seek]');
  const frameLabel = dialog.querySelector('[data-frame-number]');
  const fps = dialog.querySelector('[data-fps]');
  fps.replaceChildren(...frameRatePresets.map(rate => new Option(`${rate} fps`,rate)));
  let savedRate;
  try { savedRate = Number(localStorage.getItem(frameRateStorageKey)); } catch {}
  fps.value = frameRatePresets.includes(savedRate) ? savedRate : defaultFrameRate;
  const exrCompare = dialog.querySelector('[data-exr-compare]');
  let current;

  const active = sequence => dialog.open && current?.sequence === sequence;
  const label = (sequence,number) => String(number).padStart(sequence.group.padding,'0');

  function stop(sequence) {
    if (sequence) {
      if (sequence.playing?.buffering) pictureStatus.textContent = '';
      sequence.playing = false;
      sequence.autoplay = false;
      clearTimeout(sequence.timer);
    }
    play.textContent = '播放';
  }

  async function startPlayback(sequence) {
    if (!sequence || !active(sequence) || sequence.playing || play.disabled) return;
    const playback = sequence.playing = {buffering:true,fetching:false,unavailable:new Set()};
    sequence.autoplay = false;
    const playing = () => active(sequence) && sequence.playing === playback;
    play.textContent = '暂停';
    const count = sequence.frames.length;
    const capacity = count <= imageCacheSize ? count : playbackLookahead;
    let rate;
    let nextFrameTime;
    function begin() {
      if (!playing() || !playback.buffering) return;
      playback.buffering = false;
      pictureStatus.textContent = '';
      rate = Number(fps.value);
      nextFrameTime = performance.now() + 1000 / rate;
      sequence.timer = setTimeout(advance,1000 / rate);
    }
    async function advance() {
      if (!playing()) return;
      await showFrame(sequence,sequence.number >= sequence.last ? sequence.first : sequence.number + 1,playback);
      if (!playing()) return;
      if (sequence.images.size + playback.unavailable.size < count) void bufferFrames(sequence,playback,playbackLookahead);
      const now = performance.now();
      const selectedRate = Number(fps.value);
      const reference = rate === selectedRate ? nextFrameTime : now;
      rate = selectedRate;
      nextFrameTime = Math.max(now,reference + 1000 / rate);
      sequence.timer = setTimeout(advance,nextFrameTime - now);
    }
    await bufferFrames(sequence,playback,capacity,begin);
    begin();
  }

  async function readPreview(sequence,frame,isCurrent) {
    while (isCurrent()) {
      const cached = sequence.images.get(frame.path);
      if (cached) return cached;
      const pending = sequence.pendingPreview;
      if (pending) {
        if (pending.path === frame.path) return pending.promise;
        await pending.promise.catch(() => {});
        continue;
      }
      const promise = Promise.resolve().then(() => previewFrame({path:frame.path,size:768})).then(preview => {
        if (!active(sequence) || !preview || preview.length > imageCacheBudget) return preview;
        while (sequence.images.size >= imageCacheSize || sequence.imageChars + preview.length > imageCacheBudget) {
          const oldest = sequence.images.keys().next().value;
          sequence.imageChars -= sequence.images.get(oldest).length;
          sequence.images.delete(oldest);
        }
        sequence.images.set(frame.path,preview);
        sequence.imageChars += preview.length;
        return preview;
      }).finally(() => { sequence.pendingPreview = null; });
      sequence.pendingPreview = {path:frame.path,promise};
      return promise;
    }
  }

  async function bufferFrames(sequence,playback,limit,begin) {
    if (playback.fetching) return;
    playback.fetching = true;
    const playing = () => active(sequence) && sequence.playing === playback;
    const {frames,images} = sequence;
    const next = frames.findIndex(frame => frame.number > sequence.number);
    const first = next < 0 ? 0 : next;
    const requested = Math.min(limit,frames.length);
    let firstBuffered;
    let readCount = 0;
    let readTime = 0;
    try {
      for (let offset = 0; offset < requested && playing(); offset++) {
        const frame = frames[(first + offset) % frames.length];
        if (playback.buffering && offset % 4 === 0) pictureStatus.textContent = `正在缓存播放帧 ${offset} / ${requested}`;
        if (playback.unavailable.has(frame.path)) continue;
        if (!images.has(frame.path)) {
          const started = performance.now();
          const preview = await readPreview(sequence,frame,playing).catch(() => {});
          readTime += performance.now() - started;
          readCount++;
          if (!preview && playing()) playback.unavailable.add(frame.path);
        }
        // If preparation fills the memory budget, keep the remaining range on demand.
        if (images.has(frame.path)) firstBuffered ??= frame.path;
        if (playback.buffering && firstBuffered && !images.has(firstBuffered)) break;
        if (playback.buffering && begin) {
          const processed = offset + 1;
          const minimumLead = Math.min(8,Math.ceil(requested / 2));
          const remainingTime = (requested - processed) * (readCount ? readTime / readCount : 0);
          const playbackTime = (requested - 1) * 1000 / Number(fps.value);
          if (processed >= minimumLead && remainingTime <= playbackTime * 0.9) begin();
        }
      }
    } finally { playback.fetching = false; }
  }

  function markers(sequence) {
    const analysis = analyzeRenderSequence(sequence.group.frames,sequence.sizes,!sequence.truncated);
    const missing = analysis.missing.reduce((sum,range) => sum + range.last - range.first + 1,0);
    const counts = [analysis.reference && `参考尺寸 ${analysis.reference}`,!sequence.truncated && `缺 ${missing} 帧`,
      `${analysis.mismatched.length} 帧尺寸不一致`,analysis.duplicate.length && `${analysis.duplicate.length} 帧重号`,
      analysis.unreadable.length && `${analysis.unreadable.length} 个帧头无法读取`];
    summary.textContent = counts.filter(Boolean).join(' · ');
    const span = Math.max(1,sequence.last - sequence.first + 1);
    const timelineNodes = [];
    const issueNodes = [];
    function add(kind,first,last,text) {
      const marker = document.createElement('i');
      marker.dataset.issue = kind;
      marker.style.left = `${100 * (first - sequence.first) / span}%`;
      marker.style.width = `${100 * (last - first + 1) / span}%`;
      marker.title = text;
      timelineNodes.push(marker);
      if (issueNodes.length >= 120) return;
      const row = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'text-button';
      button.dataset.frame = first;
      button.textContent = text;
      row.append(button);
      issueNodes.push(row);
    }
    for (const {first,last} of analysis.missing) add('missing',first,last,
      `缺帧 ${label(sequence,first)}${first !== last ? `–${label(sequence,last)}` : ''}`);
    for (const {number,label:dimensions} of analysis.mismatched) add('size',number,number,`尺寸不一致 ${label(sequence,number)} · ${dimensions}`);
    for (const number of analysis.duplicate) add('duplicate',number,number,`帧号重复 ${label(sequence,number)}`);
    for (const number of analysis.unreadable) add('unreadable',number,number,`帧头无法读取 ${label(sequence,number)}`);
    timeline.replaceChildren(...timelineNodes);
    issues.replaceChildren(...issueNodes);
  }

  async function showFrame(sequence,number,playback) {
    if (!active(sequence)) return;
    const request = ++sequence.request;
    const isCurrent = () => active(sequence) && request === sequence.request && (!playback || sequence.playing === playback);
    const frame = sequence.byNumber.get(number);
    function updatePosition() {
      sequence.number = number;
      seek.value = number;
      frameLabel.textContent = `${label(sequence,number)} / ${label(sequence,sequence.last)}`;
      seek.setAttribute('aria-valuetext',`第 ${label(sequence,number)} 帧`);
      exrCompare.hidden = !onCompareExr || !frame || sequence.group.extension !== 'exr';
    }
    if (!frame) {
      updatePosition();
      image.hidden = true;
      pictureStatus.textContent = sequence.truncated ? '该帧未出现在本次扫描范围内' : `缺帧 ${label(sequence,number)}`;
      return;
    }
    if (!playback && !sequence.images.has(frame.path)) pictureStatus.textContent = `正在读取 ${label(sequence,number)}…`;
    try {
      const preview = await readPreview(sequence,frame,isCurrent);
      if (!isCurrent()) return;
      if (!preview) throw Error('此帧暂无可用预览');
      playback?.unavailable.delete(frame.path);
      updatePosition();
      image.src = preview;
      image.hidden = false;
      pictureStatus.textContent = '';
    } catch (failure) {
      if (!isCurrent()) return;
      updatePosition();
      image.hidden = true;
      pictureStatus.textContent = String(failure?.message || failure);
    }
  }

  async function scanSizes(sequence,directory) {
    const frames = sequence.group.frames;
    for (let offset = 0; offset < frames.length; offset += batchSize) {
      if (!active(sequence)) return;
      checkStatus.textContent = `正在检查帧头 ${offset} / ${frames.length}`;
      try {
        const sizes = await api('render_sequence_frame_sizes',{directory,paths:frames.slice(offset,offset + batchSize).map(frame => frame.path)});
        if (!active(sequence)) return;
        for (const size of sizes) sequence.sizes.set(size.path,size);
      } catch (failure) {
        if (!active(sequence)) return;
        checkStatus.textContent = String(failure?.message || failure);
        markers(sequence);
        return;
      }
    }
    checkStatus.textContent = sequence.truncated ? '目录扫描达到上限，缺帧判断已停用。' : '';
    markers(sequence);
  }

  function choose(group,path,autoplay = false) {
    stop(current.sequence);
    const {frames} = group;
    const first = frames[0].number;
    const last = frames.at(-1).number;
    const byNumber = new Map();
    for (const frame of frames) if (!byNumber.has(frame.number)) byNumber.set(frame.number,frame);
    const samePath = (a,b) => a === b || (/^[a-z]:|^\\\\/i.test(a) && a.toLowerCase() === b.toLowerCase());
    const number = path ? frames.find(frame => samePath(frame.path,path))?.number ?? first : first;
    const sequence = current.sequence = {group,first,last,number,byNumber,frames:[...byNumber.values()],request:0,
      autoplay,images:new Map(),imageChars:0,sizes:new Map(),truncated:current.report.truncated};
    image.removeAttribute('src');
    image.hidden = true;
    seek.min = first;
    seek.max = last;
    seek.disabled = play.disabled = first === last;
    markers(sequence);
    void showFrame(sequence,number).then(() => {
      if (sequence.autoplay && sequence.request === 1) startPlayback(sequence);
    });
    void scanSizes(sequence,current.report.directory);
  }

  async function show({path,isDirectory,autoplay = false}) {
    if (dialog.open) return;
    const draft = current = {};
    seek.disabled = play.disabled = groups.disabled = true;
    groups.replaceChildren();
    timeline.replaceChildren();
    issues.replaceChildren();
    summary.textContent = checkStatus.textContent = frameLabel.textContent = '';
    image.hidden = true;
    pictureStatus.textContent = '正在识别编号序列…';
    dialog.showModal();
    try {
      const report = await api('inspect_render_sequences',{path,isDirectory});
      if (current !== draft || !dialog.open) return;
      draft.report = report;
      if (!report.sequences.length) {
        pictureStatus.textContent = report.truncated ? '当前扫描范围内未发现连号序列。' : '未发现至少两帧的编号图像序列。';
        return;
      }
      const group = report.sequences.find(item => item.key === report.activeKey) || report.sequences[0];
      groups.replaceChildren(...report.sequences.map(item => new Option(`${item.label} · ${item.frames.length} 帧`,item.key)));
      groups.value = group.key;
      groups.disabled = report.sequences.length < 2;
      choose(group,isDirectory ? null : path,autoplay);
    } catch (failure) {
      if (current === draft) pictureStatus.textContent = String(failure?.message || failure);
    }
  }

  exrCompare.addEventListener('click',() => {
    const sequence = current?.sequence;
    const frame = sequence?.byNumber.get(sequence.number);
    if (!frame || sequence.group.extension !== 'exr') return;
    stop(sequence);
    onCompareExr?.({path:frame.path});
  });
  fps.addEventListener('change',() => {
    try { localStorage.setItem(frameRateStorageKey,fps.value); } catch {}
  });
  groups.addEventListener('change',() => choose(current.report.sequences.find(item => item.key === groups.value)));
  seek.addEventListener('input',() => {
    const sequence = current?.sequence;
    if (!sequence) return;
    stop(sequence);
    void showFrame(sequence,seek.valueAsNumber);
  });
  issues.addEventListener('click',event => {
    const button = event.target.closest('[data-frame]');
    const sequence = current?.sequence;
    if (!button || !sequence) return;
    stop(sequence);
    void showFrame(sequence,Number(button.dataset.frame));
  });
  play.addEventListener('click',() => {
    const sequence = current?.sequence;
    if (sequence?.playing) stop(sequence);
    else startPlayback(sequence);
  });
  dialog.querySelector('[data-close]').addEventListener('click',() => dialog.close());
  dialog.addEventListener('close',() => {
    const sequence = current?.sequence;
    stop(sequence);
    current = null;
    sequence?.images.clear();
    exrCompare.hidden = true;
    image.removeAttribute('src');
  });
  return {show};
}
