// 構成サンプル：画像や音は入れず、シーン・選択肢・変数・条件分岐の組み方だけを示す作品を作る。
// 立ち絵・背景・音は、作者が自分で取り込んで差し替える。

import { newProject, newScene, newCharacter, uid } from './model.js';

export async function createSampleProject(store) {
  const p = newProject('構成サンプル');
  p.description = '選択肢と変数でエンディングが分岐する構成のサンプルです。画像と音は入っていません。キャラ・背景・サウンドの各タブで素材を追加し、各行に設定してください。';

  const black = { id: uid('b_'), name: '黒', asset: '', color: '#000000' };
  const room = { id: uid('b_'), name: '教室（仮）', asset: '', color: '#3b3f46' };
  const evening = { id: uid('b_'), name: '帰り道（仮）', asset: '', color: '#4a3a3a' };
  p.backgrounds.push(black, room, evening);

  const a = newCharacter('キャラA', 0);
  const b = newCharacter('キャラB', 1);
  for (const ch of [a, b]) for (const name of ['通常', '笑顔', '困り']) ch.expressions.push({ id: uid('e_'), name, asset: '', source: '' });
  p.characters.push(a, b);
  const ex = (ch, name) => ch.expressions.find((e) => e.name === name).id;

  const like = { id: uid('v_'), name: '好感度', initial: 0 };
  p.variables.push(like);

  const s1 = p.scenes[0];
  s1.name = 'プロローグ';
  const s2 = newScene('一緒に帰る');
  const s3 = newScene('断る');
  const good = newScene('エンディングA');
  const normal = newScene('エンディングB');
  const C = (o) => ({ id: uid('c_'), ...o });
  const T = (speaker, body) => C({ type: 'text', speaker: speaker?.id || '', name: '', face: 'auto', body });

  s1.commands = [
    C({ type: 'bg', bg: room.id, transition: 'fade' }),
    T(null, '放課後の教室。'),
    C({ type: 'show', char: a.id, expr: ex(a, '通常'), pos: 'center', effect: 'fade' }),
    T(a, 'まだ残っていたんですね。'),
    C({ type: 'show', char: a.id, expr: ex(a, '笑顔'), pos: 'center', effect: 'fade' }),
    T(a, 'よかったら、一緒に帰りませんか？'),
    C({ type: 'choice', prompt: '', options: [
      { id: uid('o_'), text: '一緒に帰る', goto: s2.id, var: like.id, op: '+', value: 1 },
      { id: uid('o_'), text: '今日は用事がある', goto: s3.id, var: '', op: '+', value: 1 },
    ] }),
  ];
  s2.commands = [
    C({ type: 'bg', bg: evening.id, transition: 'black' }),
    C({ type: 'show', char: a.id, expr: ex(a, '笑顔'), pos: 'left', effect: 'slide' }),
    T(a, '今日は少し寒いですね。'),
    C({ type: 'effect', kind: 'shake' }),
    C({ type: 'show', char: b.id, expr: ex(b, '通常'), pos: 'right', effect: 'jump' }),
    T(b, 'あれ、二人とも今帰り？'),
    C({ type: 'show', char: a.id, expr: ex(a, '困り'), pos: 'left', effect: 'fade' }),
    T(a, '……びっくりしました。'),
    C({ type: 'choice', prompt: '', options: [
      { id: uid('o_'), text: 'キャラAに声をかける', goto: '', var: like.id, op: '+', value: 1 },
      { id: uid('o_'), text: 'キャラBと話す', goto: '', var: '', op: '+', value: 1 },
    ] }),
    C({ type: 'if', var: like.id, cmp: '>=', value: 2, goto: good.id, elseGoto: normal.id }),
  ];
  s3.commands = [
    C({ type: 'show', char: a.id, expr: ex(a, '困り'), pos: 'center', effect: 'fade' }),
    T(a, 'そうですか……。では、また明日。'),
    C({ type: 'hide', pos: 'center', effect: 'fade' }),
    C({ type: 'wait', ms: 800 }),
    C({ type: 'jump', scene: normal.id }),
  ];
  good.commands = [
    C({ type: 'effect', kind: 'flash' }),
    C({ type: 'show', char: a.id, expr: ex(a, '笑顔'), pos: 'left', effect: 'none' }),
    T(a, 'ありがとうございます。明日も一緒に帰りましょう。'),
    C({ type: 'end', label: 'ENDING A' }),
  ];
  normal.commands = [
    C({ type: 'bg', bg: black.id, transition: 'fade' }),
    C({ type: 'effect', kind: 'sepia' }),
    T(null, 'いつもと同じ一日が終わった。'),
    C({ type: 'effect', kind: 'normal' }),
    C({ type: 'end', label: 'ENDING B' }),
  ];
  p.scenes.push(s2, s3, good, normal);
  await store.save(p);
  return p;
}
