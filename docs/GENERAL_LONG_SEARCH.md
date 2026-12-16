# 長距離一般道の近似探索（試験）
126cc以上・一般・通常初回検索・追加条件なし・出発地と目的地の2点・直線距離180km以上のみ。元のBRFのway/nodeブロックは一切変更せず、globalの探索係数を2.5、2回目の詳細探索を-1で無効化する。最適性は低下し得る。高速・有料・自動車専用道・通行規制と信号・道路選好の評価は従来のまま。近似探索と結果に明示する。分割・OSRM代用・サーバー中断時の連続再試行はしない。実通信試験を通らない限りmainに入れない。資料 https://zod.github.io/brouter/developers/profile_developers_guide.html
実際のGeoJSONの距離キーtrack-length（文字列）を受信処理に追加し、旧trackLengthも維持。実経路のWayTagsで禁止タグ混入を確認する試験を追加。
