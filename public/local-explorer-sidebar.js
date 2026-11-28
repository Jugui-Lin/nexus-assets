const widthKey = 'nexus-file-sidebar-width-v1';
const widthProperty = '--explorer-sidebar-width';
const dockHeightKey = 'nexus-file-asset-dock-height-v1';
const minimum = 128;
const maximum = 480;

export function createExplorerSidebarWidth(storage = localStorage) {
  let preferred = null;
  try {
    const value = storage.getItem(widthKey);
    const saved = value === null ? JSON.parse(storage.getItem('nexus-workspace-layout-v1'))?.sidebar : Number(value);
    if (saved >= minimum && saved <= maximum) preferred = saved;
  } catch {}

  const listeners = new Set();
  const bounds = () => ({min:minimum,max:Math.max(minimum,Math.min(maximum,Math.floor(window.innerWidth * .55)))});
  function value() {
    const viewport = window.innerWidth;
    const fallback = viewport <= 700 ? 131 : Math.max(156,Math.min(266,viewport * .17));
    return Math.round(Math.min(bounds().max,preferred ?? fallback));
  }
  return {
    bounds,
    value,
    preferred:() => preferred,
    set(next) {
      const {min,max} = bounds();
      preferred = next == null ? null : Math.max(min,Math.min(max,Math.round(next)));
      for (const listener of listeners) listener();
    },
    persist() {
      try { storage.setItem(widthKey,preferred == null ? '' : String(preferred)); } catch {}
    },
    subscribe(listener) { listeners.add(listener); },
  };
}

function initAssetDockHeight(root) {
  const divider = root.querySelector('[data-explorer-dock-divider]');
  const dock = root.querySelector('#file-asset-dock');
  const column = dock.parentElement;
  const view = root.ownerDocument.defaultView;
  const defaultMax = Number.parseFloat(view.getComputedStyle(root.ownerDocument.documentElement).fontSize) * 24;
  let preferred = null;
  let drag;
  try {
    const saved = Number(view.localStorage.getItem(dockHeightKey));
    if (saved > 0 && saved < 1) preferred = saved;
  } catch {}

  function bounds() {
    const available = column.clientHeight - divider.offsetHeight;
    const min = Math.min(96,Math.floor(available / 2));
    return {available,min,max:available - min};
  }

  function render() {
    if (dock.hidden) return;
    const {available,min,max} = bounds();
    if (available <= 0) return;
    const requested = preferred === null ? Math.min(available * .44,defaultMax) : available * preferred;
    const height = Math.max(min,Math.min(max,Math.round(requested)));
    dock.style.setProperty('--file-asset-dock-height',height + 'px');
    divider.setAttribute('aria-valuemin',String(min));
    divider.setAttribute('aria-valuemax',String(max));
    divider.setAttribute('aria-valuenow',String(height));
    divider.setAttribute('aria-valuetext',height + ' 像素');
  }

  function setHeight(height) {
    const {available,min,max} = bounds();
    if (available <= 0) return;
    preferred = Math.max(min,Math.min(max,height)) / available;
    render();
  }

  function persist() {
    try {
      if (preferred === null) view.localStorage.removeItem(dockHeightKey);
      else view.localStorage.setItem(dockHeightKey,String(preferred));
    } catch {}
  }

  function finish(cancel = false) {
    if (!drag) return;
    const {pointer,previous} = drag;
    drag = null;
    divider.removeAttribute('data-resizing');
    if (divider.hasPointerCapture(pointer)) divider.releasePointerCapture(pointer);
    if (cancel) {
      preferred = previous;
      render();
    } else persist();
  }

  divider.addEventListener('pointerdown',event => {
    if (event.button !== 0 || drag || dock.hidden) return;
    event.preventDefault();
    for (const animation of dock.getAnimations()) animation.finish();
    divider.focus({preventScroll:true});
    divider.setPointerCapture(event.pointerId);
    drag = {pointer:event.pointerId,y:event.clientY,start:dock.offsetHeight,previous:preferred};
    divider.setAttribute('data-resizing','');
  });
  divider.addEventListener('pointermove',event => {
    if (drag?.pointer !== event.pointerId) return;
    if (event.pointerType === 'mouse' && !event.buttons) finish();
    else setHeight(drag.start + drag.y - event.clientY);
  });
  divider.addEventListener('pointerup',event => { if (drag?.pointer === event.pointerId) finish(); });
  for (const type of ['pointercancel','lostpointercapture']) {
    divider.addEventListener(type,event => { if (drag?.pointer === event.pointerId) finish(true); });
  }
  view.addEventListener('blur',() => finish());

  function reset() {
    preferred = null;
    render();
    persist();
  }

  divider.addEventListener('dblclick',reset);
  divider.addEventListener('keydown',event => {
    if (event.key === 'Escape' && drag) {
      event.preventDefault();
      finish(true);
      return;
    }
    if (event.key === 'Backspace') {
      event.preventDefault();
      reset();
      return;
    }
    const {min,max} = bounds();
    const height = Number(divider.getAttribute('aria-valuenow')) || dock.offsetHeight;
    const step = event.ctrlKey ? 1 : event.shiftKey ? 48 : 16;
    const next = {ArrowUp:height + step,ArrowDown:height - step,Home:min,End:max}[event.key];
    if (typeof next !== 'number') return;
    event.preventDefault();
    setHeight(next);
    persist();
  });

  new view.ResizeObserver(render).observe(column);
  new view.MutationObserver(() => {
    if (dock.hidden) finish();
    else render();
  }).observe(dock,{attributes:true,attributeFilter:['hidden']});
  render();
}

