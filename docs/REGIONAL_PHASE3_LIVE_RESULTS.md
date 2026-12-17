# 工程3 実BRouter試験記録

実行日: 2026-12-17 (JST)  
対象コミット: `1a0858ec6a758d5c0c550c7ff624c330fd55aa88`  
[Actions run 49938801869](https://github.com/Penta2026/b_navi/actions/runs/49938801869) — success  
[生応答・レポート ZIP](https://github.com/Penta2026/b_navi/actions/runs/49938801869/artifacts/17064277239) (保持7日)

## 確定結果
| ケース | BRF | 距離 m | 点数 | 監査 |
|---|---|---:|---:|---|
| fast-road | bn_big_fasttravel_priority | 696 | 21 | roadOnly=true, 12 rows |
| fast-tunnel | bn_big_fasttravel_priority | 3439 | 22 | tunnelRows=1, tollRows=2 |
| bridge-down | bn_big_general 派生 | 1344 | 7 | honshu-to-kyushu, 139531689 reference, 3 rows |
| bridge-up | bn_big_general 派生 | 1538 | 7 | kyushu-to-honshu, 569000669 reference, 2 rows |

全8 HTTP要求 200, CORS *. 全19 BRF文字列変換6624条件、対象Node試験24件合格。
送信BRF SHA256:
- fast-road: c0b903038d79141e25861d97749c6ad7518bc57841a50e55627525b86df139ee
- fast-tunnel: 620b59d76e03b1f433c751a0c78f2c6e05396f81762651ad731cb5dc9306250c
- bridge both: 4ee50f8c52a62a2c42ef0dc6dd614efa379f867c71736bb65ea5c5413c864ea9

## 範囲
GitHub Actionsの完了ジョブログから転記。全19 BRFの実サーバー構文検証ではない。橋本線診断は形状・道路メッセージ監査であり、BRouterがWay IDを直接返したことを意味しない。IC・一般道接続、全旅程の走行採用、GPX、ブラウザ試験は未完了。全ケース非走行採用。本番変更なし。
