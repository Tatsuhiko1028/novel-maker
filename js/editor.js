// エディタ画面

import {
  COMMAND_TYPES, COMMAND_GROUPS, POSITIONS, BG_TRANSITIONS, CHAR_EFFECTS, SCREEN_EFFECTS, COMPARES, VAR_OPS, NAME_COLORS,
  commandMeta, newCommand, newChoiceOption, newScene, newCharacter, describeCommand, uid, collectAssetRefs, collectCredits,
} from './model.js';
import { store, isCloud, prepareImage, prepareAudio, prepareIcon, fmtBytes, exportProject } from './store.js';
import { buildStage, renderStatic, computeState, esc, cropFace } from './engine.js';
import { mountPlayer } from './play.js';
import { MAX_BG_SIDE, MAX_CHAR_SIDE } from './config.js';
import { openDialog, toast, confirmDialog, promptDialog, shareUrl, downloadBlob } from './ui.js';

// 素材を探すときの案内リンク（素材ページへのリンクのみ。ファイルへの直リンクは各サイトの規約で禁止）
const SE_LINKS = [
  ['ボタン・システム音', 'https://soundeffect-lab.info/sound/button/'],
  ['演出・アニメ', 'https://soundeffect-lab.info/sound/anime/'],
  ['生活', 'https://soundeffect-lab.info/sound/various/'],
  ['環境音', 'https://soundeffect-lab.info/sound/environment/'],
  ['戦闘', 'https://soundeffect-lab.info/sound/battle/'],
  ['機械・乗り物', 'https://soundeffect-lab.info/sound/machine/'],
  ['自然・動物', 'https://soundeffect-lab.info/sound/animal/'],
  ['声素材', 'https://soundeffect-lab.info/sound/voice/game.html'],
];

