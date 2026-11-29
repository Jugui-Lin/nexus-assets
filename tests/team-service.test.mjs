import assert from 'node:assert/strict';
import {execFile, spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import test from 'node:test';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';

const exec = promisify(execFile);
const defaultBinary = process.platform === 'win32' ? 'nexus-team.exe' : 'nexus-team';
const binary = path.resolve(process.env.NEXUS_TEAM_BINARY ?? path.join('src-tauri', 'target', 'release', defaultBinary));

async function startTeamServer(database, ...flags) {
  return startConfiguredTeamServer(database, {}, ...flags);
}

async function startConfiguredTeamServer(database, environment, ...flags) {
  const server = spawn(binary, ['--data', database, 'serve', '127.0.0.1:0', ...flags], {
    windowsHide: true,
    env: {...process.env, ...environment},
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    const address = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('Team server did not start')), 7000);
      let stdout = '';
      server.stdout.on('data', chunk => {
        stdout += chunk.toString();
        const address = stdout.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
        if (address) { clearTimeout(timeout); resolve(address); }
      });
      server.on('error', e => { clearTimeout(timeout); reject(e); });
      server.on('exit', code => { clearTimeout(timeout); reject(Error('Team server exited with code ' + code)); });
    });
    return {server, address};
  } catch (error) {
    await stopTeamServer(server);
    throw error;
  }
}

async function stopTeamServer(server) {
  if (!server?.pid || server.exitCode !== null || server.signalCode !== null) return;
  const closed = new Promise(resolve => server.once('close', resolve));
  server.kill();
  await closed;
}

function teamRequest(address) {
  return async (method, route, identity, body, headers = {}) => {
    const requestHeaders = {'content-type': 'application/json', ...headers};
    if (identity) requestHeaders.authorization = 'Bearer ' + identity.token;
    const response = await fetch(address + '/v1/' + route, {
      method, headers: requestHeaders, body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(4000),
    });
    const type = response.headers.get('content-type');
    const json = type?.includes('application/json') ? await response.json() : null;
    return {status: response.status, json};
  };
}

function credentials(output) {
  const token = output.match(/[a-f0-9]{64}/)?.[0];
  if (!token) throw new Error('Member credentials were not produced');
  return {token, id: output.match(/[a-f0-9-]{36}/)?.[0]};
}

test('team thumbnail cache settings sync to members independently of the asset catalog', {timeout: 25_000}, async () => {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-team-test-'));
  const database = path.join(scratch, 'db');
  const cli = async (...args) => (await exec(binary, ['--data', database, ...args], {windowsHide:true})).stdout;
  let server;
  try {
    const admin = credentials(await cli('init', '团队缓存', '管理员'));
    const member = credentials(await cli('member-add', '成员'));
    let running = await startTeamServer(database);
    server = running.server;
    let request = teamRequest(running.address);
    const initial = await request('GET', 'catalog/full', member);
    assert.equal(initial.status, 200);
    const {team:{id:teamId}, revision} = initial.json;
    assert.deepEqual(initial.json.thumbnailCache, {root:null,revision:0});
    const unchanged = async expected => {
      for (const identity of [admin,member]) {
        const info = await request('GET', 'info', identity);
        assert.equal(info.status, 200);
        assert.deepEqual(info.json.thumbnailCache, expected);
        const response = await request('GET', 'catalog/' + revision, identity);
        assert.equal(response.status, 200);
        assert.equal(response.json.revision, revision);
        assert.equal(response.json.catalog, null);
        assert.deepEqual(response.json.thumbnailCache, expected);
      }
    };
    const save = (identity, root, expectedTeam = teamId) =>
      request('PATCH', 'team/thumbnail-cache', identity, {teamId:expectedTeam,root});
    const root = String.raw`\\studio-storage.invalid\team-cache\缩略图`;
    assert.equal((await save(null, root)).status, 401);
    assert.equal((await save(member, root)).status, 403);
    assert.equal((await save(admin, root, randomUUID())).status, 409);
    for (const invalid of ['C:/local-cache', '//studio-storage.invalid', '//studio-storage.invalid/share/../cache',
      '//studio-storage.invalid/IPC$', {path:root}]) {
      assert.equal((await save(admin, invalid)).status, 400, JSON.stringify(invalid));
    }
    await unchanged({root:null,revision:0});

    const expected = {root,revision:1};
    assert.deepEqual(await save(admin,'//studio-storage.invalid/team-cache/缩略图/'), {status:200,json:expected});
    assert.deepEqual(await save(admin,root), {status:200,json:expected});
    assert.equal((await save(member,null)).status, 403);
    await unchanged(expected);

    await stopTeamServer(server);
    running = await startTeamServer(database);
    server = running.server;
    request = teamRequest(running.address);
    await unchanged(expected);

    const cleared = {root:null,revision:2};
    assert.deepEqual(await save(admin,null), {status:200,json:cleared});
    assert.deepEqual(await save(admin,null), {status:200,json:cleared});
    await unchanged(cleared);
  } finally {
    await stopTeamServer(server);
    await removeTeamScratch(scratch);
  }
});

test('retired workspace routes are absent and the asset inbox is still available', {timeout: 25_000}, async () => {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-team-test-'));
  const database = path.join(scratch, 'db');
  const cli = async (...args) => (await exec(binary, ['--data', database, ...args], {windowsHide:true})).stdout;
  let server;
  try {
    const admin = credentials(await cli('init', '团队', '管理员'));
    const member = credentials(await cli('member-add', '成员'));
    const running = await startTeamServer(database);
    server = running.server;
    const request = teamRequest(running.address);
    const id = randomUUID();
    for (const [method, route] of [
      ['GET', 'creative-subscriptions'], ['POST', 'creative-subscriptions'],
      ['PATCH', 'creative-subscriptions/' + id], ['DELETE', 'creative-subscriptions/' + id],
      ['GET', 'creative-video-references'], ['POST', 'creative-video-reference-messages'],
      ['GET', 'browser-sites'], ['GET', 'whiteboard'], ['POST', 'whiteboard/' + id],
      ['GET', 'whiteboard-projects'], ['PATCH', 'whiteboard-projects/' + id],
      ['GET', 'whiteboard-images/' + id], ['POST', 'whiteboard-presence'],
    ]) {
      const response = await request(method, route, admin, method === 'GET' ? undefined : {});
      assert.equal(response.status, 404, method + ' ' + route);
    }
    const inbox = await request('GET', 'asset-messages?videoReferences=true', admin);
    assert.deepEqual(inbox, {status:200, json:{pokesAvailable:true,messages:[]}});

    const library = {id:randomUUID(), name:'模型', watching:false};
    const files = [{relativePath:'模型.obj', name:'模型', size:8, modified:1, tags:[], notes:''}];
    assert.equal((await request('POST', 'publish', admin, {library, files, complete:true})).status, 200);
    const catalog = (await request('GET', 'catalog/full', member)).json;
    const assetId = catalog.catalog.assets[0].id;
    const recipientId = member.id;
    assert.equal((await request('POST', 'asset-messages', admin, {recipientId,assetIds:[assetId]})).status, 200);
    assert.equal((await request('POST', 'member-pokes', admin, {recipientId})).status, 200);
    const {messages} = (await request('GET', 'asset-messages', member)).json;
    assert.equal(messages.length, 2);
    assert.deepEqual(messages.find(message => !message.kind).assetIds, [assetId]);
    assert.equal(messages.find(message => message.kind === 'poke').senderId, admin.id);
    for (const {id} of messages) {
      assert.deepEqual(await request('DELETE', 'asset-messages/' + id, member), {
        status:200, json:{removed:true},
      });
    }
    assert.deepEqual((await request('GET', 'asset-messages', member)).json.messages, []);
  } finally {
    await stopTeamServer(server);
    await removeTeamScratch(scratch);
  }
});

