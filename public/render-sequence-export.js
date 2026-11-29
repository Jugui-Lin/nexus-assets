function defaultDestination(path,stem) {
  const separator = Math.max(path.lastIndexOf('\\'),path.lastIndexOf('/'));
  return path.slice(0,separator + 1) + (stem.replace(/[._ -]+$/,'') || '渲染序列') + '.mp4';
}

export function initRenderSequenceExport({api,listenProgress,notify}) {
  const dialog = document.createElement('dialog');
  dialog.className = 'modal compact-dialog render-sequence-export-dialog';
  dialog.setAttribute('aria-labelledby','render-sequence-export-title');
  dialog.innerHTML = `
    <div class="modal-header"><h2 id="render-sequence-export-title">转换为 MP4</h2><button type="button" class="icon-button" data-close aria-label="关闭"><svg aria-hidden="true"><use href="#i-close"/></svg></button></div>
    <p class="modal-description" data-sequence></p>
    <form>
      <label class="collection-field">帧率 <select data-fps><option value="25">25 fps</option><option value="30">30 fps</option></select></label>
      <div class="collection-field">
        <label for="render-sequence-export-path">保存位置</label>
        <div class="render-sequence-export-destination">
          <input type="text" id="render-sequence-export-path" class="text-field" placeholder="选择 MP4 文件位置" readonly>
          <button type="button" class="button subtle" data-pick>选择位置…</button>
        </div>
      </div>
      <progress aria-label="MP4 转换进度" hidden></progress>
      <p class="modal-description" data-status role="status"></p>
      <div class="modal-footer">
        <button type="button" class="button subtle" data-dismiss>取消</button>
        <button type="button" class="button primary" data-reveal hidden>在资源管理器中显示</button>
        <button type="submit" class="button primary" data-export disabled>转换</button>
      </div>
    </form>`;
  document.body.append(dialog);
  const summary = dialog.querySelector('[data-sequence]');
  const fps = dialog.querySelector('[data-fps]');
  const destination = dialog.querySelector('#render-sequence-export-path');
  const pick = dialog.querySelector('[data-pick]');
  const progress = dialog.querySelector('progress');
  const status = dialog.querySelector('[data-status]');
  const submit = dialog.querySelector('[data-export]');
  const reveal = dialog.querySelector('[data-reveal]');
  const dismiss = dialog.querySelector('[data-dismiss]');
  let current;

  function updateControls(draft) {
    const working = Boolean(draft.jobId);
    const done = Boolean(draft.result);
    fps.disabled = pick.disabled = working || done || draft.picking;
    submit.disabled = pick.disabled || !destination.value;
    pick.hidden = submit.hidden = done;
    reveal.hidden = !done;
    progress.hidden = !working;
    dismiss.textContent = working ? '转到后台' : done ? '关闭' : '取消';
  }

  function show({path,label,stem,frameCount}) {
    if (dialog.open) return;
    if (!current?.jobId) {
      current = {path};
      summary.textContent = `${label} · ${frameCount} 帧`;
      fps.value = '25';
      destination.value = defaultDestination(path,stem);
      status.textContent = '';
    }
    updateControls(current);
    dialog.showModal();
  }

  pick.addEventListener('click',async () => {
    const draft = current;
    if (!draft || pick.disabled) return;
    draft.picking = true;
    updateControls(draft);
    try {
      const path = await api('pick_render_sequence_mp4_destination',{path:draft.path});
      if (current === draft && path) {
        destination.value = path;
        status.textContent = '';
      }
    } catch (failure) {
      if (current === draft) status.textContent = String(failure?.message || failure);
    } finally {
      if (current === draft) {
        draft.picking = false;
        updateControls(draft);
      }
    }
  });

  dialog.querySelector('form').addEventListener('submit',async event => {
    event.preventDefault();
    const draft = current;
    if (!draft || submit.disabled) return;
    const jobId = draft.jobId = crypto.randomUUID();
    const output = destination.value;
    progress.removeAttribute('value');
    status.textContent = '正在准备转换…';
    updateControls(draft);
    let unlisten;
    try {
      unlisten = await listenProgress(update => {
        if (current !== draft || draft.jobId !== update?.jobId) return;
        const {completed,total} = update;
        if (!Number.isInteger(total) || total < 1 || !Number.isInteger(completed) || completed < 0 || completed > total) return;
        progress.max = total;
        progress.value = completed;
        status.textContent = completed === total ? '正在保存 MP4…' : `正在转换 ${completed} / ${total} 帧…`;
      }).catch(() => {});
      const result = await api('export_render_sequence_mp4',{
        path:draft.path,destination:output,fps:Number(fps.value),jobId,
      });
      draft.result = result;
      destination.value = result.path;
      status.textContent = `已导出 ${result.frameCount} 帧。`;
      if (!dialog.open) notify(`已导出 ${result.path.split(/[\\/]/).at(-1)}`);
    } catch (failure) {
      status.textContent = String(failure?.message || failure);
      if (!dialog.open) notify(status.textContent,true);
    } finally {
      draft.jobId = null;
      void Promise.resolve(unlisten?.()).catch(() => {});
      updateControls(draft);
      if (!dialog.open) current = null;
    }
  });

  reveal.addEventListener('click',async () => {
    const draft = current;
    if (!draft?.result) return;
    try { await api('reveal_local_file',{path:draft.result.path}); }
    catch (failure) { if (current === draft) status.textContent = String(failure?.message || failure); }
  });
  for (const button of [dismiss,dialog.querySelector('[data-close]')])
    button.addEventListener('click',() => dialog.close());
  dialog.addEventListener('close',() => { if (!dialog.open && !current?.jobId) current = null; });
  return {show};
}
