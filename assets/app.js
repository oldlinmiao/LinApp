/* ============================================================
   Lin_web · 资料区前端
   原生 JavaScript：无框架、无外部库、无构建步骤。
   数据存在 GitHub 仓库里，通过 REST Contents API 读写。
   ============================================================ */
'use strict';

/* ---------- 常量 ---------- */

const PAGE = document.body.dataset.page || '';
const ROOT = document.body.dataset.root || './';
const SITE_DATA = 'data';   // 站点内的数据目录（相对站点根）
const REPO_DATA = 'data';   // 仓库内的数据目录（站点发布在仓库根目录，所以两者一致）
const CFG_KEY = 'linweb.settings.v1';
const API = 'https://api.github.com';
const MAX_FILE = 20 * 1024 * 1024;         // 单文件上限 20MB（见 tech-stack 第 4 节）
const PLACEHOLDER = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>'
);

/* ---------- 小工具 ---------- */

const $ = (sel, root = document) => root.querySelector(sel);

/** 安全地创建元素：文本一律走 textContent，不拼 innerHTML */
function h(tag, attrs, ...kids) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'html') node.innerHTML = value; // 仅用于内置图标/静态标记
      else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (key === 'value') node.value = value;
      else if (key === 'checked' || key === 'disabled' || key === 'selected') node[key] = true;
      else node.setAttribute(key, value);
    }
  }
  for (const kid of kids.flat(9)) {
    if (kid === null || kid === undefined || kid === false) continue;
    node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

function uid() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function nowISO() { return new Date().toISOString(); }

function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

function assetURL(path) {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  return ROOT + path.replace(/^\.?\//, '');
}

function normTags(raw) {
  return [...new Set(
    String(raw || '')
      .split(/[,，、;；]/)
      .map((s) => s.trim())
      .filter(Boolean)
  )];
}

function isImagePath(path) {
  return /\.(png|jpe?g|webp|gif|svg|avif|bmp)$/i.test(path || '');
}

/* ---------- 提示 ---------- */

let toastTimer = null;
function toast(message, kind = 'info') {
  let box = $('#toast');
  if (!box) {
    box = h('div', { id: 'toast', class: 'toast', role: 'status' });
    document.body.append(box);
  }
  box.textContent = message;
  box.className = 'toast show ' + kind;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.className = 'toast ' + kind; }, 3600);
}

/* ---------- 设置（localStorage） ---------- */

function loadCfg() {
  try { return JSON.parse(localStorage.getItem(CFG_KEY) || 'null'); }
  catch { return null; }
}

function saveCfg(cfg) {
  localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
}

function clearCfg() {
  localStorage.removeItem(CFG_KEY);
}

function hasWriteCfg() {
  const cfg = loadCfg();
  return !!(cfg && cfg.token && cfg.owner && cfg.repo);
}

/* ---------- 编码 ---------- */

function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 4096;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function textToBase64(text) {
  return bytesToBase64(new TextEncoder().encode(text));
}

function base64ToText(b64) {
  const binary = atob(String(b64 || '').replace(/\s/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.includes(',') ? result.split(',')[1] : '');
    };
    reader.onerror = () => reject(new Error('读取本地文件失败'));
    reader.readAsDataURL(file);
  });
}

/* ---------- GitHub API ---------- */

/** 把 401/403/404/409/422 翻译成能看懂的话 */
function friendlyError(status, message) {
  switch (status) {
    case 401: return '令牌无效或已过期，请打开「设置」重新填写';
    case 403: return '令牌没有这个仓库的写入权限（需要 Contents: Read and write）';
    case 404: return '找不到仓库或文件，请检查「设置」里的仓库名、分支和路径';
    case 409: return '这份数据刚被别处改过（冲突），请刷新页面后重试';
    case 422: return 'GitHub 拒绝了这次提交，可能是文件太大或内容异常';
    default: return message ? ('请求失败：' + message) : ('请求失败（HTTP ' + status + '）');
  }
}

function authHeaders(cfg) {
  return {
    Authorization: 'Bearer ' + cfg.token,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28'
  };
}

function contentsURL(cfg, path) {
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  return API + '/repos/' + cfg.owner + '/' + cfg.repo + '/contents/' + encoded;
}

