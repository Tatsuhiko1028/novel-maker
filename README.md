# Novel Maker

オリジナルのノベルゲームを作って、遊んで、共有できるサイトです。

- 立ち絵と表情差分を登録して、左・中央・右に配置
- 背景（フェード・暗転・ホワイトアウト・スライド）、BGM、効果音
- 演出（画面ゆれ・フラッシュ・暗転・セピアの回想モード）
- セリフ送り、選択肢、変数（フラグ）、条件分岐、シーン移動、エンディング
- メッセージウィンドウは RPGツクール風（名前欄・顔グラフィック・▼カーソル）。顔は立ち絵から切り抜くか、別画像を指定
- プレイ画面：タイトル、ログ、オート、セーブ／ロード、全画面、クレジット

## 手元で試す

ブラウザでファイルを直接開くと動かないので、Webサーバー経由で開きます。

```bash
cd novel-maker
python3 -m http.server 8767
```

http://localhost:8767 を開いて、「構成サンプルを作成」を押すと、選択肢・変数・条件分岐の組み方を示す短い作品ができます（画像と音は入っていません）。

## 保存のしくみ（2つのモード）

| モード | いつ | 作品の保存先 | 共有のしかた |
|---|---|---|---|
| ブラウザ内保存 | `js/config.js` が空のとき | そのブラウザの中（IndexedDB） | 「書き出し」でファイルにして渡す → 相手は「ファイルから読み込む」 |
| クラウド保存 | Supabase を設定したとき（今の状態） | Supabase（データベース＋ファイル置き場） | URL を送るだけで遊べる。公開作品は「みんなの作品」に並ぶ |

## クラウド保存にする（Supabase）

無料プランで、データベース 500MB・ファイル 1GB まで使えます。
作品の文章や設定はデータベースに入れ（1作品2MBまで）、画像と音はファイル置き場に入れます。
画像はアップロード時に自動で縮小・WebP 変換するので、立ち絵1枚あたり 100〜300KB くらいに収まります。

1. https://supabase.com でアカウントとプロジェクトを作る
2. 左メニューの **SQL Editor** を開き、`supabase/schema.sql` の中身を貼りつけて **Run**
3. **Authentication → URL Configuration** の「Site URL」に、サイトを置く URL（例：`https://ユーザー名.github.io/novel-maker/`）を入れる
   - 手元で試すときは「Redirect URLs」に `http://localhost:8767/` も追加
4. **Project Settings → API Keys** の「Publishable key」（`sb_publishable_...`）と、プロジェクトの URL（`https://<プロジェクトID>.supabase.co`）を `js/config.js` に貼る
   - secret key（`sb_secret_...`）は絶対に貼らない
5. ログインはパスワードなしの「メールに届くコード」方式です。メールを誰にでも届けるため、送信元を設定します
   - Supabase 標準のメール送信はプロジェクトのメンバーにしか届かないので、**Authentication → Emails → SMTP Settings** で自分のメールを送信元にする（Gmail なら Google アカウントで「アプリ パスワード」を作り、Host `smtp.gmail.com`、Port `587`、Username と Sender email に Gmail アドレス、Password にアプリ パスワード）
   - **Authentication → Emails → Templates** の「Magic link or OTP」と「Confirm sign up」の本文に、コード `{{ .Token }}` を入れる
   - **Authentication → Sign In / Providers → Email** で「Confirm email」はオフ。コードの桁数（Email OTP Length）は 6〜8 桁に対応
   - 送れるメールの数には上限があります（**Authentication → Rate Limits**。Gmail 側にも 1 日の送信上限あり）
6. ページを開き直すと「クラウド保存」モードになります。メールアドレスを入れて届いたコードを入力すると、ログイン（はじめての人は登録）できます
   - ブラウザ内保存で作った作品は、ログイン後に「クラウドへ移す」ボタンで移せます

## 素材（背景・立ち絵・BGM・効果音）

サイトには素材を入れていません。作品を作る人が、素材サイトから自分でダウンロードして「ファイルを追加」で取り込みます。

- 効果音：効果音ラボ（https://soundeffect-lab.info/）など。効果音ラボに BGM はありません
- 背景：みんちりえ（https://min-chi.material.jp/）など
- 選択肢を選んだときの決定音は、作品設定（と選択肢の行ごと）で、効果音タブに入れた音から選びます（初期値は「なし」）
- 素材の出典は、作品設定の「クレジット」欄に1行1件で書くと、タイトル画面の「クレジット」に表示されます
- 使う前に各サイトの利用規約を確認してください。素材をサイトに同梱して配布することは、多くの素材サイトで禁止されています

`default_material/` は手元で使うための素材置き場で、公開ファイルには含めません（`.gitignore` で除外）。

## 公開する

フォルダの中身を render（Static Site）などの静的ホスティングにそのまま置けば動きます。ビルドは不要で、公開ディレクトリはこのフォルダ（`.`）です。公開したら、Supabase の Authentication → URL Configuration の Redirect URLs に公開先の URL（例：`https://xxxx.onrender.com/**`）を追加し、`js/config.js` の `PUBLIC_SITE_URL` に公開先の URL を入れてください。

## ファイル構成

```
index.html        入口
css/style.css     見た目
js/app.js         画面の切り替え（#/ トップ、#/edit/ID 編集、#/play/ID プレイ）
js/home.js        トップ画面（作品一覧・ログイン）
js/editor.js      エディタ画面
js/play.js        プレイ画面（タイトル・ログ・セーブなど）
js/engine.js      再生エンジン（立ち絵・背景・演出・分岐）
js/model.js       作品データの形と命令の定義
js/store.js       保存（ブラウザ内／Supabase）と書き出し・読み込み
js/sample.js      構成サンプルの自動生成
js/ui.js          ダイアログ・通知
js/config.js      Supabase の設定と容量の上限
supabase/schema.sql  Supabase のテーブルとルール
```
