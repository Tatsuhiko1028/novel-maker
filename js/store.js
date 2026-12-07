// 保存先の切り替え：
//   ・Supabase の設定がある → クラウド保存（URLで共有できる）
//   ・ない → ブラウザ内保存（IndexedDB）
// どちらも同じ関数名で使えるようにしてある。

import { SUPABASE_URL, SUPABASE_ANON_KEY, MAX_IMAGE_BYTES, MAX_AUDIO_BYTES } from './config.js';
import { normalizeProject, collectAssetRefs, uid } from './model.js';

/* ---------------- ブラウザ内保存（IndexedDB） ---------------- */

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('novel-maker', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx(storeName, mode, fn) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(storeName, mode);
        const store = t.objectStore(storeName);
        let result;
        Promise.resolve(fn(store)).then((r) => (result = r));
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error || new Error('保存できませんでした（容量不足の可能性があります）'));
      })
  );
}

const reqP = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

const urlCache = new Map();

const localStore = {
  mode: 'local',
  async user() { return { id: 'local', email: 'このブラウザ' }; },
  async signIn() {},
  async signOut() {},
  async listMine() {
    const all = await tx('projects', 'readonly', (s) => reqP(s.getAll()));
    return all
      .map((r) => ({ id: r.id, title: r.data.title, description: r.data.description, cover: r.data.cover, visibility: 'local', updatedAt: r.data.updatedAt }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  },
  async listPublic() { return []; },
  async get(id) {
    const r = await tx('projects', 'readonly', (s) => reqP(s.get(id)));
    if (!r) throw new Error('作品が見つかりません');
    return { project: normalizeProject(r.data), visibility: 'local', isOwner: true };
  },
  async save(project) {
    project.updatedAt = Date.now();
    await tx('projects', 'readwrite', (s) => s.put({ id: project.id, data: project }));
  },
  async setVisibility() { throw new Error('公開設定はクラウド保存のときだけ使えます'); },
  async remove(id) {
    const { project } = await this.get(id);
    await tx('projects', 'readwrite', (s) => s.delete(id));
    // ほかの作品で使っていない素材を消す
    const others = await tx('projects', 'readonly', (s) => reqP(s.getAll()));
    const used = new Set(others.flatMap((r) => collectAssetRefs(normalizeProject(r.data))));
    const drop = collectAssetRefs(project).filter((r) => r.startsWith('local:') && !used.has(r));
    if (drop.length) await tx('assets', 'readwrite', (s) => drop.forEach((r) => s.delete(r.slice(6))));
  },
  async uploadAsset(blob, name) {
    const id = uid('a_');
    await tx('assets', 'readwrite', (s) => s.put({ id, blob, name, type: blob.type, size: blob.size }));
    return { ref: 'local:' + id, size: blob.size };
  },
  async assetBlob(ref) {
    if (!ref?.startsWith('local:')) return null;
    const r = await tx('assets', 'readonly', (s) => reqP(s.get(ref.slice(6))));
    return r?.blob || null;
  },
  async assetUrl(ref) {
    if (!ref) return '';
    if (!ref.startsWith('local:')) return ref;
    if (urlCache.has(ref)) return urlCache.get(ref);
    const blob = await this.assetBlob(ref);
    const url = blob ? URL.createObjectURL(blob) : '';
    urlCache.set(ref, url);
    return url;
  },
};

/* ---------------- クラウド保存（Supabase） ---------------- */

let sb = null;
async function supa() {
  if (sb) return sb;
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm');
  sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  return sb;
}

const rowToSummary = (r) => ({
  id: r.id, title: r.title, description: r.description, cover: r.cover,
  visibility: r.visibility, updatedAt: new Date(r.updated_at).getTime(),
});

// Supabase のエラーを日本語にする
function authMessage(e) {
  const m = e?.message || '';
  if (/expired|invalid.*(otp|token)|token.*(invalid|expired)/i.test(m)) return 'コードが違うか、期限が切れています。もう一度コードを送ってください';
  if (/Error sending|sending.*email|smtp/i.test(m)) return 'メールを送れませんでした。しばらくしてからやり直すか、管理者に連絡してください';
  if (/security purposes|only request this after/i.test(m)) return '少し時間をおいてから、もう一度コードを送ってください';
  if (/valid email|invalid format/i.test(m)) return 'メールアドレスの形式が正しくありません';
  if (/rate limit|too many/i.test(m)) return '試行回数が多すぎます。しばらく待ってからやり直してください';
  if (/Signups not allowed/i.test(m)) return '現在、新規登録を受け付けていません';
  return m || 'エラーが起きました';
}

const cloudStore = {
  mode: 'cloud',
  async user() {
    const c = await supa();
    const { data } = await c.auth.getUser();
    return data.user ? { id: data.user.id, email: data.user.email } : null;
  },
  // ログイン用のコードをメールで送る（はじめてのメールアドレスなら、そのまま登録される）
  async sendLoginCode(email) {
    const c = await supa();
    const { error } = await c.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    if (error) throw new Error(authMessage(error));
  },
  // メールに届いたコードでログイン
  async verifyLoginCode(email, token) {
    const c = await supa();
    const { error } = await c.auth.verifyOtp({ email, token, type: 'email' });
    if (error) throw new Error(authMessage(error));
  },
  async signOut() { const c = await supa(); await c.auth.signOut(); },
  async listMine() {
    const c = await supa();
    const u = await this.user();
    if (!u) return [];
    const { data, error } = await c.from('games').select('id,title,description,cover,visibility,updated_at').eq('owner', u.id).order('updated_at', { ascending: false });
    if (error) throw error;
    return data.map(rowToSummary);
  },
  async listPublic() {
    const c = await supa();
    const { data, error } = await c.from('games').select('id,title,description,cover,visibility,updated_at').eq('visibility', 'public').order('updated_at', { ascending: false }).limit(60);
    if (error) throw error;
    return data.map(rowToSummary);
  },
  async get(id) {
    const c = await supa();
    const { data, error } = await c.from('games').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('作品が見つからないか、非公開です');
    const u = await this.user();
    return { project: normalizeProject(data.data), visibility: data.visibility, isOwner: !!u && u.id === data.owner };
  },
  async save(project) {
    const c = await supa();
    project.updatedAt = Date.now();
    const row = { id: project.id, title: project.title, description: project.description, cover: project.cover, data: project, updated_at: new Date().toISOString() };
    const { error } = await c.from('games').upsert(row);
    if (error) throw error;
  },
  async setVisibility(id, visibility) {
    const c = await supa();
    const { error } = await c.from('games').update({ visibility }).eq('id', id);
    if (error) throw error;
  },
  async remove(id) {
    const c = await supa();
    const { project } = await this.get(id);
    const { error } = await c.from('games').delete().eq('id', id);
    if (error) throw error;
    // 自分のフォルダにある、この作品の素材を消す
    const u = await this.user();
    const prefix = `${SUPABASE_URL}/storage/v1/object/public/assets/`;
    const paths = collectAssetRefs(project).filter((r) => r.startsWith(prefix + u.id + '/')).map((r) => r.slice(prefix.length));
    if (paths.length) await c.storage.from('assets').remove(paths);
  },
  async uploadAsset(blob, name) {
    const c = await supa();
    const u = await this.user();
    if (!u) throw new Error('ログインが必要です');
    const ext = (blob.type.split('/')[1] || 'bin').replace('mpeg', 'mp3').replace('x-m4a', 'm4a');
    const path = `${u.id}/${uid('a_')}.${ext}`;
    const { error } = await c.storage.from('assets').upload(path, blob, { contentType: blob.type, cacheControl: '31536000' });
    if (error) throw error;
    const { data } = c.storage.from('assets').getPublicUrl(path);
    return { ref: data.publicUrl, size: blob.size };
  },
  async assetBlob(ref) {
    if (!ref) return null;
    const r = await fetch(ref);
    return r.ok ? r.blob() : null;
  },
  async assetUrl(ref) { return ref || ''; },
};

export const store = SUPABASE_URL && SUPABASE_ANON_KEY ? cloudStore : localStore;
export const isCloud = store.mode === 'cloud';

/* ---------------- 素材の下ごしらえ ---------------- */

// 大きい画像は縮小して WebP にする（透明部分はそのまま）
export async function prepareImage(file, maxSide) {
  if (!file.type.startsWith('image/')) throw new Error('画像ファイルを選んでください');
  if (file.type === 'image/gif' || file.type === 'image/svg+xml') return checkSize(file, MAX_IMAGE_BYTES);
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  if (scale === 1 && file.size < 400 * 1024) return file;
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/webp', 0.86));
  return checkSize(blob && blob.size < file.size ? blob : file, MAX_IMAGE_BYTES);
}

// タブのアイコン（favicon）用：中央を正方形に切り抜き、64px の PNG にする
export async function prepareIcon(file) {
  if (!file.type.startsWith('image/')) throw new Error('画像ファイルを選んでください');
  if (file.type === 'image/svg+xml') return checkSize(file, 512 * 1024);
  const bmp = await createImageBitmap(file).catch(() => { throw new Error('この画像は読み込めません'); });
  const side = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  canvas.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 64, 64);
  return new Promise((r) => canvas.toBlob(r, 'image/png'));
}

export function prepareAudio(file) {
  if (!file.type.startsWith('audio/')) throw new Error('音声ファイル（mp3 / ogg / wav / m4a）を選んでください');
  return checkSize(file, MAX_AUDIO_BYTES);
}

function checkSize(blob, max) {
  if (blob.size > max) throw new Error(`ファイルが大きすぎます（${fmtBytes(blob.size)}）。${fmtBytes(max)}以下にしてください`);
  return blob;
}

export function fmtBytes(n) {
  if (n < 1024) return n + 'B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + 'KB';
  return (n / 1024 / 1024).toFixed(1) + 'MB';
}

/* ---------------- ファイルへの書き出し・読み込み ---------------- */

const blobToDataUrl = (b) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(b); });

