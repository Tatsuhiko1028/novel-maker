// 作品データの形と、コマンド（1行ずつの命令）の定義


export const uid = (prefix = '') =>
  prefix + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);

export const POSITIONS = [
  { id: 'left', label: '左' },
  { id: 'center', label: '中央' },
  { id: 'right', label: '右' },
];

export const BG_TRANSITIONS = [
  { id: 'fade', label: 'フェード' },
  { id: 'none', label: '即時' },
  { id: 'black', label: '暗転' },
  { id: 'white', label: 'ホワイトアウト' },
  { id: 'slide', label: 'スライド' },
];

export const CHAR_EFFECTS = [
  { id: 'fade', label: 'フェード' },
  { id: 'none', label: 'なし' },
  { id: 'slide', label: 'スライド' },
  { id: 'jump', label: 'ジャンプ' },
];

export const SCREEN_EFFECTS = [
  { id: 'shake', label: '画面の揺れ' },
  { id: 'flash', label: 'フラッシュ' },
  { id: 'blackout', label: '暗転して戻る' },
  { id: 'whiteout', label: 'ホワイトアウトして戻る' },
  { id: 'sepia', label: 'セピア（回想）開始' },
  { id: 'normal', label: '色調を戻す' },
];

export const COMPARES = [
  { id: '==', label: '＝' },
  { id: '!=', label: '≠' },
  { id: '>=', label: '≧' },
  { id: '<=', label: '≦' },
  { id: '>', label: '＞' },
  { id: '<', label: '＜' },
];

export const VAR_OPS = [
  { id: '=', label: '代入' },
  { id: '+', label: '加算' },
  { id: '-', label: '減算' },
];

// コマンドの分類（ツールバーの並び順）
export const COMMAND_GROUPS = [
  { id: 'text', label: 'メッセージ' },
  { id: 'char', label: 'キャラクター' },
  { id: 'stage', label: '画面' },
  { id: 'sound', label: 'サウンド' },
  { id: 'flow', label: 'フロー制御' },
];

export const COMMAND_TYPES = [
  { type: 'text', label: '文章', group: 'text' },
  { type: 'choice', label: '選択肢', group: 'text' },
  { type: 'show', label: '表示・表情', group: 'char' },
  { type: 'hide', label: '消去', group: 'char' },
  { type: 'bg', label: '背景', group: 'stage' },
  { type: 'effect', label: '演出', group: 'stage' },
  { type: 'wait', label: 'ウェイト', group: 'stage' },
  { type: 'bgm', label: 'BGM', group: 'sound' },
  { type: 'se', label: '効果音', group: 'sound' },
  { type: 'if', label: '条件分岐', group: 'flow' },
  { type: 'setvar', label: '変数操作', group: 'flow' },
  { type: 'jump', label: 'シーン移動', group: 'flow' },
  { type: 'end', label: '終了', group: 'flow' },
];

export const commandMeta = (type) => COMMAND_TYPES.find((c) => c.type === type) || { label: type, group: 'flow' };

// 素材の出典（クレジット表記用）。リンクは素材ページへの案内だけで、ファイルへの直リンクはしない
export const SOURCES = [
  { id: '', label: '自作・未設定' },
  { id: 'soundeffect-lab', label: '効果音ラボ', credit: '効果音ラボ', url: 'https://soundeffect-lab.info/' },
  { id: 'min-chi', label: 'みんちりえ', credit: 'みんちりえ（https://min-chi.material.jp/）', url: 'https://min-chi.material.jp/' },
  { id: 'other', label: 'その他（名前を入力）' },
];

export function creditOf(item) {
  if (!item?.source) return '';
  if (item.source === 'other') return (item.sourceName || '').trim();
  return SOURCES.find((s) => s.id === item.source)?.credit || '';
}