test('team quick access shares folder changes by member and survives restart', {timeout: 25_000}, async () => {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-team-test-'));
  const database = path.join(scratch, 'db');
  const cli = async (...args) => (await exec(binary, ['--data', database, ...args], {windowsHide:true})).stdout;
  const route = 'quick-access';
  let server;
  try {
    const admin = credentials(await cli('init', '快速访问', '管理员'));
    const member = credentials(await cli('member-add', '成员'));
    let running = await startTeamServer(database);
    server = running.server;
    let request = teamRequest(running.address);
    assert.equal((await request('GET', route)).status, 401);
    assert.deepEqual((await request('GET', route, member)).json, {pins:[], revision:0});

    const library = {id:randomUUID(), name:'参考资料', watching:false};
    const files = ['旧目录/子目录/model.fbx', '其他目录/model.fbx'].map(relativePath =>
      ({relativePath, name:'model', size:8, modified:1, tags:[], notes:''}));
    assert.equal((await request('POST', 'publish', admin, {library, files, complete:true})).status, 200);
    const pin = folder => ({libraryId:library.id, folder});
    const add = (identity, folder) => request('PUT', route, identity, {...pin(folder), pinned:true});
    assert.equal((await add(member, '../目录')).status, 400);
    assert.equal((await add(member, '不存在')).status, 409);
    const added = await Promise.all([add(member, '旧目录/子目录'), add(admin, '其他目录')]);
    assert.ok(added.every(result => result.status === 200));
    const snapshot = (await request('GET', route, member)).json;
    assert.deepEqual(new Set(snapshot.pins.map(row => row.folder)), new Set(['旧目录/子目录', '其他目录']));
    assert.equal((await add(member, '旧目录/子目录')).json.revision, snapshot.revision);

    files[0].relativePath = '新目录/子目录/model.fbx';
    assert.equal((await request('POST', 'publish', admin, {library, files, complete:true})).status, 200);
    const relocated = await request('POST', route + '/relocate', member, {libraryId:library.id, from:'旧目录', to:'新目录'});
    assert.equal(relocated.status, 200);
    assert.ok(relocated.json.pins.some(row => row.folder === '新目录/子目录'));
    assert.ok(relocated.json.revision > snapshot.revision);
    await stopTeamServer(server);
    running = await startTeamServer(database);
    server = running.server;
    request = teamRequest(running.address);
    assert.deepEqual((await request('GET', route, admin)).json, relocated.json);
    const removed = await request('PUT', route, member, {...pin('新目录/子目录'), pinned:false});
    assert.deepEqual(removed.json.pins, [pin('其他目录')]);
    assert.deepEqual((await request('GET', route, admin)).json, removed.json);
  } finally {
    await stopTeamServer(server);
    await removeTeamScratch(scratch);
  }
});

async function removeTeamScratch(scratch) {
  const allowed = path.resolve(os.tmpdir()) + path.sep;
  if (path.resolve(scratch).startsWith(allowed) && path.basename(scratch).startsWith('nexus-team-test-')) {
    await fs.rm(scratch, {recursive: true, force: true});
  }
}

test('team favorites and collections synchronize independent member edits', {timeout: 25_000}, async () => {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-team-test-'));
  const database = path.join(scratch, 'db');
  const cli = async (...args) => (await exec(binary, ['--data', database, ...args], {
    windowsHide:true, encoding:'utf8',
  })).stdout;
  const route = 'organization';
  let server;
  try {
    const admin = credentials(await cli('init', '合集团队', '管理员'));
    const first = credentials(await cli('member-add', '成员甲'));
    const second = credentials(await cli('member-add', '成员乙'));
    let running = await startTeamServer(database);
    server = running.server;
    let request = teamRequest(running.address);
    assert.equal((await request('GET', route)).status, 401);
    assert.deepEqual((await request('GET', route, first)).json, {
      available:true, revision:0, favoriteIds:[], favoriteTimes:{}, collections:[],
    });

    const library = {id:randomUUID(), name:'参考资料', watching:false};
    const files = ['a', 'b', 'c'].map(name => ({relativePath:name+'.fbx',name,size:8,modified:1,tags:[],notes:''}));
    assert.equal((await request('POST', 'publish', admin, {library,files,complete:true})).status, 200);
    const catalog = (await request('GET', 'catalog/full', first)).json;
    const [firstAsset, secondAsset, thirdAsset] = catalog.catalog.assets.map(asset => asset.id);
    const favorite = id => `${route}/favorites/${id}`;
    const favoriteResults = await Promise.all([[first,firstAsset],[second,secondAsset]].map(([member, id]) =>
      request('PATCH', favorite(id), member, {favorite:true})));
    assert.ok(favoriteResults.every(result => result.status === 200 && result.json.favorite && result.json.favoriteAt > 0));
    assert.equal((await request('PATCH', favorite(randomUUID()), first, {favorite:true})).status, 404);
    const repeatFavorite = (await request('PATCH', favorite(firstAsset), second, {favorite:true})).json;
    assert.equal(repeatFavorite.revision, 2);
    assert.equal(repeatFavorite.favoriteAt, favoriteResults[0].json.favoriteAt);

    const created = await request('POST', `${route}/collections`, first, {name:'References'});
    assert.equal(created.status, 200);
    assert.equal((await request('POST', `${route}/collections`, second, {name:'references'})).status, 409);
    const collection = `${route}/collections/${created.json.id}`;
    const added = await Promise.all([[first,firstAsset],[second,secondAsset]].map(([member, id]) =>
      request('PATCH', collection+'/members', member, {assetIds:[id,id],include:true})));
    assert.ok(added.every(result => result.status === 200));
    assert.equal((await request('PATCH', collection+'/members', first, {assetIds:[thirdAsset,randomUUID()],include:true})).status, 404);
    const shared = (await request('GET', route, second)).json;
    assert.deepEqual(shared.favoriteIds.sort(), [firstAsset,secondAsset].sort());
    assert.deepEqual(shared.favoriteTimes, {
      [firstAsset]:favoriteResults[0].json.favoriteAt, [secondAsset]:favoriteResults[1].json.favoriteAt,
    });
    assert.deepEqual(shared.collections[0].assetIds.sort(), [firstAsset,secondAsset].sort());
    assert.equal(shared.revision, 5);
    assert.equal((await request('GET', 'catalog/full', second)).json.revision, catalog.revision);

    const renamed = await request('PATCH', collection, second, {name:'团队参考'});
    assert.equal(renamed.json.name, '团队参考');
    await stopTeamServer(server);
    running = await startTeamServer(database);
    server = running.server;
    request = teamRequest(running.address);
    const restarted = (await request('GET', route, first)).json;
    assert.deepEqual(restarted.collections, [renamed.json]);
    assert.deepEqual(restarted.favoriteTimes, shared.favoriteTimes);
    assert.equal((await request('PATCH', favorite(firstAsset), first, {favorite:false})).json.favorite, false);
    assert.deepEqual((await request('DELETE', collection, second)).json, {removed:true});
    const final = (await request('GET', route, first)).json;
    assert.deepEqual(final.favoriteIds, [secondAsset]);
    assert.deepEqual(final.favoriteTimes, {[secondAsset]:favoriteResults[1].json.favoriteAt});
    assert.deepEqual(final.collections, []);
    assert.equal(final.revision, 8);
  } finally {
    await stopTeamServer(server);
    await removeTeamScratch(scratch);
  }
});

