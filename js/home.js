// トップ画面：作品の管理

import { store, isCloud, importProject, exportProject, listLocalLeftovers, moveLocalToCloud } from './store.js';
import { newProject } from './model.js';
import { esc } from './engine.js';
import { toast, confirmDialog, downloadBlob, shareUrl, openDialog } from './ui.js';
import { createSampleProject } from './sample.js';

const fmtDate = (t) => new Date(t).toLocaleString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const VIS = { local: 'ローカル', private: '非公開', unlisted: '限定公開', public: '公開' };

export async function mountHome(el, { go }) {
  const user = await store.user().catch(() => null);
  const needLogin = isCloud && !user;
  el.innerHTML = `
  <div class="home">
    <header class="app-head">
      <div class="brand">Novel Maker</div>
      <nav class="app-nav"><span class="on">作品</span></nav>
      <div class="spacer"></div>
      <span class="dim">${isCloud ? 'クラウド保存' : 'ブラウザ内保存'}</span>
      ${isCloud && user ? `<span class="sep"></span><span class="dim">${esc(user.email)}</span><button class="tb" data-act="password">パスワード変更</button><button class="tb" data-act="logout">ログアウト</button>` : ''}
    </header>
    <main class="home-main">
      ${needLogin ? `
      <section class="panel">
        <div class="panel-title">ログイン</div>
        <div class="pad">
          <p class="note">作品を作成するにはログインします。はじめての人は、メールアドレスとパスワード（6文字以上）を入れて「新規登録」を押してください。作品を遊ぶだけならログインは不要です。</p>
          <form class="login">
            <div class="form">
              <label class="f"><span>メールアドレス</span><input type="email" name="email" required autocomplete="email"></label>
              <label class="f"><span>パスワード</span><input type="password" name="password" required minlength="6" autocomplete="current-password"></label>
            </div>
            <div class="dlg-foot"><button type="submit" class="tb" value="signup">新規登録</button><button type="submit" class="tb primary" value="signin">ログイン</button></div>
          </form>
          <p class="note">パスワードを忘れた場合は、サイトの管理者に連絡してください。</p>
        </div>
      </section>` : `
      <section class="panel">
        <div class="panel-title">
          自分の作品
          <div class="spacer"></div>
          <label class="tb">ファイルから読み込む<input type="file" accept=".json,application/json" data-act="import" hidden></label>
          <button class="tb" data-act="sample">構成サンプルを作成</button>
          <button class="tb primary" data-act="new">新規作成</button>
        </div>
        ${!isCloud ? '<div class="banner">ブラウザ内保存モード：作品はこのブラウザにのみ保存されます。ブラウザのデータを削除すると作品も消えるため、定期的に作品ファイルを書き出してください。</div>' : ''}
        <div class="leftovers"></div>
        <table class="grid works mine"><tbody><tr><td class="dim">読み込み中</td></tr></tbody></table>
      </section>`}
      ${isCloud ? `
      <section class="panel">
        <div class="panel-title">公開作品</div>
        <table class="grid works public"><tbody><tr><td class="dim">読み込み中</td></tr></tbody></table>
      </section>` : ''}
    </main>
  </div>`;

  // 画面ごとに作り直す要素にだけイベントをつける（#app 自体につけると他の画面でも反応してしまう）
  const root = el.querySelector('.home');

  const rowHtml = (g, mine) => `
    <tr data-id="${esc(g.id)}">
      <td class="w-thumb"><div class="thumb"><img data-ref="${esc(g.cover || '')}" alt=""></div></td>
      <td class="w-main"><div class="work-title">${esc(g.title || '無題')}</div><div class="dim work-desc">${esc(g.description || '')}</div></td>
      ${mine ? `<td class="w-status">${VIS[g.visibility] || ''}</td>` : ''}
      <td class="w-date dim">${fmtDate(g.updatedAt)}</td>
      <td class="w-actions">
        ${mine ? '<button class="tb small" data-act="edit">編集</button>' : ''}
        <button class="tb small" data-act="play">プレイ</button>
        ${mine ? '<button class="tb small" data-act="export">書き出し</button>' : ''}
        ${mine && isCloud && g.visibility !== 'private' ? '<button class="tb small" data-act="copy">URLをコピー</button>' : ''}
      </td>
    </tr>`;

  async function fill(sel, items, mine) {
    const table = root.querySelector(sel);
    if (!table) return;
    table.innerHTML = `
      <thead><tr><th class="w-thumb"></th><th class="w-main">タイトル</th>${mine ? '<th class="w-status">状態</th>' : ''}<th class="w-date">更新日時</th><th class="w-actions"></th></tr></thead>
      <tbody>${items.map((g) => rowHtml(g, mine)).join('') ||
        `<tr><td colspan="5" class="dim empty">${mine ? '作品がありません。「新規作成」から始めてください。' : '公開作品はありません。'}</td></tr>`}</tbody>`;
    table.querySelectorAll('img[data-ref]').forEach(async (img) => {
      if (!img.dataset.ref) return;
      img.src = await store.assetUrl(img.dataset.ref);
    });
  }

  async function refresh() {
    try {
      if (!needLogin) await fill('.works.mine', await store.listMine(), true);
      if (isCloud) await fill('.works.public', await store.listPublic(), false);
    } catch (e) {
      toast('読み込めませんでした：' + e.message, 'error');
    }
    if (isCloud && user) {
      const left = await listLocalLeftovers();
      const box = root.querySelector('.leftovers');
      if (box && left.length) {
        box.innerHTML = `<div class="banner">このブラウザに、クラウドへ移していない作品が ${left.length} 件あります。
          ${left.map((g) => `<button class="tb small" data-move="${esc(g.id)}">「${esc(g.title)}」をクラウドへ移動</button>`).join('')}</div>`;
      }
    }
  }

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-act],[data-move]');
    if (!t) return;
    const id = t.closest('[data-id]')?.dataset.id;
    const act = t.dataset.act;
    if (t.dataset.move) {
      t.disabled = true; t.textContent = '移動中';
      try { await moveLocalToCloud(t.dataset.move); toast('クラウドへ移動しました'); } catch (err) { toast(err.message, 'error'); }
      refresh();
    }
    if (act === 'new') {
      const p = newProject('無題の作品');
      await store.save(p);
      go(`#/edit/${p.id}`);
    }
    if (act === 'sample') {
      t.disabled = true;
      try {
        const p = await createSampleProject(store);
        go(`#/edit/${p.id}`);
      } catch (err) { toast('作成できませんでした：' + err.message, 'error'); t.disabled = false; }
    }
    if (act === 'edit') go(`#/edit/${id}`);
    if (act === 'play') go(`#/play/${id}`);
    if (act === 'copy') navigator.clipboard.writeText(shareUrl(id)).then(() => toast('URLをコピーしました'));
    if (act === 'export') {
      const { project } = await store.get(id);
      downloadBlob(await exportProject(project), `${project.title || 'novel'}.novel.json`);
    }
    if (act === 'logout') { await store.signOut(); location.reload(); }
    if (act === 'password') {
      const pw = await passwordDialog();
      if (!pw) return;
      try { await store.setPassword(pw); toast('パスワードを変更しました'); } catch (err) { toast(err.message, 'error'); }
    }
  });

  root.addEventListener('change', async (e) => {
    if (e.target.dataset.act !== 'import') return;
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!(await confirmDialog(`「${file.name}」（${(file.size / 1024 / 1024).toFixed(1)}MB）を読み込みますか？`))) return;
    try {
      const p = await importProject(await file.text());
      toast(`「${p.title}」を読み込みました`);
      refresh();
    } catch (err) { toast('読み込めませんでした：' + err.message, 'error'); }
  });

  root.querySelector('.login')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const email = form.email.value.trim();
    const password = form.password.value;
    const signup = e.submitter?.value === 'signup';
    form.querySelectorAll('button').forEach((b) => (b.disabled = true));
    try {
      if (signup) await store.signUp(email, password);
      else await store.signIn(email, password);
      location.reload();
    } catch (err) {
      toast(err.message, 'error');
      form.querySelectorAll('button').forEach((b) => (b.disabled = false));
    }
  });

  refresh();
}

// 新しいパスワードを2回入力してもらう
function passwordDialog() {
  return new Promise((resolve) => {
    const d = openDialog('パスワード変更', `<form>
      <div class="form">
        <label class="f"><span>新しいパスワード</span><input type="password" name="p1" required minlength="6" autocomplete="new-password"></label>
        <label class="f"><span>もう一度</span><input type="password" name="p2" required minlength="6" autocomplete="new-password"></label>
      </div>
      <p class="note">6文字以上。次回からこのメールアドレスとパスワードでログインします。</p>
      <div class="dlg-foot"><button type="button" class="tb" data-cancel>キャンセル</button><button class="tb primary">変更</button></div></form>`);
    let v = null;
    const form = d.body.querySelector('form');
    form.p1.focus();
    form.onsubmit = (e) => {
      e.preventDefault();
      if (form.p1.value !== form.p2.value) { toast('2つのパスワードが一致しません', 'error'); return; }
      v = form.p1.value;
      d.close();
    };
    d.body.querySelector('[data-cancel]').onclick = () => d.close();
    d.onClose(() => resolve(v));
  });
}
