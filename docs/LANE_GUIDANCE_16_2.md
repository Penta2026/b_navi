# 工程16.2 前方の主要交差点抽出
対象は全国共通。16.1設計を継承。実行時UI/ルート計算/GPS監視/保存データは変更しない。lane-junction-core.js は16.3以降に接続する独立関数。
## 入力契約
prepare(points): 現在案内中の道路区間の [lat,lon] の順序付き配列。距離累積はm。ahead(route,junctions,fix): junctionsは16.3で用意する正規化道路接続データ、fixは現在位置 position、GPS精度 accuracy(m)、実走行方位 heading(北0°時計回り、未知null)、信頼済み進捗 progress(m、未知null)、blocked、sectionType。地図の表示角度を実走行方位として使用しない。橋参考線/人道、案内停止/処理中は呼び出し側で遮断。GPS精度35m以内かつ経路から35m以内、進行方位または信頼済み進捗が必要。進捗指定時は前650m・後80m内で現在位置を確認、複数の進行区間が近接する場合は保留。
junction: {id,point,topologyVerified:true,source,signal,grade?,gradeSeparated?,arms:[{id,nodeId,wayId,connected:true,highway,direction:'in'|'out'|'both',points:[接続点,外側座標...],grade?,lanes?,hasLaneData?}]}。
topologyVerified/connectedは実道路グラフの接続根拠をもとにデータ作成側で付与。単なる座標交差から生成不可。gradeは正規化済みの階層。道路id/進行方向/道路形状を保存する。車線数は対象進入方向の確認済み数で、双方向合計を使用しない。sourceは出典。現段階は架空fixtureのみ。
## 検出
現在の経路上の位置から前方5〜800mの経路距離を使用。交差点座標と経路の最寄り投影が8m以内、手前・先12mの道路形状と各接続枝が8m以内、方位差30°以内で、進入・退出枝が一意に一致する場合のみ採用。物理的な3方向以上の接続、信号あり/進入2車線以上/車線方向データあり/主要道路同士の交差のいずれか。高速本線・ランプ、歩道等は初版除外。近接15m以内の複数候補・曖昧な平行枝は抑止。地図の回転に依存しない。
出力は距離順で最大20候補、junctionId/point/routeDistance/distanceMeters/approachId/departureId/wayId/幾何学的maneuver/angle/signal/source/laneDataAvailable。方向角30°以内は直進、45〜150°未満は左右折、その間はunknown、Uターンは対象外。これは法規・車線の許可を意味しない。車線が未登録でも主要交差点の候補としては抽出する。車線の推奨は16.4以降で判断する。
## 制限
実OSM/JARTIC接続データはまだ取得していない。幾何照合だけでは完全な道路同定は保証できず、分離車線・複雑交差点・近接道路は16.3のway識別/方向照合や実データ検証で補強する。実交差点の網羅率は未測定。全国の都市/地方で同じ処理を使用するが、全国データ整備済みという意味ではない。閾値は仮設定、実GPS・実走未確認。通常案内/DIG/島渡りへの実接続は後工程。