test('members link independent directories within configured NAS sources and reuse existing watches', {timeout: 30_000}, async () => {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-team-test-'));
  const database = path.join(scratch, 'db');
  const allowed = path.join(scratch, '授权目录');
  const original = path.join(allowed, '父目录', '已有资料库');
  const nested = path.join(original, '已索引内容');
  const newRoot = path.join(allowed, '04_参考片_样片');
  const fixtures = [
    {file:'下载样片.WEBM', ext:'webm', kind:'video', contents:'mock WebM payload'},
    {file:'规格.PDF', ext:'pdf', kind:'other', contents:'mock PDF payload'},
    {file:'交付.ifc', ext:'ifc', kind:'bim', contents:'mock IFC payload'},
    {file:'平面.STEP', ext:'step', kind:'cad', contents:'mock STEP payload'},
    {file:'配乐.wav', ext:'wav', kind:'audio', contents:'mock WAVE payload'},
    {file:'工具.py', ext:'py', kind:'script', contents:"from pathlib import Path\nPath(__file__).with_name('index-script-ran.marker').write_text('unexpected')\n"},
  ];
  const unc = '\\\\192.168.0.106\\Dotin_Work\\_Dotin_Asset';
  const environment = {NEXUS_TEAM_SOURCE_ROOTS: JSON.stringify([{id:'assets', path:allowed, unc}])};
  const cli = async (...args) => (await exec(binary, ['--data', database, ...args], {
    windowsHide: true, encoding: 'utf8',
  })).stdout;
  let server;
  try {
    await fs.mkdir(nested, {recursive:true});
    await fs.mkdir(path.join(original, '04_参考片_样片'));
    await fs.mkdir(newRoot);
    await fs.mkdir(path.join(newRoot, '已单独移除'));
    await fs.mkdir(path.join(newRoot, '版本.v2'));
    await fs.writeFile(path.join(nested, 'original.obj'), 'v 0 0 0\n');
    await fs.writeFile(path.join(newRoot, '样片.mp4'), 'mock video payload');
    await fs.writeFile(path.join(newRoot, '版本.v2', 'README'), 'no extension');
    await fs.writeFile(path.join(newRoot, '仍在下载.WEBM.crdownload'), 'incomplete file');
    for (const {file, contents} of fixtures) await fs.writeFile(path.join(newRoot, file), contents);
    const admin = credentials(await cli('init', '来源测试', '管理员'));
    const first = credentials(await cli('member-add', '设计甲'));
    const second = credentials(await cli('member-add', '设计乙'));
    const originalLibrary = {id:randomUUID(), name:'原有资料库'};
    let running = await startConfiguredTeamServer(database, environment);
    server = running.server;
    let request = teamRequest(running.address);
    assert.equal((await request('GET', 'source-roots')).status, 401);
    assert.deepEqual((await request('GET', 'source-roots', first)).json, {roots:[{id:'assets',unc}]});
    assert.equal((await request('POST','publish',admin,{library:originalLibrary,files:[],complete:false})).status,200);
    await cli('library-watch', originalLibrary.id, original);
    assert.equal((await request('POST', 'libraries/' + originalLibrary.id + '/refresh', first)).status, 200);
    const before = (await request('GET', 'catalog/full', first)).json;
    const originalId = before.catalog.assets[0].id;
    const route = 'source-roots/assets/libraries';
    for (const folder of ['', '../外部', '/absolute', '.nexus', '04_参考片_样片/样片.mp4']) {
      assert.equal((await request('POST', route, first, {folder})).status, 400, folder);
    }
    assert.equal((await request('POST', 'source-roots/unknown/libraries', first, {folder:'04_参考片_样片'})).status, 404);
    const reuse = await request('POST', route, first, {folder:'父目录/已有资料库/已索引内容'});
    assert.equal(reuse.status, 200);
    assert.deepEqual(reuse.json, {libraryId:originalLibrary.id,folder:'已索引内容',created:false,indexPending:false});
    const joined = await Promise.all([first,second].map(identity => request('POST', route, identity, {folder:'04_参考片_样片'})));
    assert.ok(joined.every(item => item.status === 200 && item.json.indexPending === false));
    assert.deepEqual(joined.map(item => item.json.created).sort(), [false,true]);
    const newId = joined[0].json.libraryId;
    assert.equal(joined[1].json.libraryId, newId);
    assert.equal(joined[0].json.folder, '');
    let newAsset;
    for (const identity of [first,second]) {
      const {catalog} = (await request('GET', 'catalog/full', identity)).json;
      assert.deepEqual(catalog.libraries.map(item => item.id).sort(), [newId,originalLibrary.id].sort());
      assert.ok(catalog.libraries.every(item => item.watching));
      assert.deepEqual(catalog.sourcePaths, {[newId]:unc+'\\04_参考片_样片',[originalLibrary.id]:unc+'\\父目录\\已有资料库'});
      assert.ok(catalog.linkedFolders.some(link => link.libraryId===newId && link.folder===''));
      assert.ok(catalog.linkedFolders.some(link => link.libraryId===originalLibrary.id && link.folder==='已索引内容'));
      assert.equal(catalog.assets.length, 2 + fixtures.length);
      assert.equal(catalog.assets.find(item => item.relativePath === '已索引内容/original.obj').id, originalId);
      newAsset = catalog.assets.find(item => item.relativePath === '样片.mp4');
      assert.equal(newAsset.kind, 'video');
      for (const {file, ext, kind} of fixtures) {
        const indexed = catalog.assets.find(item => item.relativePath === file);
        assert.equal(indexed?.kind, kind, file);
        assert.equal(indexed?.ext, ext, file);
      }
      assert.ok(!catalog.assets.some(item => item.relativePath.endsWith('README') || item.ext === 'crdownload'));
    }
    const tagged = await request('PATCH', 'assets/' + newAsset.id, first, {
      revision: newAsset.revision, tags: ['保留标签'], notes: '保留备注',
    });
    assert.equal(tagged.status, 200);
    const hide = (libraryId, folder) => request('PATCH', 'folder-visibility', first, {libraryId, folder, hidden:true});
    assert.equal((await hide(originalLibrary.id, '04_参考片_样片')).status, 200);
    assert.equal((await hide(newId, '已单独移除')).status, 200);
    assert.equal((await hide(newId, '')).status, 200);
    assert.equal((await request('POST', 'libraries/' + newId + '/refresh', second)).status, 200);
    let afterHide = (await request('GET', 'catalog/full', second)).json.catalog;
    assert.equal(afterHide.libraries.some(item => item.id === newId), false);
    assert.equal(afterHide.assets.some(item => item.libraryId === newId), false);
    const restored = await request('POST', route, second, {folder:'04_参考片_样片'});
    assert.deepEqual(restored.json, {libraryId:newId,folder:'',created:false,indexPending:false});
    afterHide = (await request('GET', 'catalog/full', first)).json.catalog;
    assert.equal(afterHide.libraries.some(item => item.id === newId), true);
    const restoredAsset = afterHide.assets.find(item => item.id === newAsset.id);
    assert.equal(restoredAsset.id, newAsset.id);
    assert.deepEqual(restoredAsset.tags, ['保留标签']);
    assert.equal(restoredAsset.notes, '保留备注');
    assert.deepEqual(new Set(afterHide.hiddenFolders.map(item=>`${item.libraryId}/${item.folder}`)), new Set([
      `${originalLibrary.id}/04_参考片_样片`, `${newId}/已单独移除`,
    ]));
    assert.equal((afterHide.visibleFolders?.[newId] ?? []).includes('已单独移除'), false);
    assert.equal(await fs.readFile(path.join(newRoot,'样片.mp4'),'utf8'),'mock video payload');
    for (const {file, contents} of fixtures) assert.equal(await fs.readFile(path.join(newRoot, file), 'utf8'), contents);
    await assert.rejects(fs.stat(path.join(newRoot, 'index-script-ran.marker')), {code:'ENOENT'});
    await stopTeamServer(server);
    running = await startConfiguredTeamServer(database, environment);
    server = running.server;
    request = teamRequest(running.address);
    assert.equal((await request('GET','catalog/full',second)).json.catalog.sourcePaths[newId], unc+'\\04_参考片_样片');

    const siblingFolder = path.join(allowed, '父目录', '第二个子库', '空子目录');
    await fs.mkdir(siblingFolder, {recursive:true});
    await fs.writeFile(path.join(path.dirname(siblingFolder), '场景.obj'), 'v 1 0 0\n');
    const sibling = await request('POST', route, second, {folder:'父目录/第二个子库'});
    const siblingId = sibling.json.libraryId;
    assert.equal(sibling.status, 200);
    const beforeMerge = (await request('GET', 'catalog/full', first)).json.catalog;
    const originalAsset = beforeMerge.assets.find(item => item.id === originalId);
    const siblingAsset = beforeMerge.assets.find(item => item.libraryId === siblingId);
    assert.equal((await request('PATCH', 'assets/' + originalId, first, {
      revision:originalAsset.revision, tags:['不丢标签'], notes:'不丢备注', rating:4,
    })).status, 200);
    const parent = await request('POST', route, first, {folder:'父目录'});
    const parentId = parent.json.libraryId;
    assert.deepEqual(parent, {status:200,json:{libraryId:parentId,folder:'',created:true,indexPending:false,
      consolidated:[
        {previousLibraryId:siblingId,libraryId:parentId,folder:'第二个子库'},
        {previousLibraryId:originalLibrary.id,libraryId:parentId,folder:'已有资料库'},
      ].sort((a,b)=>a.folder<b.folder ? -1 : 1),
    }});
    const afterMerge = (await request('GET', 'catalog/full', second)).json;
    assert.deepEqual(afterMerge.catalog.libraries.map(item=>item.id).sort(), [newId,parentId].sort());
    assert.equal(afterMerge.catalog.sourcePaths[parentId], unc+'\\父目录');
    assert.equal(afterMerge.catalog.sourcePaths[originalLibrary.id], undefined);
    assert.ok(afterMerge.catalog.linkedFolders.some(link=>link.libraryId===parentId && link.folder===''));
    assert.ok(afterMerge.catalog.linkedFolders.some(link=>link.libraryId===parentId && link.folder==='已有资料库/已索引内容'));
    assert.ok(!afterMerge.catalog.linkedFolders.some(link=>link.libraryId===parentId && link.folder==='第二个子库'));
    assert.ok(afterMerge.catalog.visibleFolders[parentId].includes('第二个子库/空子目录'));
    assert.ok(!afterMerge.catalog.visibleFolders[parentId].includes('已有资料库/04_参考片_样片'));
    const moved = afterMerge.catalog.assets.find(item=>item.id===originalId);
    assert.equal(moved.libraryId, parentId);
    assert.equal(moved.relativePath, '已有资料库/已索引内容/original.obj');
    assert.equal(moved.storageLibraryId, originalLibrary.id);
    assert.equal(moved.storageFolder, '已有资料库');
    assert.deepEqual(moved.tags, ['不丢标签']);
    assert.equal(moved.notes, '不丢备注');
    assert.equal(moved.rating, 4);
    const movedSibling = afterMerge.catalog.assets.find(item=>item.id===siblingAsset.id);
    assert.equal(movedSibling.relativePath, '第二个子库/场景.obj');
    assert.equal(movedSibling.libraryId, parentId);
    assert.equal((await request('POST', 'libraries/' + siblingId + '/refresh', second)).status, 409);
    const repeated = await request('POST', route, second, {folder:'父目录'});
    assert.deepEqual(repeated.json, {...parent.json,created:false});
    assert.equal((await request('GET', 'catalog/' + afterMerge.revision, second)).json.catalog, null);
  } finally {
    await stopTeamServer(server);
    await removeTeamScratch(scratch);
  }
});

