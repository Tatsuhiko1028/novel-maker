// ゲームの再生エンジン（プレイ画面とエディタのプレビューで共通）

import { compare, applyOp, POSITIONS, resolveChoiceSe } from './model.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// プレイヤーが決める音量（BGM・効果音、0〜1）。このブラウザに保存し、すべての作品で共通
const VOLUME_KEY = 'novel-maker:volume';
export const playerVolume = (() => {
  try { return { bgm: 1, se: 1, ...JSON.parse(localStorage.getItem(VOLUME_KEY)) }; } catch { return { bgm: 1, se: 1 }; }
})();
export function setVolume(kind, v) {
  playerVolume[kind] = Math.max(0, Math.min(1, Number(v) || 0));
  try { localStorage.setItem(VOLUME_KEY, JSON.stringify(playerVolume)); } catch { /* 保存できなくても続ける */ }
}
const clamp01 = (v, d) => Math.max(0, Math.min(1, Number(v ?? d)));

export function emptyState(project) {
  const vars = {};
  for (const v of project.variables) vars[v.id] = Number(v.initial) || 0;
  return { scene: project.startScene, index: 0, vars, bg: '', chars: {}, bgm: '', filter: '' };
}

// シーンの先頭から upto 行目の手前までの見た目を計算する（エディタのプレビュー用）
export function computeState(project, sceneId, upto) {
  const st = emptyState(project);
  st.scene = sceneId;
  const scene = project.scenes.find((s) => s.id === sceneId);
  if (!scene) return st;
  for (let i = 0; i < Math.min(upto, scene.commands.length); i++) applyVisual(st, scene.commands[i]);
  st.index = upto;
  return st;
}

function applyVisual(st, cmd) {
  if (cmd.type === 'show') {
    // 同じキャラが別の位置にいたら、そこから移動させる
    for (const pos of Object.keys(st.chars)) if (pos !== cmd.pos && st.chars[pos].char === cmd.char) delete st.chars[pos];
    st.chars[cmd.pos] = { char: cmd.char, expr: cmd.expr, flip: !!cmd.flip };
  }
  else if (cmd.type === 'hide') delete st.chars[cmd.pos];
  else if (cmd.type === 'bg') st.bg = cmd.bg;
  else if (cmd.type === 'bgm') st.bgm = cmd.bgm;
  else if (cmd.type === 'effect' && cmd.kind === 'sepia') st.filter = 'sepia';
  else if (cmd.type === 'effect' && cmd.kind === 'normal') st.filter = '';
}

export function buildStage(root) {
  root.classList.add('stage');
  root.classList.remove('sepia', 'shake'); // 前の再生の色調・揺れを残さない
  root.innerHTML = `
    <div class="st-bg"><div class="st-bg-img a"></div><div class="st-bg-img b"></div></div>
    <div class="st-chars">${POSITIONS.map((p) => `<div class="st-slot" data-pos="${p.id}"></div>`).join('')}</div>
    <div class="st-fx"></div>
    <div class="st-namebox win" hidden></div>
    <div class="st-msg win" hidden>
      <div class="st-face" hidden></div>
      <div class="st-text"></div>
      <div class="st-next" hidden></div>
    </div>
    <div class="st-choices win" hidden></div>
    <div class="st-overlay" hidden></div>`;
  return {
    root,
    bgA: root.querySelector('.st-bg-img.a'),
    bgB: root.querySelector('.st-bg-img.b'),
    slots: Object.fromEntries([...root.querySelectorAll('.st-slot')].map((el) => [el.dataset.pos, el])),
    fx: root.querySelector('.st-fx'),
    msg: root.querySelector('.st-msg'),
    name: root.querySelector('.st-namebox'),
    face: root.querySelector('.st-face'),
    text: root.querySelector('.st-text'),
    next: root.querySelector('.st-next'),
    choices: root.querySelector('.st-choices'),
    overlay: root.querySelector('.st-overlay'),
  };
}

