# 工程16.3 全国車線データ取得・キャッシュ
16.2の独立エンジンを継承。mainの実行時コードは変更しない。
## 実装
- tools/build_lane_osm.py: pyosmiumでOSM PBF/XMLを読み、共有ノードの接続枝を抽出する。実際のOSM node/way ID、方向別タグ、片方向車線数、信号、階層、via-nodeのrestriction/connectivity関係を保持する。双方向合計車線数は方向別数に転用しない。一方通行-1対応。短い枝・欠損座標・階層矛盾は交差点ごと保留。via-way関係などは未収録、restrictionCoverage=partial。rawタグは法規確定ではない。arm.travelDirectionはin/bothなら交差点への進入方向、outなら退出方向。
- lane-data.js: 0.05度格子（約5.6km南北、東西は緯度により異なる）。前方800m経路と60m余白の必要格子を抽出。最大16タイル、1応答4MiB上限、12秒の通信中止、同時3通信/データ源。各ソースのmanifestを1時間キャッシュし、版付きタイルを取得。OSM30日、JARTIC62日を暫定鮮度上限とする。メモリ/専用CacheStorage各最大64エントリ。オフラインは既取得・鮮度内のみ。アプリや地図/踏破/GPXキャッシュと別。
- 取得状態ready/partial/stale/unavailable/offline-miss/errorを区別。タイル未掲載は不明。空タイルも規制なしの証明ではない。OSM対象タイルがすべて取得できた場合のみ16.2に候補を渡す。取得成功は道路網羅性や法的正しさを意味しない。JARTICは別ソースで原文・規制種別・県・出典を返すだけ。実配布形式から正規化する変換器・方向照合は未実装。推奨車線の判定は16.4以降。
## 配信契約
HTTPSの明示指定base（既定URLなし）、osm/manifest.json と jartic/manifest.json。schema=1, source, version, dataAt(実際の元データ基準日時 UTC), attribution, tiles(存在する格子key配列)。各source/version/key.jsonはschema/source/version/dataAt/key/records。格子key=floor((lat+90)*20+1e-9)_floor((lon+180)*20+1e-9)。版は再利用禁止。HTTP配信はCORS許可・新manifestの切替は全タイル配信後に行う。JARTICのrecordは{id,point,source:"JARTIC",kind,raw,prefecture}。現状は原文格納形式の契約と受信バリデーションのみで、公式データを抽出・照合したことはない。
## 作成手順
python -m pip install 'osmium>=4,<5'
python tools/build_lane_osm.py japan-latest.osm.pbf output --version osm-YYYYMMDD --data-at YYYY-MM-DDTHH:MM:SSZ
実データのタイムスタンプを指定すること。Geofabrikの日本全域PBFまたは完全なwayを含む余白付き抽出を入力。単一ビルドはメモリにノード数/交差点を持つため全国原本の実メモリ・容量・時間は未測定。地域分割の境界統合/版切替/配信先の整備は今後必要。出力先は新規ディレクトリ。生成物はODbLの帰属・派生DB配布条件を守って別配信する。JARTICは別配信、利用規約の条件を遵守。公共Overpassを走行時の既定APIにはしない。
## 試験と残り
Node: 16.2連携、境界格子、GPS拒否、通信失敗、データ欠落と空の区別、鮮度切れ、版違い、オフライン、ソース分離。Python: 合成OSM XMLを実pyosmiumで抽出し、方向、信号、共有ノード、階層不一致、規制原文を確認。全国実データの生成・配布、JARTIC実データ変換、実通信/スマホは未実施。UI/GPS監視/案内/DIG/島渡りへの接続は後工程。既存app.js/index.html/sw.jsはそのまま、mainへの反映なし。
## 参照
https://download.geofabrik.de/asia/japan/
https://docs.osmcode.org/pyosmium/latest/reference/Handler-Processing/
https://wiki.openstreetmap.org/wiki/Directional
https://wiki.openstreetmap.org/wiki/Key:turn
https://wiki.openstreetmap.org/wiki/Key:lanes
https://www.jartic.or.jp/service/opendata/