test('defined team labels sync before use and rename or remove associated asset tags atomically', {timeout: 20_000}, async () => {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-team-test-'));
  const database = path.join(scratch, 'db');
  const cli = async (...args) => (await exec(binary, ['--data', database, ...args], {
    windowsHide: true, encoding: 'utf8',
  })).stdout;
  let server;
  try {
    const admin = credentials(await cli('init', '标签测试', '管理员'));
    const first = credentials(await cli('member-add', '美术甲'));
    const second = credentials(await cli('member-add', '美术乙'));
    let running = await startTeamServer(database);
    server = running.server;
    let request = teamRequest(running.address);
    const before = (await request('GET','catalog/full',first)).json.revision;
    assert.equal((await request('POST','tags',null,{name:'未授权'})).status,401);
    for (const name of ['', 'a'.repeat(41), '行\n中']) {
      assert.equal((await request('POST','tags',first,{name})).status,400);
    }
    const created = await request('POST','tags',first,{name:'  Review/待审核  '});
    assert.deepEqual(created, {status:200,json:{name:'Review/待审核',created:true,revision:before+1}});
    const synced = (await request('GET','catalog/'+before,second)).json.catalog;
    assert.deepEqual(synced.assets,[]);
    assert.deepEqual(synced.definedTags,['Review/待审核']);
    const repeat = await request('POST','tags',second,{name:'review/待审核'});
    assert.deepEqual(repeat.json,{name:'Review/待审核',created:false,revision:before+1});
    assert.equal((await request('GET','catalog/'+(before+1),first)).json.catalog,null);
    await stopTeamServer(server);
    running = await startTeamServer(database);
    server = running.server;
    request = teamRequest(running.address);
    assert.deepEqual((await request('GET','catalog/full',second)).json.catalog.definedTags,['Review/待审核']);

    const library = {id:randomUUID(),name:'标签资料库'};
    const file = {relativePath:'scene.obj',name:'模型',size:12,modified:1,tags:['保留','Review/待审核','review/待审核'],notes:'保留备注'};
    assert.equal((await request('POST','publish',admin,{library,files:[file],complete:true})).status,200);
    assert.equal((await request('PATCH','tags',second,{name:'review/待审核',newName:'保留'})).status,409);
    const original = (await request('GET','catalog/full',first)).json;
    const previous = original.catalog.assets[0];
    const renamed = await request('PATCH','tags',second,{name:'review/待审核',newName:'REVIEW/待审核'});
    assert.deepEqual(renamed.json,{name:'REVIEW/待审核',revision:original.revision+1});
    const changed = (await request('GET','catalog/'+original.revision,first)).json.catalog;
    assert.deepEqual(changed.definedTags,['REVIEW/待审核']);
    assert.deepEqual(changed.assets[0].tags,['保留','REVIEW/待审核']);
    assert.equal(changed.assets[0].notes,'保留备注');
    assert.equal(changed.assets[0].revision,previous.revision+1);
    assert.equal((await request('PATCH','assets/'+previous.id,first,{revision:previous.revision,notes:'过期草稿'})).status,409);
    assert.equal((await request('POST','publish',admin,{library,files:[],complete:true})).status,200);
    assert.equal((await request('DELETE','tags',second,{name:'review/待审核'})).status,200);
    assert.equal((await request('POST','publish',admin,{library,files:[file],complete:true})).status,200);
    const deleted = (await request('GET','catalog/full',first)).json;
    assert.deepEqual(deleted.catalog.definedTags ?? [],[]);
    assert.deepEqual(deleted.catalog.assets[0].tags,['保留']);
    assert.equal(deleted.catalog.assets[0].notes,'保留备注');
    assert.equal((await request('DELETE','tags',second,{name:'REVIEW/待审核'})).json.revision,deleted.revision);
  } finally {
    await stopTeamServer(server);
    await removeTeamScratch(scratch);
  }
});

