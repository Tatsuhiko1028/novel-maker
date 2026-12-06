// ダイアログ・通知などの共通部品

import { esc } from './engine.js';
import { PUBLIC_SITE_URL } from './config.js';

export function openDialog(title, html, { wide = false } = {}) {
  const d = document.createElement('dialog');
  d.className = 'dlg' + (wide ? ' wide' : '');
  d.innerHTML = `<div class="dlg-head"><b>${esc(title)}</b><button class="dlg-x" aria-label="閉じる">閉じる</button></div><div class="dlg-body">${html}</div>`;
  document.body.append(d);
  const closers = [];
  const close = () => { if (!d.isConnected) return; d.close(); };
  d.addEventListener('close', () => { closers.forEach((f) => f()); d.remove(); });
  d.querySelector('.dlg-x').onclick = close;
  d.addEventListener('click', (e) => { if (e.target === d) close(); });
  d.showModal();
  return { el: d, body: d.querySelector('.dlg-body'), close, onClose: (f) => closers.push(f) };
}

export function confirmDialog(message, { danger = false, ok = 'OK' } = {}) {
  return new Promise((resolve) => {
    const d = openDialog('確認', `<p class="pre">${esc(message)}</p>
      <div class="dlg-foot"><button class="tb" data-v="0">キャンセル</button><button class="tb ${danger ? 'danger' : 'primary'}" data-v="1">${esc(ok)}</button></div>`);
    let v = false;
    d.body.addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]');
      if (!b) return;
      v = b.dataset.v === '1';
      d.close();
    });
    d.onClose(() => resolve(v));
    d.body.querySelector('[data-v="1"]').focus();
  });
}

export function promptDialog(title, value = '') {
  return new Promise((resolve) => {
    const d = openDialog(title, `<form><input class="wide" maxlength="40" value="${esc(value)}">
      <div class="dlg-foot"><button type="button" class="tb" data-cancel>キャンセル</button><button class="tb primary">OK</button></div></form>`);
    let v = null;
    const input = d.body.querySelector('input');
    input.select();
    d.body.querySelector('form').onsubmit = (e) => { e.preventDefault(); v = input.value.trim() || null; d.close(); };
    d.body.querySelector('[data-cancel]').onclick = () => d.close();
    d.onClose(() => resolve(v));
  });
}

let toastBox = null;
export function toast(message, type = '') {
  if (!toastBox) {
    toastBox = document.createElement('div');
    toastBox.className = 'toasts';
    document.body.append(toastBox);
  }
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  t.textContent = message;
  toastBox.append(t);
  setTimeout(() => t.classList.add('out'), type === 'error' ? 5000 : 2200);
  setTimeout(() => t.remove(), type === 'error' ? 5400 : 2600);
}

export const shareUrl = (id) => `${PUBLIC_SITE_URL || location.origin + location.pathname}#/play/${encodeURIComponent(id)}`;

export function downloadBlob(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename.replace(/[\\/:*?"<>|]/g, '_');
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
