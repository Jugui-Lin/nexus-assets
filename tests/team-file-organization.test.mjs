import assert from 'node:assert/strict';
import {execFile, spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {promisify} from 'node:util';

const exec = promisify(execFile);
const binaryName = process.platform === 'win32' ? 'nexus-team.exe' : 'nexus-team';
const binary = path.resolve(process.env.NEXUS_TEAM_BINARY ?? path.join('src-tauri','target','release',binaryName));

async function stop(server) {
  if (!server?.pid || server.exitCode !== null || server.signalCode !== null) return;
  const closed = once(server,'close');
  server.kill();
  await closed;
}

async function listen(database) {
  const server = spawn(binary,['--data',database,'serve','127.0.0.1:0'],
    {windowsHide:true,stdio:['ignore','pipe','pipe']});
  try {
    const address = await new Promise((resolve,reject) => {
      const timeout = setTimeout(() => reject(Error('The team server did not start')),7000);
      let output = '';
      server.stdout.on('data',chunk => {
        output += chunk.toString();
        const address = output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
        if (address) {
          clearTimeout(timeout);
          resolve(address);
        }
      });
      server.once('error',failure => { clearTimeout(timeout); reject(failure); });
      server.once('exit',code => {
        clearTimeout(timeout);
        reject(Error('The team server exited with status ' + code));
      });
    });
    return {server,address};
  } catch (failure) {
    await stop(server);
    throw failure;
  }
}

test('organizes shared files and folders across members without a team catalog', {timeout:25_000}, async () => {
  const temp = await fs.realpath(os.tmpdir());
  const prefix = 'nexus-file-organization-test-';
  const scratch = await fs.mkdtemp(path.join(temp,prefix));
  const database = path.join(scratch,'db');
  const cli = async (...args) => (await exec(binary,['--data',database,...args],{windowsHide:true})).stdout;
  let running;
  try {
    const admin = JSON.parse(await cli('init','素材组','主管','--json'));
    const memberRecord = await cli('member-add','美术');
    const member = {
      id:memberRecord.match(/[a-f0-9-]{36}/)?.[0],
      token:memberRecord.match(/[a-f0-9]{64}/)?.[0],
    };
    assert.ok(member.id && member.token);
    running = await listen(database);
    const request = async (token, change, route = 'file-organization') => {
      const response = await fetch(running.address + '/v1/' + route,{
        method:change ? 'PUT' : 'GET',
        headers:{'Content-Type':'application/json',...(token && {Authorization:'Bearer ' + token})},
        body:change && JSON.stringify(change),
        signal:AbortSignal.timeout(4000),
      });
      const body = response.headers.get('content-type')?.includes('application/json')
        ? await response.json() : null;
      return {status:response.status,body};
    };
    const asset = '//Studio.invalid/素材/花坛/叶子.png';
    const addressAlias = '\\\\STUDIO.invalid\\素材\\花坛\\叶子.PNG';
    const folder = '//Studio.invalid/素材/花坛';
    const change = (token, kind, path, enabled, tag) => request(token,{kind,path,enabled,tag});
    const adminState = revision => ({teamId:admin.teamId,memberId:admin.adminId,revision,files:[],pins:[]});

    const catalog = await request(admin.token,undefined,'catalog/full');
    assert.equal(catalog.status,200);
    assert.deepEqual(catalog.body.catalog.assets,[]);
    assert.deepEqual(catalog.body.catalog.libraries,[]);
    assert.equal((await request()).status,401);
    assert.equal((await change(null,'favorite',asset,true)).status,401);
    assert.deepEqual(await request(admin.token),{status:200,body:adminState(0)});

    for (const invalid of ['C:/Private/a.png','//Studio.invalid','//Studio.invalid/素材/../a.png',
      '//Studio.invalid/IPC$/a.png','//Studio.invalid/素材/叶子.png:stream']) {
      assert.equal((await change(member.token,'favorite',invalid,true)).status,400);
    }
    assert.equal((await change(member.token,'favorite','//Studio.invalid/素材',true)).status,400);
    assert.equal((await change(member.token,'tag',asset,true,'   ')).status,400);
    assert.deepEqual(await request(admin.token),{status:200,body:adminState(0)});

    const first = await change(admin.token,'favorite',asset,true);
    assert.equal(first.status,200);
    assert.equal(first.body.revision,1);
    assert.deepEqual(first.body.files,[{path:asset,favorite:true,tags:[]}]);
    const changes = await Promise.all([
      change(member.token,'tag',addressAlias,true,' Flora '),
      change(admin.token,'tag',asset,true,'植物/叶片'),
      change(member.token,'pin',folder + '/',true),
    ]);
    assert.deepEqual(changes.map(result => result.status),[200,200,200]);
    assert.deepEqual(changes.map(result => result.body.revision).sort(),[2,3,4]);
    const peerState = {
      teamId:admin.teamId,memberId:member.id,revision:4,
      files:[{path:asset,favorite:true,tags:['Flora','植物/叶片']}],
      pins:[{path:folder}],
    };
    assert.deepEqual(await change(member.token,'tag',addressAlias,true,'flora'),{status:200,body:peerState});

    await stop(running.server);
    running = await listen(database);
    assert.deepEqual(await request(member.token),{status:200,body:peerState});
    const unchangedCatalog = await request(member.token,undefined,'catalog/' + catalog.body.revision);
    assert.equal(unchangedCatalog.body.revision,catalog.body.revision);
    assert.equal(unchangedCatalog.body.catalog,null);

    const unfavorited = await change(member.token,'favorite',addressAlias,false);
    assert.equal(unfavorited.body.files[0].favorite,false);
    assert.deepEqual(unfavorited.body.files[0].tags,['Flora','植物/叶片']);
    await change(admin.token,'tag',asset,false,'FLORA');
    await change(member.token,'tag',addressAlias,false,'植物/叶片');
    const cleared = await change(admin.token,'pin',folder.toLowerCase(),false);
    assert.deepEqual(cleared,{status:200,body:adminState(8)});
    assert.deepEqual(await change(admin.token,'pin',folder,false),cleared);
  } finally {
    await stop(running?.server);
    const absolute = path.resolve(scratch);
    if (path.dirname(absolute) === temp && path.basename(absolute).startsWith(prefix))
      await fs.rm(absolute,{recursive:true,force:true});
  }
});
