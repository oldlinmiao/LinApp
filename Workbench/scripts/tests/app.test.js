#!/usr/bin/env node
/* Lin_web 前端单测（无框架，直接 node 跑）
   用法: node Workbench/scripts/tests/app.test.js
   覆盖：纯函数（标签、日期、base64、筛选排序搜索）、GitHub 数据层（读写、sha、上传、错误翻译） */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const APP = path.resolve(__dirname, '../../../assets/app.js');
const failures = [];

function check(name, cond, extra) {
  if (cond) {
    console.log('ok   ' + name);
  } else {
    failures.push(name);
    console.log('FAIL ' + name + (extra !== undefined ? '\n     ' + extra : ''));
  }
}

function eq(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  check(name, a === e, a === e ? '' : 'got ' + a + ' want ' + e);
}

/* ---------- 最小 DOM 桩 ---------- */

function stubNode() {
  return {
    tagName: 'div', className: '', textContent: '', value: '', id: '', hidden: false,
    files: null, style: {}, dataset: {},
    classList: { add() {}, remove() {}, toggle() {} },
    append() {}, appendChild() {}, replaceChildren() {}, remove() {},
    addEventListener() {}, removeEventListener() {},
    setAttribute() {}, removeAttribute() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
    focus() {}, contains() { return false; }
  };
}

function makeSandbox(storageValue) {
  const sandbox = {
    document: {
      body: { dataset: { page: '', root: './' }, classList: { add() {}, remove() {} }, append() {} },
      addEventListener() {}, removeEventListener() {},
      querySelector() { return null; }, querySelectorAll() { return []; },
      createElement() { return stubNode(); },
      title: '', dispatchEvent() {}
    },
    window: { crypto: { randomUUID: () => 'uuid-fixed' } },
    localStorage: {
      _v: storageValue === undefined ? null : storageValue,
      getItem() { return this._v; },
      setItem(k, v) { this._v = v; },
      removeItem() { this._v = null; }
    },
    fetch: async () => ({ status: 404, ok: false, json: async () => ({ message: 'not found' }) }),
    console,
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    TextEncoder, TextDecoder, URL, URLSearchParams,
    setTimeout, clearTimeout,
    requestAnimationFrame: (fn) => fn(),
    CustomEvent: class { constructor(type) { this.type = type; } },
    location: { search: '', reload() {}, href: '' },
    FileReader: class {
      readAsDataURL(file) {
        this.result = 'data:application/octet-stream;base64,' + Buffer.from(file._bytes).toString('base64');
        setTimeout(() => this.onload && this.onload(), 0);
      }
    }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(APP, 'utf8'), sandbox, { filename: 'app.js' });
  return sandbox;
}

/* ---------- 1. 纯函数 ---------- */

console.log('\n# 纯函数');
const app = makeSandbox();

eq('标签：中英文逗号、去空、去重', app.normTags('  编程，工具, 编程 ,, 读书 '), ['编程', '工具', '读书']);
eq('日期格式', app.fmtDate('2026-12-08T10:00:00Z'), '2026-12-08');
eq('日期空值', app.fmtDate(''), '—');
eq('base64 中文往返', app.base64ToText(app.textToBase64('中文 abc 123')), '中文 abc 123');
eq('错误翻译 401', /令牌无效/.test(app.friendlyError(401, '')), true);
eq('错误翻译 409', /冲突/.test(app.friendlyError(409, '')), true);
eq('错误翻译 404', /找不到/.test(app.friendlyError(404, '')), true);

const list = [
  { name: 'A 最早', intro: '', tags: [], createdAt: '2026-01-01T00:00:00Z' },
  { name: 'B 最新', intro: '', tags: [], createdAt: '2026-12-07T00:00:00Z' },
  { name: 'C 中间', intro: '有 git 关键字', tags: ['工具'], createdAt: '2026-06-01T00:00:00Z' }
];

function filters(mutate) {
  const state = app.makeFilterState();
  if (mutate) mutate(state);
  return app.applyFilters(list, state);
}

eq('默认：最新在前', filters().map((x) => x.name), ['B 最新', 'C 中间', 'A 最早']);
eq('排序：最早在前', filters((s) => { s.sort = 'old'; }).map((x) => x.name), ['A 最早', 'C 中间', 'B 最新']);
eq('搜索：命中简介', filters((s) => { s.q = 'git'; }).map((x) => x.name), ['C 中间']);
eq('搜索：命中标签', filters((s) => { s.q = '工具'; }).map((x) => x.name), ['C 中间']);
eq('搜索：不区分大小写', filters((s) => { s.q = 'GIT'; }).map((x) => x.name), ['C 中间']);
eq('标签：单选取交集', filters((s) => { s.tags.add('工具'); }).map((x) => x.name), ['C 中间']);
eq('标签：两个标签必须同时命中', filters((s) => { s.tags.add('工具'); s.tags.add('读书'); }).map((x) => x.name), []);
eq('时间：全部不过滤', filters((s) => { s.time = 'all'; }).length, 3);
eq('时间：近 7 天只留最新的', filters((s) => { s.time = '7'; }).map((x) => x.name), ['B 最新']);