// 背景（画像 または 単色）
async function bgStyle(project, store, bgId) {
  const bg = project.backgrounds.find((b) => b.id === bgId);
  if (!bg) return { image: '', color: '#000' };
  const url = bg.asset ? await store.assetUrl(bg.asset) : '';
  return { url, image: url ? `url("${url}")` : '', color: bg.color || '#000' };
}
// 画像を読み込み終えるまで待つ（フェード中に画像が遅れて出るのを防ぐ。最大 timeout ミリ秒）
function preload(url, timeout = 5000) {
  if (!url) return Promise.resolve();
  const img = new Image();
  img.src = url;
  return Promise.race([img.decode().catch(() => {}), sleep(timeout)]);
}

function applyBg(el, s) {
  el.style.backgroundImage = s.image;
  el.style.backgroundColor = s.color;
}

// 見た目をアニメーションなしで一気に反映（プレビュー・ロード時）
// isCurrent: 途中で新しい描画が始まったら false を返す関数（古い描画で上書きしないため）
export async function renderStatic(ui, project, store, st, textCmd, isCurrent = () => true) {
  const bg = await bgStyle(project, store, st.bg);
  const chars = await Promise.all(POSITIONS.map((p) => {
    const c = st.chars[p.id];
    return c ? charImage(project, store, c.char, c.expr, c.flip) : null;
  }));
  const face = textCmd?.type === 'text' ? await faceElement(project, store, st, textCmd) : null;
  if (!isCurrent()) return false;
  applyBg(ui.bgA, bg);
  ui.bgA.style.opacity = 1;
  ui.bgB.style.opacity = 0;
  ui.root.classList.toggle('sepia', st.filter === 'sepia');
  POSITIONS.forEach((p, i) => ui.slots[p.id].replaceChildren(...(chars[i] ? [chars[i]] : [])));
  ui.choices.hidden = true;
  if (textCmd?.type === 'text') {
    setSpeaker(ui, project, textCmd, face);
    ui.text.textContent = textCmd.body;
    ui.msg.hidden = false;
    ui.next.hidden = false;
  } else {
    ui.msg.hidden = true;
    ui.name.hidden = true;
    dimOthers(ui, null);
  }
}

// 立ち絵の退場演出を始める
function startLeave(el, effect, pos) {
  el.classList.remove('enter', 'in', 'swap', 'fx-fade', 'fx-slide', 'fx-jump', 'fx-none', 'from-left', 'from-center', 'from-right');
  el.classList.add('leave', 'fx-' + effect, 'from-' + pos);
}

async function charImage(project, store, charId, exprId, flip = false) {
  const ch = project.characters.find((c) => c.id === charId);
  const ex = ch?.expressions.find((e) => e.id === exprId) || ch?.expressions[0];
  const wrap = document.createElement('div');
  wrap.className = 'st-char';
  wrap.dataset.char = charId;
  if (flip) wrap.classList.add('flip');
  if (ch) {
    wrap.style.setProperty('--scale', ch.scale || 1);
    wrap.style.setProperty('--ox', ch.offsetX || 0);
    wrap.style.setProperty('--oy', ch.offsetY || 0);
  }
  if (ex?.asset) {
    const img = document.createElement('img');
    img.src = await store.assetUrl(ex.asset);
    img.alt = ch.name;
    img.draggable = false;
    await Promise.race([img.decode().catch(() => {}), sleep(5000)]);
    wrap.append(img);
  } else {
    // 立ち絵が未設定のときは枠と名前だけ表示する
    const ph = document.createElement('div');
    ph.className = 'st-char-ph';
    ph.textContent = `${ch?.name || '?'}\n（立ち絵未設定）`;
    wrap.append(ph);
  }
  return wrap;
}

/* ---------- 顔グラフィック ---------- */

