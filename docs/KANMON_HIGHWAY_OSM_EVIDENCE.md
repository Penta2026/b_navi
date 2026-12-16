# 工程3 関門橋 OSM資料取得記録（2026-12-17）

状態：実道路の生データ未取得。走行採用不可。

- Overpass API (overpass-api.de)：Web取得不可、実行コンテナからの名前解決失敗。HTTP応答未取得。
- Overpass代替 (overpass.kumi.systems)：Web取得不可。
- OSM map API：Web取得不可。
- Mapcarta (https://mapcarta.com/32975610) のOSM由来資料：way 1116301427、man_made=bridge、代表位置 33.96168,130.95878。道路上下線やランプの証拠ではない。© OpenStreetMap contributors。
- OSM原典 https://www.openstreetmap.org/way/1116301427 は直接取得できなかった。

## 再現方法
Node.js 18以上でリポジトリルートから `node tools/probe_kanmon_highway_osm.cjs` を実行。raw.json と report.json をローカル保存。両方向の候補がなければ終了コード2、通信失敗は1。候補抽出は実道路接続の証明ではない。

## 未確認
上下線の走行Way ID、onewayタグ、橋本体の連続性、方向別ICランプ、BRouterの道路形状。ゲートウェイ座標は未設定のまま維持。実行器には接続しない。自動試験と実ネットワーク試験は未実施。
