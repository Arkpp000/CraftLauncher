【準備（初回だけ）】
1. Node.js (LTS) をインストール
2. このフォルダのアドレス欄に cmd と入力してEnter
3. npm install

【使い方】
npm start        動作確認
npm run build    exe作成（dist フォルダに出ます）
  ※ build でシンボリックリンクのエラーが出たら、Windowsの開発者モードをオンにしてください

【データの場所】
%APPDATA%\craft-launcher
  instances\   起動構成ごとのフォルダ（ワールド、mods など）
  logs\        起動ログ（起動に失敗したときはここを確認）
  runtime\     自動で取得したJava

【入っている機能】
ホーム / 起動構成（Vanilla・Fabric）/ アカウント保存 / Java自動取得
他のランチャーからの引き継ぎ（Prism・MultiMC・CurseForge・Modrinth App・.minecraft などのフォルダを選択）
MOD導入（Modrinth検索・導入先選択・依存MOD自動導入・ON/OFF・削除・一括アップグレード/移行）
スキン・マント（PNG変更・Classic/Slim・3Dプレビュー・所持マントの切り替え）
スキンのライブラリ（複数保存・ワンクリックで着替え・名前変更・削除・ペイントで編集）
スキンのペイントエディタ（ペン・消しゴム・塗りつぶし・スポイト・内側/外側レイヤー・Undo/Redo・3Dプレビュー・PNG保存・適用）
確認・警告・入力は、すべて独自のダイアログで表示（ログアウトや削除の前には確認が出ます）
※ Forge / NeoForge は未対応
