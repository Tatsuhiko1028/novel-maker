// Supabase の設定
// 空のままだと「ブラウザ内保存モード」で動きます（作品はこのブラウザの中にだけ保存されます）。
// Supabase のプロジェクトを作ったら、Project Settings → API Keys の値を貼りつけてください。
// ここには publishable key（または旧 anon key）を入れます。公開してよい鍵です（書き込みの権限はデータベース側のルールで守ります）。
// secret key（sb_secret_...）や service_role key は絶対に入れないでください。
export const SUPABASE_URL = 'https://kgnrytfsghngsqokaxms.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_iVV_cbvGHcSvMraSyvxVAw_2jGv0Kgd';

// 1ファイルあたりの上限（Supabase 側のバケット設定と合わせてください）
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

// 画像はアップロード前にこのサイズまで縮小して WebP にします（容量の節約）
export const MAX_BG_SIDE = 1920;
export const MAX_CHAR_SIDE = 1600;

// 公開サイトの URL（共有用 URL に使う。空なら今開いているページの URL）
export const PUBLIC_SITE_URL = 'https://novel-maker-x3aw.onrender.com/';
