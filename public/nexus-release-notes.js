const cacheKey = 'nexus-release-notes-v1';
const releasesUrl = 'https://github.com/Jugui-Lin/nexus-assets/releases';
const bundledNotes = new Map([
  ['0.10.82', [
    "素材视图的层级按钮支持一键切换。点文字在本层和上次选择的范围之间切换，点箭头选择具体层数或全部层级。",
    "修复空目录新增子文件夹后无法展开的问题。重新展开时会读取最新子目录，导出片段、取消或失败后也会刷新相关目录。",
    "切回 Nexus 或文件夹标签页时检查目录变化。窗口在前台时定期检查当前目录，减少从外部复制、改名或删除文件后仍显示旧列表的情况。",
  ]],
  ['0.10.81', [
    "修复部分 4K AV1 视频无法导出 MP4 和 GIF 的问题，内置 AV1 软件解码器。",
    "导出片段时可选长边尺寸和画质，GIF 可调帧率、速度和循环次数（一次或无限），MP4 可保留原声或静音。显示预估大小，分别记住两种格式的设置。",
    "视频预览中按 I、O 设置入点和出点，按 L 切换区间循环，按 Shift + L 清除入点和出点并停止循环。",
  ]],
  ['0.10.80', [
    "修复 Blender 解析 MAX 时多个 UV 通道互相覆盖，以及原文件含已删除面时贴图错位的问题。",
    "更新后，在「DCC 连接中心」点「重新检测」同步桥接，重启 Cinema 4D，再导入原 MAX 文件。",
  ]],
  ['0.10.79', [
    "修复 Cinema 4D 2024 已在线时，拖入 MAX 文件仍提示缺少桥接的问题。2024 版现可智能导入 FBX、OBJ 和 MAX。",
    "更新后，在「DCC 连接中心」点「重新检测」同步桥接，再重启 Cinema 4D。",
  ]],
  ['0.10.78', [
    "内置视频预览暂停或拖动进度后，按 I 或 O 可以在当前播放位置设置入点或出点。片段导出会使用标记的范围。",
    "更新安装后重新打开 Nexus，会恢复之前的文件列表或素材视图、标签页、当前目录、滚动位置和选中项。",
    "从 0.10.77 首次升级可恢复原来的标签页和目录。视图、滚动位置和选中项从 0.10.78 开始记录。",
  ]],
  ['0.10.77', [
    '复制或移动到 NAS 后，素材视图自动刷新受影响的目录。筛选和翻页也会读取更新后的列表。',
    '在素材视图按 F5 可从磁盘重新读取当前目录，显示之前已复制的新文件。',
    '「检查更新」显示下载进度，并明确提示签名验证状态。',
  ]],
  ['0.10.76', [
    '素材视图的「+」菜单可命名、保存和应用常用筛选。类型、标签、格式、评分、搜索词和排序等设置保存在本机。',
    '多选素材时可在底部批量加标签、加合集或收藏。团队合集加入已有索引的文件，并提示跳过的数量。',
    '浏览子文件夹时，同名文件和序列堆叠会显示相对目录。本层筛选为空且有子文件夹时，可保留筛选并扩大到一级子目录。',
    '「整理面板」改用图标按钮。',
    '导入任务显示当前阶段和耗时。失败或中断后可定位原文件、复制诊断。',
  ]],
  ['0.10.75', [
    '加快大场景的 Blender 直读，并显示读取场景、构建网格和导出等进度。',
    '恢复受支持的 V-Ray 灯、原生样条和包含稀疏顶点的模型。',
    '3ds Max Batch 在安全加载阶段崩溃时，可分开读取场景和受支持的样条修改器求值网格。',
    '默认优先链接 MAX 原文件夹及贴图子目录。开启「归档贴图」后，贴图保存到工程 tex 并使用相对路径。',
    'V-Ray 默认单位的灯光转成 Octane 时使用近似功率。',
    '「最近」和「任务」使用各自的紧凑按钮，有任务排队或运行时显示数量。',
    '「堆叠」和子文件夹层级分别控制。工具栏可单独显示或收起左下角的整理面板。',
    '生效的筛选使用主题色高亮。「类型」显示所选类别，可用「×」清除筛选。',
    '成员与权限页会提示普通成员联系团队管理员修改权限。',
  ]],
  ['0.10.74', [
    '内置播放器可在时间线上拖动入点和出点，并导出 MP4 或 GIF。默认保存到视频目录里的「片段」，可查看进度并打开保存文件夹。',
    'Windows 安装包内置 FFmpeg，随发行版提供对应源码和构建说明。',
    '素材视图按目录记住排序、布局、缩略图尺寸和子文件夹范围。返回大目录会恢复滚动位置和选中的素材。',
    '类型、标签、评分和格式保留各自的筛选入口。「×」一键清除筛选并保留排序。团队快速访问支持横向换行。',
    '素材卡片左上角显示文件格式，右上角收藏。播放视频可双击卡片或按空格。',
    '文件夹侧栏恢复「合集」入口。重新定位失效的原件时，条目保留原来的顺序。团队合集重新定位需要更新 NAS 团队服务。',
  ]],
  ['0.10.73', [
    '团队连接可保存到 Windows 凭据管理器。同一个 Windows 用户重装后，可沿用原成员的昵称、头像和权限。',
    '团队设置按连接、成员和共享缓存分区。共享缓存页可查看权限和索引更新进度，逐个更新目录，取消时保留上一次完整索引。',
    'NAS 目录优先复用团队的缩略图和文件索引。本地磁盘继续使用本机缓存。',
    '增加 Dotin 深色与浅色主题，优化素材工具栏的序列堆叠和子文件夹层级设置。',
    '可直接用文件夹中的本地 MAX 原文件转换并导入 Cinema 4D。Max Batch 启动失败时会显示更明确的故障信息。',
  ]],
  ['0.10.72', [
    '瀑布流集中测量卡片尺寸，减少排版时的反复读写。选中卡片时只更新必要的键盘焦点。',
    '大批量收藏复用已有路径和筛选资料。搜索结果相同时保留现有卡片，减少重复计算和渲染。',
    '传输任务只更新发生变化的记录，并跳过重复进度。文档搜索一次添加整批结果。',
    '回收站还原减少无关条目的系统查询。同名粘贴和撤销合并重复的文件与目录读取。',
    'README 增加与独立资产库版的对照，包括素材视图、收藏、文件操作和 NAS 缓存说明。',
  ]],
  ['0.10.71', [
    '文件夹只保留「文件列表」和「素材视图」两种切换。再次点击「素材视图」即可收起，右键仍可定位素材。',
    '素材视图优先打开 Nexus 菜单，文件视图优先打开 Windows 系统菜单。素材卡片右上角可收藏或取消收藏。',
    '新增文件操作撤销和 Windows 回收站，可撤销改名、可验证的同盘移动和回收站删除。',
    '同名粘贴可对照文件大小与修改时间并确认替换。「传输任务」显示进度、结果和失败明细。',
    '「文档搜索」支持按正文、标题或作者搜索已加入 Windows 搜索索引的本机 Word 和 PDF。结果取决于系统的文档索引设置。',
    '设置菜单按接管状态显示「接管系统管理器」或「恢复系统管理器」。',
    '更新 Windows 安装快捷方式，使任务栏固定项可直接引用白底文件夹图标。',
  ]],
  ['0.10.70', [
    'Windows 移除独立素材工作区及其入口。文件夹内保留素材视图、收藏、筛选和预览。',
    '文件夹工具栏统一「文件列表」与「素材视图」切换，右侧箭头用于收起。',
    '设置菜单将「默认文件管理器」放在搜索框下方第一项。',
    '修复收藏卡片的 Shift+F10 右键菜单快捷键。',
    '为 Windows 任务栏显式设置白底文件夹图标。',
  ]],
  ['0.10.69', [
    'Nexus 换用白底蓝色文件夹图标。',
    '素材工具栏新增「堆叠序列帧」开关。默认开启，关闭后显示独立帧。',
    '「包含子文件夹」可选择一级、二级、三级或全部层级。默认关闭并记住上次选择的层级。',
    '常用文件夹可以拖到本机快速访问，共享文件夹也可以拖到团队快速访问。',
    '优化文件和文件夹的右键菜单。等待时可按 Esc 取消，长菜单按屏幕工作区显示。',
    '修复右键「属性」的响应，以及剪切粘贴后源标签页的刷新。',
  ]],
  ['0.10.68', [
    '序列堆叠默认折叠。双击可选择展开帧或在内置播放器中播放。',
    '鼠标在序列缩略图上左右移动时可预览对应帧，移开后恢复封面。',
    '堆叠图标叠在缩略图上沿，水平居中并以 50% 透明度显示。',
    '右键可播放或检查序列，也可复制首帧路径或在资源管理器中定位首帧。',
    '内置播放器预读到足够帧后自动开始，剩余帧继续在后台缓存。读取提示显示在画面下方，关闭后释放本次播放缓存。',
    '内置播放器提供 25 fps 和 30 fps 等预览帧率，自动记住所选设置。',
    '在序列堆叠上右键可转换为 MP4，提供 25 fps 和 30 fps，默认保存到序列所在文件夹。',
    '文件夹右键在独立进程加载 Windows 系统菜单。「打开」在 Nexus 内进入所选文件夹，系统扩展加载超时时显示 Nexus 菜单。',
  ]],
  ['0.10.67', [
    '团队设置增加成员名单、昵称和头像。管理员可调整其他成员的角色。',
    '收藏卡片支持拖动原件和右键文件操作。按住 Ctrl 拖到左侧文件夹可复制。',
    '文件夹右键接入 Windows 系统菜单。普通文件和收藏卡片可从「打开方式…」直接选择应用。',
    '完整成员名单和管理员设置需要更新 NAS 团队服务。',
  ]],
  ['0.10.66', [
    'Windows 客户端连接团队后会自动同步 NAS 共享缩略图设置。目录可用时，可直接读写团队共享缓存。',
    '临时离线时保留上次同步的缓存路径。客户端重新联网后会自动同步设置。',
  ]],
  ['0.10.65', [
    '素材工作区直接浏览文件夹，默认使用瀑布流。滚动时自动加载更多素材，支持缩略图、序列和视频预览。',
    '包含子文件夹时会优先使用本机缓存和已有团队索引。工作区刷新读取缓存，设置中的「更新索引」可主动扫描所选 NAS 目录。',
    '索引完整读取后才替换本机缓存，读取中断时可以继续使用上次保存的索引。',
    '团队资料、标签、收藏和快速访问可在文件夹工作区使用。移除创作订阅、站点导航和白板。',
  ]],
  ['0.10.64', [
    '3ds Max Batch 将同名材质分开导出，保留各自的贴图和对象绑定。',
    '导入到 Octane 时，可恢复 Corona 双面材质可识别的正反面底色、光泽度和法线贴图。',
    '不透明度贴图按来源选择 Alpha 或 Float 模式，分别读取图像 Alpha 和黑白遮罩。',
    '已重新导出原花坛并在模拟 Cinema 4D 环境核对 14 个材质的接线。部分程序混合使用原有贴图近似还原，实际 Octane 渲染待验证。',
  ]],
  ['0.10.63', [
    '文件夹详细列表整列表头可点，按名称、修改日期、类型、大小或已启用的创建日期切换升降序。',
    '从 Blender 直接导入 MAX，或通过 Blender 直接解析到 Cinema 4D 时，可补接更多材质贴图。',
    '3ds Max Batch 记录 V-Ray、Corona Legacy 和 Corona Physical 的原生材质数值与贴图引用，并在导入时结合 FBX 恢复可识别的通道。',
    'Octane 材质可恢复底色、粗糙度、金属度、折射率、不透明度和法线等通道。复杂混合与分层材质只恢复可识别的部分。',
  ]],
  ['0.10.62', [
    '从 Windows 文件夹视图拖动已入库的 MAX 到 Cinema 4D，会打开目标实例的智能导入选项。',
    '手动清理 Cinema 4D 导入缓存前，会提示先随工程保存贴图并关闭占用缓存的实例。',
  ]],
  ['0.10.61', [
    'Cinema 4D 智能导入可用于尚未保存的工程。模型和材质照常导入，保留贴图引用，任务结果会提示已跳过归档。',
  ]],
  ['0.10.60', [
    '文件夹的素材搜索和暂存合为一张列表。暂存项置顶，同一原件只显示一条，可在列表内预览、定位或发送。',
    '框选文件和文件夹后可批量剪切、复制、重命名或移入 Windows 回收站。',
    '资产可直接添加到上次使用的白板。文件和资产详情可以定位到具体的白板卡片。团队 NAS 文件引用支持重试与重新链接。',
    '批量定位只重试失败项，文件检查可筛出缺失或无法访问的资产，并按目录重查。',
    '文件夹、资产库和白板共用同源同尺寸的图像缩略图。Windows 本机缓存默认上限为 5 GB，可改为不限。',
    '移除资产库的材质套图入口。',
  ]],
  ['0.10.59', [
    '收藏项目和到期历史已移到左侧「＋ 添加过滤」。',
    '关于 Nexus 始终显示更新日志，可打开 GitHub 上的完整版本记录。',
    '团队管理员可统一设置 NAS 缩略图缓存路径，成员同步后共用。',
    'MAX 导入 Cinema 4D 默认使用 Octane 材质，偏好可从发送入口旁打开。',
  ]],
  ['0.10.58', [
    '文件夹工具栏增加剪切、复制、粘贴、重命名和删除，右键菜单贴近点击位置展开。',
    '临时素材篮支持拖入原文件引用、显示候选数量，以及按篮内顺序连续预览。',
    '新建标签页菜单增加白板入口，从资产库新建「此电脑」时会保留已有标签的顺序。',
    '底部资产详情随可用宽度横向排列，站点导航可以拖动分类标题来调整整组顺序。',
    '团队库侧栏可直接链接文件夹，视频播放区域移除了焦点蓝框。',
  ]],
  ['0.10.57', [
    '加强文件夹与资产库之间的原件定位，返回时保留搜索和选区。',
    '序列帧堆叠支持连续编号的 EXR，缩略图使用首帧。',
    '优化大尺寸 PNG 缩略图生成，白板新增查找与大纲。',
  ]],
  ['0.10.52-local.15', [
    'B 站视频引用自动补齐标题和封面。',
    '白板文件引用显示缩略图，双击可在资源管理器定位。',
    '优化排列会转正卡片，成组和解组可从右键直接使用。',
    '站点卡片显示网站名称，堆叠图标旁可打开偏好。',
  ]],
  ['0.10.52-local.14', [
    '白板文件引用支持缩略图和双击定位。',
    '成组与解组可直接从右键菜单使用。',
    '优化排列会转正卡片，堆叠图标旁可打开偏好。',
    '站点卡片显示网站名称。',
  ]],
]);

