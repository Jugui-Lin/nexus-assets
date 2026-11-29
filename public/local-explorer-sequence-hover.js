const scrubDelay = 80;

export function initSequenceHover({root,tbody,scroller,canPreview,sequenceAt,readFrame}) {
  const owner = tbody.ownerDocument;
  const view = owner.defaultView;
  let active;
  let pending = false;
  let timer;

  function stop() {
    view.clearTimeout(timer);
    timer = undefined;
    if (!active) return;
    const {image,cover} = active;
    active = undefined;
    if (image.isConnected && image.src !== cover) image.src = cover;
  }

  function current(session) {
    return active === session && session.image.isConnected && canPreview() &&
      sequenceAt(session.image) === session.sequence;
  }

  async function loadFrame(session,index) {
    pending = true;
    session.requested = index;
    try {
      const frame = await readFrame(session.sequence.frames[index].entry);
      if (frame && current(session) && session.index === index) session.image.src = frame.src;
    } catch {
      // Keep the current thumbnail when a frame cannot be read.
    } finally {
      pending = false;
      schedule();
    }
  }

  function schedule() {
    const session = active;
    if (!session || pending || timer !== undefined || session.index === session.requested) return;
    timer = view.setTimeout(() => {
      timer = undefined;
      if (!current(session)) { if (active === session) stop(); return; }
      if (session.index !== session.requested) void loadFrame(session,session.index);
    },scrubDelay);
  }

  function followPointer(event) {
    if (event.pointerType !== 'mouse' || event.buttons || !canPreview()) return stop();
    const button = event.target.closest?.('[data-explorer-sequence-toggle]');
    const image = button?.querySelector('.local-explorer-sequence-thumbnail');
    if (!image) return stop();
    const {left,right,top,bottom,width} = image.getBoundingClientRect();
    if (!width || event.clientX < left || event.clientX > right ||
        event.clientY < top || event.clientY > bottom) return stop();
    const sequence = sequenceAt(image);
    if (!sequence?.frames.length) return stop();
    if (active?.image !== image || active.sequence !== sequence) {
      stop();
      active = {image,sequence,cover:image.src,requested:0};
    }
    const index = Math.min(sequence.frames.length - 1,
      Math.floor((event.clientX - left) / width * sequence.frames.length));
    active.index = index;
    if (index === 0) {
      active.requested = 0;
      if (image.src !== active.cover) image.src = active.cover;
    }
    schedule();
  }

  tbody.addEventListener('pointerover',followPointer);
  tbody.addEventListener('pointermove',followPointer);
  tbody.addEventListener('pointerout',event => {
    if (active && !active.image.parentElement?.contains(event.relatedTarget)) stop();
  });
  for (const event of ['pointerdown','pointercancel','contextmenu','dragstart']) {
    tbody.addEventListener(event,stop,true);
  }
  scroller.addEventListener('scroll',stop,{passive:true});
  owner.addEventListener('visibilitychange',() => { if (owner.hidden) stop(); });
  owner.addEventListener('focusin',event => { if (event.target.closest('dialog, [role="menu"]')) stop(); });
  view.addEventListener('blur',stop);
  const visibility = new view.MutationObserver(() => { if (active && !canPreview()) stop(); });
  for (const target of [root,tbody.parentElement]) {
    visibility.observe(target,{attributeFilter:['hidden','class']});
  }

  return {stop};
}
