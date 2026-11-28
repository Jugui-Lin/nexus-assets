const openingViewKey = 'nexus-workspace-opening-view';

export function workspaceOpeningView(preferences = localStorage) {
  try {
    const view = preferences.getItem(openingViewKey);
    return view === 'favorites' ? 'favorites' : 'all';
  } catch { return 'all'; }
}

export function initWorkspacePicker({api, native, onTeam}) {
  for (const button of document.querySelectorAll('[data-workspace-team-settings]')) {
    button.addEventListener('click',onTeam);
  }
  return {
    async read() {
      if (!native) return null;
      const {current} = await api('personal_workspaces');
      return current;
    },
  };
}