const faceCache = new Map();

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // 別サイト（Supabase）の画像をキャンバスで切り抜くため、CORS で読み込む
    if (!url.startsWith('blob:') && !url.startsWith('data:')) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

// 立ち絵から正方形を切り抜く
export async function cropFace(url, f) {
  const key = `${url}|${f.x}|${f.y}|${f.size}`;
  if (faceCache.has(key)) return faceCache.get(key);
  const p = (async () => {
    const img = await loadImage(url);
    const side = Math.max(8, img.naturalWidth * f.size);
    const sx = img.naturalWidth * f.x - side / 2;
    const sy = img.naturalHeight * f.y - side / 2;
    const out = Math.min(288, Math.round(side));
    const c = document.createElement('canvas');
    c.width = c.height = out;
    c.getContext('2d').drawImage(img, sx, sy, side, side, 0, 0, out, out);
    return c.toDataURL('image/webp', 0.9);
  })();
  faceCache.set(key, p);
  p.catch(() => faceCache.delete(key));
  return p;
}

// どの表情の顔を出すか：'none'＝出さない / 表情ID / 'auto'＝いま画面に出ている表情（いなければ最初の表情）
export function resolveFaceExpr(project, st, cmd) {
  const ch = cmd.speaker ? project.characters.find((c) => c.id === cmd.speaker) : null;
  if (!ch || cmd.face === 'none') return null;
  if (cmd.face && cmd.face !== 'auto') return { ch, ex: ch.expressions.find((e) => e.id === cmd.face) };
  const onStage = Object.values(st.chars || {}).find((c) => c.char === ch.id);
  const ex = ch.expressions.find((e) => e.id === onStage?.expr) || ch.expressions[0];
  return { ch, ex };
}

export async function faceUrl(store, ch, ex) {
  if (!ex || ch.face?.mode === 'none') return '';
  if (ex.faceAsset) return store.assetUrl(ex.faceAsset);
  if (ch.face?.mode === 'crop' && ex.asset) return cropFace(await store.assetUrl(ex.asset), ch.face);
  return '';
}

async function faceElement(project, store, st, cmd) {
  const r = resolveFaceExpr(project, st, cmd);
  if (!r) return null;
  const url = await faceUrl(store, r.ch, r.ex).catch(() => '');
  if (!url) return null;
  const img = document.createElement('img');
  img.src = url;
  img.alt = '';
  img.draggable = false;
  return img;
}

function setSpeaker(ui, project, cmd, faceEl) {
  const ch = cmd.speaker ? project.characters.find((c) => c.id === cmd.speaker) : null;
  const name = ch ? ch.name : cmd.name || '';
  ui.name.textContent = name;
  ui.name.hidden = !name;
  ui.name.style.color = ch?.color || '#ffffff';
  ui.face.replaceChildren(...(faceEl ? [faceEl] : []));
  ui.face.hidden = !faceEl;
  dimOthers(ui, ch ? cmd.speaker : null);
}

function dimOthers(ui, speakerId) {
  const onStage = [...ui.root.querySelectorAll('.st-char')];
  const speakerShown = speakerId && onStage.some((el) => el.dataset.char === speakerId);
  for (const el of onStage) el.classList.toggle('dim', !!speakerShown && el.dataset.char !== speakerId);
}

// ウィンドウ型のメニュー（タイトル・選択肢・終了画面で共通）。矢印キーとEnterでも選べる
export function windowMenu(container, items, onPick) {
  container.innerHTML = '';
  let cur = 0;
  const buttons = items.map((it, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'st-item';
    b.textContent = it.label;
    b.onmouseenter = () => select(i);
    b.onclick = (e) => { e.stopPropagation(); onPick(it, i); };
    container.append(b);
    return b;
  });
  function select(i) {
    cur = (i + buttons.length) % buttons.length;
    buttons.forEach((b, j) => b.classList.toggle('sel', j === cur));
  }
  select(0);
  return {
    key(e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); select(cur + 1); return true; }
      if (e.key === 'ArrowUp') { e.preventDefault(); select(cur - 1); return true; }
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(items[cur], cur); return true; }
      return false;
    },
  };
}

