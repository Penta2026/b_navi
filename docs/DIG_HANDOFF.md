# B_Navi DIG Touring 引継ぎ（工程9.5）
- 公開 main: v45 / 080624ffec872b1c8713e499474c7b884830f96a。開発 branch: dig-touring-v46 / v46-dev9.5。公開しないこと。
- 工程1–8 CI合格確認済み（工程8 run 48686890070）。工程9 CI run 48687378075: 28/29合格、VM fixture offlineSaveTimer未定義で1失敗。工程9.5で修正、再試験必要。実サーバーBRF・実機走行未確認。
- 要件：設定左にモード切替、通常案内を維持、ディグは拠点=帰着、経由1以上、車種3×SMART/ADVENTURE/LUXURY、通常周遊距離+30〜70%目安（+50%中心、+70%上限、下限なし）、道路重複回避、追加オプション共通化。
- 工程4: dig-loop-core.js generate({points,vehicle,style,query,onProgress,isCurrent}) → baseline/candidates/errors。public-brouter-client.js requestOptions.digStyle / alternativeIndex (0–2)、既存ペーサー維持。基準は車種別一般BRF。候補は独立表示のみ、通常ルート・GPX・踏破DBに書き込まない。
- 工程5実装: dig-loop-core.js overlap / rankCandidates。20m基準サンプル、横距離8m、進行方向の絶対内積0.94以上、直近40m同方向除外。重複走行距離/全距離（同じ道の2回目以降のみ）で並べ替え。道路IDなしの幾何推定なので並行・立体交差誤判定あり。追加回避点再計算は未実装。候補が全て往復同一になる場合あり。
- 工程6実装: applyDistanceBudget、DISTANCE_POLICY。基準距離×1.7上限、1.5目安、1.3未満も採用可。重複率2ポイント幅の同区分内は1.5以下優先。上限超過はrejected、全候補超過なら空候補と理由を表示。基準は最短距離とは限らない。工程7実装: DIG独立オプション保存 bnavi.dig-options.v1、tuneDigPreferences、Luxury景観式互換、coastalVariant/preferCoastal。基準は一般BRFのまま。沿岸は概略海岸線評価と登録済R185候補最大1回追加。全国沿岸自動探索は未実装。上限170%維持。工程8実装: dig-access.js 特殊区間の事前・返却軌跡チェック。しまなみ・関門の矩形範囲を保守的に除外（合法な周辺一般道路も対象）。小型DIG BRF path/cycleway例外削除、案内BRF不変。実BRFコンパイル・道路単位の法令照合は未確認。工程9実装: 候補確定・guide状態退避・既存音声/レーダー/実走記録・dig-ride.js進行順序/復元検証・計画GPX・独立した最終ディグ保存。自動/手動再探索なし。工程9.5: 同一IndexedDBのtype=digで名前付き複数ルートを分離保存、通常一覧から除外、モード跨ぎ上書き拒否。30件上限は共通。全*.test.cjs回帰ジョブ追加。スマホUI・実BRouter・CI結果は未確認。高速有料不要はユーザー確定。既存main回帰試験の失敗も未解決あり。
- 注意：試験候補は正式なルートではない。候補確定後のみ案内開始・計画GPX保存。実測交通・景観・法令適合を保証しない。既存データの削除禁止。

- 工程9.5 CI run 48687719420: DIG専用ジョブ合格、全 *.test.cjs 31/32合格。旧工程1のVM fixtureにBNaviRouteTuning等の依存がなく失敗。fixture修正、計算中/踏破閲覧中の切替禁止試験追加。再CI結果確認必要。
- v47: スマホv46-dev9.5でヘッダーのディグボタン非表示との報告。原因は実機CSS未取得のため未確定。plainクラスから独立、HTML内の重要CSSと外部CSSにID指定、キャッシュ更新、ヘッダー回帰試験追加。main公開修正。
- 工程10初版 v48-dev10 / shimanami-dig-v48: 125cc以下の島渡りプレビュー。既存compose/橋参考線/25m接続検証を再利用、島内BRF、基準+70%上限、橋距離加算・重複評価除外、基準と最大2候補、道路18区間上限。復路側の代替経路を試す。外周を強制する道路アンカー探索・海岸線再評価、音声・保存統合、126cc以上の橋例外は未実装。実サーバー・実機未確認。main v47維持。