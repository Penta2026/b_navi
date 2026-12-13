# 工程16.1 全国交差点・車線補助案内 — データ調査と設計
調査日: 2026-12-14。対象: 全国47都道府県、案内/DIG/しまなみ一般道路。mainはv56-dev15.6.8。ここでは実行時コードを変更しない。

## 確認した情報源
- OSM: lanes, lanes:forward/backward/both_ways, turn:lanes[:forward/backward], destination:lanes, change:lanes, access:lanes, vehicle/motor_vehicle/motorcycle/moped/bus等の車線別アクセス、restriction関係（from/via/to、except、車種/条件別）。車線値は進行方向を向いた左から右。| は車線、; は同じ車線の複数方向。空欄/noneは直進と断定しない。双方向で方向別タグがなければ補完しない。
- JARTIC交通規制情報: 月初更新（遅れる場合あり）。拡張版標準フォーマットk_2.1 p.51（PDF54ページ）項目141 車両通行帯数、142 通行帯の指定、143 通行帯内容、144 中央線の指定、145 進行方向別通行区分。いずれも任意項目。145は車線別方向の文字列、規制種別58/118/119に対応。原付二段階右折・進路変更禁止・バス優先/専用等も規制種別として存在。種別の存在は実データの充足を保証しない。都道府県別の基準日と項目充足を別途確認する。
- 事故・工事による臨時規制は静的月次データと別。リアルタイム配信の許諾とインターフェース未確認、工程16の初版対象外。
- OSM: ODbL、出典・派生DBの条件を確認。JARTICオープンデータ規約: CC BY 4.0互換、出典・加工表示、第三者権利確認。情報源を別レイヤーとして保持し、ライセンスを確認せず一体化しない。

## 全国対応の取得方式（提案）
Geofabrik Japan/地域別OSM PBFから必要タグ・道路形状・接続情報を抽出し、地域/タイル単位に事前生成。JARTICは別の地域別規制インデックス（版/基準日/方向/座標/原文/規制種別を保持）。既存PMTilesの属性に車線があるとは仮定しない。配布容量・更新時間・ホスト費用は16.3で評価。公開Overpassは個人の小規模開発調査のみ、走行中の全ユーザーの常時問い合わせには使用しない。既存BRouter GPX/道路形状には正確なOSM way識別子が付く保証がないので方向・接続・経路幾何で照合。
日本全国のTaginfo集計サイトは確認したが、今回のWebアクセスではキー別数値を取得できなかった。全国/都道府県別の実際の車線情報充足率は未測定。調査ツールの結果を交差点網羅率と混同しない。実測設計: 47都道府県それぞれ県庁所在地の幹線道路と地方幹線道路の流入アプローチを同じ条件で抽出し、分母=実走行可能な主要交差点流入方向、分子=方向/車線数/進行方向別タグの整合が確認できる流入方向。重複交差点、中央分離帯、分離右左折レーンは別扱い。OSMとJARTICを独立集計し、照合不能・不明・矛盾も別カウント。サンプルは全国完全網羅の証明ではない。

## 16.2以降の設計
16.2: 既存updateGpsProgress/updateShimanamiGuidanceの進行距離、経路接続と前方800m候補から主要交差点を抽出。直進する交差点も検出。単なる道路交差（橋/立体交差）除外。走行方向が曖昧、GPS精度不足、橋参考線・押し歩きは表示なし。
16.3: 全国地域タイル/キャッシュのデータ契約。元データ時刻/版、取得時刻、方向、出典、照合根拠を保持。不明と規制なしを区別。オフラインは保存済みデータのみ。古い版や通信失敗時は明示し強制案内なし。
16.4: 車線別データの解析。左から右、双方向と一方通行-1、空欄、複合値、車種/時間帯、黄色線、対向車線、分岐/合流を検証。矛盾または条件未評価では推奨なし。JARTICの任意文字列は完全解析できる場合に限定し、未解析原文と確度を保持。
16.5: 500m前を目安に小さな車線パネル、次の交差点までの経路距離、方向、車線の矢印、規制/不明/出典。雨雲・既存HUDと干渉しない。現地標識優先。GPSから現在走行車線は判定しない。
16.6: 300m前を目安に音声を一度、ターン案内を優先。車種区分は排気量だけでなく一般原付扱い（新基準原付を含む）を区別できる契約にする。一般原付の右折は交通整理・片側通行帯数・標識等を検討し、不明時は右折専用レーンへ誘導しない。GPS精度/方向/規制条件が足りなければ参考表示または非表示。
16.7: 全国地域サンプル/方向別/両ソース競合/データ欠損/実ブラウザ/案内とDIG/島渡り/雨雲切替の回帰試験。実走未確認なら明記。通常のルート検索・GPS watcher・保存ルート・踏破データは変更しない。

## 参考
- https://wiki.openstreetmap.org/wiki/JA:車線
- https://wiki.openstreetmap.org/wiki/Key:turn
- https://wiki.openstreetmap.org/wiki/Relation:restriction
- https://wiki.openstreetmap.org/wiki/JA:Key:conditional
- https://download.geofabrik.de/asia/japan.html
- https://taginfo.geofabrik.de/asia%3Ajapan/
- https://wiki.openstreetmap.org/wiki/Overpass_API
- https://www.openstreetmap.org/copyright
- https://www.jartic.or.jp/service/opendata/
- https://www.jartic.or.jp/d/opendata/typeD_kisei_73_k_2.1.pdf
- https://www.jartic.or.jp/d/opendata/riyou_kiyaku.pdf
- https://jaf.or.jp/common/kuruma-qa/category-bike/subcategory-technic/faq384