function storedNotes() {
  try {
    const value = JSON.parse(localStorage.getItem(cacheKey));
    return {
      seen:Array.isArray(value?.seen) ? value.seen : [],
      downloads:Array.isArray(value?.downloads) ? value.downloads : [],
    };
  } catch { return {seen:[],downloads:[]}; }
}

function storeNotes(value) {
  try { localStorage.setItem(cacheKey,JSON.stringify(value)); } catch {}
}

function summarizeNotes(value) {
  if (typeof value !== 'string') return [];
  const lines = value.slice(0,12_000).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const bullet = /^(?:[-*•]|\d+[.)])\s+/;
  const preferred = lines.filter(line => bullet.test(line));
  return (preferred.length ? preferred : lines.filter(line => !/^(?:#{1,6}\s|---|https?:\/\/)/i.test(line)))
    .map(line => line.replace(bullet,'').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/[`*_]/g,'').trim())
    .filter(Boolean).slice(0,4).map(line => line.length > 100 ? line.slice(0,99).trimEnd() + '…' : line);
}

export function initNexusReleaseNotes({dialog, button, openWebsite}) {
  const versionLabel = dialog.querySelector('[data-release-version]');
  const list = dialog.querySelector('ul');
  const empty = dialog.querySelector('[data-release-notes-empty]');
  const link = dialog.querySelector('[data-release-notes-link]');
  let current = {version:'',items:[]};
  let pending = false;

  function render() {
    versionLabel.textContent = current.version;
    versionLabel.hidden = !current.version;
    empty.hidden = Boolean(current.items.length);
    list.classList.toggle('hidden',!current.items.length);
    list.replaceChildren(...current.items.map(text => {
      const row = document.createElement('li');
      row.textContent = text;
      return row;
    }));
    link.href = current.items.length && /^\d+\.\d+\.\d+$/.test(current.version)
      ? releasesUrl + '/tag/v' + current.version : releasesUrl;
  }

  function markSeen() {
    pending = false;
    if (!current.items.length) return;
    const saved = storedNotes();
    saved.seen = [...new Set([...saved.seen,current.version])].slice(-20);
    storeNotes(saved);
  }

  function show() {
    if (dialog.open) return;
    render();
    dialog.showModal();
    markSeen();
  }

  function showPending() {
    if (pending && !document.querySelector('dialog[open]')) show();
  }

  button.addEventListener('click',show);
  link.addEventListener('click',event => {
    if (!openWebsite) return;
    event.preventDefault();
    openWebsite(link.href);
  });
  document.addEventListener('close',showPending,true);
  return {
    activate(version) {
      const saved = storedNotes();
      const downloaded = saved.downloads.find(note => note?.version === version)?.items;
      const items = bundledNotes.get(version) || (Array.isArray(downloaded) ? downloaded : []);
      current = {version,items};
      if (dialog.open) {
        render();
        markSeen();
        return;
      }
      // Bundled stable notes are available on demand after a fresh install.
      const followedUpdate = Array.isArray(downloaded) && downloaded.length;
      pending = Boolean(items.length && (followedUpdate || version.includes('-local.')) && !saved.seen.includes(version));
      showPending();
    },
    remember(version, notes) {
      if (typeof version !== 'string' || !version || version.length > 64) return;
      const items = summarizeNotes(notes);
      if (!items.length) return;
      const saved = storedNotes();
      saved.downloads = [...saved.downloads.filter(note => note?.version !== version),{version,items}].slice(-5);
      storeNotes(saved);
    },
  };
}