/** 读仓库里的一个文件：返回 { sha, text } 或 null（文件不存在） */
async function ghRead(cfg, path) {
  const res = await fetch(contentsURL(cfg, path) + '?ref=' + encodeURIComponent(cfg.branch || 'main'), {
    headers: authHeaders(cfg),
    cache: 'no-store'
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(friendlyError(res.status, await safeMessage(res)));
  const json = await res.json();
  return { sha: json.sha, text: base64ToText(json.content) };
}

/** 写仓库里的一个文件（base64 内容）。sha 存在表示更新，不存在表示新建 */
async function ghWrite(cfg, path, base64, message, sha) {
  const body = { message, content: base64, branch: cfg.branch || 'main' };
  if (sha) body.sha = sha;
  const res = await fetch(contentsURL(cfg, path), {
    method: 'PUT',
    headers: Object.assign({ 'Content-Type': 'application/json' }, authHeaders(cfg)),
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error(friendlyError(res.status, await safeMessage(res)));
  return res.json();
}

/** 删除仓库里的一个文件 */
async function ghDelete(cfg, path, sha, message) {
  const res = await fetch(contentsURL(cfg, path), {
    method: 'DELETE',
    headers: Object.assign({ 'Content-Type': 'application/json' }, authHeaders(cfg)),
    body: JSON.stringify({ message, sha, branch: cfg.branch || 'main' })
  });
  if (!res.ok) throw new Error(friendlyError(res.status, await safeMessage(res)));
  return res.json();
}

async function safeMessage(res) {
  try {
    const data = await res.json();
    return data && data.message ? data.message : '';
  } catch { return ''; }
}

/* ---------- 数据读写 ---------- */

async function readStaticJSON(sitePath, fallback) {
  const res = await fetch(ROOT + sitePath + '?t=' + Date.now(), { cache: 'no-store' });
  if (res.status === 404) return fallback;
  if (!res.ok) throw new Error('读取数据失败（HTTP ' + res.status + '），如果是本地打开，请用本地服务器预览');
  return res.json();
}

async function readSpaces() {
  const cfg = loadCfg();
  if (cfg && cfg.token && cfg.owner && cfg.repo) {
    const file = await ghRead(cfg, REPO_DATA + '/spaces.json');
    return file ? JSON.parse(file.text || '[]') : [];
  }
  return readStaticJSON(SITE_DATA + '/spaces.json', []);
}

async function readItems(spaceId) {
  const cfg = loadCfg();
  if (cfg && cfg.token && cfg.owner && cfg.repo) {
    const file = await ghRead(cfg, REPO_DATA + '/items/' + spaceId + '.json');
    return file ? JSON.parse(file.text || '[]') : [];
  }
  return readStaticJSON(SITE_DATA + '/items/' + spaceId + '.json', []);
}

async function writeSpaces(list, message) {
  const cfg = loadCfg();
  const path = REPO_DATA + '/spaces.json';
  const current = await ghRead(cfg, path);
  await ghWrite(cfg, path, textToBase64(JSON.stringify(list, null, 2) + '\n'), message, current && current.sha);
}

async function writeItems(spaceId, list, message) {
  const cfg = loadCfg();
  const path = REPO_DATA + '/items/' + spaceId + '.json';
  const current = await ghRead(cfg, path);
  await ghWrite(cfg, path, textToBase64(JSON.stringify(list, null, 2) + '\n'), message, current && current.sha);
}

async function deleteItemsFile(spaceId, message) {
  const cfg = loadCfg();
  const path = REPO_DATA + '/items/' + spaceId + '.json';
  const current = await ghRead(cfg, path);
  if (!current) return;
  await ghDelete(cfg, path, current.sha, message);
}

/** 上传文件到仓库，返回站点内相对路径（data/uploads/xxx） */
async function uploadFile(file, prefix, message) {
  if (file.size > MAX_FILE) {
    throw new Error('文件太大（' + (file.size / 1048576).toFixed(1) + 'MB），目前单文件上限 20MB');
  }
  const cfg = loadCfg();
  const extMatch = /(\.[a-z0-9]{1,8})$/i.exec(file.name);
  const ext = extMatch ? extMatch[1].toLowerCase() : '';
  const name = prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7) + ext;
  const path = REPO_DATA + '/uploads/' + name;
  const base64 = await fileToBase64(file);
  await ghWrite(cfg, path, base64, message + '：' + file.name);
  return SITE_DATA + '/uploads/' + name;
}

/* ---------- 弹窗 ---------- */

let activeModal = null;

function mountModal(node, options = {}) {
  closeModal();

  const overlay = h('div', { class: 'overlay' });
  const panel = h('div', { class: 'modal' + (options.wide ? ' wide' : '') }, node);

  function onKey(event) {
    if (event.key === 'Escape') close();
  }

  function close() {
    document.removeEventListener('keydown', onKey);
    overlay.remove();
    document.body.classList.remove('modal-open');
    activeModal = null;
    if (options.onClose) options.onClose();
  }

  overlay.addEventListener('mousedown', (event) => {
    if (event.target === overlay) close();
  });

  overlay.append(panel);
  document.body.append(overlay);
  document.body.classList.add('modal-open');
  document.addEventListener('keydown', onKey);
  activeModal = { close, overlay, panel };

  requestAnimationFrame(() => {
    const first = panel.querySelector('[data-autofocus]')
      || panel.querySelector('input:not([type="hidden"]):not([type="file"]), textarea');
    if (first) first.focus();
  });

  return activeModal;
}

function closeModal() {
  if (activeModal) activeModal.close();
}

function modalHeader(title, subtitle) {
  return h('div', { class: 'modal-head' },
    h('div', {},
      h('h2', { text: title }),
      subtitle ? h('p', { class: 'modal-sub', text: subtitle }) : null
    ),
    h('button', { class: 'icon-btn', type: 'button', title: '关闭', 'aria-label': '关闭', onclick: closeModal }, '×')
  );
}

/* ---------- 设置弹窗 ---------- */

/** 导航上的「设置」：任何页面都能打开 GitHub 数据设置；未配置时高亮提醒 */
function bindNavSettings() {
  const btn = $('#nav-settings');
  if (!btn) return;
  btn.addEventListener('click', () => openSettings(''));
  btn.classList.toggle('needs-setup', !hasWriteCfg());
  document.addEventListener('linweb:cfg', () => {
    btn.classList.toggle('needs-setup', !hasWriteCfg());
  });
}

function openSettings(reason) {
  const cfg = loadCfg() || {};
  const fields = {
    owner: h('input', { class: 'input', type: 'text', value: cfg.owner || '', placeholder: 'GitHub 用户名', autocomplete: 'off' }),
    repo: h('input', { class: 'input', type: 'text', value: cfg.repo || '', placeholder: '仓库名，例如 Lin_web', autocomplete: 'off' }),
    branch: h('input', { class: 'input', type: 'text', value: cfg.branch || 'main', placeholder: 'main', autocomplete: 'off' }),
    token: h('input', { class: 'input', type: 'password', value: cfg.token || '', placeholder: 'github_pat_...', autocomplete: 'off' })
  };

  const status = h('p', { class: 'hint', text: '令牌只保存在这台电脑的浏览器里，不会上传到任何地方。' });

  const body = h('div', { class: 'modal-body' },
    reason ? h('p', { class: 'notice', text: reason }) : null,
    h('div', { class: 'field' }, h('label', { text: '仓库所有者' }), fields.owner),
    h('div', { class: 'field' }, h('label', { text: '仓库名' }), fields.repo),
    h('div', { class: 'field' }, h('label', { text: '分支' }), fields.branch),
    h('div', { class: 'field' },
      h('label', { text: '访问令牌' }),
      fields.token,
      h('p', { class: 'hint', text: '若没有令牌，请生成令牌：GitHub → Settings → Developer settings → Personal access tokens（Fine-grained tokens）→ Generate new token → Contents: Read and write' }),
      h('p', { class: 'hint', text: '要用「现在更新 / 定时更新」两个按钮，同一个令牌还要勾上 Actions: Read and write。' })
    ),
    status,
    h('details', { class: 'details' },
      h('summary', { text: '数据存在哪里？' }),
      h('p', {
        class: 'hint',
        text: '所有空间、内容和上传的文件都会提交到仓库的 ' + REPO_DATA + '/ 目录，所以换电脑打开也能看到同样的内容。没配置令牌时只能浏览，不能新建或修改。'
      })
    )
  );

  const btnTest = h('button', { class: 'btn ghost', type: 'button', text: '测试连接' });
  const btnClear = h('button', { class: 'btn ghost', type: 'button', text: '清除设置' });
  const btnSave = h('button', { class: 'btn primary', type: 'button', text: '保存' });

  const footer = h('div', { class: 'modal-foot' }, btnTest, btnClear, h('span', { class: 'spacer' }), btnSave);

  btnTest.addEventListener('click', async () => {
    const cfgNow = readForm();
    if (!cfgNow.owner || !cfgNow.repo) { status.textContent = '请先填写仓库所有者和仓库名。'; return; }
    status.textContent = '正在测试…';
    try {
      const res = await fetch(API + '/repos/' + cfgNow.owner + '/' + cfgNow.repo, {
        headers: cfgNow.token ? authHeaders(cfgNow) : { Accept: 'application/vnd.github+json' },
        cache: 'no-store'
      });
      if (!res.ok) throw new Error(friendlyError(res.status, await safeMessage(res)));
      const repo = await res.json();
      status.textContent = '连接正常：' + repo.full_name + '（默认分支 ' + repo.default_branch + '）';
    } catch (err) {
      status.textContent = err.message;
    }
  });

  btnClear.addEventListener('click', () => {
    clearCfg();
    status.textContent = '已清除，本页现在是只读模式。';
    document.dispatchEvent(new CustomEvent('linweb:cfg'));
  });

  btnSave.addEventListener('click', () => {
    const cfgNow = readForm();
    if (!cfgNow.owner || !cfgNow.repo) { status.textContent = '仓库所有者和仓库名是必填的。'; return; }
    if (!cfgNow.branch) cfgNow.branch = 'main';
    saveCfg(cfgNow);
    status.textContent = '已保存。';
    closeModal();
    toast('设置已保存', 'ok');
    document.dispatchEvent(new CustomEvent('linweb:cfg'));
  });

  function readForm() {
    return {
      owner: fields.owner.value.trim(),
      repo: fields.repo.value.trim(),
      branch: fields.branch.value.trim() || 'main',
      token: fields.token.value.trim()
    };
  }

  mountModal(h('div', {}, modalHeader('GitHub 数据设置', '需要配置 GitHub 数据才能进行添加'), body, footer), { wide: false });
}

/* ---------- 表单弹窗（新建 / 编辑） ---------- */

/**
 * @param {'space'|'item'} level
 * @param {object|null} record 编辑时传入原记录
 * @param {(payload:object)=>Promise<void>} onSubmit
 */
function openRecordForm(level, record, onSubmit) {
  const isItem = level === 'item';
  const isEdit = !!record;

  const state = {
    coverPath: record ? record.cover || '' : '',
    filePath: record ? record.file || '' : '',
    fileName: record ? record.fileName || '' : '',
    coverFile: null,
    dataFile: null,
    clearCover: false,
    clearFile: false
  };

  const inputName = h('input', { class: 'input', type: 'text', 'data-autofocus': '', value: record ? record.name || '' : '', placeholder: isItem ? '例如：Git 常用命令' : '例如：编程笔记', maxlength: '80' });
  const inputIntro = h('textarea', { class: 'input', rows: '3', placeholder: '一句话说明这个' + (isItem ? '内容' : '空间') + '是做什么的' });
  inputIntro.value = record ? record.intro || '' : '';
  const inputTags = h('input', { class: 'input', type: 'text', value: record ? (record.tags || []).join('，') : '', placeholder: '多个标签用逗号分隔', maxlength: '200' });
  const inputUrl = isItem ? h('input', { class: 'input', type: 'url', value: record ? record.url || '' : '', placeholder: 'https://', maxlength: '500' }) : null;
  const inputMode = isItem ? h('select', { class: 'input' },
    h('option', { value: 'cards', text: '卡片（默认）' }),
    h('option', { value: 'board', text: '模型榜（排行榜）' }),
    h('option', { value: 'timeline', text: '时间线（按天资讯）' })
  ) : null;
  if (inputMode) {
    const mode = record && record.mode;
    inputMode.value = mode === 'timeline' || mode === 'board' ? mode : 'cards';
  }

  const coverPreview = h('img', { class: 'preview-img', alt: '封面预览' });
  const coverEmpty = h('div', { class: 'preview-empty', text: '未选封面' });
  const coverBox = h('div', { class: 'preview' }, coverPreview, coverEmpty);

  const fileInput = h('input', { type: 'file', class: 'hidden-file', id: 'file-' + uid() });
  const fileLabel = h('label', { class: 'file-drop', for: fileInput.id },
    h('span', { class: 'file-drop-title', text: '选择文件' }),
    h('span', { class: 'hint', text: '任意类型，单个文件不超过 20MB' })
  );
  const fileChosen = h('p', { class: 'hint' });

  const coverInput = h('input', { type: 'file', accept: 'image/*', class: 'hidden-file', id: 'cover-' + uid() });
  const coverLabel = h('label', { class: 'file-drop', for: coverInput.id },
    h('span', { class: 'file-drop-title', text: state.coverPath ? '更换封面图' : '选择封面图' }),
    h('span', { class: 'hint', text: '图片格式，单个文件不超过 20MB' })
  );
  const btnCoverClear = h('button', { class: 'btn ghost small', type: 'button', text: '清除封面' });

  const errorBox = h('p', { class: 'form-error' });
  const btnSave = h('button', { class: 'btn primary', type: 'button', text: isEdit ? '保存' : '创建' });
  const btnCancel = h('button', { class: 'btn ghost', type: 'button', text: '取消' });

  function syncCover() {
    const src = state.coverFile ? URL.createObjectURL(state.coverFile) : (state.clearCover ? '' : assetURL(state.coverPath));
    if (src) {
      coverPreview.src = src;
      coverPreview.classList.add('show');
      coverEmpty.classList.remove('show');
    } else {
      coverPreview.removeAttribute('src');
      coverPreview.classList.remove('show');
      coverEmpty.classList.add('show');
    }
  }

  function syncFile() {
    if (state.dataFile) fileChosen.textContent = '已选择：' + state.dataFile.name;
    else if (state.filePath && !state.clearFile) fileChosen.textContent = '已有文件：' + (state.fileName || state.filePath.split('/').pop());
    else fileChosen.textContent = '未选择文件';
  }

  coverInput.addEventListener('change', () => {
    state.coverFile = coverInput.files && coverInput.files[0] ? coverInput.files[0] : null;
    if (state.coverFile) { state.clearCover = false; coverLabel.querySelector('.file-drop-title').textContent = '更换封面图'; }
    syncCover();
  });

  btnCoverClear.addEventListener('click', () => {
    state.coverFile = null;
    state.clearCover = true;
    state.coverPath = '';
    coverInput.value = '';
    syncCover();
  });

  if (isItem) {
    fileInput.addEventListener('change', () => {
      state.dataFile = fileInput.files && fileInput.files[0] ? fileInput.files[0] : null;
      if (state.dataFile) state.clearFile = false;
      syncFile();
    });
  }

  syncCover();
  if (isItem) syncFile();

  btnCancel.addEventListener('click', closeModal);

  btnSave.addEventListener('click', async () => {
    errorBox.textContent = '';
    const name = inputName.value.trim();
    if (!name) {
      errorBox.textContent = '名称不能为空。';
      inputName.focus();
      return;
    }
    if (isItem) {
      const url = inputUrl.value.trim();
      if (url && !/^https?:\/\//i.test(url)) {
        errorBox.textContent = '链接必须以 http:// 或 https:// 开头。';
        inputUrl.focus();
        return;
      }
    }
    if (!hasWriteCfg()) {
      errorBox.textContent = '还没有配置 GitHub 令牌，现在只能看不能改。';
      return;
    }

    btnSave.disabled = true;
    btnSave.textContent = '保存中…';
    try {
      if (state.coverFile) {
        state.coverPath = await uploadFile(state.coverFile, 'cover', '上传封面');
        state.clearCover = false;
      }
      if (isItem && state.dataFile) {
        state.filePath = await uploadFile(state.dataFile, 'file', '上传文件');
        state.fileName = state.dataFile.name;
        state.clearFile = false;
      }
      const payload = {
        name,
        intro: inputIntro.value.trim(),
        tags: normTags(inputTags.value),
        cover: state.clearCover ? '' : state.coverPath
      };
      if (isItem) {
        payload.url = inputUrl.value.trim();
        payload.file = state.clearFile ? '' : state.filePath;
        payload.fileName = state.clearFile ? '' : state.fileName;
        payload.mode = inputMode.value;
      }
      await onSubmit(payload);
      closeModal();
    } catch (err) {
      btnSave.disabled = false;
      btnSave.textContent = isEdit ? '保存' : '创建';
      errorBox.textContent = err && err.message ? err.message : String(err);
    }
  });

  const body = h('div', { class: 'modal-body' },
    h('div', { class: 'field' },
      h('label', { text: '封面' }),
      coverBox,
      h('div', { class: 'row-inline' }, coverLabel, coverInput, btnCoverClear)
    ),
    h('div', { class: 'field' }, h('label', { text: '名称（必填）' }), inputName),
    h('div', { class: 'field' }, h('label', { text: '简介' }), inputIntro),
    h('div', { class: 'field' }, h('label', { text: '标签' }), inputTags, h('p', { class: 'hint', text: '例如：编程，工具，游戏开发' })),
    isItem ? h('div', { class: 'field' }, h('label', { text: '链接' }), inputUrl) : null,
    isItem ? h('div', { class: 'field' }, h('label', { text: '展示方式' }), inputMode) : null,
    isItem ? h('div', { class: 'field' }, h('label', { text: '文件' }), fileLabel, fileInput, fileChosen) : null,
    errorBox
  );

  const footer = h('div', { class: 'modal-foot' }, h('span', { class: 'spacer' }), btnCancel, btnSave);

  mountModal(h('div', {},
    modalHeader(
      (isEdit ? '编辑' : '新建') + (isItem ? '内容' : '空间'),
      isItem ? '封面、名称、简介、标签、链接或文件' : '封面、名称、简介、标签'
    ),
    body,
    footer
  ), { wide: true });
}

/* ---------- 删除确认 ---------- */

function openDeleteConfirm(name, onConfirm) {
  const btnNo = h('button', { class: 'btn ghost', type: 'button', 'data-autofocus': '', text: '否' });
  const btnYes = h('button', { class: 'btn danger', type: 'button', text: '是' });

  btnNo.addEventListener('click', closeModal);
  btnYes.addEventListener('click', async () => {
    btnYes.disabled = true;
    btnYes.textContent = '删除中…';
    try {
      await onConfirm();
      closeModal();
    } catch (err) {
      btnYes.disabled = false;
      btnYes.textContent = '是';
      toast(err.message || '删除失败', 'error');
    }
  });

  const body = h('div', { class: 'modal-body' },
    h('p', { class: 'confirm-title', text: '是否永久删除？' }),
    h('p', { class: 'hint', text: '「' + name + '」删除后无法恢复。' })
  );

  mountModal(h('div', {},
    modalHeader('删除确认', ''),
    body,
    h('div', { class: 'modal-foot' }, h('span', { class: 'spacer' }), btnNo, btnYes)
  ));
  btnNo.focus();
}

/* ---------- 卡片渲染 ---------- */

function tagChips(tags) {
  if (!tags || !tags.length) return null;
  return h('div', { class: 'tile-tags' }, tags.map((tag) => h('span', { class: 'tag', text: tag })));
}

function makeTile(record, options) {
  const cover = record.cover
    ? h('img', { class: 'tile-cover', src: assetURL(record.cover), alt: '', loading: 'lazy' })
    : h('div', { class: 'tile-cover placeholder-cover' }, h('span', { text: (record.name || '?').slice(0, 1) }));

  const btnEdit = h('button', { class: 'chip-btn', type: 'button', text: '编辑', onclick: (event) => { event.stopPropagation(); options.onEdit(); } });
  const btnDelete = h('button', { class: 'chip-btn danger', type: 'button', text: '删除', onclick: (event) => { event.stopPropagation(); options.onDelete(); } });

  const tile = h('article', { class: 'tile', tabindex: '0', role: 'button' },
    cover,
    h('div', { class: 'tile-body' },
      h('h3', { class: 'tile-title', text: record.name || '（未命名）' }),
      record.intro ? h('p', { class: 'tile-intro', text: record.intro }) : null,
      tagChips(record.tags),
      h('div', { class: 'tile-foot' },
        h('span', { class: 'tile-date', text: fmtDate(record.createdAt) }),
        h('span', { class: 'tile-actions' }, btnEdit, btnDelete)
      )
    )
  );

  tile.addEventListener('click', () => options.onOpen());
  tile.addEventListener('keydown', (event) => {
    if (event.target !== tile) return;
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); options.onOpen(); }
  });

  return tile;
}

/* ---------- 筛选与搜索（两级共用） ---------- */

function makeFilterState() {
  return { q: '', tags: new Set(), time: 'all', sort: 'new' };
}

function timeThreshold(kind) {
  const now = Date.now();
  if (kind === '7') return now - 7 * 864e5;
  if (kind === '30') return now - 30 * 864e5;
  if (kind === 'year') return new Date(new Date().getFullYear(), 0, 1).getTime();
  return 0;
}

function applyFilters(list, state) {
  const q = state.q.trim().toLowerCase();
  const threshold = timeThreshold(state.time);
  const filtered = list.filter((record) => {
    if (q) {
      const haystack = [record.name, record.intro, (record.tags || []).join(' ')].join(' ').toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    if (state.tags.size) {
      const tags = record.tags || [];
      for (const tag of state.tags) if (!tags.includes(tag)) return false;
    }
    if (threshold) {
      const created = new Date(record.createdAt || 0).getTime();
      if (!created || created < threshold) return false;
    }
    return true;
  });
  const dir = state.sort === 'old' ? 1 : -1;
  filtered.sort((a, b) => dir * (new Date(a.createdAt || 0) - new Date(b.createdAt || 0)));
  return filtered;
}

/** 绑定搜索 / 时间 / 排序控件（每次进页面绑一次） */
function bindToolbar(state, onChange) {
  const input = $('#q');
  const time = $('#time');
  const sort = $('#sort');
  if (input) input.addEventListener('input', () => { state.q = input.value; onChange(); });
  if (time) time.addEventListener('change', () => { state.time = time.value; onChange(); });
  if (sort) sort.addEventListener('change', () => { state.sort = sort.value; onChange(); });
}

/** 重建标签筛选 chips（数据变化后要重建，所以每次刷新都画一遍） */
function renderTagFilter(list, state, onChange) {
  const box = $('#tag-filter');
  if (!box) return;
  const all = [...new Set(list.flatMap((record) => record.tags || []))].sort((a, b) => a.localeCompare(b, 'zh'));
  box.replaceChildren(
    h('button', {
      class: 'chip' + (state.tags.size === 0 ? ' active' : ''),
      type: 'button',
      text: '全部标签',
      onclick: () => { state.tags.clear(); onChange(); }
    }),
    ...all.map((tag) => h('button', {
      class: 'chip' + (state.tags.has(tag) ? ' active' : ''),
      type: 'button',
      text: tag,
      onclick: () => {
        if (state.tags.has(tag)) state.tags.delete(tag); else state.tags.add(tag);
        onChange();
      }
    }))
  );
}

function renderEmpty(message) {
  const empty = $('#empty');
  if (!empty) return;
  empty.textContent = message;
  empty.hidden = !message;
}

/* ---------- 页面：首页 ---------- */

async function initHome() {
  const meta = $('#count-spaces');
  if (!meta) return;
  try {
    const spaces = await readSpaces();
    meta.textContent = spaces.length ? spaces.length + ' 个空间' : '还没有空间';
  } catch {
    meta.textContent = '点击进入';
  }
}

/* ---------- 页面：资料区（空间列表） ---------- */

async function initSpacesPage() {
  const grid = $('#grid');
  const state = makeFilterState();
  let spaces = [];

  $('#btn-new').addEventListener('click', () => {
    if (!hasWriteCfg()) { openSettings('需要配置 GitHub 数据才能进行添加：先填仓库和令牌（只需配置一次）。'); return; }
    openRecordForm('space', null, async (payload) => {
      const record = Object.assign({}, payload, { id: uid(), createdAt: nowISO(), updatedAt: nowISO() });
      const next = spaces.concat(record);
      await writeSpaces(next, '新建空间：' + record.name);
      spaces = next;
      refresh();
      toast('已创建：' + record.name, 'ok');
    });
  });

  function refresh() {
    renderTagFilter(spaces, state, refresh);
    const list = applyFilters(spaces, state);
    grid.replaceChildren(...list.map((record) => makeTile(record, {
      onOpen: () => { location.href = 'space.html?space=' + encodeURIComponent(record.id); },
      onEdit: () => editSpace(record),
      onDelete: () => removeSpace(record)
    })));
    renderEmpty(list.length ? '' : (spaces.length ? '没有符合筛选条件的空间。' : '还没有空间，点右上角「新建」创建一个。'));
  }

  function editSpace(record) {
    if (!hasWriteCfg()) { openSettings('要编辑，先配置 GitHub 仓库和令牌。'); return; }
    openRecordForm('space', record, async (payload) => {
      const next = spaces.map((item) => item.id === record.id
        ? Object.assign({}, item, payload, { updatedAt: nowISO() })
        : item);
      await writeSpaces(next, '编辑空间：' + payload.name);
      spaces = next;
      refresh();
      toast('已保存', 'ok');
    });
  }

  function removeSpace(record) {
    if (!hasWriteCfg()) { openSettings('要删除，先配置 GitHub 仓库和令牌。'); return; }
    openDeleteConfirm(record.name, async () => {
      const next = spaces.filter((item) => item.id !== record.id);
      await writeSpaces(next, '删除空间：' + record.name);
      try { await deleteItemsFile(record.id, '删除空间内容：' + record.name); }
      catch (err) { if (!/找不到/.test(err.message)) throw err; }
      spaces = next;
      refresh();
      toast('已删除', 'ok');
    });
  }

  try {
    spaces = await readSpaces();
  } catch (err) {
    renderEmpty(err.message);
    toast(err.message, 'error');
    return;
  }

  bindToolbar(state, refresh);
  refresh();
  document.addEventListener('linweb:cfg', () => { location.reload(); });
}

/* ---------- 页面：空间内部（内容列表） ---------- */

async function initItemsPage() {
  const grid = $('#grid');
  const params = new URLSearchParams(location.search);
  const spaceId = params.get('space');
  if (!spaceId) { renderEmpty('缺少空间参数，请从资料区进入。'); return; }

  const state = makeFilterState();
  let items = [];
  let space = null;

  try {
    const spaces = await readSpaces();
    space = spaces.find((item) => item.id === spaceId) || null;
  } catch (err) {
    renderEmpty(err.message);
    return;
  }

  if (!space) {
    renderEmpty('空间不存在或已被删除。');
    return;
  }

  $('#space-title').textContent = space.name;
  document.title = space.name + ' · 资料区 · Lin_web';
  $('#space-intro').textContent = space.intro || '';

  $('#btn-new').addEventListener('click', () => {
    if (!hasWriteCfg()) { openSettings('需要配置 GitHub 数据才能进行添加：先填仓库和令牌（只需配置一次）。'); return; }
    openRecordForm('item', null, async (payload) => {
      const record = Object.assign({}, payload, { id: uid(), createdAt: nowISO(), updatedAt: nowISO() });
      const next = items.concat(record);
      await writeItems(spaceId, next, '新建内容：' + record.name);
      items = next;
      refresh();
      toast('已创建：' + record.name, 'ok');
    });
  });

  function refresh() {
    renderTagFilter(items, state, refresh);
    const list = applyFilters(items, state);
    grid.replaceChildren(...list.map((record) => makeTile(record, {
      onOpen: () => {
        const suffix = '?space=' + encodeURIComponent(spaceId) + '&item=' + encodeURIComponent(record.id);
        const page = record.mode === 'board' ? 'models.html'
          : record.mode === 'timeline' ? 'timeline.html'
            : 'item.html';
        location.href = page + suffix;
      },
      onEdit: () => editItem(record),
      onDelete: () => removeItem(record)
    })));
    renderEmpty(list.length ? '' : (items.length ? '没有符合筛选条件的内容。' : '这个空间还没有内容，点右上角「新建」添加。'));
  }

  function editItem(record) {
    if (!hasWriteCfg()) { openSettings('要编辑，先配置 GitHub 仓库和令牌。'); return; }
    openRecordForm('item', record, async (payload) => {
      const next = items.map((item) => item.id === record.id
        ? Object.assign({}, item, payload, { updatedAt: nowISO() })
        : item);
      await writeItems(spaceId, next, '编辑内容：' + payload.name);
      items = next;
      refresh();
      toast('已保存', 'ok');
    });
  }

  function removeItem(record) {
    if (!hasWriteCfg()) { openSettings('要删除，先配置 GitHub 仓库和令牌。'); return; }
    openDeleteConfirm(record.name, async () => {
      const next = items.filter((item) => item.id !== record.id);
      await writeItems(spaceId, next, '删除内容：' + record.name);
      items = next;
      refresh();
      toast('已删除', 'ok');
    });
  }

  try {
    items = await readItems(spaceId);
  } catch (err) {
    renderEmpty(err.message);
    toast(err.message, 'error');
    return;
  }

  bindToolbar(state, refresh);
  refresh();
  document.addEventListener('linweb:cfg', () => { location.reload(); });
}

/* ---------- 页面：内容查看 ---------- */

async function initItemPage() {
  const host = $('#detail');
  const params = new URLSearchParams(location.search);
  const spaceId = params.get('space');
  const itemId = params.get('item');
  if (!spaceId || !itemId) {
    host.replaceChildren(h('p', { class: 'empty', text: '缺少参数，请从空间里点进来。' }));
    return;
  }

  let space = null;
  let item = null;
  try {
    const spaces = await readSpaces();
    space = spaces.find((entry) => entry.id === spaceId) || null;
    const items = await readItems(spaceId);
    item = items.find((entry) => entry.id === itemId) || null;
  } catch (err) {
    host.replaceChildren(h('p', { class: 'empty', text: err.message }));
    return;
  }

  if (!space || !item) {
    host.replaceChildren(h('p', { class: 'empty', text: '内容不存在或已被删除。' }));
    return;
  }

  document.title = item.name + ' · ' + space.name + ' · Lin_web';

  const intro = h('p', { class: 'detail-intro', text: item.intro || '（没有简介）' });

  const blocks = [
    h('p', { class: 'crumbs' },
      h('a', { id: 'back-link', href: 'space.html?space=' + encodeURIComponent(spaceId), text: '← 返回 ' + space.name })
    ),
    item.cover ? h('img', { class: 'detail-cover', src: assetURL(item.cover), alt: '' }) : null,
    h('h1', { class: 'detail-title', text: item.name }),
    h('p', { class: 'detail-meta', text: '创建于 ' + fmtDate(item.createdAt) + (item.updatedAt && item.updatedAt !== item.createdAt ? ' · 更新于 ' + fmtDate(item.updatedAt) : '') }),
    tagChips(item.tags),
    intro
  ];

  if (item.url && /^https?:\/\//i.test(item.url)) {
    blocks.push(h('p', {}, h('a', { class: 'btn primary', href: item.url, target: '_blank', rel: 'noopener noreferrer', text: '打开链接 ↗' })));
  }

  if (item.file) {
    const url = assetURL(item.file);
    const name = item.fileName || item.file.split('/').pop();
    blocks.push(h('h2', { class: 'detail-h2', text: '文件' }));

    if (isImagePath(item.file)) {
      blocks.push(h('img', { class: 'detail-file-img', src: url, alt: name }));
    } else if (/\.pdf$/i.test(item.file)) {
      blocks.push(h('iframe', { class: 'detail-pdf', src: url, title: name }));
    }
    blocks.push(h('p', {},
      h('a', { class: 'btn', href: url, download: name, text: '下载文件' }),
      h('span', { class: 'hint', text: ' ' + name })
    ));
  }

  blocks.push(h('div', { class: 'detail-actions' },
    h('button', { class: 'btn ghost', type: 'button', text: '编辑这条内容', onclick: () => editFromDetail() }),
    h('button', { class: 'btn danger ghost', type: 'button', text: '删除这条内容', onclick: () => deleteFromDetail() })
  ));

  host.replaceChildren(...blocks.filter(Boolean));

  async function editFromDetail() {
    if (!hasWriteCfg()) { openSettings('要编辑，先配置 GitHub 仓库和令牌。'); return; }
    openRecordForm('item', item, async (payload) => {
      const items = await readItems(spaceId);
      const next = items.map((entry) => entry.id === item.id ? Object.assign({}, entry, payload, { updatedAt: nowISO() }) : entry);
      await writeItems(spaceId, next, '编辑内容：' + payload.name);
      toast('已保存，正在刷新…', 'ok');
      setTimeout(() => location.reload(), 600);
    });
  }

  function deleteFromDetail() {
    if (!hasWriteCfg()) { openSettings('要删除，先配置 GitHub 仓库和令牌。'); return; }
    openDeleteConfirm(item.name, async () => {
      const items = await readItems(spaceId);
      await writeItems(spaceId, items.filter((entry) => entry.id !== item.id), '删除内容：' + item.name);
      toast('已删除', 'ok');
      setTimeout(() => { location.href = 'space.html?space=' + encodeURIComponent(spaceId); }, 500);
    });
  }
}

/* ---------- 页面：时间线（资讯） ---------- */

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function formatDay(dateStr) {
  const parts = String(dateStr || '').split('-').map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return String(dateStr || '');
  const date = new Date(parts[0], parts[1] - 1, parts[2]);
  return parts[1] + '月' + parts[2] + '日 ' + (WEEKDAYS[date.getDay()] || '');
}

function formatTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const local = new Date(date.getTime() + 8 * 3600 * 1000);
  const hh = String(local.getUTCHours()).padStart(2, '0');
  const mm = String(local.getUTCMinutes()).padStart(2, '0');
  return hh + ':' + mm;
}

function renderModelList(models) {
  return h('ul', { class: 'tl-models' }, models.map((model) => h('li', { class: 'tl-model' },
    h('div', { class: 'tl-model-head' },
      h('span', { class: 'tl-model-name', text: model.name || '模型' }),
      model.url
        ? h('a', { class: 'tl-model-link', href: model.url, target: '_blank', rel: 'noopener noreferrer', text: '原文 ↗' })
        : null
    ),
    h('dl', { class: 'tl-model-rows' },
      h('div', {}, h('dt', { text: '变了什么' }), h('dd', { text: model.changed || '—' })),
      h('div', {}, h('dt', { text: '用起来' }), h('dd', { text: model.experience || '暂无实测评价' })),
      model.forWho ? h('div', {}, h('dt', { text: '适合' }), h('dd', { text: model.forWho })) : null
    )
  )));
}

function renderTimelineDay(day) {
  const itemById = new Map((day.items || []).map((entry) => [entry.id, entry]));
  const summary = day.summary || null;
  const models = summary && Array.isArray(summary.models) ? summary.models : [];

  const summaryBox = summary && (summary.focus || models.length || (summary.points || []).length || (summary.picks || []).length)
    ? h('div', { class: 'tl-summary' },
      summary.focus ? h('p', { class: 'tl-focus', text: summary.focus }) : null,
      models.length ? renderModelList(models) : null,
      (summary.points || []).length
        ? h('ul', { class: 'tl-points' }, summary.points.map((point) => h('li', { text: point })))
        : null,
      (summary.picks || []).length
        ? h('div', {},
          h('h3', { class: 'tl-h3', text: '值得一看' }),
          h('ul', { class: 'tl-picks' }, summary.picks.map((pick) => {
            const target = itemById.get(pick.id);
            if (!target) return null;
            return h('li', {},
              h('a', { href: target.url, target: '_blank', rel: 'noopener noreferrer', text: target.title }),
              pick.why ? h('span', { class: 'tl-why', text: ' — ' + pick.why }) : null
            );
          }))
        )
        : null
    )
    : null;

  const allItems = (day.items || []).map((entry) => h('li', { class: 'tl-item' },
    h('div', { class: 'tl-item-head' },
      h('time', { class: 'tl-time', text: formatTime(entry.time) }),
      h('a', { class: 'tl-link', href: entry.url, target: '_blank', rel: 'noopener noreferrer', text: entry.title })
    ),
    h('p', {
      class: 'tl-meta',
      text: [entry.source, entry.score ? 'AI 评分 ' + entry.score : ''].filter(Boolean).join(' · ')
    }),
    entry.summary ? h('p', { class: 'tl-ex', text: entry.summary }) : null
  ));

  const hasModels = models.length > 0;
  const visibleItems = hasModels ? [] : allItems.slice(0, 10);
  const restItems = hasModels ? allItems : allItems.slice(10);

  const issues = (day.issues || []).map((issue) => h('li', {},
    h('a', { href: issue.url, target: '_blank', rel: 'noopener noreferrer', text: issue.title })
  ));

  return h('section', { class: 'tl-day' },
    h('h2', { class: 'tl-date', text: formatDay(day.date) }),
    summaryBox,
    visibleItems.length ? h('ul', { class: 'tl-items' }, visibleItems) : null,
    restItems.length
      ? h('details', { class: 'tl-more' },
        h('summary', { text: hasModels ? '当天全部 ' + allItems.length + ' 条动态' : '展开其余 ' + restItems.length + ' 条' }),
        h('ul', { class: 'tl-items' }, restItems))
      : null,
    issues.length
      ? h('div', { class: 'tl-batch' }, h('h3', { class: 'tl-h3', text: 'The Batch' }), h('ul', {}, issues))
      : null
  );
}

async function initTimelinePage() {
  const host = $('#timeline');
  const params = new URLSearchParams(location.search);
  const spaceId = params.get('space');
  const itemId = params.get('item');
  if (!spaceId || !itemId) {
    host.replaceChildren(h('p', { class: 'empty', text: '缺少参数，请从空间里点进来。' }));
    return;
  }

  let space = null;
  let item = null;
  let data = null;

  try {
    const spaces = await readSpaces();
    space = spaces.find((entry) => entry.id === spaceId) || null;
    const items = await readItems(spaceId);
    item = items.find((entry) => entry.id === itemId) || null;

    const res = await fetch(ROOT + SITE_DATA + '/timeline/' + encodeURIComponent(itemId) + '.json?t=' + Date.now(), { cache: 'no-store' });
    if (res.ok) data = await res.json();
  } catch (err) {
    host.replaceChildren(h('p', { class: 'empty', text: err.message }));
    return;
  }

  const title = item ? item.name : '资讯';
  document.title = title + ' · ' + (space ? space.name : '资料') + ' · Lin_web';

  const header = h('div', {},
    h('p', { class: 'crumbs' },
      h('a', { href: 'space.html?space=' + encodeURIComponent(spaceId), text: '← 返回 ' + (space ? space.name : '资料区') })
    ),
    h('h1', { class: 'detail-title', text: title }),
    h('p', { class: 'lead', text: '只收模型发布与版本更新；总结里会写清楚变了什么、用起来怎么样。' }),
    h('p', {
      class: 'detail-meta',
      text: data && data.updatedAt
        ? '最近更新 ' + new Date(data.updatedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
        : '还没有更新过'
    })
  );

  const days = data && Array.isArray(data.days) ? data.days : [];
  if (!days.length) {
    host.replaceChildren(header, h('p', { class: 'empty', text: '还没有数据。定时任务跑过一次之后，这里就会出现当天的资讯。' }));
    return;
  }

  host.replaceChildren(header, ...days.map(renderTimelineDay));
}

/* ---------- 页面：模型榜 ---------- */

function fmtPrice(cny) {
  if (cny === null || cny === undefined || Number.isNaN(cny)) return '—';
  if (cny === 0) return '免费';
  return '¥' + (cny >= 10 ? String(Math.round(cny * 10) / 10) : cny.toFixed(2));
}

function fmtContext(tokens) {
  if (!tokens) return '—';
  return tokens >= 10000 ? (tokens / 10000) + ' 万' : String(tokens);
}

function renderVendorCards(vendors) {
  const top = vendors.slice(0, 8);
  return h('div', { class: 'vendor-grid' }, top.map((vendor) => h('div', { class: 'vendor-card' },
    h('div', { class: 'vendor-name', text: vendor.name }),
    h('div', { class: 'vendor-model', text: vendor.best.name }),
    h('div', { class: 'vendor-meta', text: '评分 ' + vendor.best.score + ' · ' + fmtPrice(vendor.best.typicalCny) + ' / 百万 token' }),
    h('div', { class: 'vendor-new', text: '最新：' + vendor.newest.name + (vendor.newest.releasedAt ? '（' + vendor.newest.releasedAt + '）' : '') })
  )));
}

function renderBoardRows(tbody, models, emptyNode) {
  if (!models.length) {
    tbody.replaceChildren(h('tr', {}, h('td', { colspan: '8', class: 'board-empty', text: '没有符合条件的模型。' })));
    return;
  }

  tbody.replaceChildren(...models.map((model) => h('tr', {},
    h('td', { class: 'col-rank', text: model.rank ? String(model.rank) : '—' }),
    h('td', {}, h('a', { class: 'board-model', href: model.url, target: '_blank', rel: 'noopener noreferrer', text: model.name })),
    h('td', { class: 'col-vendor', text: model.vendor }),
    h('td', { class: 'col-score', text: String(model.score) }),
    h('td', { class: 'col-price', text: model.price.free ? '免费' : (fmtPrice(model.price.inCny) + ' / ' + fmtPrice(model.price.outCny)) }),
    h('td', { class: 'col-ctx', text: fmtContext(model.price.contextTokens) }),
    h('td', { class: 'col-date', text: model.releasedAt || '—' }),
    h('td', { class: 'col-tags' }, (model.tags || []).map((tag) => h('span', { class: 'tag', text: tag })))
  )));
}

async function initBoardPage() {
  const host = $('#board');
  const params = new URLSearchParams(location.search);
  const spaceId = params.get('space');
  const itemId = params.get('item');
  if (!spaceId || !itemId) {
    host.replaceChildren(h('p', { class: 'empty', text: '缺少参数，请从空间里点进来。' }));
    return;
  }

  let space = null;
  let item = null;
  let board = null;

  try {
    const spaces = await readSpaces();
    space = spaces.find((entry) => entry.id === spaceId) || null;
    const items = await readItems(spaceId);
    item = items.find((entry) => entry.id === itemId) || null;
    board = await readBoard();
  } catch (err) {
    host.replaceChildren(h('p', { class: 'empty', text: err.message }));
    return;
  }

  if (!board || !Array.isArray(board.models) || !board.models.length) {
    host.replaceChildren(h('p', { class: 'empty', text: '还没有榜单数据。定时任务跑过一次之后，这里会出现模型榜。' }));
    return;
  }

  const title = item ? item.name : '模型榜';
  document.title = title + ' · ' + (space ? space.name : '资料') + ' · Lin_web';

  const state = { q: '', vendor: 'all', sort: 'score' };
  const models = board.models;

  const tbody = h('tbody', {});
  const search = h('input', { class: 'input search', type: 'search', placeholder: '搜模型或厂商', autocomplete: 'off' });
  const vendorSelect = h('select', { class: 'input' },
    h('option', { value: 'all', text: '全部厂商（' + models.length + '）' }),
    ...board.vendors.map((vendor) => h('option', { value: vendor.name, text: vendor.name + '（' + vendor.count + '）' }))
  );
  const sortSelect = h('select', { class: 'input' },
    h('option', { value: 'score', text: '按评分高到低' }),
    h('option', { value: 'price', text: '按价格低到高' }),
    h('option', { value: 'newest', text: '按上线时间' })
  );

  function refresh() {
    let list = models.filter((model) => {
      if (state.vendor !== 'all' && model.vendor !== state.vendor) return false;
      if (state.q) {
        const hay = (model.name + ' ' + model.vendor).toLowerCase();
        if (!hay.includes(state.q.toLowerCase())) return false;
      }
      return true;
    });

    if (state.sort === 'price') {
      list = list.slice().sort((a, b) => (a.price.typicalCny ?? Infinity) - (b.price.typicalCny ?? Infinity));
    } else if (state.sort === 'newest') {
      list = list.slice().sort((a, b) => (b.releasedAt || '').localeCompare(a.releasedAt || ''));
    } else {
      list = list.slice().sort((a, b) => b.score - a.score);
    }

    renderBoardRows(tbody, list);
  }

  search.addEventListener('input', () => { state.q = search.value.trim(); refresh(); });
  vendorSelect.addEventListener('change', () => { state.vendor = vendorSelect.value; refresh(); });
  sortSelect.addEventListener('change', () => { state.sort = sortSelect.value; refresh(); });

  const updated = board.updatedAt
    ? new Date(board.updatedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
    : '未知';

  const statusNode = h('p', { class: 'hint board-status', text: '' });

  const btnNow = h('button', { class: 'btn primary', type: 'button', text: '现在更新' });
  btnNow.addEventListener('click', async () => {
    btnNow.disabled = true;
    btnNow.textContent = '更新中…';
    try {
      await triggerBoardUpdate((text) => { statusNode.textContent = text; });
    } finally {
      btnNow.disabled = false;
      btnNow.textContent = '现在更新';
    }
  });

  const btnSchedule = h('button', { class: 'btn ghost', type: 'button', text: '定时更新' });
  btnSchedule.addEventListener('click', () => openScheduleModal());

  if (hasWriteCfg()) {
    const cfg = loadCfg();
    ghRead(cfg, WORKFLOW_PATH).then((file) => {
      if (!file) return;
      const cron = extractCron(file.text);
      const bj = cron ? cronToBeijing(cron) : null;
      if (bj) statusNode.textContent = '定时更新：每天 ' + bj + '（北京时间）';
    }).catch(() => {});
  }

  host.replaceChildren(
    h('p', { class: 'crumbs' },
      h('a', { href: 'space.html?space=' + encodeURIComponent(spaceId), text: '← 返回 ' + (space ? space.name : '资料区') })
    ),
    h('h1', { class: 'detail-title', text: title }),
    h('p', { class: 'lead', text: '各家最强的模型、官方 API 价格与排名，数据来自 AIHOT 模型榜（第三方实测）。' }),
    h('p', { class: 'detail-meta', text: '榜单更新：' + updated + ' · 共 ' + models.length + ' 个模型 / ' + board.vendors.length + ' 家厂商 · 评分不是正确率，相差不到 3 分先后可能变化' }),
    h('div', { class: 'board-actions' }, btnNow, btnSchedule, statusNode),

    h('h2', { class: 'detail-h2', text: '厂商速览' }),
    renderVendorCards(board.vendors),

    h('h2', { class: 'detail-h2', text: '完整榜单' }),
    h('div', { class: 'toolbar' }, search, vendorSelect, sortSelect),
    h('div', { class: 'table-wrap' },
      h('table', { class: 'board-table' },
        h('thead', {},
          h('tr', {},
            h('th', { text: '#' }),
            h('th', { text: '模型' }),
            h('th', { text: '厂商' }),
            h('th', { text: '评分' }),
            h('th', { text: '价格 / 百万 token（输入 / 输出）' }),
            h('th', { text: '上下文' }),
            h('th', { text: '上线' }),
            h('th', { text: '标签' })
          )
        ),
        tbody
      )
    ),
    h('p', { class: 'hint', text: '价格是厂商官方标价（人民币按页面汇率折算）；标签是根据榜单与价格自动打的，不是官方分类。' })
  );

  refresh();
}

/* ---------- 模型榜：现在更新 / 定时更新 ---------- */

const WORKFLOW_PATH = '.github/workflows/daily-model-board.yml';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 北京时间 HH:MM → GitHub cron（UTC） */
function toCron(hour, minute) {
  const h = ((Number(hour) - 8) % 24 + 24) % 24;
  return String(Number(minute)).padStart(2, '0') + ' ' + h + ' * * *';
}

/** cron → 北京时间 HH:MM */
function cronToBeijing(cron) {
  const parts = String(cron || '').trim().split(/\s+/);
  if (parts.length < 2) return null;
  const minute = Number(parts[0]);
  const hour = Number(parts[1]);
  if (Number.isNaN(minute) || Number.isNaN(hour)) return null;
  const bj = (hour + 8) % 24;
  return String(bj).padStart(2, '0') + ':' + String(minute).padStart(2, '0');
}

function extractCron(workflowText) {
  const block = /# SCHEDULE-BEGIN([\s\S]*?)# SCHEDULE-END/.exec(String(workflowText || ''));
  const source = block ? block[1] : String(workflowText || '');
  const m = /cron:\s*'([^']+)'/.exec(source);
  return m ? m[1] : null;
}

/** 读榜单：配了令牌走 API（拿最新），否则读同站点的静态文件 */
async function readBoard() {
  const cfg = loadCfg();
  if (cfg && cfg.token && cfg.owner && cfg.repo) {
    const file = await ghRead(cfg, 'data/models/board.json');
    if (file) return JSON.parse(file.text);
  }
  const res = await fetch(ROOT + SITE_DATA + '/models/board.json?t=' + Date.now(), { cache: 'no-store' });
  if (!res.ok) throw new Error('读取榜单失败（HTTP ' + res.status + '）');
  return res.json();
}

/** 触发一次「每日模型榜」工作流，然后等它跑完 */
async function triggerBoardUpdate(setStatus) {
  const cfg = loadCfg();
  if (!cfg || !cfg.token || !cfg.owner || !cfg.repo) {
    openSettings('「现在更新」需要先配置 GitHub 仓库与令牌，并且令牌要勾上 Actions: Read and write。');
    return;
  }

  setStatus('正在触发更新…');

  const dispatchURL = API + '/repos/' + cfg.owner + '/' + cfg.repo + '/actions/workflows/daily-model-board.yml/dispatches';
  let res;
  try {
    res = await fetch(dispatchURL, {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json' }, authHeaders(cfg)),
      body: JSON.stringify({ ref: cfg.branch || 'main' })
    });
  } catch (err) {
    setStatus('触发失败：' + err.message);
    return;
  }

  if (res.status === 401) { setStatus('令牌无效或已过期，请重新设置。'); return; }
  if (res.status === 403 || res.status === 404) {
    setStatus('令牌缺少 Actions 权限：去 GitHub 令牌里加 Actions: Read and write 再试。');
    return;
  }
  if (!res.ok && res.status !== 204) { setStatus('触发失败（HTTP ' + res.status + '）。'); return; }

  setStatus('已触发，正在等待运行完成（通常 30~60 秒）…');

  const startedAt = Date.now();
  for (let i = 0; i < 40; i++) {
    await sleep(4000);
    try {
      const listRes = await fetch(
        API + '/repos/' + cfg.owner + '/' + cfg.repo + '/actions/workflows/daily-model-board.yml/runs?per_page=5',
        { headers: authHeaders(cfg), cache: 'no-store' }
      );
      if (!listRes.ok) continue;
      const data = await listRes.json();
      const run = (data.workflow_runs || []).find((entry) => Date.parse(entry.created_at) >= startedAt - 120000);
      if (run && run.status === 'completed') {
        if (run.conclusion === 'success') {
          setStatus('更新完成，正在重新读取…');
          await sleep(1200);
          location.reload();
        } else {
          setStatus('运行结束但失败了（' + run.conclusion + '），去 Actions 页面看日志。');
        }
        return;
      }
    } catch { /* 网络抖动就继续等 */ }
  }

  setStatus('等待超时。任务可能还在跑，过一两分钟刷新页面看看。');
}

/** 定时更新时间设置 */
async function openScheduleModal() {
  const cfg = loadCfg();
  if (!cfg || !cfg.token || !cfg.owner || !cfg.repo) {
    openSettings('「定时更新」需要先配置 GitHub 仓库与令牌。');
    return;
  }

  let file = null;
  let current = '08:10';
  try {
    file = await ghRead(cfg, WORKFLOW_PATH);
    if (!file) { toast('找不到工作流文件', 'error'); return; }
    const cron = extractCron(file.text);
    if (cron) current = cronToBeijing(cron) || current;
  } catch (err) {
    toast(err.message, 'error');
    return;
  }

  const input = h('input', { class: 'input', type: 'time', value: current });
  const status = h('p', { class: 'hint', text: '当前：每天 ' + current + '（北京时间）' });
  const btnSave = h('button', { class: 'btn primary', type: 'button', text: '保存' });
  const btnCancel = h('button', { class: 'btn ghost', type: 'button', text: '取消' });

  btnCancel.addEventListener('click', closeModal);

  btnSave.addEventListener('click', async () => {
    const value = input.value;
    if (!/^\d{2}:\d{2}$/.test(value)) { status.textContent = '请选择一个时间。'; return; }

    const [hh, mm] = value.split(':').map(Number);
    const cron = toCron(hh, mm);
    const utcHour = ((hh - 8) % 24 + 24) % 24;
    const block = '# SCHEDULE-BEGIN\n'
      + '    # UTC ' + String(utcHour).padStart(2, '0') + ':' + String(mm).padStart(2, '0') + ' = 北京 ' + value + '\n'
      + "    - cron: '" + cron + "'\n"
      + '    # SCHEDULE-END';

    const updated = /# SCHEDULE-BEGIN[\s\S]*?# SCHEDULE-END/.test(file.text)
      ? file.text.replace(/# SCHEDULE-BEGIN[\s\S]*?# SCHEDULE-END/, block)
      : file.text;

    btnSave.disabled = true;
    btnSave.textContent = '保存中…';
    try {
      await ghWrite(cfg, WORKFLOW_PATH, textToBase64(updated), '调整模型榜更新时间：每天 ' + value, file.sha);
      closeModal();
      toast('已改为每天 ' + value + '（北京时间）', 'ok');
    } catch (err) {
      btnSave.disabled = false;
      btnSave.textContent = '保存';
      status.textContent = err.message;
    }
  });

  const body = h('div', { class: 'modal-body' },
    h('div', { class: 'field' },
      h('label', { text: '每天什么时候更新（北京时间）' }),
      input,
      h('p', { class: 'hint', text: 'GitHub 的定时任务可能延迟几分钟，不会精确到秒。' })
    ),
    status
  );

  mountModal(h('div', {},
    modalHeader('定时更新', '改写工作流里的 cron，提交到仓库后生效'),
    body,
    h('div', { class: 'modal-foot' }, h('span', { class: 'spacer' }), btnCancel, btnSave)
  ));
}

/* ---------- 展示区 ---------- */

/** 展示页：游戏 / 待定 两个标签 */
function initWorksPage() {
  bindWorksTabs();
  bindGameCards();
}

function bindWorksTabs() {
  const tabs = [...document.querySelectorAll('.tab[data-tab]')];
  if (!tabs.length) return;

  const panels = tabs.map((tab) => document.getElementById(tab.getAttribute('aria-controls')));

  function select(index) {
    tabs.forEach((tab, i) => {
      const on = i === index;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      if (panels[i]) panels[i].hidden = !on;
    });
  }

  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(i));
    tab.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft'
        && event.key !== 'Home' && event.key !== 'End') return;
      event.preventDefault();
      let next = i;
      if (event.key === 'ArrowRight') next = (i + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') next = 0;
      else next = tabs.length - 1;
      select(next);
      tabs[next].focus();
    });
  });

  const initial = tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true');
  select(initial < 0 ? 0 : initial);
}