/* ---------- 2. GitHub 数据层（内存假仓库） ---------- */

console.log('\n# GitHub 数据层');
const store = new Map();
const calls = [];
let forceStatus = 0;

const respond = (status, payload) => ({ status, ok: status >= 200 && status < 300, json: async () => payload });

async function fakeFetch(url, opts = {}) {
  const method = (opts.method || 'GET').toUpperCase();
  calls.push({ url, method, body: opts.body });
  if (forceStatus) { const s = forceStatus; forceStatus = 0; return respond(s, { message: 'forced' }); }

  const m = new URL(url).pathname.match(/^\/repos\/[^/]+\/[^/]+\/contents\/(.+)$/);
  if (!m) return respond(404, { message: 'not a contents url' });
  const filePath = decodeURIComponent(m[1]);

  if (method === 'GET') {
    if (!store.has(filePath)) return respond(404, { message: 'Not Found' });
    const f = store.get(filePath);
    return respond(200, { sha: f.sha, content: f.content });
  }
  const body = JSON.parse(opts.body || '{}');
  if (method === 'PUT') {
    if (body.sha && store.has(filePath) && store.get(filePath).sha !== body.sha) {
      return respond(409, { message: 'sha does not match' });
    }
    store.set(filePath, { content: body.content, sha: 'sha-' + (store.size + 1) });
    return respond(200, { content: { path: filePath } });
  }
  if (method === 'DELETE') {
    if (!store.has(filePath) || store.get(filePath).sha !== body.sha) return respond(409, { message: 'sha mismatch' });
    store.delete(filePath);
    return respond(200, {});
  }
  return respond(404, {});
}

const cfg = { owner: 'someone', repo: 'LinApp', branch: 'main', token: 'github_pat_test' };
const api = makeSandbox(JSON.stringify(cfg));
api.fetch = fakeFetch;

(async () => {
  eq('空仓库读出空数组', (await api.readSpaces()).length, 0);

  const a = { id: 's1', name: '编程笔记', intro: '写代码相关', tags: ['编程'], cover: '', createdAt: '2026-12-08T10:00:00Z', updatedAt: '2026-12-08T10:00:00Z' };
  await api.writeSpaces([a], '新建空间');
  check('写入 data/spaces.json', store.has('data/spaces.json'), [...store.keys()].join(','));
  check('内容可还原', store.has('data/spaces.json') && api.base64ToText(store.get('data/spaces.json').content).includes('编程笔记'));
  check('新建时不带 sha', calls.filter((c) => c.method === 'PUT')[0].body.indexOf('"sha"') === -1);

  const b = { id: 's2', name: '工具', intro: '', tags: [], cover: '', createdAt: '2026-12-08T11:00:00Z', updatedAt: '2026-12-08T11:00:00Z' };
  await api.writeSpaces([a, b], '新增空间');
  check('更新时带 sha', calls.filter((c) => c.method === 'PUT')[1].body.indexOf('"sha":"sha-') !== -1);
  eq('读回两个空间', (await api.readSpaces()).length, 2);

  await api.writeItems('s1', [{ id: 'i1', name: 'Git', intro: '', tags: ['工具'], createdAt: '2026-12-08T12:00:00Z' }], '新建内容');
  check('内容写到 data/items/s1.json', store.has('data/items/s1.json'));
  eq('读回内容', (await api.readItems('s1'))[0].name, 'Git');

  const file = { name: '笔记.txt', size: 5, _bytes: Buffer.from('hello') };
  const rel = await api.uploadFile(file, 'file', '上传');
  check('上传返回站点相对路径', /^data\/uploads\/file-[a-z0-9]+-[a-z0-9]+\.txt$/.test(rel), rel);
  check('文件进了仓库', store.has(rel), rel);
  check('文件内容正确', store.has(rel) && Buffer.from(store.get(rel).content, 'base64').toString() === 'hello');

  await api.deleteItemsFile('s1', '删除内容');
  check('删除 data/items/s1.json', !store.has('data/items/s1.json'));

  forceStatus = 401;
  let msg = '';
  try { await api.writeSpaces([a], 'x'); } catch (e) { msg = e.message; }
  check('401 提示令牌无效', /令牌无效/.test(msg), msg);

  forceStatus = 409;
  msg = '';
  try { await api.writeSpaces([a], 'x'); } catch (e) { msg = e.message; }
  check('409 提示冲突', /冲突/.test(msg), msg);

  msg = '';
  try { await api.uploadFile({ name: 'big.bin', size: 30 * 1024 * 1024, _bytes: Buffer.from('x') }, 'file', '上传'); }
  catch (e) { msg = e.message; }
  check('超过 20MB 被拦截', /文件太大/.test(msg), msg);

  console.log(failures.length ? '\n失败 ' + failures.length + ' 项: ' + failures.join(', ') : '\n全部通过');
  process.exit(failures.length ? 1 : 0);
})();
