// プレイ画面：タイトル → ゲーム本編

import { Player, buildStage, esc, windowMenu, playerVolume, setVolume } from './engine.js';
import { collectCredits } from './model.js';

const saveKey = (id) => `novel-maker:save:${id}`;
const readSave = (id) => { try { return JSON.parse(localStorage.getItem(saveKey(id))); } catch { return null; } };
const writeSave = (id, data) => { try { localStorage.setItem(saveKey(id), JSON.stringify(data)); return true; } catch { return false; } };

// el に作品を再生する。戻り値は後片付け用の関数
export function mountPlayer(el, project, store, { fromScene, onExit } = {}) {
  el.innerHTML = `<div class="play-wrap"><div class="play-stage"></div></div>`;
  const stageEl = el.querySelector('.play-stage');
  let player = null;
  let titleKeys = null;
  let closeMenu = null;

  // 小窓（ログ・音量・クレジット）やメニューが開いているときのキー操作：Esc・Enter・Space で閉じる。
  // 後ろの文章送りやタイトルのメニューには渡さない
  const panelKeys = (e) => {
    const panel = [...stageEl.querySelectorAll('.st-panel')].pop();
    const menuOpen = stageEl.querySelector('.st-menu-list:not([hidden])');
    if (!panel && !menuOpen) return;
    e.stopImmediatePropagation();
    if (e.key === 'Escape' || e.key === 'Enter' || (e.key === ' ' && document.activeElement?.tagName !== 'INPUT')) {
      e.preventDefault();
      if (panel) panel.remove(); else closeMenu?.();
    }
  };
  window.addEventListener('keydown', panelKeys);

  // タブのアイコン：シーンのアイコン → 作品のアイコン → サイトのアイコン の順に使う
  const iconLink = document.querySelector('link[rel~="icon"]');
  const siteIcon = iconLink?.href || '';
  let iconToken = 0;
  async function setIcon(ref) {
    if (!iconLink) return;
    const token = ++iconToken;
    const url = ref ? await store.assetUrl(ref).catch(() => '') : '';
    if (token === iconToken) iconLink.href = url || siteIcon;
  }
  const sceneIcon = (id) => setIcon(project.scenes.find((s) => s.id === id)?.favicon || project.favicon);

  const cleanup = () => {
    player?.destroy();
    player = null;
    if (titleKeys) window.removeEventListener('keydown', titleKeys);
    titleKeys = null;
  };

  async function title() {
    cleanup();
    setIcon(project.favicon);
    const ui = buildStage(stageEl);
    const cover = project.cover ? await store.assetUrl(project.cover) : '';
    ui.bgA.style.backgroundImage = cover ? `url("${cover}")` : '';
    const save = readSave(project.id);
    const credits = collectCredits(project);
    ui.overlay.hidden = false;
    ui.overlay.classList.add('title');
    ui.overlay.innerHTML = `
      <div class="st-title">
        <h1>${esc(project.title)}</h1>
        ${project.author ? `<div class="st-author">${esc(project.author)}</div>` : ''}
      </div>
      <div class="st-cmdwin win"></div>`;
    const items = [
      { label: 'ニューゲーム', act: () => begin(null) },
      ...(save ? [{ label: 'コンティニュー', act: () => begin(readSave(project.id)) }] : []),
      ...(credits.length || project.author ? [{ label: 'クレジット', act: () => showCredits(ui, credits) }] : []),
      { label: '音量', act: () => showVolume(ui.root) },
      ...(onExit ? [{ label: '終了', act: () => onExit() }] : []),
    ];
    const menu = windowMenu(ui.overlay.querySelector('.st-cmdwin'), items, (it) => it.act());
    titleKeys = (e) => { if (!/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) menu.key(e); };
    window.addEventListener('keydown', titleKeys);
  }

  function showCredits(ui, credits) {
    ui.root.querySelectorAll('.st-panel').forEach((x) => x.remove());
    const box = document.createElement('div');
    box.className = 'st-panel win';
    box.innerHTML = `<div class="st-panel-head">クレジット</div>
      <div class="st-panel-body">
        ${project.author ? `<div class="st-credit-row"><span>制作</span>${esc(project.author)}</div>` : ''}
        ${credits.length ? `<div class="st-credit-row"><span>素材</span>${credits.map(esc).join('<br>')}</div>` : ''}
      </div>
      <div class="st-panel-foot"><button type="button" class="st-item sel">閉じる</button></div>`;
    box.addEventListener('click', (e) => e.stopPropagation());
    box.querySelector('button').onclick = () => box.remove();
    ui.root.append(box);
  }

  // 音量の設定（BGM・効果音）。動かすとすぐ反映し、このブラウザに保存する
  function showVolume(root) {
    root.querySelectorAll('.st-panel').forEach((x) => x.remove());
    const box = document.createElement('div');
    box.className = 'st-panel volume win';
    const row = (kind, label) => `<label class="st-vol-row"><span>${label}</span>
      <input type="range" min="0" max="100" step="5" data-vol="${kind}" value="${Math.round(playerVolume[kind] * 100)}"><output>${Math.round(playerVolume[kind] * 100)}</output></label>`;
    box.innerHTML = `<div class="st-panel-head">音量</div>
      <div class="st-panel-body">${row('bgm', 'BGM')}${row('se', '効果音')}</div>
      <div class="st-panel-foot"><button type="button" class="st-item sel">閉じる</button></div>`;
    box.addEventListener('click', (e) => e.stopPropagation());
    box.addEventListener('input', (e) => {
      const kind = e.target.dataset.vol;
      if (!kind) return;
      setVolume(kind, Number(e.target.value) / 100);
      e.target.nextElementSibling.textContent = e.target.value;
      player?.applyVolume();
    });
    box.querySelector('button').onclick = () => box.remove();
    root.append(box);
  }

  function begin(saved) {
    cleanup();
    player = new Player(stageEl, project, store, { onEnd: title, onScene: sceneIcon });
    addMenu(player);
    if (!saved && fromScene) {
      player.st.scene = fromScene;
      player.run();
    } else {
      player.start(saved);
    }
  }

  function addMenu(p) {
    const menu = document.createElement('div');
    menu.className = 'st-menu';
    menu.innerHTML = `
      <button type="button" class="st-menu-btn" data-act="open" aria-label="メニュー" aria-expanded="false"><span></span><span></span><span></span></button>
      <div class="st-menu-list win" hidden>
        <button data-act="log">ログ</button>
        <button data-act="auto">オート</button>
        <button data-act="save">セーブ</button>
        <button data-act="load">ロード</button>
        <button data-act="volume">音量</button>
        <button data-act="full">全画面</button>
        <button data-act="title">タイトル</button>
      </div>`;
    p.ui.root.append(menu);
    const list = menu.querySelector('.st-menu-list');
    const openBtn = menu.querySelector('.st-menu-btn');
    const setOpen = (on) => { list.hidden = !on; openBtn.setAttribute('aria-expanded', String(on)); };
    closeMenu = () => setOpen(false);
    // メニューが開いているときに画面の他の場所を押したら、閉じるだけにする（文章は進めない）
    p.ui.root.addEventListener('click', (e) => {
      if (!menu.isConnected || list.hidden || menu.contains(e.target)) return;
      setOpen(false);
      e.stopImmediatePropagation();
    }, true);
    const toast = (msg) => {
      const t = document.createElement('div');
      t.className = 'st-toast win';
      t.textContent = msg;
      p.ui.root.append(t);
      setTimeout(() => t.remove(), 1400);
    };
    menu.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      const act = btn?.dataset.act;
      if (!act) return;
      e.stopPropagation();
      btn.blur();
      if (act === 'open') { setOpen(list.hidden); return; }
      setOpen(false);
      if (act === 'log') showLog(p);
      if (act === 'volume') showVolume(p.ui.root);
      if (act === 'auto') {
        p.setAuto(!p.auto);
        btn.classList.toggle('on', p.auto);
        btn.textContent = p.auto ? 'オート（ON）' : 'オート';
        openBtn.classList.toggle('on', p.auto);
      }
      if (act === 'save') toast(writeSave(project.id, p.snapshot()) ? 'セーブしました' : 'セーブできませんでした');
      if (act === 'load') {
        const s = readSave(project.id);
        if (s) begin(s); else toast('セーブデータがありません');
      }
      if (act === 'full') {
        const root = el.querySelector('.play-wrap');
        if (document.fullscreenElement) document.exitFullscreen(); else root.requestFullscreen?.();
      }
      if (act === 'title') title();
    });
  }

  function showLog(p) {
    p.ui.root.querySelectorAll('.st-panel').forEach((x) => x.remove());
    const box = document.createElement('div');
    box.className = 'st-panel log win';
    box.innerHTML = `<div class="st-panel-head">ログ</div>
      <div class="st-panel-body">${p.log.map((l) => `<div class="st-log-row">${l.name ? `<b>${esc(l.name)}</b>` : ''}<div>${esc(l.body)}</div></div>`).join('') || '<div class="st-dim">まだありません</div>'}</div>
      <div class="st-panel-foot"><button type="button" class="st-item sel">閉じる</button></div>`;
    p.ui.root.append(box);
    const body = box.querySelector('.st-panel-body');
    body.scrollTop = body.scrollHeight;
    box.addEventListener('click', (e) => e.stopPropagation());
    box.querySelector('button').onclick = () => box.remove();
  }

  if (fromScene) begin(null); else title();
  return () => {
    cleanup();
    window.removeEventListener('keydown', panelKeys);
    iconToken++;
    if (iconLink) iconLink.href = siteIcon;
  };
}