test('members edit only their own profile and share versioned avatars through the team service', {timeout: 25_000}, async () => {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-team-test-'));
  const database = path.join(scratch, 'db');
  const cli = async (...args) => (await exec(binary, ['--data', database, ...args], {
    windowsHide: true, encoding: 'utf8',
  })).stdout;
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAYAAADimHc4AAAAxElEQVR4nO3RMREAIBDAsFeCOtRhEmQwNEP33mXW2Vf/mt8D9QAAaAcAQDsAANoBANAOAIB2AAC0AwCgHQAA7QAAaAcAQDsAANoBANAOAIB2AAC0AwCgHQAA7QAAaAcAQDsAANoBANAOAIB2AAC0AwCgHQAA7QAAaAcAQDsAANoBANAOAIB2AAC0AwCgHQAA7QAAaAcAQDsAANoBANAOAIB2AAC0AwCgHQAA7QAAaAcAQDsAANoBANAOAIB2AAC0AwCg3QN1XhCTyEPk1wAAAABJRU5ErkJggg==';
  let server;
  try {
    await cli('init', '成员资料测试', '管理员');
    const first = credentials(await cli('member-add', '美术甲'));
    const peer = credentials(await cli('member-add', '美术乙'));
    let running = await startTeamServer(database);
    server = running.server;
    let request = teamRequest(running.address);
    const url = 'members/' + first.id + '/avatar';
    assert.equal((await request('GET', 'info')).status, 401);
    assert.equal((await request('GET', 'profile')).status, 401);
    assert.equal((await request('GET', url)).status, 401);
    const original = (await request('GET', 'profile', first)).json;
    assert.deepEqual(original, {name: '美术甲', avatarUrl: null});
    assert.deepEqual((await request('GET', url, peer)).json, {avatarUrl: null});
    const initialCatalog = (await request('GET', 'catalog/full', first)).json;
    const catalogRevision = initialCatalog.revision;
    const info = await request('GET', 'info', first);
    assert.equal(info.status, 200);
    const {serverVersion, thumbnailCache, ...existingIdentity} = info.json;
    assert.match(serverVersion, /^\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/);
    assert.deepEqual(thumbnailCache, {root:null,revision:0});
    assert.deepEqual(existingIdentity, {
      teamId:initialCatalog.team.id, teamName:initialCatalog.team.name,
      memberId:first.id, memberName:'美术甲', role:'member',
    });

    assert.equal((await request('PATCH', 'profile', first, {name: '\n', avatarAction: 'keep'})).status, 400);
    assert.equal((await request('PATCH', 'profile', first, {
      name: '应撤回的昵称', avatarAction: 'replace', avatarUrl: 'data:image/png;base64,AAA=',
    })).status, 400);
    assert.deepEqual((await request('GET', 'profile', first)).json, original);
    const saved = await request('PATCH', 'profile', first, {
      name: '  新昵称 🎨  ', avatarAction: 'replace', avatarUrl: png, memberId: peer.id,
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.name, '新昵称 🎨');
    assert.ok(saved.json.avatarUrl.startsWith('data:image/png;base64,'));
    const bytes = Buffer.from(saved.json.avatarUrl.split(',')[1], 'base64');
    assert.equal(bytes.readUInt32BE(16), 96);
    assert.equal(bytes.readUInt32BE(20), 96);
    assert.deepEqual((await request('GET', 'profile', peer)).json, {name: '美术乙', avatarUrl: null});
    assert.deepEqual((await request('GET', url, peer)).json, {avatarUrl: saved.json.avatarUrl});

    await request('POST', 'presence', first);
    let visible = (await request('POST', 'presence', peer)).json.members.find(member => member.id === first.id);
    assert.equal(visible.name, '新昵称 🎨');
    assert.match(visible.avatarRevision, /^[0-9a-f]{64}$/);
    assert.equal(Object.hasOwn(visible, 'avatarUrl'), false);
    const roster = await request('GET', 'members', peer);
    assert.equal(roster.status, 200);
    assert.deepEqual(roster.json.members.find(member => member.id === first.id), {
      id: first.id, name: '新昵称 🎨', role: 'member', avatarRevision: visible.avatarRevision,
    });
    const sameRevision = (await request('GET', 'catalog/' + catalogRevision, first)).json;
    assert.equal(sameRevision.member.name, '新昵称 🎨');
    assert.equal(sameRevision.catalog, null);

    await stopTeamServer(server);
    running = await startTeamServer(database);
    server = running.server;
    request = teamRequest(running.address);
    assert.deepEqual((await request('GET', 'profile', first)).json, saved.json);
    const keep = await request('PATCH', 'profile', first, {name: '已改名', avatarAction: 'keep'});
    assert.deepEqual(keep.json, {name: '已改名', avatarUrl: saved.json.avatarUrl});
    assert.deepEqual((await request('PATCH', 'profile', first, {name: '已改名', avatarAction: 'remove'})).json,
      {name: '已改名', avatarUrl: null});
    assert.deepEqual((await request('GET', url, peer)).json, {avatarUrl: null});
    await request('POST', 'presence', first);
    visible = (await request('POST', 'presence', peer)).json.members.find(member => member.id === first.id);
    assert.equal(Object.hasOwn(visible, 'avatarRevision'), false);
    await cli('member-disable', first.id);
    assert.equal((await request('GET', 'profile', first)).status, 401);
    assert.equal((await request('GET', url, peer)).status, 404);
  } finally {
    await stopTeamServer(server);
    await removeTeamScratch(scratch);
  }
});

test('the team roster identifies admins and role changes preserve an enabled admin', {timeout: 25_000}, async () => {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-team-test-'));
  const database = path.join(scratch, 'db');
  const cli = async (...args) => (await exec(binary, ['--data', database, ...args], {windowsHide: true})).stdout;
  let server;
  try {
    const first = credentials(await cli('init', '团队成员测试', '初始管理员'));
    const member = credentials(await cli('member-add', '普通成员'));
    const disabled = credentials(await cli('member-add', '已停用成员'));
    await cli('member-disable', disabled.id);
    const running = await startTeamServer(database);
    server = running.server;
    const request = teamRequest(running.address);
    const {teamId} = (await request('GET', 'info', first)).json;

    assert.equal((await request('GET', 'members')).status, 401);
    assert.equal((await request('GET', 'members', disabled)).status, 401);
    assert.equal((await request('GET', 'members?cursor=invalid', member)).status, 400);
    const members = [
      {id: first.id, name: '初始管理员', role: 'admin'},
      {id: member.id, name: '普通成员', role: 'member'},
    ].sort((a, b) => a.id.localeCompare(b.id));
    assert.deepEqual(await request('GET', 'members', member), {
      status: 200, json: {teamId, selfId: member.id, selfRole: 'member', members, nextCursor: null},
    });
    assert.deepEqual((await request('GET', 'members?cursor=' + members[0].id, member)).json.members, members.slice(1));

    const change = (actor, target, role, targetTeam = teamId) =>
      request('PATCH', 'members/' + target + '/role', actor, {teamId: targetTeam, role});
    assert.equal((await change(undefined, member.id, 'admin')).status, 401);
    assert.equal((await change(member, member.id, 'admin')).status, 403);
    assert.equal((await change(first, disabled.id, 'admin')).status, 404);
    assert.equal((await change(first, member.id, 'admin', randomUUID())).status, 409);
    assert.equal((await change(first, member.id, 'owner')).status, 400);
    assert.equal((await change(first, first.id, 'member')).status, 409);
    await assert.rejects(cli('member-disable', first.id));
    await assert.rejects(cli('member-role', first.id, 'member'));

    assert.deepEqual(await change(first, member.id, 'admin'), {
      status: 200, json: {id: member.id, name: '普通成员', role: 'admin'},
    });
    assert.equal((await request('GET', 'info', member)).json.role, 'admin');
    const changes = await Promise.all([
      change(first, first.id, 'member'),
      change(member, member.id, 'member'),
    ]);
    assert.deepEqual(changes.map(change => change.status).sort(), [200, 409]);
    const updated = await request('GET', 'members', member);
    assert.equal(updated.json.members.filter(item => item.role === 'admin').length, 1);

    await cli('member-role', member.id, 'admin');
    assert.equal((await request('GET', 'info', member)).json.role, 'admin');
  } finally {
    await stopTeamServer(server);
    await removeTeamScratch(scratch);
  }
});

test('regular members share NAS folder links with no copies or duplicate asset records', {timeout: 25_000}, async () => {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-team-test-'));
  const database = path.join(scratch, 'db');
  const mount = path.join(scratch, '共享素材');
  const source = path.join(mount, '项目', '场景');
  const empty = path.join(mount, '项目', '空目录');
  const seed = 'v 0 0 0\n';
  const cli = async (...args) => (await exec(binary, ['--data', database, ...args], {
    windowsHide: true, encoding: 'utf8',
  })).stdout;
  let server;
  try {
    await fs.mkdir(source, {recursive: true});
    await fs.mkdir(path.join(source, '已单独移除'));
    await fs.mkdir(empty);
    await fs.writeFile(path.join(source, 'original.obj'), seed);
    const outsider = path.join(scratch, '不在团队目录');
    await fs.mkdir(outsider);
    await fs.symlink(outsider, path.join(mount, '外部跳转'), process.platform === 'win32' ? 'junction' : 'dir')
      .catch(error => { if (error.code !== 'EPERM') throw error; });
    const admin = credentials(await cli('init', '文件夹关联测试', '管理员'));
    const first = credentials(await cli('member-add', '设计师甲'));
    const second = credentials(await cli('member-add', '设计师乙'));
    let running = await startTeamServer(database);
    server = running.server;
    let request = teamRequest(running.address);
    const library = {id: randomUUID(), name: '共享模型库'};
    const route = 'libraries/' + library.id + '/links';
    const refresh = 'libraries/' + library.id + '/refresh';
    const folders = ['项目/场景', '项目/空目录'];
    const links = req => req.json.catalog.linkedFolders ?? [];
    assert.equal((await request('POST', route, null, {folders})).status, 401);
    assert.equal((await request('POST', 'publish', admin, {library, files: [], complete: true})).status, 200);
    assert.equal((await request('POST', route, first, {folders})).status, 409);
    await cli('library-watch', library.id, mount);
    assert.equal((await request('POST', refresh, first)).status, 200);
    const initial = (await request('GET', 'catalog/full', first)).json;
    assert.equal(initial.catalog.assets.length, 1);
    const asset = initial.catalog.assets[0].id;

    const result = await request('POST', route, first, {folders: [
      ...folders, ...folders, '../不在团队目录', '.nexus', '项目/不存在', '项目/场景/original.obj', '外部跳转',
    ]});
    assert.equal(result.status, 200);
    assert.equal(result.json.linked, 2);
    assert.equal(result.json.existing, 2);
    assert.equal(result.json.failed, 5);
    assert.deepEqual(result.json.folders, folders);
    let synced = await request('GET', 'catalog/' + initial.revision, second);
    assert.deepEqual(links(synced).map(link => link.folder).sort(), [...folders].sort());
    assert.ok(links(synced).every(link => link.libraryId === library.id));
    assert.deepEqual(synced.json.catalog.assets.map(cur => cur.id), [asset]);
    const repeat = await request('POST', route, second, {folders});
    assert.equal(repeat.json.linked, 0);
    assert.equal(repeat.json.existing, 2);
    assert.equal(repeat.json.revision, result.json.revision);

    const visibleFolders = catalog => catalog.visibleFolders?.[library.id] ?? [];
    const hide = folder => request('PATCH', 'folder-visibility', second, {libraryId: library.id, folder, hidden:true});
    const missing = '项目/不存在';
    const retainedRules = [folders[1], folders[0]+'/已单独移除', missing];
    for (const folder of ['', '项目', folders[0], ...retainedRules]) {
      assert.equal((await hide(folder)).status, 200);
    }
    assert.equal((await request('POST', refresh, second)).status, 200);
    synced = await request('GET', 'catalog/full', first);
    assert.deepEqual(links(synced), []);
    assert.deepEqual(synced.json.catalog.assets, []);
    const restored = await request('POST', route, first, {folders:[folders[0], missing]});
    assert.equal(restored.status, 200);
    assert.equal(restored.json.linked, 0);
    assert.equal(restored.json.existing, 1);
    assert.equal(restored.json.failed, 1);
    synced = await request('GET', 'catalog/full', second);
    assert.deepEqual(links(synced).map(link => link.folder), [folders[0]]);
    assert.deepEqual(synced.json.catalog.assets.map(cur => cur.id), [asset]);
    assert.deepEqual(new Set(synced.json.catalog.hiddenFolders.map(rule => rule.folder)), new Set(retainedRules));
    assert.ok(visibleFolders(synced.json.catalog).includes(folders[0]));
    assert.ok(!visibleFolders(synced.json.catalog).includes(folders[0]+'/已单独移除'));
    assert.equal((await request('POST', route, first, {folders:[folders[1]]})).json.existing, 1);
    await fs.rmdir(empty);
    assert.equal((await request('POST', refresh, second)).status, 200);
    assert.deepEqual(links(await request('GET', 'catalog/full', second)).map(link => link.folder), [folders[0]]);
    await fs.mkdir(empty);
    assert.equal((await request('POST', refresh, second)).status, 200);
    assert.equal(links(await request('GET', 'catalog/full', second)).length, 2);

    await stopTeamServer(server);
    running = await startTeamServer(database);
    server = running.server;
    request = teamRequest(running.address);
    assert.equal(links(await request('GET', 'catalog/full', second)).length, 2);
    const removed = await request('DELETE', route, second, {folders});
    assert.equal(removed.status, 200);
    assert.equal(removed.json.removed, 2);
    synced = await request('GET', 'catalog/full', first);
    assert.deepEqual(links(synced), []);
    assert.deepEqual(synced.json.catalog.assets.map(cur => cur.id), [asset]);
    assert.equal(await fs.readFile(path.join(source, 'original.obj'), 'utf8'), seed);
    assert.deepEqual(new Set(await fs.readdir(source)), new Set(['original.obj','已单独移除']));
    assert.equal((await fs.stat(empty)).isDirectory(), true);
  } finally {
    await stopTeamServer(server);
    await removeTeamScratch(scratch);
  }
});

test('authenticated heartbeats publish transient online members without changing the catalog revision', {timeout: 20_000}, async () => {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-team-test-'));
  const database = path.join(scratch, 'db');
  const cli = async (...args) => (await exec(binary, ['--data', database, ...args], {
    windowsHide: true, encoding: 'utf8',
  })).stdout;
  let server;
  try {
    await cli('init', '在线成员测试', '管理员');
    const first = credentials(await cli('member-add', '美术甲'));
    const second = credentials(await cli('member-add', '美术乙'));
    let running = await startTeamServer(database);
    server = running.server;
    let request = teamRequest(running.address);
    const revision = (await request('GET', 'catalog/full', first)).json.revision;

    assert.equal((await request('POST', 'presence')).status, 401);
    assert.equal((await request('POST', 'presence', second, undefined, {origin: 'https://example.test'})).status, 401);
    const alone = await request('POST', 'presence', first);
    assert.equal(alone.status, 200);
    assert.equal(alone.json.members.length, 1);
    assert.deepEqual(Object.keys(alone.json.members[0]).sort(), ['id', 'lastSeen', 'name', 'onlineSince', 'self']);
    assert.equal(alone.json.members[0].name, '美术甲');
    assert.equal(alone.json.members[0].self, true);

    const both = (await request('POST', 'presence', second)).json.members;
    assert.deepEqual(both.map(({id, self}) => ({id, self})), [
      {id: second.id, self: true}, {id: first.id, self: false},
    ]);
    const refreshed = (await request('POST', 'presence', first)).json.members;
    assert.equal(refreshed[0].onlineSince, alone.json.members[0].onlineSince);
    assert.ok(refreshed[0].lastSeen >= refreshed[0].onlineSince);
    assert.equal((await request('GET', 'catalog/' + revision, first)).json.catalog, null);

    await cli('member-disable', second.id);
    assert.equal((await request('POST', 'presence', second)).status, 401);
    assert.deepEqual((await request('POST', 'presence', first)).json.members.map(({id}) => id), [first.id]);
    const third = credentials(await cli('member-add', '美术丙'));
    await stopTeamServer(server);
    running = await startTeamServer(database);
    server = running.server;
    request = teamRequest(running.address);
    assert.deepEqual((await request('POST', 'presence', third)).json.members.map(({id}) => id), [third.id]);
  } finally {
    await stopTeamServer(server);
    await removeTeamScratch(scratch);
  }
});

test('two members share edits and receive changes detected on the mounted library', {timeout: 65_000}, async () => {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-team-test-'));
  const database = path.join(scratch, 'db');
  const mount = path.join(scratch, '共享目录');
  await fs.mkdir(mount);
  const cli = async (...args) => {
    const result = await exec(binary, ['--data', database, ...args], {windowsHide: true, encoding: 'utf8'});
    return result.stdout;
  };
  let server;
  try {
    const admin = credentials(await cli('init', '测试工作室', '管理员'));
    const member = credentials(await cli('member-add', '美术'));
    const running = await startTeamServer(database);
    server = running.server;
    const request = teamRequest(running.address);
    const library = {id: randomUUID(), name: '模型共享库'};
    const relative = '座椅.obj';
    const firstFile = {relativePath: relative, name: '个人目录里的自定义名称', size: 1, modified: 0, tags: ['座椅'], notes: '已有备注'};
    const publication = {library, files: [firstFile], complete: true};
    await fs.writeFile(path.join(mount, relative), 'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n');
    assert.equal((await request('GET', 'catalog/full')).status, 401);
    assert.equal((await request('POST', 'publish', member, publication)).status, 403);
    assert.equal((await request('POST', 'publish', admin, publication)).status, 200);
    const first = (await request('GET', 'catalog/full', member)).json;
    const asset = first.catalog.assets[0];
    assert.equal(asset.notes, '已有备注');
    assert.equal((await request('PATCH', 'assets/' + asset.id, member, {
      revision: asset.revision, notes: '已审核', tags: ['审核通过'], rating: 4, workflow: 'approved',
    })).status, 200);
    assert.equal((await request('PATCH', 'assets/' + asset.id, admin, {
      revision: asset.revision, notes: '不应写入的旧草稿',
    })).status, 409);
    const changed = (await request('GET', 'catalog/' + first.revision, admin)).json;
    assert.equal(changed.catalog.assets[0].notes, '已审核');
    assert.equal(changed.catalog.assets[0].editedBy, '美术');
    assert.equal(changed.catalog.assets[0].rating, 4);
    assert.equal(changed.catalog.assets[0].workflow, 'approved');
    assert.equal((await request('PATCH', 'assets/' + asset.id, member, {
      revision: changed.catalog.assets[0].revision, rating: 6,
    })).status, 400);
    assert.equal((await request('GET', 'catalog/' + changed.revision, member)).json.catalog, null);
    assert.equal((await request('POST', 'publish', admin, {
      library, files: [{...firstFile, relativePath: '../escape.obj'}], complete: true,
    })).status, 400);
    assert.equal((await request('POST', 'publish', admin, publication)).status, 200);
    assert.equal((await request('GET', 'catalog/full', member)).json.catalog.assets[0].notes, '已审核');

    // Simulate a same-path replacement plus an add and delete while the team service is online.
    const retired = '旧模型.obj';
    await fs.writeFile(path.join(mount, relative), 'v 0 0 0\nv 2 0 0\nv 0 2 0\nf 1 2 3\n# replacement');
    await fs.writeFile(path.join(mount, '新模型.obj'), 'v 0 0 0\n');
    assert.equal((await request('POST', 'publish', admin, {
      library, files: [firstFile, {...firstFile, relativePath: retired}], complete: true,
    })).status, 200);
    await cli('library-watch', library.id, mount);
    const beforeWatch = (await request('GET', 'catalog/full', member)).json;
    assert.equal(beforeWatch.catalog.libraries[0].watching, true);
    let afterWatch;
    for (let tries = 0; tries < 38; tries++) {
      const result = (await request('GET', 'catalog/' + beforeWatch.revision, member)).json;
      if (result.catalog?.assets.some(a => a.relativePath === '新模型.obj')) {
        afterWatch = result.catalog.assets;
        break;
      }
      await delay(1000);
    }
    assert.ok(afterWatch, 'NAS watcher did not publish an automatic update');
    assert.deepEqual(afterWatch.map(a => a.relativePath).sort(), [relative, '新模型.obj'].sort());
    const replaced = afterWatch.find(a => a.relativePath === relative);
    assert.equal(replaced.id, asset.id);
    assert.equal(replaced.notes, '已审核');
    assert.equal(replaced.rating, 4);
    assert.equal(replaced.workflow, 'approved');
    assert.ok(replaced.size > firstFile.size);
    assert.ok(replaced.modified > firstFile.modified);
    assert.equal(Object.hasOwn(replaced, 'path'), false);
    await cli('member-disable', member.id);
    assert.equal((await request('GET', 'catalog/full', member)).status, 401);
  } finally {
    await stopTeamServer(server);
    await removeTeamScratch(scratch);
  }
});

test('address join requires opt-in and creates a regular member only', {timeout: 25_000}, async () => {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-team-test-'));
  const database = path.join(scratch, 'db');
  let server;
  try {
    const initialized = await exec(binary, ['--data', database, 'init', '团队测试', '管理员'], {
      windowsHide: true, encoding: 'utf8',
    });
    const admin = credentials(initialized.stdout);

    const closedJoin = await startTeamServer(database);
    server = closedJoin.server;
    const disabled = await teamRequest(closedJoin.address)('POST', 'join', null, {name: '新成员'});
    assert.equal(disabled.status, 404, 'address join must be unavailable by default');
    assert.equal(disabled.json?.token, undefined);
    await stopTeamServer(server);

    const openJoin = await startTeamServer(database, '--allow-address-join');
    server = openJoin.server;
    const request = teamRequest(openJoin.address);
    const origin = await request('POST', 'join', null, {name: '浏览器请求'}, {origin: 'https://example.test'});
    assert.equal(origin.status, 403, 'join must refuse requests with an Origin header');
    assert.equal(origin.json?.token, undefined);
    const joined = await request('POST', 'join', null, {name: '新成员'});
    assert.equal(joined.status, 200);
    assert.ok(/^[a-f0-9]{64}$/.test(joined.json?.token ?? ''), 'join must return a member credential');
    assert.ok(joined.json.token !== admin.token, 'join must not return the administrator credential');

    const library = {id: randomUUID(), name: '共享模型'};
    const files = [{relativePath: '椅子.obj', name: '椅子', size: 12, modified: 1, tags: [], notes: ''}];
    const publication = {library, files, complete: true};
    assert.equal((await request('POST', 'publish', admin, publication)).status, 200);
    const member = {token: joined.json.token};
    const snapshot = await request('GET', 'catalog/full', member);
    assert.equal(snapshot.status, 200);
    assert.equal(snapshot.json.member.name, '新成员');
    assert.equal(snapshot.json.member.role, 'member');
    assert.equal(snapshot.json.catalog.assets[0].relativePath, '椅子.obj');
    assert.equal((await request('POST', 'publish', member, publication)).status, 403);

    const requestedAdmin = await request('POST', 'join', null, {name: '提升权限', role: 'admin'});
    assert.equal(requestedAdmin.status, 200);
    const role = await request('GET', 'catalog/full', {token: requestedAdmin.json.token});
    assert.equal(role.status, 200);
    assert.equal(role.json.member.role, 'member');
  } finally {
    await stopTeamServer(server);
    await removeTeamScratch(scratch);
  }
});

test('members can immediately sync NAS imports including empty directories', {timeout: 25_000}, async () => {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-team-test-'));
  const database = path.join(scratch, 'db');
  const mount = path.join(scratch, '共享素材');
  const empty = path.join(mount, '新目录', '空文件夹');
  const cli = async (...args) => {
    const result = await exec(binary, ['--data', database, ...args], {windowsHide: true, encoding: 'utf8'});
    return result.stdout;
  };
  let server;
  try {
    const admin = credentials(await cli('init', '团队导入', '管理员'));
    const sender = credentials(await cli('member-add', '发送成员'));
    const peer = credentials(await cli('member-add', '第二台电脑'));
    const running = await startTeamServer(database);
    server = running.server;
    const request = teamRequest(running.address);
    const library = {id: randomUUID(), name: 'NAS 素材'};
    const route = 'libraries/' + library.id + '/refresh';
    assert.equal((await request('POST', 'publish', admin, {library, files: [], complete: true})).status, 200);
    assert.equal((await request('POST', route)).status, 401);
    assert.equal((await request('POST', route, sender)).status, 409);

    await fs.mkdir(empty, {recursive: true});
    await cli('library-watch', library.id, mount);
    const baseline = (await request('GET', 'catalog/full', peer)).json;
    await fs.writeFile(path.join(mount, '新目录', '椅子.obj'), 'v 0 0 0\n');
    const [refresh, sharedRefresh] = await Promise.all([
      request('POST', route, sender),
      request('POST', route, peer),
    ]);
    assert.equal(refresh.status, 200);
    assert.equal(sharedRefresh.status, 200);
    assert.ok(refresh.json.revision > baseline.revision);
    const catalog = (await request('GET', 'catalog/' + baseline.revision, peer)).json.catalog;
    assert.deepEqual(catalog.assets.map(asset => asset.relativePath), ['新目录/椅子.obj']);
    assert.deepEqual(catalog.visibleFolders[library.id], ['新目录', '新目录/空文件夹']);

    const hide = {libraryId: library.id, folder: '新目录/空文件夹', hidden: true};
    assert.equal((await request('PATCH', 'folder-visibility', sender, hide)).status, 200);
    assert.deepEqual(
      (await request('GET', 'catalog/full', peer)).json.catalog.visibleFolders[library.id],
      ['新目录'],
    );
    assert.equal((await request('PATCH', 'folder-visibility', sender, {...hide, hidden: false})).status, 200);
    assert.equal((await fs.stat(empty)).isDirectory(), true);
    await fs.rmdir(empty);
    assert.equal((await request('POST', route, sender)).status, 200);
    assert.deepEqual(
      (await request('GET', 'catalog/full', peer)).json.catalog.visibleFolders[library.id],
      ['新目录'],
    );

    await fs.rename(mount, path.join(scratch, '不可用的共享素材'));
    assert.equal((await request('POST', route, sender)).status, 503);
    assert.equal((await request('GET', 'catalog/full', peer)).json.catalog.assets.length, 1);
  } finally {
    await stopTeamServer(server);
    await removeTeamScratch(scratch);
  }
});

test('regular members can synchronise and restore hidden team folders without deleting files', {timeout: 25_000}, async () => {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-team-test-'));
  const database = path.join(scratch, 'db');
  const mount = path.join(scratch, 'mount');
  const relative = '家具/草稿/椅子.obj';
  const source = path.join(mount, relative);
  let server;
  try {
    await fs.mkdir(path.dirname(source), {recursive: true});
    await fs.writeFile(source, 'v 0 0 0\n');
    const initialized = await exec(binary, ['--data', database, 'init', '团队工作室', '管理员'], {
      windowsHide: true, encoding: 'utf8',
    });
    const admin = credentials(initialized.stdout);
    let running = await startTeamServer(database, '--allow-address-join');
    server = running.server;
    let request = teamRequest(running.address);
    const joined = await request('POST', 'join', null, {name: '其他电脑'});
    assert.equal(joined.status, 200);
    const member = {token: joined.json.token};
    const joinedPeer = await request('POST', 'join', null, {name: '同步电脑'});
    assert.equal(joinedPeer.status, 200);
    const peer = {token: joinedPeer.json.token};
    const library = {id: randomUUID(), name: '共享模型'};
    const sibling = '家具/草稿预览/封面.png';
    const record = {relativePath: relative, name: '椅子', size: 12, modified: 1, tags: [], notes: '保留备注'};
    const publication = {library, files: [record, {...record, name: '预览', relativePath: sibling}], complete: true};
    assert.equal((await request('POST', 'publish', admin, publication)).status, 200);
    const before = (await request('GET', 'catalog/full', member)).json;
    assert.equal(before.member.role, 'member');
    assert.equal(before.folderVisibility, true);
    assert.equal(before.memberFolderVisibility, true);
    const original = before.catalog.assets.find(asset => asset.relativePath === relative);
    const folder = {libraryId: library.id, folder: '家具/草稿', hidden: true};
    assert.equal((await request('PATCH', 'folder-visibility', null, folder)).status, 401);
    assert.equal((await request('PATCH', 'folder-visibility', member, {...folder, folder: '../外部'})).status, 400);
    const hidden = await request('PATCH', 'folder-visibility', member, folder);
    assert.equal(hidden.status, 200);
    assert.ok(hidden.json.revision > before.revision);
    assert.equal((await request('PATCH', 'folder-visibility', member, folder)).json.revision, hidden.json.revision);

    for (const identity of [admin, member, peer]) {
      const snapshot = (await request('GET', 'catalog/' + before.revision, identity)).json;
      // Legacy clients consume only libraries and assets.
      assert.deepEqual(snapshot.catalog.libraries.map(item => item.id), [library.id]);
      assert.deepEqual(snapshot.catalog.assets.map(asset => asset.relativePath), [sibling]);
      assert.deepEqual(snapshot.catalog.visibleFolders[library.id], ['家具']);
      assert.deepEqual(snapshot.catalog.hiddenFolders, [{libraryId: library.id, folder: folder.folder}]);
    }
    const unchanged = (await request('GET', 'catalog/' + hidden.json.revision, member)).json;
    assert.equal(unchanged.catalog, null);
    assert.equal(unchanged.folderVisibility, true);
    assert.equal(unchanged.memberFolderVisibility, true);
    assert.equal((await request('POST', 'publish', admin, publication)).status, 200);
    assert.deepEqual((await request('GET', 'catalog/full', member)).json.catalog.assets.map(asset => asset.relativePath), [sibling]);

    const root = {...folder, folder: ''};
    const removed = await request('PATCH', 'folder-visibility', member, root);
    assert.equal(removed.status, 200);
    await stopTeamServer(server);
    running = await startTeamServer(database);
    server = running.server;
    request = teamRequest(running.address);
    const persisted = (await request('GET', 'catalog/full', member)).json.catalog;
    assert.deepEqual(persisted.libraries, []);
    assert.deepEqual(persisted.assets, []);
    assert.deepEqual(persisted.allLibraries.map(item => item.id), [library.id]);
    const rootRestore = await request('PATCH', 'folder-visibility', member, {...root, hidden: false});
    assert.equal(rootRestore.status, 200);
    const rootRestored = (await request('GET', 'catalog/' + removed.json.revision, peer)).json;
    assert.equal(rootRestored.member.role, 'member');
    assert.equal(rootRestored.revision, rootRestore.json.revision);
    assert.deepEqual(rootRestored.catalog.assets.map(asset => asset.relativePath), [sibling]);
    const folderRestore = await request('PATCH', 'folder-visibility', member, {...folder, hidden: false});
    assert.equal(folderRestore.status, 200);
    const restored = (await request('GET', 'catalog/' + rootRestore.json.revision, peer)).json.catalog;
    assert.deepEqual(restored.assets.find(asset => asset.relativePath === relative), original);
    assert.equal(await fs.readFile(source, 'utf8'), 'v 0 0 0\n');
  } finally {
    await stopTeamServer(server);
    await removeTeamScratch(scratch);
  }
});
