const minute = 60_000;
const idlePeriod = 5 * minute;
const checkPeriod = 60 * minute;
const retryPeriod = 5 * minute;

export function initNexusUpdater({api, enabled, panel, indicators, canRestart, rememberReleaseNotes, ProgressChannel, saveWorkspace}) {
  if (!enabled) return {opened() {},checkNow() {}};
  panel.hidden = false;
  const button = panel.querySelector('button');
  const installNow = panel.querySelector('#nexus-install-now');
  const status = panel.querySelector('[role="status"]');
  const progressRow = panel.querySelector('.about-update-progress');
  const progressBar = progressRow.querySelector('progress');
  const progressText = progressRow.querySelector('span');
  const indicatorTitles = indicators.map(indicator => indicator.title);
  let update;
  let preparedVersion;
  let busy = false;
  let restarting = false;
  let lastInput = performance.now();
  let lastCheck = -Infinity;
  let nextCheck = 0;
  let retryAt = 0;

  function recordInput() { lastInput = performance.now(); }
  for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'input', 'visibilitychange']) {
    document.addEventListener(type, recordInput, {capture:true, passive:true});
  }
  window.addEventListener('focus', recordInput);

  function availableVersion() {
    return update?.available ? update.version : undefined;
  }

  function readyToInstall(version) {
    return Boolean(update?.automatic && version && preparedVersion === version);
  }

  function render(message) {
    const version = availableVersion();
    const notice = version ? `Nexus ${version} 可更新` : '';
    indicators.forEach((indicator, index) => {
      indicator.classList.toggle('has-nexus-update', Boolean(version));
      indicator.title = notice || indicatorTitles[index];
      if (notice) indicator.setAttribute('aria-description', notice);
      else indicator.removeAttribute('aria-description');
    });
    const manual = Boolean(version && !update.automatic);
    button.classList.toggle('primary', manual);
    button.classList.toggle('subtle', !manual);
    button.textContent = manual ? '下载更新' : '检查更新';
    installNow.hidden = !readyToInstall(version);
    if (message) status.textContent = message;
    else if (!version) status.textContent = update?.configured ? '已是最新版本' : 'GitHub 更新源待配置';
    else if (preparedVersion === version) status.textContent = `${version} 已就绪，空闲时或下次启动时自动安装`;
    else status.textContent = update.automatic ? `发现新版 ${version}，将自动下载` : `GitHub 已发布 ${version}`;
  }

  async function run(action) {
    if (busy || restarting) return;
    busy = button.disabled = installNow.disabled = true;
    try {
      return await action();
    } finally {
      busy = false;
      button.disabled = installNow.disabled = restarting;
    }
  }

  async function check(visibleFeedback = false) {
    const version = await run(async () => {
      if (visibleFeedback) status.textContent = '正在检查 GitHub 更新…';
      try {
        const previousVersion = availableVersion();
        update = await api('check_nexus_update');
        if (update?.available) rememberReleaseNotes?.(update.version,update.notes);
        if (availableVersion() !== previousVersion) {
          preparedVersion = undefined;
          retryAt = 0;
        }
        nextCheck = performance.now() + checkPeriod;
        render();
        return availableVersion();
      } catch (failure) {
        nextCheck = performance.now() + retryPeriod;
        if (visibleFeedback || !update) status.textContent = String(failure?.message || failure).slice(0,160);
      } finally {
        lastCheck = performance.now();
      }
    });
    if (version && update.automatic && version !== preparedVersion && performance.now() >= retryAt) {
      return prepare(version);
    }
  }

  function retry(failure) {
    retryAt = performance.now() + retryPeriod;
    nextCheck = Math.min(nextCheck, retryAt);
    render(String(failure?.message || failure).slice(0, 120) + ' · 稍后重试');
  }

  async function download(command, version) {
    const downloading = `正在下载更新 ${version}…`;
    const megabytes = bytes => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    progressBar.removeAttribute('value');
    progressText.textContent = '';
    progressRow.hidden = false;
    render(`正在准备下载 ${version}…`);
    let active = true;
    try {
      const progress = new ProgressChannel(({phase, received, total}) => {
        if (!active) return;
        if (phase === 'verifying') {
          status.textContent = `正在验证更新 ${version}…`;
          progressBar.value = 100;
          progressText.textContent = '100%';
        } else if (phase === 'downloading') {
          if (status.textContent !== downloading) status.textContent = downloading;
          if (total > 0) {
            const percent = Math.min(100, Math.floor(100 * received / total));
            progressBar.value = percent;
            progressText.textContent = `${percent}% · ${megabytes(received)} / ${megabytes(total)}`;
          } else {
            progressText.textContent = `已下载 ${megabytes(received)}`;
          }
        }
      });
      await api(command, {version, progress});
    } finally {
      active = false;
      progressRow.hidden = true;
    }
  }

  function prepare(version) {
    return run(async () => {
      try {
        await download('prepare_nexus_update', version);
        preparedVersion = version;
        render();
      } catch (failure) {
        retry(failure);
      }
    });
  }

  function install(version, automatic, now = false) {
    return run(async () => {
      try {
        if (automatic) {
          render(`正在安装 ${version}，安装后将重新打开 Nexus…`);
          const args = now ? {version, installNow:true} : {version};
          saveWorkspace?.();
          restarting = await api('apply_prepared_nexus_update', args);
        } else {
          await download('install_nexus_update', version);
          restarting = true;
        }
        if (restarting) render('已启动安装，请等待 Nexus 重新打开…');
        else render(now ? '当前有任务正在进行，完成后可立即安装' : undefined);
      } catch (failure) {
        preparedVersion = undefined;
        if (automatic) retry(failure);
        else {
          update = undefined;
          render(String(failure?.message || failure).slice(0, 160));
        }
      }
    });
  }

  function tick() {
    if (busy || restarting) return;
    const now = performance.now();
    if (now >= nextCheck) return check();
    const version = availableVersion();
    if (!version || !update.automatic || now < retryAt) return;
    if (version !== preparedVersion) return prepare(version);
    if (now - lastInput >= idlePeriod && canRestart()) return install(version, true);
  }

  button.addEventListener('click', () => {
    const version = availableVersion();
    if (version && !update.automatic) return install(version, false);
    return check(true);
  });
  installNow.addEventListener('click', () => {
    const version = availableVersion();
    if (busy || restarting || !readyToInstall(version)) return;
    if (!canRestart()) {
      render('请先保存修改或完成当前操作，再立即安装');
      return;
    }
    return install(version, true, true);
  });
  setTimeout(tick, 3500);
  setInterval(tick, 15_000);
  return {
    opened() { if (performance.now() - lastCheck > 15 * minute) check(true); },
    checkNow: () => check(true),
  };
}
