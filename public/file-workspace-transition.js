export async function transitionFileList(workspace, showFileList) {
  const document = workspace.ownerDocument;
  if (!document.startViewTransition || document.visibilityState !== 'visible') {
    await showFileList();
    return;
  }
  // Snapshot only the outgoing file view. Its replacement stays visible while the snapshot fades.
  workspace.setAttribute('data-file-list-transition','');
  try {
    const transition = document.startViewTransition(showFileList);
    void transition.ready.catch(() => {});
    await transition.finished;
  } finally {
    workspace.removeAttribute('data-file-list-transition');
  }
}
