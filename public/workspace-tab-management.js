import {initExplorerContextMenu} from './local-explorer-context.js';

export function initWorkspaceTabManagement({bar,files,onError}) {
  const owner = bar.ownerDocument;
  const choices = bar.querySelector('#workspace-new-tab-options');
  const showMenu = initExplorerContextMenu(bar);
  const menu = bar.querySelector('.local-explorer-context-menu');
  menu.classList.add('workspace-tab-context-menu');
  menu.setAttribute('aria-label','标签页操作');
  const reopenButton = owner.createElement('button');
  reopenButton.type = 'button';
  reopenButton.id = 'workspace-reopen-closed-tab';
  reopenButton.hidden = true;
  reopenButton.setAttribute('aria-keyshortcuts','Control+Shift+T');
  reopenButton.innerHTML = '<svg aria-hidden="true"><use href="#i-refresh"/></svg><span></span>';
  choices.querySelector('[data-new-tab="settings"]').previousElementSibling.before(reopenButton);
  let restoring = false;

  const restoreLabel = '重新打开已关闭的文件夹标签';
  reopenButton.querySelector('span').textContent = restoreLabel;

  async function restore() {
    if (!files.hasClosedTabs?.() || restoring) return;
    restoring = true;
    try {
      if (choices.matches(':popover-open')) choices.hidePopover();
      await files.restoreClosedTab();
    } catch (failure) {
      onError(failure);
    } finally {
      restoring = false;
    }
  }

  choices.addEventListener('beforetoggle',event => {
    if (event.newState !== 'open') return;
    reopenButton.hidden = !files.hasClosedTabs?.();
  });
  reopenButton.addEventListener('click',() => void restore());

  async function contextMenu(tab,{x,y} = {}) {
    const result = await showMenu({x,y,items:[
      {id:'pin',label:tab.pinned ? '取消固定标签' : '固定标签'},
      {id:'close',label:'关闭标签'},
      {id:'close-others',label:'关闭其他标签',disabled:files.canCloseOtherTabs?.(tab.id) === false},
      {separator:true},
      {id:'reopen',label:restoreLabel,shortcut:'Ctrl+Shift+T',disabled:!files.hasClosedTabs?.()},
    ]});
    try {
      if (result === 'pin') files.setTabPinned(tab.id,!tab.pinned);
      if (result === 'close') await files.closeManagedTab(tab.id);
      if (result === 'close-others') await files.closeOtherTabs(tab.id);
      if (result === 'reopen') await restore();
    } catch (failure) { onError(failure); }
  }

  bar.addEventListener('contextmenu',event => {
    const tab = files.findManagedTab?.(event.target);
    if (!tab || owner.querySelector('dialog[open]')) return;
    event.preventDefault();
    event.stopPropagation();
    const anchor = event.target.closest('.local-explorer-tab')?.querySelector('.local-explorer-tab-select');
    anchor?.focus({preventScroll:true});
    const point = event.clientX || event.clientY ? {x:event.clientX,y:event.clientY} : undefined;
    void contextMenu(tab,point);
  });

  bar.addEventListener('keydown',event => {
    if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return;
    const tab = files.findManagedTab?.(event.target);
    if (!tab || owner.querySelector('dialog[open]')) return;
    event.preventDefault();
    event.stopPropagation();
    void contextMenu(tab);
  });

  owner.defaultView.addEventListener('keydown',event => {
    if (bar.hidden || event.defaultPrevented || event.isComposing || event.altKey || !event.shiftKey ||
        !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 't' ||
        owner.querySelector('dialog[open], .local-explorer-context-menu:not([hidden])')) return;
    if (!files.hasClosedTabs?.()) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) void restore();
  },{capture:true});
}