/** 点游戏卡：当前页打开全屏舞台，不跳转 */
function bindGameCards() {
  document.querySelectorAll('[data-game]').forEach((card) => {
    card.addEventListener('click', (event) => {
      if (event.defaultPrevented) return;
      // 修饰键或中键点击保留浏览器默认行为（新标签页打开）
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      openGameStage(card);
    });
  });
}

let activeStage = null;

function openGameStage(card) {
  const url = card.getAttribute('href') || card.dataset.gameUrl || '';
  if (!url) return;

  const title = card.dataset.gameTitle || '游戏';
  const sub = card.dataset.gameSub || '';

  if (activeStage) activeStage.close(false);

  const frame = h('iframe', {
    class: 'stage-frame',
    src: url,
    title: title,
    loading: 'eager',
    allow: 'autoplay; fullscreen; gamepad',
    allowfullscreen: '',
    referrerpolicy: 'no-referrer'
  });

  const loading = h('div', { class: 'stage-loading', role: 'status', text: '正在加载…' });
  let slowTimer = null;

  frame.addEventListener('load', () => {
    clearTimeout(slowTimer);
    loading.classList.add('done');
    setTimeout(() => loading.remove(), 250);
  });

  slowTimer = setTimeout(() => {
    if (loading.isConnected) {
      loading.textContent = '加载有点慢，可以点右上角「新窗口打开」试试。';
    }
  }, 12000);

  const openLink = h('a', {
    class: 'btn small ghost',
    href: url,
    target: '_blank',
    rel: 'noopener noreferrer',
    text: '新窗口打开'
  });

  const stage = h('div', {
    class: 'stage',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-labelledby': 'stage-title'
  },
    h('div', { class: 'stage-panel' },
      h('header', { class: 'stage-head' },
        h('div', {},
          h('h2', { id: 'stage-title', text: title }),
          sub ? h('p', { class: 'stage-sub', text: sub }) : null
        ),
        h('div', { class: 'stage-actions' },
          openLink,
          h('button', {
            class: 'icon-btn',
            type: 'button',
            title: '关闭',
            'aria-label': '关闭游戏',
            onclick: () => close(true)
          }, '×')
        )
      ),
      h('div', { class: 'stage-body' }, frame, loading),
      h('footer', { class: 'stage-foot' },
        h('span', { text: '按 Esc 关闭；点一下游戏画面再操作键盘。' }),
        h('span', { text: '游戏由 GitHub Pages 提供' })
      )
    )
  );

  function close(restoreFocus) {
    if (!activeStage || activeStage.stage !== stage) return;
    document.removeEventListener('keydown', onKey);
    clearTimeout(slowTimer);
    stage.remove();
    document.body.classList.remove('modal-open');
    activeStage = null;
    if (restoreFocus && card.focus) card.focus();
  }

  function onKey(event) {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    close(true);
  }

  stage.addEventListener('mousedown', (event) => {
    if (event.target === stage) close(true);
  });

  document.body.append(stage);
  document.body.classList.add('modal-open');
  document.addEventListener('keydown', onKey);
  activeStage = { stage, close, frame };

  // 焦点先落在关闭按钮上，这样 Esc 立刻可用；点进游戏画面后才由 iframe 接管键盘
  const closeBtn = stage.querySelector('.stage-actions .icon-btn');
  if (closeBtn) closeBtn.focus();
}

/* ---------- 启动 ---------- */

document.addEventListener('DOMContentLoaded', () => {
  bindNavSettings();
  if (PAGE === 'home') initHome();
  else if (PAGE === 'spaces') initSpacesPage();
  else if (PAGE === 'items') initItemsPage();
  else if (PAGE === 'item') initItemPage();
  else if (PAGE === 'timeline') initTimelinePage();
  else if (PAGE === 'board') initBoardPage();
  else if (PAGE === 'works') initWorksPage();
});