export function newCommand(type, project) {
  const firstChar = project?.characters[0];
  const id = uid('c_');
  switch (type) {
    case 'text':
      return { id, type, speaker: '', name: '', face: 'auto', body: '' };
    case 'show':
      return { id, type, char: firstChar?.id || '', expr: firstChar?.expressions[0]?.id || '', pos: 'center', effect: 'fade', flip: false };
    case 'hide':
      return { id, type, pos: 'center', effect: 'fade' };
    case 'bg':
      return { id, type, bg: project?.backgrounds[0]?.id || '', transition: 'fade' };
    case 'bgm':
      return { id, type, bgm: project?.bgm[0]?.id || '', volume: 0.6 };
    case 'se':
      return { id, type, se: project?.se[0]?.id || '', volume: 0.9 };
    case 'effect':
      return { id, type, kind: 'shake' };
    case 'wait':
      return { id, type, ms: 1000 };
    case 'choice':
      return { id, type, prompt: '', se: 'inherit', options: [newChoiceOption(), newChoiceOption()] };
    case 'if':
      return { id, type, var: project?.variables[0]?.id || '', cmp: '>=', value: 1, goto: '', elseGoto: '' };
    case 'setvar':
      return { id, type, var: project?.variables[0]?.id || '', op: '+', value: 1 };
    case 'jump':
      return { id, type, scene: '' };
    case 'end':
      return { id, type, label: 'END' };
    default:
      return { id, type };
  }
}

export function newChoiceOption() {
  return { id: uid('o_'), text: '', goto: '', var: '', op: '+', value: 1 };
}

export function newScene(name = '新しいシーン') {
  return { id: uid('s_'), name, commands: [] };
}

// 名前の色（メッセージウィンドウの名前欄の文字色）
export const NAME_COLORS = ['#66ccff', '#ff9966', '#99dd66', '#ff7799', '#cc99ff', '#ffcc55', '#ffffff'];

export function newCharacter(name = '新しいキャラ', index = 0) {
  return {
    id: uid('ch_'),
    name,
    color: NAME_COLORS[index % NAME_COLORS.length],
    scale: 1,
    // 立ち絵の位置のずれ（横：画面幅の％、右がプラス／縦：画面の高さの％、下がプラス）
    offsetX: 0,
    offsetY: 0,
    // 顔グラフィック：立ち絵から正方形に切り抜く（中心X・中心Y・幅はすべて画像幅に対する割合）
    face: { mode: 'crop', x: 0.5, y: 0.2, size: 0.45 },
    expressions: [],
  };
}

export function newProject(title = '無題の作品') {
  const first = newScene('シーン1');
  return {
    format: 'novel-maker/1',
    id: uid('g_'),
    title,
    description: '',
    author: '',
    credits: '',
    cover: '',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    // choiceSe: 選択肢の決定音。'' = なし、それ以外 = 効果音のID
    settings: { textSpeed: 30, choiceSe: '' },
    characters: [],
    backgrounds: [],
    bgm: [],
    se: [],
    variables: [],
    scenes: [first],
    startScene: first.id,
  };
}

// 古い・壊れたデータでも動くように欠けている所を埋める
export function normalizeProject(p) {
  const base = newProject(p?.title || '無題');
  const out = { ...base, ...p };
  for (const k of ['characters', 'backgrounds', 'bgm', 'se', 'variables', 'scenes']) {
    if (!Array.isArray(out[k])) out[k] = [];
  }
  out.settings = { ...base.settings, ...(p?.settings || {}) };
  if (!out.scenes.length) out.scenes = base.scenes;
  for (const s of out.scenes) if (!Array.isArray(s.commands)) s.commands = [];
  for (const c of out.characters) {
    if (!Array.isArray(c.expressions)) c.expressions = [];
    if (!c.face) c.face = { mode: 'crop', x: 0.5, y: 0.2, size: 0.45 };
  }
  if (!out.scenes.find((s) => s.id === out.startScene)) out.startScene = out.scenes[0].id;
  return out;
}

// 作品が使っている素材（asset参照）をすべて集める
export function collectAssetRefs(p) {
  const refs = new Set();
  if (p.cover) refs.add(p.cover);
  if (p.favicon) refs.add(p.favicon);
  for (const s of p.scenes) if (s.favicon) refs.add(s.favicon);
  for (const c of p.characters) for (const e of c.expressions) { if (e.asset) refs.add(e.asset); if (e.faceAsset) refs.add(e.faceAsset); }
  for (const list of [p.backgrounds, p.bgm, p.se]) for (const r of list) if (r.asset) refs.add(r.asset);
  return [...refs];
}

