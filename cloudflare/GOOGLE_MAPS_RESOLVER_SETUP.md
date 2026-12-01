# B_Navi: Google マップ短縮リンクの展開

**状態：Worker のコードは GitHub に追加済み。Cloudflare への反映は別途必要。**

## 目的
B_Navi で Google マップの「共有」からコピーした `https://maps.app.goo.gl/...` を受け取り、サーバー側で安全に URL 展開して、取得した Google マップの長い URL を B_Navi の既存パーサーへ渡します。座標が取得できなければ推測しません。

## 現在の構成
* ブラウザー：`mobile-ui.js` が `https://bikenavigator-map-relay.yasutaka5262.workers.dev/resolve-google-map?url=...` を呼び出します。
* 展開処理：`cloudflare/google-maps-resolver-worker.js`
* 地図ダウンロード用 Worker は**既存の処理を維持**する必要があります。サンプル Worker 全体を上書きしないでください。

## Cloudflare に反映する手順
既存の `bikenavigator-map-relay` Worker のコードを Cloudflare ダッシュボードから開いて、既存のルートや地図配信を消さずに `GET /resolve-google-map` の処理を追加します。サンプルファイルは独立した Worker の `fetch(request)` ハンドラなので、既存 Worker に組み込むときは pathname 分岐に処理を移植する必要があります。利用する際は許可ドメイン検証・転送回数制限・CORS の設定を維持します。

**重要：この作業が済む前は B_Navi では短縮 URL が展開できません。**

## 動作確認
Cloudflare 側に反映後、以下の URL にブラウザーからアクセスして、`expandedUrl` に Google マップの長い URL が入ることを確かめます。

`https://bikenavigator-map-relay.yasutaka5262.workers.dev/resolve-google-map?url=https%3A%2F%2Fmaps.app.goo.gl%2FZfHM56X4DzLN32rn9`

次に B_Navi → 場所検索 → Google マップのリンクから取り込む で同じ短縮 URL を貼り付けて「地点を読み込む」を押します。パーサーが施設のピン座標を得られた場合のみ地点確認画面へ進みます。Google マップが座標のない URL だけ返す場合は、位置未確定のエラーを示します。

## 安全上の制約
* 短縮 URL の入力は `maps.app.goo.gl` または `goo.gl` の HTTPS のみ。
* 転送先も Google 管理ドメインのみ。任意の URL は取得しません。
* 6 ホップまで／各ホップ 6.5 秒で制限し、Google の HTML の全文は保存しません。
* 原則 `https://penta2026.github.io` からの利用を想定します。
* 取得した URL に含まれる施設の座標は、入口や走行可能な道路を証明しません。