export class Player {
  constructor(root, project, store, opts = {}) {
    this.project = project;
    this.store = store;
    this.opts = opts;
    this.ui = buildStage(root);
    this.st = emptyState(project);
    this.alive = true;
    this.log = [];
    this.auto = false;
    this.menu = null;
    this.bgmEl = new Audio();
    this.bgmEl.loop = true;
    // 鳴っている効果音。step はプレイヤーの操作待ち（文章・選択肢・待ち）の回数
    this.seEls = new Set();
    this.step = 0;
    this.clickResolver = null;
    this.typing = null;
    this.root = root;
    this.clickHandler = (e) => {
      if (e.target.closest('.st-choices, .st-overlay, .st-menu')) return;
      this.advance();
    };
    root.addEventListener('click', this.clickHandler);
    this.keyHandler = (e) => {
      if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
      if (this.paused()) return;
      if (this.menu?.key(e)) return;
      if (!this.ui.overlay.hidden) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.advance(); }
    };
    window.addEventListener('keydown', this.keyHandler);
  }

  // ログ・音量などの小窓や、メニューが開いている間は進めない
  paused() {
    return !!this.root.querySelector('.st-panel, .st-menu-list:not([hidden])');
  }

  // オートの切り替え。文章を表示し終えて待っているときは、そこから待ち時間を数え始める
  setAuto(on) {
    this.auto = on;
    if (on) this.armAuto(); else clearTimeout(this.autoTimer);
  }

  armAuto() {
    clearTimeout(this.autoTimer);
    if (!this.auto || !this.autoWait) return;
    this.autoTimer = setTimeout(() => {
      if (!this.auto || !this.alive) return;
      if (this.paused()) { this.autoWait = 500; this.armAuto(); return; }
      this.advance();
    }, this.autoWait);
  }

  destroy() {
    this.alive = false;
    clearTimeout(this.autoTimer);
    this.bgmEl.pause();
    this.stopSe(() => true, 0);
    window.removeEventListener('keydown', this.keyHandler);
    this.root.removeEventListener('click', this.clickHandler);
    this.clickResolver?.();
  }

  advance() {
    if (this.menu) return;
    if (this.typing) { this.typing.finish(); return; }
    const r = this.clickResolver;
    this.clickResolver = null;
    r?.();
  }

  waitClick() {
    return new Promise((r) => (this.clickResolver = r));
  }

  sceneById(id) { return this.project.scenes.find((s) => s.id === id); }

  goto(sceneId) {
    if (!this.sceneById(sceneId)) return false;
    this.stopOldSe();
    this.st.scene = sceneId;
    this.st.index = 0;
    return true;
  }

  async start(saved) {
    if (saved) {
      this.st = JSON.parse(JSON.stringify(saved));
      await renderStatic(this.ui, this.project, this.store, this.st, null);
      this.playBgm(this.st.bgm, this.st.bgmVol);
    } else {
      this.st = emptyState(this.project);
    }
    return this.run();
  }

  async run() {
    let guard = 0;
    while (this.alive) {
      if (this.st.scene !== this.lastScene) { this.lastScene = this.st.scene; this.opts.onScene?.(this.st.scene); }
      const scene = this.sceneById(this.st.scene);
      const cmd = scene?.commands[this.st.index];
      if (!cmd) { await this.finish('END'); return; }
      this.st.index++;
      const blocking = ['text', 'choice', 'wait', 'end', 'bg', 'effect'].includes(cmd.type);
      if (!blocking && ++guard > 2000) { this.error('シーン移動がループしています'); return; }
      if (blocking) guard = 0;
      try {
        await this.exec(cmd);
      } catch (e) {
        console.error(e);
        this.error('再生中にエラーが発生しました：' + e.message);
        return;
      }
      if (cmd.type === 'end') return;
    }
  }

  async exec(cmd) {
    switch (cmd.type) {
      case 'text': return this.say(cmd);
      case 'show': return this.showChar(cmd);
      case 'hide': return this.hideChar(cmd);
      case 'bg': return this.changeBg(cmd);
      case 'bgm': this.st.bgm = cmd.bgm; this.st.bgmVol = cmd.volume; return this.playBgm(cmd.bgm, cmd.volume);
      case 'se': return this.playSe(cmd.se, cmd.volume);
      case 'effect': return this.effect(cmd.kind, cmd);
      case 'wait': this.step++; return Promise.race([sleep(cmd.ms || 0), this.waitClick()]).then(() => (this.clickResolver = null));
      case 'setvar':
        if (cmd.var) this.st.vars[cmd.var] = applyOp(this.st.vars[cmd.var], cmd.op, cmd.value);
        return;
      case 'if': {
        const ok = compare(this.st.vars[cmd.var] ?? 0, cmd.cmp, cmd.value);
        const target = ok ? cmd.goto : cmd.elseGoto;
        if (target) this.goto(target);
        return;
      }
      case 'jump': if (cmd.scene) this.goto(cmd.scene); return;
      case 'choice': return this.choose(cmd);
      case 'end': return this.finish(cmd.label || 'END');
    }
  }

  // セーブ用に、この行の手前の状態を覚えておく（ロードするとこの行から再開する）
  markResume() {
    this.resume = JSON.parse(JSON.stringify({ ...this.st, index: this.st.index - 1 }));
  }

  async say(cmd) {
    this.step++;
    this.markResume();
    const ui = this.ui;
    const face = await faceElement(this.project, this.store, this.st, cmd);
    setSpeaker(ui, this.project, cmd, face);
    ui.msg.hidden = false;
    ui.next.hidden = true;
    const body = cmd.body || '';
    this.log.push({ name: ui.name.hidden ? '' : ui.name.textContent, body });
    const speed = Number(this.project.settings.textSpeed) || 0;
    ui.text.textContent = '';
    if (speed > 0) {
      await new Promise((resolve) => {
        let i = 0;
        let done = false;
        const finish = () => { if (done) return; done = true; clearInterval(t); ui.text.textContent = body; this.typing = null; resolve(); };
        const t = setInterval(() => {
          if (!this.alive) return finish();
          i++;
          ui.text.textContent = body.slice(0, i);
          if (i >= body.length) finish();
        }, speed);
        this.typing = { finish };
      });
    } else {
      ui.text.textContent = body;
    }
    ui.next.hidden = false;
    const clicked = this.waitClick();
    this.autoWait = 1200 + body.length * 60;
    this.armAuto();
    await clicked;
    this.autoWait = 0;
    clearTimeout(this.autoTimer);
  }

  async showChar(cmd) {
    const slot = this.ui.slots[cmd.pos];
    if (!slot) return;
    // 同じキャラが別の位置にいたら、そこから消す（＝移動）
    for (const pos of Object.keys(this.st.chars)) {
      if (pos === cmd.pos || this.st.chars[pos].char !== cmd.char) continue;
      delete this.st.chars[pos];
      const moving = this.ui.slots[pos]?.querySelector('.st-char');
      if (moving) { startLeave(moving, 'fade', pos); setTimeout(() => moving.remove(), 400); }
    }
    const prev = this.st.chars[cmd.pos];
    this.st.chars[cmd.pos] = { char: cmd.char, expr: cmd.expr, flip: !!cmd.flip };
    const el = await charImage(this.project, this.store, cmd.char, cmd.expr, cmd.flip);
    const old = slot.querySelector('.st-char');
    if (prev && prev.char === cmd.char && old) {
      // 同じキャラ → 表情だけ差し替え
      el.classList.add('swap');
      slot.append(el);
      el.offsetWidth; // 再描画させる
      el.classList.add('in');
      setTimeout(() => old.remove(), 220);
    } else {
      old?.remove();
      el.classList.add('enter', 'fx-' + (cmd.effect || 'fade'), 'from-' + cmd.pos);
      slot.append(el);
      el.offsetWidth; // 再描画させる
      el.classList.add('in');
    }
  }

  async hideChar(cmd) {
    delete this.st.chars[cmd.pos];
    const el = this.ui.slots[cmd.pos]?.querySelector('.st-char');
    if (!el) return;
    if (cmd.effect === 'none') { el.remove(); return; }
    startLeave(el, cmd.effect || 'fade', cmd.pos);
    setTimeout(() => el.remove(), 400);
  }

  async changeBg(cmd) {
    this.stopOldSe();
    this.st.bg = cmd.bg;
    const s = await bgStyle(this.project, this.store, cmd.bg);
    await preload(s.url);
    const { bgA, bgB, fx } = this.ui;
    const t = cmd.transition || 'fade';
    // 背景が変わったら前の文章は消す（次の文章で再び出る）。暗転・ホワイトアウトは画面が覆われてから消す
    const hide = () => { if (!cmd.keepText) this.hideMessage(); };
    if (t === 'none') { hide(); applyBg(bgA, s); return; }
    if (t === 'black' || t === 'white') {
      fx.className = 'st-fx cover ' + t;
      await sleep(500);
      hide();
      applyBg(bgA, s);
      await sleep(200);
      await this.uncover(t);
      return;
    }
    hide();
    bgB.style.transition = 'none';
    applyBg(bgB, s);
    bgB.style.opacity = 0;
    bgB.style.transform = t === 'slide' ? 'translateX(100%)' : '';
    bgB.offsetWidth; // 再描画させる
    bgB.style.transition = '';
    bgB.style.opacity = 1;
    bgB.style.transform = '';
    await sleep(t === 'slide' ? 650 : 600);
    applyBg(bgA, s);
    bgB.style.transition = 'none';
    bgB.style.opacity = 0;
  }

  // メッセージ枠・名前欄を隠す（次の文章で再び表示される）
  hideMessage() {
    this.ui.msg.hidden = true;
    this.ui.name.hidden = true;
    this.ui.next.hidden = true;
  }

  // 暗転・ホワイトアウトを戻す。色を残したまま薄くし、消え終わってから色を外す
  async uncover(color) {
    const fx = this.ui.fx;
    fx.className = 'st-fx ' + color;
    await sleep(500);
    if (fx.className === 'st-fx ' + color) fx.className = 'st-fx';
  }

  async effect(kind, cmd = {}) {
    const { root, fx } = this.ui;
    if (kind === 'shake') {
      root.classList.remove('shake'); root.offsetWidth; root.classList.add('shake');
      await sleep(500);
      root.classList.remove('shake');
    } else if (kind === 'flash') {
      fx.className = 'st-fx flash';
      await sleep(450);
      fx.className = 'st-fx';
    } else if (kind === 'blackout' || kind === 'whiteout') {
      const color = kind === 'blackout' ? 'black' : 'white';
      fx.className = 'st-fx cover ' + color;
      await sleep(600);
      if (!cmd.keepText) this.hideMessage();
      await sleep(300);
      await this.uncover(color);
    } else if (kind === 'sepia') {
      this.st.filter = 'sepia'; root.classList.add('sepia');
    } else if (kind === 'normal') {
      this.st.filter = ''; root.classList.remove('sepia');
    }
  }

  async playBgm(id, volume = 0.6) {
    const item = this.project.bgm.find((b) => b.id === id);
    if (!item) { this.bgmEl.pause(); this.bgmEl.dataset.id = ''; return; }
    const url = await this.store.assetUrl(item.asset);
    if (!this.alive) return;
    if (this.bgmEl.dataset.id !== id) {
      this.bgmEl.src = url;
      this.bgmEl.dataset.id = id;
    }
    this.bgmBase = clamp01(volume, 0.6);
    this.applyVolume();
    this.bgmEl.play().catch(() => {});
  }

  // 音量設定を、鳴っている BGM に反映する
  applyVolume() {
    this.bgmEl.volume = (this.bgmBase ?? 0.6) * playerVolume.bgm;
  }

  async playSe(id, volume = 0.9) {
    const item = this.project.se.find((b) => b.id === id);
    if (!item) return;
    const url = await this.store.assetUrl(item.asset);
    if (!this.alive) return;
    const a = new Audio(url);
    a.step = this.step;
    a.volume = clamp01(volume, 0.9) * playerVolume.se;
    this.seEls.add(a);
    a.onended = () => this.seEls.delete(a);
    a.play().catch(() => this.seEls.delete(a));
  }

  // 効果音を止める（fade 秒かけて小さくしてから止める）
  stopSe(test = () => true, fade = 0.4) {
    for (const a of this.seEls) {
      if (!test(a)) continue;
      this.seEls.delete(a);
      if (!fade) { a.pause(); continue; }
      const v0 = a.volume, t0 = performance.now();
      const timer = setInterval(() => {
        const k = 1 - (performance.now() - t0) / (fade * 1000);
        if (k <= 0) { clearInterval(timer); a.pause(); return; }
        a.volume = v0 * k;
      }, 30);
    }
  }

  // シーン移動・背景の切り替え・終了のとき、前の文章より前から鳴っている効果音を止める
  stopOldSe() { this.stopSe((a) => a.step < this.step); }

  // 選択肢を選んだときの決定音
  playChoiceSe(cmd) {
    const v = resolveChoiceSe(this.project, cmd);
    if (v) this.playSe(v, 0.9);
  }

  choose(cmd) {
    this.step++;
    this.markResume();
    const ui = this.ui;
    ui.next.hidden = true;
    if (cmd.prompt) {
      ui.msg.hidden = false;
      ui.name.hidden = true;
      ui.face.hidden = true;
      ui.text.textContent = cmd.prompt;
      this.log.push({ name: '', body: cmd.prompt });
    }
    const opts = cmd.options.filter((o) => o.text);
    if (!opts.length) return Promise.resolve();
    return new Promise((resolve) => {
      this.menu = windowMenu(ui.choices, opts.map((o) => ({ label: o.text, o })), ({ o }) => {
        ui.choices.hidden = true;
        this.menu = null;
        this.playChoiceSe(cmd);
        this.log.push({ name: '', body: '＞ ' + o.text });
        if (o.var) this.st.vars[o.var] = applyOp(this.st.vars[o.var], o.op, o.value);
        if (o.goto) this.goto(o.goto);
        resolve();
      });
      ui.choices.hidden = false;
    });
  }

  async finish(label) {
    this.stopOldSe();
    this.hideMessage();
    this.showOverlay(`<div class="st-end-title">${esc(label)}</div>`, [{ label: 'タイトルへ', act: () => this.opts.onEnd?.() }]);
  }

  error(message) {
    this.showOverlay(`<div class="st-end-msg win">${esc(message)}</div>`, [{ label: 'タイトルへ', act: () => this.opts.onEnd?.() }]);
  }

  showOverlay(html, items) {
    const o = this.ui.overlay;
    o.hidden = false;
    o.innerHTML = `<div class="st-end">${html}<div class="st-cmdwin win"></div></div>`;
    this.menu = windowMenu(o.querySelector('.st-cmdwin'), items, (it) => { this.menu = null; it.act(); });
  }

  // セーブ用：今表示している文章（または選択肢）の行から再開できる状態。
  // その行より後で変わった変数などは含めない（ロード後にもう一度実行されるため）
  snapshot() {
    return JSON.parse(JSON.stringify(this.resume || this.st));
  }
}
