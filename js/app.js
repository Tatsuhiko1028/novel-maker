// 画面の切り替え（#/ トップ、#/edit/ID エディタ、#/play/ID プレイ）

import { store } from './store.js';
import { mountHome } from './home.js';
import { mountEditor } from './editor.js';
import { mountPlayer } from './play.js';
import { esc } from './engine.js';

const app = document.getElementById('app');
let cleanup = null;

const go = (hash) => { location.hash = hash; };

async function route() {
  cleanup?.();
  cleanup = null;
  const [, view, id] = (location.hash.replace(/^#/, '') || '/').split('/');
  app.className = 'view-' + (view || 'home');
  app.innerHTML = '<div class="loading">読み込み中…</div>';
  try {
    if (view === 'edit' && id) {
      cleanup = await mountEditor(app, decodeURIComponent(id), { onExit: () => go('#/') });
      document.title = 'エディタ - Novel Maker';
    } else if (view === 'play' && id) {
      const { project } = await store.get(decodeURIComponent(id));
      document.title = `${project.title}`;
      cleanup = mountPlayer(app, project, store, { onExit: () => go('#/') });
    } else {
      document.title = 'Novel Maker';
      await mountHome(app, { go });
    }
  } catch (e) {
    console.error(e);
    app.innerHTML = `<div class="error-page"><p>${esc(e.message || 'エラーが起きました')}</p><a class="tb" href="#/">作品一覧へ</a></div>`;
  }
}

window.addEventListener('hashchange', route);
route();