// 作品と素材を1つの .novel.json ファイルにまとめる
export async function exportProject(project) {
  const assets = {};
  for (const ref of collectAssetRefs(project)) {
    const blob = await store.assetBlob(ref);
    if (blob) assets[ref] = await blobToDataUrl(blob);
  }
  return new Blob([JSON.stringify({ format: 'novel-maker-export/1', project, assets })], { type: 'application/json' });
}

// 書き出したファイル（またはブラウザ内保存の作品）を今の保存先に取り込む
export async function importProject(json, { keepId = false } = {}) {
  const data = typeof json === 'string' ? JSON.parse(json) : json;
  if (!data?.project) throw new Error('ノベルメーカーの作品ファイルではありません');
  let text = JSON.stringify(data.project);
  for (const [ref, dataUrl] of Object.entries(data.assets || {})) {
    const blob = await (await fetch(dataUrl)).blob();
    const { ref: newRef } = await store.uploadAsset(blob, 'imported');
    text = text.split(JSON.stringify(ref)).join(JSON.stringify(newRef));
  }
  const project = normalizeProject(JSON.parse(text));
  if (!keepId) project.id = uid('g_');
  await store.save(project);
  return project;
}

// ブラウザ内保存の作品が残っているか（クラウドへ移すとき用）
export async function listLocalLeftovers() {
  if (store.mode === 'local') return [];
  try { return await localStore.listMine(); } catch { return []; }
}

export async function moveLocalToCloud(id) {
  const { project } = await localStore.get(id);
  const assets = {};
  for (const ref of collectAssetRefs(project)) {
    const blob = await localStore.assetBlob(ref);
    if (blob) assets[ref] = await blobToDataUrl(blob);
  }
  const moved = await importProject({ project, assets });
  await localStore.remove(id);
  return moved;
}