// クレジット一覧：作品設定の「クレジット」欄（1行1件）＋以前のデータに残っている素材の出典
export function collectCredits(p) {
  const set = new Set();
  for (const line of String(p.credits || '').split('\n')) if (line.trim()) set.add(line.trim());
  const add = (x) => { const c = creditOf(x); if (c) set.add(c); };
  p.characters.forEach((c) => c.expressions.forEach(add));
  [p.backgrounds, p.bgm, p.se].forEach((list) => list.forEach(add));
  return [...set];
}

// 選択肢を選んだときに鳴らす音：行の設定（'inherit' なら作品設定に従う）
export function resolveChoiceSe(p, cmd) {
  const v = cmd?.se === undefined || cmd.se === 'inherit' ? p.settings?.choiceSe : cmd.se;
  return v && v !== 'default' ? v : ''; // 'default' は以前の既定素材の名残。今は「なし」として扱う
}

// 1行を一覧に出すときの短い説明
export function describeCommand(cmd, p) {
  const ch = (id) => p.characters.find((c) => c.id === id);
  const name = (list, id) => list.find((x) => x.id === id)?.name || '（未設定）';
  const scene = (id) => p.scenes.find((s) => s.id === id)?.name || '（未設定）';
  const pos = (id) => POSITIONS.find((x) => x.id === id)?.label || id;
  const v = (id) => p.variables.find((x) => x.id === id)?.name || '（変数未設定）';
  switch (cmd.type) {
    case 'text': {
      const who = cmd.speaker ? ch(cmd.speaker)?.name || '？' : cmd.name || '';
      return (who ? `${who}「` : '') + (cmd.body || '（空）').replace(/\n/g, ' ') + (who ? '」' : '');
    }
    case 'show': {
      const c = ch(cmd.char);
      const e = c?.expressions.find((x) => x.id === cmd.expr);
      return `${c?.name || '（キャラ未設定）'} / ${e?.name || '表情なし'} / ${pos(cmd.pos)}${cmd.flip ? ' / 左右反転' : ''}`;
    }
    case 'hide':
      return `${pos(cmd.pos)}`;
    case 'bg':
      return `${name(p.backgrounds, cmd.bg)} / ${BG_TRANSITIONS.find((t) => t.id === cmd.transition)?.label || ''}${cmd.keepText ? ' / 文章を残す' : ''}`;
    case 'bgm':
      return cmd.bgm ? `${name(p.bgm, cmd.bgm)} / 音量 ${Math.round((cmd.volume ?? 0.6) * 100)}%` : '停止';
    case 'se':
      return `${name(p.se, cmd.se)}`;
    case 'effect':
      return (SCREEN_EFFECTS.find((e) => e.id === cmd.kind)?.label || cmd.kind) + (cmd.keepText && (cmd.kind === 'blackout' || cmd.kind === 'whiteout') ? ' / 文章を残す' : '');
    case 'wait':
      return `${((cmd.ms || 0) / 1000).toFixed(1)} 秒`;
    case 'choice':
      return cmd.options.map((o) => `[${o.text || '空'}]` + (o.goto ? `→${scene(o.goto)}` : '')).join(' ');
    case 'if':
      return `${v(cmd.var)} ${COMPARES.find((c) => c.id === cmd.cmp)?.label} ${cmd.value} → ${cmd.goto ? scene(cmd.goto) : '次の行'}` +
        ` / それ以外 → ${cmd.elseGoto ? scene(cmd.elseGoto) : '次の行'}`;
    case 'setvar':
      return `${v(cmd.var)} ${VAR_OPS.find((o) => o.id === cmd.op)?.label} ${cmd.value}`;
    case 'jump':
      return `→ ${scene(cmd.scene)}`;
    case 'end':
      return cmd.label || '';
    default:
      return cmd.type;
  }
}

export function compare(a, cmp, b) {
  a = Number(a); b = Number(b);
  switch (cmp) {
    case '==': return a === b;
    case '!=': return a !== b;
    case '>=': return a >= b;
    case '<=': return a <= b;
    case '>': return a > b;
    case '<': return a < b;
  }
  return false;
}

export function applyOp(cur, op, value) {
  cur = Number(cur) || 0; value = Number(value) || 0;
  if (op === '+') return cur + value;
  if (op === '-') return cur - value;
  return value;
}