export function initExplorerSidebar(root,sharedWidth = createExplorerSidebarWidth()) {
  const body = root.querySelector('.local-explorer-body');
  const sidebar = root.querySelector('.local-explorer-sidebar');
  const divider = root.querySelector('[data-explorer-sidebar-divider]');
  const owner = root.ownerDocument;
  initAssetDockHeight(root);
  let drag;
  function render() {
    const {min,max} = sharedWidth.bounds();
    const value = sharedWidth.value();
    body.style.setProperty(widthProperty,value + 'px');
    divider.setAttribute('aria-valuemin',String(min));
    divider.setAttribute('aria-valuemax',String(max));
    divider.setAttribute('aria-valuenow',String(value));
  }
  sharedWidth.subscribe(render);
  owner.defaultView.addEventListener('resize',render);
  render();

  function finish(cancel = false) {
    if (!drag) return;
    if (cancel) sharedWidth.set(drag.previous);
    else sharedWidth.persist();
    drag = null;
    divider.removeAttribute('data-resizing');
  }

  divider.addEventListener('pointerdown',event => {
    if (event.button !== 0 || drag) return;
    event.preventDefault();
    divider.focus({preventScroll:true});
    drag = {pointer:event.pointerId,x:event.clientX,start:sidebar.getBoundingClientRect().width,previous:sharedWidth.preferred()};
    divider.setAttribute('data-resizing','');
  });
  owner.addEventListener('pointermove',event => {
    if (drag?.pointer !== event.pointerId) return;
    if (event.buttons & 1) sharedWidth.set(drag.start + event.clientX - drag.x);
    else finish();
  },true);
  owner.addEventListener('pointerup',event => { if (drag?.pointer === event.pointerId) finish(); },true);
  owner.addEventListener('pointercancel',event => { if (drag?.pointer === event.pointerId) finish(true); },true);
  owner.defaultView.addEventListener('blur',() => finish());
  const reset = () => { sharedWidth.set(null); sharedWidth.persist(); };

  function setExactWidth() {
    if (drag || owner.querySelector('dialog[open]')) return;
    const {min,max} = sharedWidth.bounds();
    const dialog = owner.createElement('dialog');
    dialog.className = 'modal compact-dialog';
    dialog.setAttribute('aria-label','设置导航栏宽度');
    dialog.innerHTML = '<form method="dialog"><h2>导航栏宽度</h2>' +
      '<label class="field-label">宽度（像素）<input type="number" class="text-field" step="1" autofocus required></label>' +
      '<div class="modal-footer"><button type="submit" value="cancel" class="button subtle" formnovalidate>取消</button>' +
      '<button type="submit" value="save" class="button primary">应用</button></div></form>';
    const field = dialog.querySelector('input');
    field.min = String(min);
    field.max = String(max);
    field.value = String(sharedWidth.value());
    dialog.addEventListener('close',() => {
      if (dialog.returnValue === 'save' && Number.isFinite(field.valueAsNumber)) {
        sharedWidth.set(field.valueAsNumber);
        sharedWidth.persist();
      }
      dialog.remove();
      divider.focus({preventScroll:true});
    },{once:true});
    root.append(dialog);
    dialog.showModal();
    field.select();
  }

  divider.addEventListener('dblclick',reset);
  divider.addEventListener('contextmenu',event => {
    event.preventDefault();
    setExactWidth();
  });
  divider.addEventListener('keydown',event => {
    if (event.key === 'Escape' && drag) {
      event.preventDefault();
      finish(true);
      return;
    }
    if (event.key === 'Enter' || event.key === 'Backspace') {
      event.preventDefault();
      if (event.key === 'Enter') setExactWidth();
      else reset();
      return;
    }
    const {min,max} = sharedWidth.bounds();
    const start = sidebar.getBoundingClientRect().width;
    const step = event.ctrlKey ? 1 : event.shiftKey ? 48 : 16;
    const width = {ArrowLeft:start - step,ArrowRight:start + step,Home:min,End:max}[event.key];
    if (typeof width !== 'number') return;
    event.preventDefault();
    sharedWidth.set(width);
    sharedWidth.persist();
  });
  return {reset};
}
