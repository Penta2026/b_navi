# B_Navi DIG Touring 引継ぎ（工程5）
- 公開 main: v45 / 080624ffec872b1c8713e499474c7b884830f96a。開発 branch: dig-touring-v46 / v46-dev5。公開しないこと。
- 工程1–4 CI合格確認済み（工程4 run 48685235289）。工程5はコミット後CI確認が必要。実サーバーBRF・実機走行未確認。
- 要件：設定左にモード切替、通常案内を維持、ディグは拠点=帰着、経由1以上、車種3×SMART/ADVENTURE/LUXURY、通常往復距離+50%以内、道路重複回避、追加オプション共通化。
- 工程4: dig-loop-core.js generate({points,vehicle,style,query,onProgress,isCurrent}) → baseline/candidates/errors。public-brouter-client.js requestOptions.digStyle / alternativeIndex (0–2)、既存ペーサー維持。基準は車種別一般BRF。候補は独立表示のみ、通常ルート・GPX・踏破DBに書き込まない。
- 工程5実装: dig-loop-core.js overlap / rankCandidates。20m基準サンプル、横距離8m、進行方向の絶対内積0.94以上、直近40m同方向除外。重複走行距離/全距離（同じ道の2回目以降のみ）で並べ替え。道路IDなしの幾何推定なので並行・立体交差誤判定あり。追加回避点再計算は未実装。候補が全て往復同一になる場合あり。
- 工程6: 基準距離×1.5の厳格な採用上限、候補なしを明示、基準自体も最短距離とは限らない。工程7: オプション合成と海岸線評価。工程8: 50/125/126制限、しまなみ・関門等の特別区間、実BRFコンパイル。工程9: 独立した案内状態、GPX・保存・復元、3走行モードと踏破、スマホUI、既存全回帰試験。既存main回帰試験の失敗も未解決あり。
- 注意：試験候補は正式なルートではない。案内開始・GPX保存は工程9まで接続しない。実測交通・景観・法令適合を保証しない。既存データの削除禁止。