export async function mountEditor(el, gameId, { onExit }) {
  const loaded = await store.get(gameId);
  if (!loaded.isOwner) throw new Error('この作品を編集する権限がありません');
  let P = loaded.project;
  let visibility = loaded.visibility;
  let sceneId = P.startScene;
  let sel = -1; // 選択中の行
  let leftTab = 'scenes';
  let charSel = P.characters[0]?.id || '';
  const undoStack = [];
  const redoStack = [];

  el.innerHTML = `
  <div class="ed">
    <header class="ed-head">
      <button class="tb" data-act="exit">作品一覧</button>
      <span class="sep"></span>
      <input class="ed-title" maxlength="60" aria-label="作品タイトル">
      <span class="ed-status"></span>
      <div class="spacer"></div>
      <button class="tb" data-act="undo" title="Ctrl+Z">元に戻す</button>
      <button class="tb" data-act="redo" title="Ctrl+Shift+Z">やり直す</button>
      <span class="sep"></span>
      <button class="tb" data-act="play-scene">このシーンからテスト</button>
      <button class="tb" data-act="play">最初からテスト</button>
      <span class="sep"></span>
      <button class="tb primary" data-act="share">公開・共有</button>
    </header>
    <div class="ed-body">
      <aside class="ed-left panel">
        <nav class="ed-tabs">
          <button data-tab="scenes">シーン</button>
          <button data-tab="chars">キャラ</button>
          <button data-tab="bgs">背景</button>
          <button data-tab="sounds">サウンド</button>
          <button data-tab="vars">変数</button>
          <button data-tab="settings">作品設定</button>
        </nav>
        <div class="ed-left-body"></div>
      </aside>
      <main class="ed-main">
        <div class="ed-stage-area">
          <div class="ed-stage-wrap">
            <div class="ed-stage"></div>
            <div class="ed-slots">${POSITIONS.map((p) => `<button class="ed-slot" data-pos="${p.id}"><span></span></button>`).join('')}</div>
            <button class="ed-bg-btn" data-act="pick-bg">背景を変更</button>
          </div>
        </div>
        <div class="ed-toolbar">${COMMAND_GROUPS.map((g) => `
          <div class="tg">
            <div class="tg-label">${g.label}</div>
            <div class="tg-btns">${COMMAND_TYPES.filter((c) => c.group === g.id).map((c) => `<button data-add="${c.type}" class="k-${c.group}">${c.label}</button>`).join('')}</div>
          </div>`).join('')}
        </div>
        <div class="ed-list-wrap panel">
          <div class="panel-title"><span class="ed-scene-name"></span><span class="dim ed-scene-info"></span></div>
          <div class="ed-list-head"><span class="no">行</span><span class="kind">種別</span><span class="desc">内容</span></div>
          <ol class="ed-list"></ol>
        </div>
        <form class="ed-quick">
          <select class="ed-quick-speaker" aria-label="話者"></select>
          <textarea class="ed-quick-text" rows="2" placeholder="文章"></textarea>
          <button class="tb primary">追加</button>
        </form>
      </main>
      <aside class="ed-right panel"></aside>
    </div>
  </div>`;

  const $ = (s) => el.querySelector(s);
  const stageUI = buildStage($('.ed-stage'));
  const titleInput = $('.ed-title');
  titleInput.value = P.title;

  /* ---------- 保存と元に戻す ---------- */

  let saveTimer = null;
  let saving = Promise.resolve();
  let dirty = false;
  const status = (t) => ($('.ed-status').textContent = t);
  function scheduleSave() {
    dirty = true;
    status('未保存');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 700);
  }
  function saveNow() {
    clearTimeout(saveTimer);
    dirty = false;
    saving = saving.then(() => store.save(P)).then(
      () => status('保存済み'),
      (e) => { dirty = true; status('保存エラー'); toast('保存できませんでした：' + e.message, 'error'); }
    );
    return saving;
  }
  function snapshot() {
    undoStack.push(JSON.stringify(P));
    if (undoStack.length > 80) undoStack.shift();
    redoStack.length = 0;
  }
  // 構造が変わる操作はこれで包む
  function mutate(fn, { inspector = true } = {}) {
    snapshot();
    fn();
    scheduleSave();
    renderAll({ inspector });
  }
  function restore(json) {
    P = JSON.parse(json);
    if (!P.scenes.find((s) => s.id === sceneId)) sceneId = P.startScene;
    if (!P.characters.find((c) => c.id === charSel)) charSel = P.characters[0]?.id || '';
    sel = Math.min(sel, scene().commands.length - 1);
    titleInput.value = P.title;
    scheduleSave();
    renderAll();
  }
  function undo() { if (!undoStack.length) return; redoStack.push(JSON.stringify(P)); restore(undoStack.pop()); }
  function redo() { if (!redoStack.length) return; undoStack.push(JSON.stringify(P)); restore(redoStack.pop()); }

  // 入力欄：入力し始めたときに1回だけ元に戻す点を作る
  let editingField = null;
  function fieldEdit(target, fn) {
    if (editingField !== target) { snapshot(); editingField = target; }
    fn();
    scheduleSave();
    renderList();
    renderPreview();
  }

  const scene = () => P.scenes.find((s) => s.id === sceneId) || P.scenes[0];
  const cmds = () => scene().commands;
  const selected = () => cmds()[sel];
  // プレビューに使う位置：行を選んでいないときはシーンの最後（新しい行も最後に入るため）
  const previewUpto = () => (sel >= 0 ? sel + 1 : cmds().length);

  /* ---------- 描画 ---------- */

  function renderAll({ inspector = true } = {}) {
    renderLeft();
    renderList();
    renderPreview();
    renderQuickSpeakers();
    if (inspector) renderInspector();
  }

  function renderLeft() {
    el.querySelectorAll('.ed-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === leftTab));
    const body = $('.ed-left-body');
    body.innerHTML = ({ scenes: leftScenes, chars: leftChars, bgs: leftBgs, sounds: leftSounds, vars: leftVars, settings: leftSettings })[leftTab]();
    hydrate(body);
  }


  // 立ち絵の位置のずれの表示（例：右 5 / 上 3 / 0）
  function offsetLabel(v, axis) {
    v = Number(v) || 0;
    if (!v) return '0';
    const dir = axis === 'x' ? (v > 0 ? '右' : '左') : (v > 0 ? '下' : '上');
    return `${dir} ${Math.abs(v)}`;
  }

  function leftScenes() {
    return `
      <div class="sec-head">シーン一覧<button class="tb small" data-act="scene-add">新規</button></div>
      <table class="grid ed-scenes">
        <thead><tr><th class="w-start">開始</th><th>名前</th><th class="num">行数</th><th class="w-tools"></th></tr></thead>
        <tbody>${P.scenes.map((s, i) => `
          <tr class="${s.id === sceneId ? 'on' : ''}" data-scene="${s.id}">
            <td class="w-start"><input type="radio" name="start-scene" data-act="scene-start" ${s.id === P.startScene ? 'checked' : ''} title="最初に再生するシーン"></td>
            <td class="name">${esc(s.name)}</td>
            <td class="num">${s.commands.length}</td>
            <td class="w-tools row-tools">
              <button data-act="scene-up" ${i === 0 ? 'disabled' : ''}>上</button><button data-act="scene-down" ${i === P.scenes.length - 1 ? 'disabled' : ''}>下</button><button data-act="scene-rename">名前</button><button data-act="scene-dup">複製</button><button data-act="scene-del">削除</button>
            </td>
          </tr>`).join('')}</tbody>
      </table>
      <div class="sec-head">タブのアイコン（${esc(scene().name)}）<label class="tb small">選択<input type="file" accept="image/*" data-upload="scene-icon" hidden></label></div>
      ${iconRow(scene().favicon, 'scene-icon-del', '作品のアイコンを使用')}
      ${sceneLinks()}`;
  }

  // タブのアイコンの表示（ref: 画像、del: 解除ボタンの動作、empty: 未設定のときの文）
  function iconRow(ref, del, empty) {
    return ref
      ? `<div class="icon-row"><img class="icon-prev" data-ref="${esc(ref)}" alt=""><button class="lnk danger" data-act="${del}">解除</button></div>`
      : `<p class="note">${empty}</p>`;
  }

  // 今のシーンからどこへ行けるか（分岐の見通し）
  function sceneLinks() {
    const targets = new Set();
    for (const c of cmds()) {
      if (c.type === 'jump' && c.scene) targets.add(c.scene);
      if (c.type === 'if') { if (c.goto) targets.add(c.goto); if (c.elseGoto) targets.add(c.elseGoto); }
      if (c.type === 'choice') c.options.forEach((o) => o.goto && targets.add(o.goto));
    }
    const from = P.scenes.filter((s) => s.id !== sceneId && s.commands.some((c) =>
      (c.type === 'jump' && c.scene === sceneId) || (c.type === 'if' && (c.goto === sceneId || c.elseGoto === sceneId)) ||
      (c.type === 'choice' && c.options.some((o) => o.goto === sceneId))));
    const link = (s) => `<button class="lnk" data-go-scene="${s.id}">${esc(s.name)}</button>`;
    return `<div class="sec-head">分岐（${esc(scene().name)}）</div>
      <dl class="kv">
        <dt>移動元</dt><dd>${from.map(link).join('、') || '<span class="dim">なし</span>'}</dd>
        <dt>移動先</dt><dd>${[...targets].map((id) => P.scenes.find((s) => s.id === id)).filter(Boolean).map(link).join('、') || '<span class="dim">なし</span>'}</dd>
      </dl>`;
  }

  function leftChars() {
    const c = P.characters.find((x) => x.id === charSel);
    const face = c?.face || {};
    return `
      <div class="sec-head">キャラクター<button class="tb small" data-act="char-add">新規</button></div>
      <table class="grid">
        <tbody>${P.characters.map((ch) => `
          <tr class="${ch.id === charSel ? 'on' : ''}" data-char="${ch.id}">
            <td><span class="swatch" style="background:${esc(ch.color)}"></span>${esc(ch.name)}</td>
            <td class="num dim">${ch.expressions.length} 枚</td>
          </tr>`).join('') || '<tr><td class="dim">キャラクターがありません</td></tr>'}</tbody>
      </table>
      ${c ? `
      <div class="sec-head">基本設定</div>
      <div class="form">
        <label class="f"><span>名前</span><input data-cfield="name" value="${esc(c.name)}" maxlength="30"></label>
        <div class="f"><span>名前の色</span><div class="colors">${NAME_COLORS.map((col) => `<button class="color ${col === c.color ? 'on' : ''}" data-set-color="${col}" style="background:${col}" title="${col}"></button>`).join('')}<input type="color" data-cfield="color" value="${esc(c.color)}"></div></div>
        <label class="f"><span>立ち絵の倍率</span><input type="range" min="0.5" max="1.5" step="0.05" data-cfield="scale" value="${c.scale || 1}"><output>${Math.round((c.scale || 1) * 100)}%</output></label>
        <label class="f"><span>立ち絵の横位置</span><input type="range" min="-30" max="30" step="1" data-cfield="offsetX" data-fmt="x" value="${c.offsetX || 0}"><output>${offsetLabel(c.offsetX, 'x')}</output></label>
        <label class="f"><span>立ち絵の縦位置</span><input type="range" min="-30" max="30" step="1" data-cfield="offsetY" data-fmt="y" value="${c.offsetY || 0}"><output>${offsetLabel(c.offsetY, 'y')}</output></label>
      </div>
      <div class="sec-head">立ち絵・表情差分<label class="tb small">ファイルを追加<input type="file" accept="image/*" multiple data-upload="expr" hidden></label></div>
      <div class="assets">${c.expressions.map((e) => `
        <div class="asset" data-expr="${e.id}">
          <div class="asset-img tall"><img data-ref="${esc(e.asset)}" alt=""></div>
          <div class="asset-meta">
            <input data-efield="name" value="${esc(e.name)}" maxlength="20" aria-label="表情名">
            <div class="asset-tools">
              <label class="lnk">顔画像${e.faceAsset ? 'を変更' : 'を個別に設定'}<input type="file" accept="image/*" data-upload="face" hidden></label>
              ${e.faceAsset ? '<button class="lnk" data-act="face-clear">個別設定を解除</button>' : ''}
              <button class="lnk danger" data-act="expr-del">削除</button>
            </div>
          </div>
        </div>`).join('') || '<div class="dim empty">画像がありません</div>'}</div>
      <div class="sec-head">顔グラフィック</div>
      <div class="form">
        <label class="f"><span>表示</span>
          <select data-facefield="mode">
            <option value="crop" ${face.mode === 'crop' ? 'selected' : ''}>立ち絵から切り抜く</option>
            <option value="none" ${face.mode === 'none' ? 'selected' : ''}>表示しない</option>
          </select></label>
        ${face.mode === 'crop' ? `
        <div class="face-edit">
          <canvas class="face-prev" width="96" height="96"></canvas>
          <div class="form">
            <label class="f"><span>横位置</span><input type="range" min="0" max="1" step="0.01" data-facefield="x" value="${face.x}"></label>
            <label class="f"><span>縦位置</span><input type="range" min="0" max="1" step="0.01" data-facefield="y" value="${face.y}"></label>
            <label class="f"><span>範囲</span><input type="range" min="0.1" max="1" step="0.01" data-facefield="size" value="${face.size}"></label>
          </div>
        </div>` : ''}
      </div>
      <div class="sec-foot"><button class="tb small danger" data-act="char-del">このキャラクターを削除</button></div>` : ''}`;
  }

  function leftBgs() {
    return `
      <div class="sec-head">背景<span class="btns"><button class="tb small" data-act="bg-color">単色を追加</button><label class="tb small">ファイルを追加<input type="file" accept="image/*" multiple data-upload="bg" hidden></label></span></div>
      <div class="assets">${P.backgrounds.map((b) => `
        <div class="asset" data-res="backgrounds" data-id="${b.id}">
          <div class="asset-img">${b.asset ? `<img data-ref="${esc(b.asset)}" alt="">` : `<div class="solid" style="background:${esc(b.color || '#000')}"></div>`}</div>
          <div class="asset-meta">
            <input data-rfield="name" value="${esc(b.name)}" maxlength="30" aria-label="名前">
            ${b.asset ? '' : `<input type="color" data-rfield="color" value="${esc(b.color || '#000000')}">`}
            <div class="asset-tools"><button class="lnk danger" data-act="res-del">削除</button></div>
          </div>
        </div>`).join('') || '<div class="dim empty">背景がありません</div>'}</div>
      <div class="sec-head">素材を探す</div>
      <ul class="links">
        <li><a href="https://min-chi.material.jp/" target="_blank" rel="noopener">みんちりえ</a><span class="dim">背景素材</span></li>
      </ul>`;
  }

  function leftSounds() {
    const list = (key, label) => `
      <div class="sec-head">${label}<span class="btns"><label class="tb small">ファイルを追加<input type="file" accept="audio/*" multiple data-upload="${key}" hidden></label></span></div>
      <table class="grid sounds">
        <tbody>${P[key].map((s) => `
          <tr data-res="${key}" data-id="${s.id}">
            <td class="w-play"><button class="tb small" data-act="audio-test">再生</button></td>
            <td><input data-rfield="name" value="${esc(s.name)}" maxlength="30" aria-label="名前"></td>
            <td class="w-del"><button class="lnk danger" data-act="res-del">削除</button></td>
          </tr>`).join('') || '<tr><td class="dim">ありません</td></tr>'}</tbody>
      </table>`;
    return list('bgm', 'BGM・環境音') + list('se', '効果音') + `
      <div class="sec-head">素材を探す（効果音ラボ）</div>
      <ul class="links">${SE_LINKS.map(([l, u]) => `<li><a href="${u}" target="_blank" rel="noopener">${l}</a></li>`).join('')}</ul>`;
  }

  function leftVars() {
    return `
      <div class="sec-head">変数<button class="tb small" data-act="var-add">新規</button></div>
      <table class="grid">
        <thead><tr><th>名前</th><th class="num">初期値</th><th class="w-del"></th></tr></thead>
        <tbody>${P.variables.map((v) => `
          <tr data-var="${v.id}">
            <td><input data-vfield="name" value="${esc(v.name)}" maxlength="20" aria-label="変数名"></td>
            <td class="num"><input type="number" data-vfield="initial" value="${Number(v.initial) || 0}" aria-label="初期値"></td>
            <td class="w-del"><button class="lnk danger" data-act="var-del">削除</button></td>
          </tr>`).join('') || '<tr><td colspan="3" class="dim">変数がありません</td></tr>'}</tbody>
      </table>`;
  }

  function leftSettings() {
    return `
      <div class="sec-head">作品情報</div>
      <div class="form">
        <label class="f"><span>作者名</span><input data-pfield="author" value="${esc(P.author)}" maxlength="40"></label>
        <label class="f"><span>紹介文</span><textarea data-pfield="description" rows="4" maxlength="400">${esc(P.description)}</textarea></label>
        <label class="f"><span>文字送り</span>
          <select data-pfield="textSpeed">
            ${[[0, '瞬間表示'], [15, '速い'], [30, '標準'], [55, '遅い']].map(([v, l]) => `<option value="${v}" ${Number(P.settings.textSpeed) === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select></label>
        <div class="f"><span>選択肢の決定音</span><div class="inline"><select data-pfield="choiceSe">${choiceSeOpts(P.settings.choiceSe)}</select><button class="tb small" data-act="choice-se-test">試聴</button></div></div>
      </div>
      <div class="sec-head">タイトル画像<label class="tb small">選択<input type="file" accept="image/*" data-upload="cover" hidden></label></div>
      ${P.cover ? `<div class="asset"><div class="asset-img"><img data-ref="${esc(P.cover)}" alt=""></div><div class="asset-meta"><div class="asset-tools"><button class="lnk danger" data-act="cover-del">解除</button></div></div></div>` : '<p class="note">未設定</p>'}
      <div class="sec-head">タブのアイコン<label class="tb small">選択<input type="file" accept="image/*" data-upload="favicon" hidden></label></div>
      ${iconRow(P.favicon, 'favicon-del', '未設定')}
      <div class="sec-head">クレジット</div>
      <div class="form"><label class="f"><span>素材の出典</span><textarea data-pfield="credits" rows="4" maxlength="2000" placeholder="例：効果音ラボ&#10;みんちりえ（https://min-chi.material.jp/）">${esc(P.credits || '')}</textarea></label></div>
      <div class="sec-head">データ</div>
      <dl class="kv"><dt>素材容量</dt><dd class="usage">計算中</dd></dl>
      <div class="sec-foot">
        <button class="tb small" data-act="export">作品ファイルを書き出す</button>
        <button class="tb small danger" data-act="delete-game">作品を削除</button>
      </div>`;
  }

  async function updateUsage() {
    const box = el.querySelector('.usage');
    if (!box) return;
    let total = 0;
    const refs = collectAssetRefs(P);
    for (const ref of refs) {
      if (!assetSizes.has(ref)) {
        const b = await store.assetBlob(ref).catch(() => null);
        assetSizes.set(ref, b?.size || 0);
      }
      total += assetSizes.get(ref);
    }
    if (box.isConnected) box.textContent = `${fmtBytes(total)}（${refs.length} ファイル）`;
  }
  const assetSizes = new Map();

  async function drawFacePreview() {
    const cv = el.querySelector('.face-prev');
    const c = P.characters.find((x) => x.id === charSel);
    if (!cv || !c) return;
    const g = cv.getContext('2d');
    g.clearRect(0, 0, cv.width, cv.height);
    // 切り抜き位置の確認用なので、顔画像を個別に設定していても立ち絵から切り抜いて見せる
    const ex = c.expressions.find((x) => x.asset);
    if (!ex) { g.fillStyle = '#555'; g.font = '11px sans-serif'; g.fillText('画像なし', 24, 52); return; }
    try {
      const url = await cropFace(await store.assetUrl(ex.asset), c.face);
      const img = new Image();
      img.onload = () => { g.clearRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0, cv.width, cv.height); };
      img.src = url;
    } catch { /* 読めない画像は無視 */ }
  }

  function renderList() {
    const list = $('.ed-list');
    const s = scene();
    $('.ed-scene-name').textContent = s.name;
    $('.ed-scene-info').textContent = `${s.commands.length} 行${s.id === P.startScene ? '・開始シーン' : ''}`;
    list.innerHTML = s.commands.map((c, i) => {
      const m = commandMeta(c.type);
      return `<li class="ed-row k-${m.group} ${i === sel ? 'on' : ''}" data-i="${i}" draggable="true">
        <span class="no">${i + 1}</span>
        <span class="kind">${m.label}</span>
        <span class="desc">${esc(describeCommand(c, P))}</span>
        <span class="row-tools"><button data-act="row-dup">複製</button><button data-act="row-del">削除</button></span>
      </li>`;
    }).join('') || `<li class="ed-empty">コマンドがありません</li>`;
    list.querySelector('.ed-row.on')?.scrollIntoView({ block: 'nearest' });
  }

  let previewToken = 0;
  async function renderPreview() {
    const token = ++previewToken;
    const st = computeState(P, sceneId, previewUpto());
    const cmd = selected();
    const drawn = await renderStatic(stageUI, P, store, st, cmd?.type === 'text' ? cmd : null, () => token === previewToken);
    if (drawn === false) return;
    el.querySelectorAll('.ed-slot').forEach((b) => {
      const c = st.chars[b.dataset.pos];
      const ch = c && P.characters.find((x) => x.id === c.char);
      const posLabel = POSITIONS.find((p) => p.id === b.dataset.pos).label;
      b.querySelector('span').textContent = ch ? `${posLabel}：${ch.name}（表情変更・消去）` : `${posLabel}：キャラクターを配置`;
    });
  }

  function renderQuickSpeakers() {
    const s = $('.ed-quick-speaker');
    const cur = s.value;
    s.innerHTML = `<option value="">（話者なし）</option>` + P.characters.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
    if ([...s.options].some((o) => o.value === cur)) s.value = cur;
  }

  /* ---------- 右側：プロパティ ---------- */

  const opt = (list, cur, { empty } = {}) =>
    (empty ? `<option value="">${esc(empty)}</option>` : '') +
    list.map((x) => `<option value="${esc(x.id)}" ${x.id === cur ? 'selected' : ''}>${esc(x.label ?? x.name)}</option>`).join('');
  // 決定音の選択肢（inherit: 行の設定で「作品設定に従う」を出す）
  function choiceSeOpts(cur, { inherit = false } = {}) {
    const o = (v, label) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(label)}</option>`;
    return (inherit ? o('inherit', `作品設定に従う（${choiceSeLabel(P.settings.choiceSe)}）`) : '') +
      o('', 'なし') + P.se.map((x) => o(x.id, x.name)).join('');
  }
  function choiceSeLabel(v) {
    return P.se.find((x) => x.id === v)?.name || 'なし';
  }
  function testChoiceSe(v) {
    audioTest?.pause();
    if (v === 'inherit') v = P.settings.choiceSe;
    if (v) testAudio('se', v, 0.9);
  }
  const sceneOpts = (cur, empty) => opt(P.scenes, cur, { empty }) + '<option value="__new">新しいシーンを作成…</option>';
  const posSeg = (cur) => `<div class="seg">${POSITIONS.map((p) => `<button type="button" data-set-pos="${p.id}" class="${p.id === cur ? 'on' : ''}">${p.label}</button>`).join('')}</div>`;
  const noVarsNote = () => P.variables.length ? '' : `<p class="note">変数がありません <button class="lnk" data-act="goto-vars">変数タブで作成</button></p>`;
  const row = (label, control) => `<label class="f"><span>${label}</span>${control}</label>`;

  // 背景の切り替え・暗転のとき、表示中の文章を消すか残すか（初期値は消す）
  function keepTextRow(c) {
    return `<div class="f"><span>表示中の文章</span><div class="seg">${[['0', '消す'], ['1', '残す']].map(([v, l]) => `<button type="button" data-set-keeptext="${v}" class="${(c.keepText ? '1' : '0') === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>`;
  }

  function renderInspector() {
    const box = $('.ed-right');
    const c = selected();
    if (!c) {
      box.innerHTML = `<div class="panel-title">プロパティ</div>
        <div class="pad">
          <div class="sec-head">操作</div>
          <dl class="kv keys">
            <dt>Enter</dt><dd>文章を追加（入力欄）</dd>
            <dt>Ctrl+Z</dt><dd>元に戻す</dd>
            <dt>Ctrl+Shift+Z</dt><dd>やり直す</dd>
            <dt>Delete</dt><dd>選択行を削除</dd>
            <dt>↑ ↓</dt><dd>行の選択を移動</dd>
            <dt>ドラッグ</dt><dd>行の並べ替え</dd>
          </dl>
        </div>`;
      return;
    }
    const m = commandMeta(c.type);
    let f = '';
    switch (c.type) {
      case 'text': {
        const ch = P.characters.find((x) => x.id === c.speaker);
        f = row('話者', `<select data-field="speaker" data-rerender>
              <option value="">（キャラクター以外）</option>
              ${P.characters.map((x) => `<option value="${x.id}" ${x.id === c.speaker ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}
            </select>`) +
          (c.speaker ? row('顔グラフィック', `<select data-field="face">
              <option value="auto" ${(c.face || 'auto') === 'auto' ? 'selected' : ''}>自動（表示中の表情）</option>
              ${(ch?.expressions || []).map((e) => `<option value="${e.id}" ${e.id === c.face ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}
              <option value="none" ${c.face === 'none' ? 'selected' : ''}>表示しない</option>
            </select>`) : row('名前欄', `<input data-field="name" value="${esc(c.name)}" maxlength="30">`)) +
          row('本文', `<textarea data-field="body" rows="6">${esc(c.body)}</textarea>`);
        break;
      }
      case 'show': {
        const ch = P.characters.find((x) => x.id === c.char);
        f = row('キャラクター', `<select data-field="char">${opt(P.characters, c.char, { empty: '（未選択）' })}</select>`) +
          `<div class="f"><span>表情</span><div class="pick">${ch?.expressions.map((e) => `<button type="button" class="pick-item tall ${e.id === c.expr ? 'on' : ''}" data-set-expr="${e.id}"><img data-ref="${esc(e.asset)}" alt=""><span>${esc(e.name)}</span></button>`).join('') || '<span class="dim">キャラタブで画像を追加してください</span>'}</div></div>` +
          `<div class="f"><span>位置</span>${posSeg(c.pos)}</div>` +
          `<div class="f"><span>向き</span><div class="seg">${[['0', '通常'], ['1', '左右反転']].map(([v, l]) => `<button type="button" data-set-flip="${v}" class="${(c.flip ? '1' : '0') === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>` +
          row('表示効果', `<select data-field="effect">${opt(CHAR_EFFECTS, c.effect)}</select>`);
        break;
      }
      case 'hide':
        f = `<div class="f"><span>位置</span>${posSeg(c.pos)}</div>` + row('消去効果', `<select data-field="effect">${opt(CHAR_EFFECTS, c.effect)}</select>`);
        break;
      case 'bg':
        f = `<div class="f"><span>背景</span><div class="pick wide">
            <button type="button" class="pick-item ${!c.bg ? 'on' : ''}" data-set-bg=""><div class="solid" style="background:#000"></div><span>なし</span></button>
            ${P.backgrounds.map((b) => `<button type="button" class="pick-item ${b.id === c.bg ? 'on' : ''}" data-set-bg="${b.id}">${b.asset ? `<img data-ref="${esc(b.asset)}" alt="">` : `<div class="solid" style="background:${esc(b.color || '#000')}"></div>`}<span>${esc(b.name)}</span></button>`).join('')}
          </div></div>` + row('切り替え', `<select data-field="transition">${opt(BG_TRANSITIONS, c.transition)}</select>`) + keepTextRow(c);
        break;
      case 'bgm':
        f = row('曲', `<select data-field="bgm">${opt(P.bgm, c.bgm, { empty: '（停止）' })}</select>`) +
          row('音量', `<input type="range" min="0" max="1" step="0.05" data-field="volume" value="${c.volume ?? 0.6}">`) +
          '<div class="f"><span></span><button class="tb small" data-act="cmd-audio">試聴</button></div>';
        break;
      case 'se':
        f = row('効果音', `<select data-field="se">${opt(P.se, c.se, { empty: '（未選択）' })}</select>`) +
          row('音量', `<input type="range" min="0" max="1" step="0.05" data-field="volume" value="${c.volume ?? 0.9}">`) +
          '<div class="f"><span></span><button class="tb small" data-act="cmd-audio">試聴</button></div>';
        break;
      case 'effect':
        f = row('種類', `<select data-field="kind">${opt(SCREEN_EFFECTS, c.kind)}</select>`) +
          (c.kind === 'blackout' || c.kind === 'whiteout' ? keepTextRow(c) : '') +
          '<div class="f"><span></span><button class="tb small" data-act="test-effect">プレビュー</button></div>';
        break;
      case 'wait':
        f = row('時間（秒）', `<input type="number" min="0" max="30" step="0.1" data-field="ms" data-scale="1000" value="${(c.ms || 0) / 1000}">`);
        break;
      case 'choice':
        f = row('メッセージ', `<input data-field="prompt" value="${esc(c.prompt)}" maxlength="80">`) +
          `<div class="f"><span>決定音</span><div class="inline"><select data-field="se">${choiceSeOpts(c.se ?? 'inherit', { inherit: true })}</select><button class="tb small" data-act="choice-se-test">試聴</button></div></div>` +
          c.options.map((o, i) => `
            <fieldset class="opt" data-opt="${i}">
              <legend>選択肢 ${i + 1}<button class="lnk danger" data-act="opt-del" ${c.options.length <= 1 ? 'disabled' : ''}>削除</button></legend>
              <label class="f"><span>表示文</span><input data-ofield="text" value="${esc(o.text)}" maxlength="60"></label>
              <label class="f"><span>移動先</span><select data-ofield="goto">${sceneOpts(o.goto, '（次の行へ進む）')}</select></label>
              <label class="f"><span>変数</span><select data-ofield="var">${opt(P.variables, o.var, { empty: '（変更しない）' })}</select></label>
              ${o.var ? `<div class="f"><span></span><div class="inline"><select data-ofield="op">${opt(VAR_OPS, o.op)}</select><input type="number" data-ofield="value" value="${Number(o.value) || 0}"></div></div>` : ''}
            </fieldset>`).join('') +
          `<div class="f"><span></span><button class="tb small" data-act="opt-add" ${c.options.length >= 6 ? 'disabled' : ''}>選択肢を追加</button></div>` + noVarsNote();
        break;
      case 'if':
        f = noVarsNote() +
          row('変数', `<select data-field="var">${opt(P.variables, c.var, { empty: '（未選択）' })}</select>`) +
          `<div class="f"><span>条件</span><div class="inline"><select data-field="cmp">${opt(COMPARES, c.cmp)}</select><input type="number" data-field="value" value="${Number(c.value) || 0}"></div></div>` +
          row('成立時', `<select data-field="goto">${sceneOpts(c.goto, '（次の行へ進む）')}</select>`) +
          row('不成立時', `<select data-field="elseGoto">${sceneOpts(c.elseGoto, '（次の行へ進む）')}</select>`);
        break;
      case 'setvar':
        f = noVarsNote() +
          row('変数', `<select data-field="var">${opt(P.variables, c.var, { empty: '（未選択）' })}</select>`) +
          `<div class="f"><span>操作</span><div class="inline"><select data-field="op">${opt(VAR_OPS, c.op)}</select><input type="number" data-field="value" value="${Number(c.value) || 0}"></div></div>`;
        break;
      case 'jump':
        f = row('移動先', `<select data-field="scene">${sceneOpts(c.scene, '（未選択）')}</select>`) +
          (c.scene ? `<div class="f"><span></span><button class="tb small" data-go-scene="${c.scene}">移動先を開く</button></div>` : '');
        break;
      case 'end':
        f = row('表示文字', `<input data-field="label" value="${esc(c.label)}" maxlength="40" placeholder="例：GOOD END">`);
        break;
    }
    box.innerHTML = `<div class="panel-title">${m.label}<span class="dim">${sel + 1} 行目</span></div>
      <div class="pad"><div class="form">${f}</div></div>
      <div class="sec-foot pad">
        <button class="tb small" data-act="row-up" ${sel === 0 ? 'disabled' : ''}>上へ</button>
        <button class="tb small" data-act="row-down" ${sel >= cmds().length - 1 ? 'disabled' : ''}>下へ</button>
        <button class="tb small danger" data-act="row-del">削除</button>
      </div>`;
    hydrate(box);
  }

  /* ---------- 画像の読み込み（非同期でURLを差し込む） ---------- */

  function hydrate(root) {
    root.querySelectorAll('img[data-ref]').forEach(async (img) => {
      const ref = img.dataset.ref;
      if (ref) img.src = await store.assetUrl(ref);
    });
    if (root.querySelector('.usage')) updateUsage();
    if (root.querySelector('.face-prev')) drawFacePreview();
  }

  /* ---------- 操作 ---------- */

  function insert(cmd) {
    mutate(() => {
      const at = sel >= 0 ? sel + 1 : cmds().length;
      cmds().splice(at, 0, cmd);
      sel = at;
    });
  }

  function select(i) {
    sel = i;
    editingField = null;
    renderList();
    renderPreview();
    renderInspector();
  }

  function openScene(id) {
    sceneId = id;
    sel = -1;
    editingField = null;
    renderAll();
  }

  // 新しいシーンを作る（名前を聞く）。作ったシーンを返す。P にはまだ入れない
  async function askNewScene() {
    const name = await promptDialog('新しいシーンの名前', `シーン${P.scenes.length + 1}`);
    return name ? newScene(name) : null;
  }

  async function uploadFiles(kind, files, target) {
    const list = [...files];
    if (!list.length) return;
    status(`アップロード中 0/${list.length}`);
    const added = [];
    for (const [i, file] of list.entries()) {
      try {
        const blob = kind === 'bgm' || kind === 'se' ? prepareAudio(file)
          : kind === 'favicon' || kind === 'scene-icon' ? await prepareIcon(file)
          : await prepareImage(file, kind === 'bg' || kind === 'cover' ? MAX_BG_SIDE : kind === 'face' ? 512 : MAX_CHAR_SIDE);
        const { ref, size } = await store.uploadAsset(blob, file.name);
        assetSizes.set(ref, size);
        added.push({ ref, name: file.name.replace(/\.[^.]+$/, '').slice(0, 30) });
      } catch (e) {
        toast(`${file.name}：${e.message}`, 'error');
      }
      status(`アップロード中 ${i + 1}/${list.length}`);
    }
    if (!added.length) { status(''); return; }
    mutate(() => {
      if (kind === 'expr') {
        const c = P.characters.find((x) => x.id === charSel);
        for (const a of added) c.expressions.push({ id: uid('e_'), name: a.name || '通常', asset: a.ref, source: '' });
      } else if (kind === 'face') {
        const c = P.characters.find((x) => x.id === charSel);
        const ex = c.expressions.find((x) => x.id === target);
        if (ex) ex.faceAsset = added[0].ref;
      } else if (kind === 'bg') {
        for (const a of added) P.backgrounds.push({ id: uid('b_'), name: a.name, asset: a.ref, source: '' });
      } else if (kind === 'bgm' || kind === 'se') {
        for (const a of added) P[kind].push({ id: uid(kind + '_'), name: a.name, asset: a.ref, source: '' });
      } else if (kind === 'cover') {
        P.cover = added[0].ref;
      } else if (kind === 'favicon') {
        P.favicon = added[0].ref;
      } else if (kind === 'scene-icon') {
        scene().favicon = added[0].ref;
      }
    });
    toast(`${added.length} 件追加しました`);
  }

  let audioTest = null;
  async function testAudio(listKey, id, volume = 0.8) {
    audioTest?.pause();
    const item = P[listKey].find((x) => x.id === id);
    if (!item) return;
    audioTest = new Audio(await store.assetUrl(item.asset));
    audioTest.volume = volume;
    audioTest.play().catch(() => toast('再生できませんでした', 'error'));
    setTimeout(() => audioTest?.pause(), 8000);
  }

  // 使われている素材を消すときの確認用
  function usageCount(test) {
    let n = 0;
    for (const s of P.scenes) for (const c of s.commands) if (test(c)) n++;
    return n;
  }

  async function slotPicker(pos) {
    const st = computeState(P, sceneId, previewUpto());
    const cur = st.chars[pos];
    const posLabel = POSITIONS.find((p) => p.id === pos).label;
    if (!P.characters.length) {
      toast('キャラクターがありません');
      leftTab = 'chars'; renderLeft();
      return;
    }
    const d = openDialog(`キャラクターを配置（${posLabel}）`, `
      ${P.characters.map((ch) => `
        <div class="sec-head">${esc(ch.name)}</div>
        <div class="pick">${ch.expressions.map((e) => `<button class="pick-item tall ${cur?.char === ch.id && cur?.expr === e.id ? 'on' : ''}" data-ch="${ch.id}" data-ex="${e.id}"><img data-ref="${esc(e.asset)}" alt=""><span>${esc(e.name)}</span></button>`).join('') ||
          `<button class="pick-item tall" data-ch="${ch.id}" data-ex=""><div class="solid"></div><span>画像なし</span></button>`}</div>`).join('')}
      ${cur ? '<div class="dlg-foot"><button class="tb danger" data-hide>このキャラクターを消去</button></div>' : ''}`);
    hydrate(d.body);
    d.body.addEventListener('click', (e) => {
      const t = e.target.closest('[data-ch],[data-hide]');
      if (!t) return;
      const cmd = t.hasAttribute('data-hide')
        ? { ...newCommand('hide', P), pos }
        : { ...newCommand('show', P), char: t.dataset.ch, expr: t.dataset.ex, pos, flip: cur?.char === t.dataset.ch ? !!cur.flip : false };
      d.close();
      insert(cmd);
    });
  }

  function bgPicker() {
    const d = openDialog('背景を変更', P.backgrounds.length ? `
      <div class="pick wide">${P.backgrounds.map((b) => `<button class="pick-item" data-bg="${b.id}">${b.asset ? `<img data-ref="${esc(b.asset)}" alt="">` : `<div class="solid" style="background:${esc(b.color || '#000')}"></div>`}<span>${esc(b.name)}</span></button>`).join('')}</div>` :
      '<p class="note">背景がありません</p>');
    hydrate(d.body);
    d.body.addEventListener('click', (e) => {
      const t = e.target.closest('[data-bg]');
      if (!t) return;
      d.close();
      insert({ ...newCommand('bg', P), bg: t.dataset.bg });
    });
  }

  function testPlay(fromScene) {
    saveNow();
    const d = openDialog('テストプレイ', '<div class="test-play"></div>', { wide: true });
    const stop = mountPlayer(d.body.querySelector('.test-play'), JSON.parse(JSON.stringify(P)), store, { fromScene, onExit: () => d.close() });
    d.onClose(stop);
  }

  async function shareDialog() {
    await saveNow();
    if (!isCloud) {
      const d = openDialog('公開・共有', `
        <div class="dlg-foot"><button class="tb primary" data-act="export">作品ファイルを書き出す</button></div>`);
      d.body.querySelector('[data-act=export]').onclick = doExport;
      return;
    }
    const url = shareUrl(P.id);
    const d = openDialog('公開・共有', `

      <div class="form">
        <label class="f"><span>公開範囲</span>
          <select class="vis">
            <option value="private" ${visibility === 'private' ? 'selected' : ''}>非公開</option>
            <option value="unlisted" ${visibility === 'unlisted' ? 'selected' : ''}>限定公開</option>
            <option value="public" ${visibility === 'public' ? 'selected' : ''}>公開</option>
          </select></label>
        <div class="f share-url" ${visibility === 'private' ? 'hidden' : ''}><span>URL</span><div class="inline"><input readonly value="${esc(url)}"><button class="tb" data-act="copy">コピー</button></div></div>
      </div>`);
    const vis = d.body.querySelector('.vis');
    vis.onchange = async () => {
      try {
        await store.setVisibility(P.id, vis.value);
        visibility = vis.value;
        d.body.querySelector('.share-url').hidden = visibility === 'private';
        toast('公開範囲を変更しました');
      } catch (e) {
        vis.value = visibility;
        toast('変更できませんでした：' + e.message, 'error');
      }
    };
    d.body.querySelector('[data-act=copy]').onclick = () => {
      navigator.clipboard.writeText(url).then(() => toast('URLをコピーしました'));
    };
  }

  async function doExport() {
    status('書き出し中');
    try {
      const blob = await exportProject(P);
      downloadBlob(blob, `${P.title || 'novel'}.novel.json`);
      status('書き出し完了');
    } catch (e) {
      toast('書き出せませんでした：' + e.message, 'error');
    }
  }

  /* ---------- イベント ---------- */

  titleInput.addEventListener('input', () => fieldEdit(titleInput, () => (P.title = titleInput.value)));

  el.querySelector('.ed-tabs').addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab]');
    if (t) { leftTab = t.dataset.tab; renderLeft(); }
  });

  el.querySelector('.ed-toolbar').addEventListener('click', (e) => {
    const t = e.target.closest('[data-add]');
    if (t) insert(newCommand(t.dataset.add, P));
  });

  el.querySelectorAll('.ed-slot').forEach((b) => (b.onclick = () => slotPicker(b.dataset.pos)));

  // 一覧のクリック・ドラッグ並べかえ
  const list = $('.ed-list');
  list.addEventListener('click', (e) => {
    const r = e.target.closest('.ed-row');
    if (!r) return;
    const i = Number(r.dataset.i);
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'row-del') { mutate(() => { cmds().splice(i, 1); sel = Math.min(sel, cmds().length - 1); }); return; }
    if (act === 'row-dup') { mutate(() => { cmds().splice(i + 1, 0, { ...structuredClone(cmds()[i]), id: uid('c_') }); sel = i + 1; }); return; }
    select(i);
  });
  let dragFrom = -1;
  list.addEventListener('dragstart', (e) => {
    const r = e.target.closest('.ed-row');
    if (!r) return;
    dragFrom = Number(r.dataset.i);
    e.dataTransfer.effectAllowed = 'move';
  });
  list.addEventListener('dragover', (e) => {
    const r = e.target.closest('.ed-row');
    if (!r || dragFrom < 0) return;
    e.preventDefault();
    list.querySelectorAll('.drop').forEach((x) => x.classList.remove('drop'));
    r.classList.add('drop');
  });
  list.addEventListener('drop', (e) => {
    const r = e.target.closest('.ed-row');
    if (!r || dragFrom < 0) return;
    e.preventDefault();
    const to = Number(r.dataset.i);
    const from = dragFrom;
    dragFrom = -1;
    if (from === to) { renderList(); return; }
    mutate(() => { const [c] = cmds().splice(from, 1); cmds().splice(to, 0, c); sel = to; });
  });
  list.addEventListener('dragend', () => { dragFrom = -1; list.querySelectorAll('.drop').forEach((x) => x.classList.remove('drop')); });

  // 文章の入力欄
  const quick = $('.ed-quick');
  const quickText = $('.ed-quick-text');
  quick.addEventListener('submit', (e) => {
    e.preventDefault();
    const body = quickText.value.trim();
    if (!body) return;
    insert({ ...newCommand('text', P), speaker: $('.ed-quick-speaker').value, body });
    quickText.value = '';
    quickText.focus();
  });
  quickText.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); quick.requestSubmit(); }
  });

  // 右側のプロパティ
  const right = $('.ed-right');
  right.addEventListener('input', (e) => {
    const t = e.target;
    const c = selected();
    if (!c) return;
    if (t.dataset.field && t.tagName !== 'SELECT') {
      fieldEdit(t, () => {
        let v = t.value;
        if (t.type === 'number' || t.type === 'range') v = Number(v) * (Number(t.dataset.scale) || 1);
        c[t.dataset.field] = v;
      });
    } else if (t.dataset.ofield && t.tagName !== 'SELECT') {
      const o = c.options[Number(t.closest('[data-opt]').dataset.opt)];
      fieldEdit(t, () => (o[t.dataset.ofield] = t.type === 'number' ? Number(t.value) : t.value));
    }
  });
  right.addEventListener('change', async (e) => {
    const t = e.target;
    const c = selected();
    if (!c || t.tagName !== 'SELECT') return;
    let v = t.value;
    let created = null;
    if (v === '__new') {
      created = await askNewScene();
      if (!created) { renderInspector(); return; }
      v = created.id;
    }
    const addCreated = () => created && P.scenes.push(created);
    if (t.dataset.field) {
      mutate(() => {
        addCreated();
        c[t.dataset.field] = v;
        if (t.dataset.field === 'char') c.expr = P.characters.find((x) => x.id === v)?.expressions[0]?.id || '';
        if (t.dataset.field === 'speaker') c.face = 'auto';
      });
    } else if (t.dataset.ofield) {
      const o = c.options[Number(t.closest('[data-opt]').dataset.opt)];
      mutate(() => { addCreated(); o[t.dataset.ofield] = v; });
    }
  });
  right.addEventListener('focusout', () => (editingField = null));
  right.addEventListener('click', (e) => {
    const c = selected();
    const t = e.target.closest('[data-set-pos],[data-set-flip],[data-set-keeptext],[data-set-expr],[data-set-bg],[data-act],[data-go-scene]');
    if (!t || !c) return;
    e.preventDefault();
    if (t.dataset.setPos) mutate(() => (c.pos = t.dataset.setPos));
    else if (t.dataset.setFlip !== undefined) mutate(() => (c.flip = t.dataset.setFlip === '1'));
    else if (t.dataset.setKeeptext !== undefined) mutate(() => { if (t.dataset.setKeeptext === '1') c.keepText = true; else delete c.keepText; });
    else if (t.dataset.setExpr !== undefined) mutate(() => (c.expr = t.dataset.setExpr));
    else if (t.dataset.setBg !== undefined) mutate(() => (c.bg = t.dataset.setBg));
    else if (t.dataset.goScene) openScene(t.dataset.goScene);
    else {
      const act = t.dataset.act;
      if (act === 'opt-add') mutate(() => c.options.push(newChoiceOption()));
      if (act === 'opt-del') mutate(() => c.options.splice(Number(t.closest('[data-opt]').dataset.opt), 1));
      if (act === 'row-del') mutate(() => { cmds().splice(sel, 1); sel = Math.min(sel, cmds().length - 1); });
      if (act === 'row-up' && sel > 0) mutate(() => { const [x] = cmds().splice(sel, 1); cmds().splice(--sel, 0, x); });
      if (act === 'row-down' && sel < cmds().length - 1) mutate(() => { const [x] = cmds().splice(sel, 1); cmds().splice(++sel, 0, x); });
      if (act === 'choice-se-test') { testChoiceSe(t.parentElement.querySelector('select').value); return; }
      if (act === 'cmd-audio') testAudio(c.type, c[c.type], Number(c.volume) || 0.8);
      if (act === 'goto-vars') { leftTab = 'vars'; renderLeft(); }
      if (act === 'test-effect') {
        const root = stageUI.root;
        if (c.kind === 'shake') { root.classList.remove('shake'); root.offsetWidth; root.classList.add('shake'); }
        else if (c.kind === 'flash' || c.kind === 'blackout' || c.kind === 'whiteout') {
          const fx = stageUI.fx;
          clearTimeout(fx.timer);
          if (c.kind === 'flash') {
            fx.className = 'st-fx flash';
            fx.timer = setTimeout(() => (fx.className = 'st-fx'), 450);
          } else {
            // 本番と同じく、覆ってから色を残したまま薄くする
            const color = c.kind === 'blackout' ? 'black' : 'white';
            fx.className = 'st-fx cover ' + color;
            fx.timer = setTimeout(() => {
              fx.className = 'st-fx ' + color;
              fx.timer = setTimeout(() => (fx.className = 'st-fx'), 500);
            }, 900);
          }
        }
      }
    }
  });

  // 左側
  const left = $('.ed-left-body');
  const curChar = () => P.characters.find((x) => x.id === charSel);
  left.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-act],[data-scene],[data-char],[data-go-scene],[data-set-color]');
    if (!t) return;
    const act = t.dataset.act;
    const tr = t.closest('[data-scene]');
    if (act === 'scene-add') {
      const s = await askNewScene();
      if (s) mutate(() => { P.scenes.push(s); sceneId = s.id; sel = -1; });
      return;
    }
    if (act === 'scene-start') { mutate(() => (P.startScene = tr.dataset.scene)); return; }
    if (act === 'scene-up' || act === 'scene-down') {
      const i = P.scenes.findIndex((s) => s.id === tr.dataset.scene);
      const j = act === 'scene-up' ? i - 1 : i + 1;
      mutate(() => ([P.scenes[i], P.scenes[j]] = [P.scenes[j], P.scenes[i]]));
      return;
    }
    if (act === 'scene-rename') {
      const s = P.scenes.find((x) => x.id === tr.dataset.scene);
      const name = await promptDialog('シーン名', s.name);
      if (name) mutate(() => (s.name = name));
      return;
    }
    if (act === 'scene-dup') {
      const i = P.scenes.findIndex((x) => x.id === tr.dataset.scene);
      const copy = structuredClone(P.scenes[i]);
      copy.id = uid('s_');
      copy.name = `${P.scenes[i].name}のコピー`.slice(0, 40);
      for (const c of copy.commands) {
        c.id = uid('c_');
        if (c.type === 'choice') for (const o of c.options) o.id = uid('o_');
      }
      mutate(() => { P.scenes.splice(i + 1, 0, copy); sceneId = copy.id; sel = -1; });
      return;
    }
    if (act === 'scene-del') {
      if (P.scenes.length <= 1) { toast('シーンは1つ以上必要です'); return; }
      const s = P.scenes.find((x) => x.id === tr.dataset.scene);
      const refs = usageCount((x) => (x.type === 'jump' && x.scene === s.id) || (x.type === 'if' && (x.goto === s.id || x.elseGoto === s.id)) ||
        (x.type === 'choice' && x.options.some((o) => o.goto === s.id)));
      if (!(await confirmDialog(`シーン「${s.name}」（${s.commands.length} 行）を削除しますか？${refs ? `\n${refs} 行の移動先になっています（該当行は未設定になります）。` : ''}`, { danger: true, ok: '削除' }))) return;
      mutate(() => {
        P.scenes = P.scenes.filter((x) => x.id !== s.id);
        if (P.startScene === s.id) P.startScene = P.scenes[0].id;
        if (sceneId === s.id) { sceneId = P.startScene; sel = -1; }
      });
      return;
    }
    if (t.dataset.goScene) { openScene(t.dataset.goScene); return; }
    if (tr && !act) { openScene(tr.dataset.scene); return; }

    if (act === 'char-add') {
      const name = await promptDialog('キャラクター名', '');
      if (!name) return;
      const c = newCharacter(name, P.characters.length);
      mutate(() => { P.characters.push(c); charSel = c.id; });
      return;
    }
    if (t.dataset.setColor) { const c = curChar(); mutate(() => (c.color = t.dataset.setColor)); return; }
    if (t.dataset.char && !act) { charSel = t.dataset.char; renderLeft(); return; }
    if (act === 'char-del') {
      const c = curChar();
      const used = usageCount((x) => (x.type === 'show' && x.char === c.id) || (x.type === 'text' && x.speaker === c.id));
      if (!(await confirmDialog(`「${c.name}」を削除しますか？${used ? `\n${used} 行で使用されています（該当行は未設定になります）。` : ''}`, { danger: true, ok: '削除' }))) return;
      mutate(() => { P.characters = P.characters.filter((x) => x.id !== c.id); charSel = P.characters[0]?.id || ''; });
      return;
    }
    if (act === 'expr-del' || act === 'face-clear') {
      const c = curChar();
      const id = t.closest('[data-expr]').dataset.expr;
      if (act === 'face-clear') { mutate(() => { delete c.expressions.find((x) => x.id === id).faceAsset; }); return; }
      const used = usageCount((x) => x.type === 'show' && x.expr === id);
      if (used && !(await confirmDialog(`この表情は ${used} 行で使用されています。削除しますか？`, { danger: true, ok: '削除' }))) return;
      mutate(() => (c.expressions = c.expressions.filter((x) => x.id !== id)));
      return;
    }
    if (act === 'res-del') {
      const box = t.closest('[data-res]');
      const key = box.dataset.res, id = box.dataset.id;
      const field = key === 'backgrounds' ? 'bg' : key;
      const used = usageCount((x) => x[field] === id);
      if (used && !(await confirmDialog(`${used} 行で使用されています。削除しますか？`, { danger: true, ok: '削除' }))) return;
      mutate(() => (P[key] = P[key].filter((x) => x.id !== id)));
      return;
    }
    if (act === 'choice-se-test') { testChoiceSe(t.parentElement.querySelector('select').value); return; }
    if (act === 'bg-color') {
      mutate(() => P.backgrounds.push({ id: uid('b_'), name: `単色${P.backgrounds.length + 1}`, asset: '', color: '#000000' }));
      return;
    }
    if (act === 'audio-test') { const box = t.closest('[data-res]'); testAudio(box.dataset.res, box.dataset.id); return; }
    if (act === 'var-add') {
      mutate(() => P.variables.push({ id: uid('v_'), name: `変数${P.variables.length + 1}`, initial: 0 }));
      return;
    }
    if (act === 'var-del') {
      const id = t.closest('[data-var]').dataset.var;
      const used = usageCount((x) => x.var === id || (x.type === 'choice' && x.options.some((o) => o.var === id)));
      if (used && !(await confirmDialog(`この変数は ${used} 行で使用されています。削除しますか？`, { danger: true, ok: '削除' }))) return;
      mutate(() => (P.variables = P.variables.filter((x) => x.id !== id)));
      return;
    }
    if (act === 'cover-del') { mutate(() => (P.cover = '')); return; }
    if (act === 'favicon-del') { mutate(() => (P.favicon = '')); return; }
    if (act === 'scene-icon-del') { mutate(() => { delete scene().favicon; }); return; }
    if (act === 'export') { doExport(); return; }
    if (act === 'delete-game') {
      if (!(await confirmDialog(`作品「${P.title}」を削除しますか？\n素材も削除され、元に戻せません。`, { danger: true, ok: '削除' }))) return;
      clearTimeout(saveTimer);
      await saving;
      await store.remove(P.id);
      toast('削除しました');
      onExit();
    }
  });
  left.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.upload) {
      uploadFiles(t.dataset.upload, t.files, t.closest('[data-expr]')?.dataset.expr);
      t.value = '';
      return;
    }
    if (t.tagName !== 'SELECT') return;
    if (t.dataset.pfield === 'choiceSe') { mutate(() => (P.settings.choiceSe = t.value), { inspector: false }); return; }
    if (t.dataset.pfield === 'textSpeed') { mutate(() => (P.settings.textSpeed = Number(t.value)), { inspector: false }); return; }
    if (t.dataset.facefield === 'mode') { const c = curChar(); mutate(() => (c.face.mode = t.value), { inspector: false }); return; }
    if (t.dataset.efield) {
      const ex = curChar().expressions.find((x) => x.id === t.closest('[data-expr]').dataset.expr);
      mutate(() => (ex[t.dataset.efield] = t.value), { inspector: false });
      return;
    }
    if (t.dataset.rfield) {
      const box = t.closest('[data-res]');
      const item = P[box.dataset.res].find((x) => x.id === box.dataset.id);
      mutate(() => (item[t.dataset.rfield] = t.value), { inspector: false });
    }
  });
  left.addEventListener('input', (e) => {
    const t = e.target;
    if (t.tagName === 'SELECT') return;
    if (t.dataset.cfield) {
      const c = curChar();
      fieldEdit(t, () => (c[t.dataset.cfield] = t.type === 'range' ? Number(t.value) : t.value));
      if (t.type === 'range') t.nextElementSibling.textContent = t.dataset.fmt ? offsetLabel(Number(t.value), t.dataset.fmt) : Math.round(Number(t.value) * 100) + '%';
      renderQuickSpeakers();
    } else if (t.dataset.facefield) {
      const c = curChar();
      fieldEdit(t, () => (c.face[t.dataset.facefield] = Number(t.value)));
      drawFacePreview();
    } else if (t.dataset.efield) {
      const ex = curChar().expressions.find((x) => x.id === t.closest('[data-expr]').dataset.expr);
      fieldEdit(t, () => (ex[t.dataset.efield] = t.value));
    } else if (t.dataset.rfield) {
      const box = t.closest('[data-res]');
      const item = P[box.dataset.res].find((x) => x.id === box.dataset.id);
      fieldEdit(t, () => (item[t.dataset.rfield] = t.value));
      if (t.type === 'color') { const sw = box.querySelector('.solid'); if (sw) sw.style.background = t.value; }
    } else if (t.dataset.vfield) {
      const v = P.variables.find((x) => x.id === t.closest('[data-var]').dataset.var);
      fieldEdit(t, () => (v[t.dataset.vfield] = t.type === 'number' ? Number(t.value) : t.value));
    } else if (t.dataset.pfield) {
      fieldEdit(t, () => (P[t.dataset.pfield] = t.value));
    }
  });
  left.addEventListener('focusout', (e) => {
    editingField = null;
    // 名前の変更を一覧に反映（別の入力欄へ移るときは描き直さない）
    if ((e.target.dataset.cfield === 'name' || e.target.dataset.vfield === 'name') && !left.contains(e.relatedTarget)) renderLeft();
  });

  // ヘッダー
  el.querySelector('.ed-head').addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'exit') { await saveNow(); onExit(); }
    if (act === 'undo') undo();
    if (act === 'redo') redo();
    if (act === 'play') testPlay(null);
    if (act === 'play-scene') testPlay(sceneId);
    if (act === 'share') shareDialog();
  });
  el.querySelector('[data-act=pick-bg]').onclick = bgPicker;

  // キーボード
  const onKey = (e) => {
    if (document.querySelector('dialog[open]')) return;
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); saveNow(); return; }
    if (typing) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel >= 0) { e.preventDefault(); mutate(() => { cmds().splice(sel, 1); sel = Math.min(sel, cmds().length - 1); }); }
    if (e.key === 'ArrowDown' && sel < cmds().length - 1) { e.preventDefault(); select(sel + 1); }
    if (e.key === 'ArrowUp' && sel > 0) { e.preventDefault(); select(sel - 1); }
  };
  window.addEventListener('keydown', onKey);
  const onUnload = (e) => { if (dirty) { saveNow(); e.preventDefault(); } };
  window.addEventListener('beforeunload', onUnload);

  renderAll();
  status('');

  return () => {
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('beforeunload', onUnload);
    audioTest?.pause();
    if (dirty) saveNow();
  };
}
