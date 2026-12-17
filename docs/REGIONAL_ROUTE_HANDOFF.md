# B_Navi 広域ルート計算 引継ぎ（工程3進行中・2026-12-17 JST）
## 目的・厳守事項
- 本番15.6.19は変更しない。作業ブランチ feature/regional-route-planner-phase3。既存19 BRF（案内10・ディグ9）、追加設定・車種法令条件を維持。将来ディグ10スタイルを目指す。無料運用を前提に、公開BRouterへの負荷を抑える。
- 50cc/新基準原付は関門人道（エンジン停止・押し歩き）、51–125ccは関門車道、126cc以上は車道または関門橋（利用確認）。未検証横断・通行禁止・異方向は拒否。地図上の一致を現地規制の保証としない。
- 成功済み区間を保存・再利用し、失敗区間を明示。直線補完や無断の車用プロファイル代用、無限再試行を禁止。試験結果と本番採用を混同しない。
## ベースと確定成果
- 工程1: feature/regional-route-planner-phase1 共通計画器。
- 工程2: feature/regional-route-planner-phase2、基準コミット 0da55de5add5a98b1ab697e3c4c83ce50ee2cdf0。13横断、24施設・接続資料、しまなみ6橋、区間キャッシュ（60件・30万点・30分）。
- 工程3: 6,624条件の19 BRF文字列変換合格。高速優先KinematicModel専用変換実装。代表4経路の実BRouter成功（run 49938801869）、IC間上下線 5103m/4921m 実通信成功（run 49940568950/49940985703）。
- 独立Overpass原典 62 Way（run 49939773120、SHA256 2d40f20578cce669b450ceb69e67f965a680de73ccc3b92e67202705504dd9b9）。Way途中接続3箇所の再解析合格（49940273784）。OSM由来の方向別IC参照を regional-ic.js に保持。出典 OSM contributors/ODbL。IC間実計算は大型一般BRF派生版。
- 統合コミット b3c9af1ed3eeb7c46327fea28ef4c94b4b633497。共通計画器に road/highway/road を導入、IC区間監査・15m接続許容、追加設定維持、PWA v3。大型7 BRFの2,304変換、実応答再現14件、案内セッション8件合格（49941963227、実通信なし）。Node回帰480件中442合格・既存38不合格・新規0（49939496174、統合直後49941788005成功）。
- 最新の全旅程試験: tools/probe_regional_full_trip_live.cjs / .github/workflows/regional-full-trip-live.yml。案内：広島→北九州、大型一般、ディグ：下関側→北九州→下関側、大型Smart。固定試験座標・明示島分類で計画器/実行器/クライアントを実際に呼ぶ。公開通信直列・5秒間隔・最大5/9要求、HTTP/通信異常後停止。結果はActionsのregional-trip-evidenceに保存。これはブラウザ試験・全車種全モード試験ではない。結果は完了後のログで確定すること。
## ファイルと責務
regional-route-plan.js = 車種・横断候補・島判定（粗い海岸形状、2km付近は不確実）。
regional-gateways.js / data/regional_gateways.json = 施設資料と参考座標。未確定座標はnull。
regional-stage-runner.js = compile、区間検証、順次実行、キャッシュ、失敗保持。
regional-kanmon.js = 人道/車道/ICアダプター。人道は780m参考線のみで走行GPXに混ぜない。
regional-ic.js = 方向別IC形状・専用BRF変換・道路メッセージ監査。
public-brouter-client.js = 既存公開BRouter、専用BRF送信、道路監査、ペーシング・バックオフ。
regional-preview.js / app.js / index.html / sw.js = ?regionalPhase3=1 でのみ試験入口。計算結果の走行採用なし。
## 工程3の残作業・完了条件（順序）
1. 全旅程実通信ログを確認。失敗区間の原因を分類（watchdog、BRF構文、スナップ、道路監査、区間接続）。成功区間を維持し、必要最小限だけ再実行。案内/ディグの往復・経由地、多車種（50/125/126+）、19 BRFの代表条件へ広げる。全件 live は未実施。
2. 中断/再開：共通セッションで成功済み区間を再利用、設定変更・取消・方向・回避領域が違えば再利用しない。ブラウザで再計算ボタンから同一セッション/キャッシュに戻れるか確認。ページ再読込でメモリ消失は現仕様。
3. 通行規制・設定：原付人道の押し歩き導線・料金案内・一時停止/再開、車道の方向別ポータル、IC接続監査。既存個別高速/有料道路許可、旧調整スライダー、海沿い経由地・回避エリア・ディグ候補生成/採用の整合は未検証。大型の一般道接続は現在高速/有料を暫定禁止。無断で設定を無視しない。地図規制情報には限界がある。
4. 全旅程の統合出力：監査済み区間のみ連結し、距離と案内offset再計算、重複点整理、接続が切れていれば拒否。人道は押し歩き区間として別管理。全区間完了までは採用しない。GPX/音声案内/地図描画/ディグ候補採用、保存・復元の仕様と試験を追加。
5. PC/スマホ/PWA実操作：試験フラグ、追加設定、再計算、取消、バックオフ表示、キャッシュ版一致、オフライン、保存/GPX/案内。ブラウザはまだ未検証。公開前に回帰基準との比較、新規0件、既存38件の内容を記録。工程3完了報告とユーザー確認後のみ公開。
## 工程4〜7（未着手の作業）
4. しまなみ（50/125専用経路・126+高速）、瀬戸大橋（126+のみ）、明石/鳴門（126+のみ）。方向別一般道・ランプ・専用道・実通信、既存機能との整合。125以下は許可された別横断またはフェリー。
5. フェリー：港・車両受付・対象排気量・運航/時刻/料金・予約/季節・休航確認。自動/回避/優先、明示承認、船上は道路GPX/音声案内から分離。無料運用と更新責務を整理。
6. ディグ周遊全体：候補生成、全19 BRF/追加設定、周遊帰着、重複・逆走回避、横断の選択・料金承認・往復方向、フェリー含む候補評価。既存9 BRF保持、10スタイル構想は別設計。
7. PC/スマホ最終統合：GPX、音声、マイルート保存/復元、オフライン、PWA更新、全車種・全地域の受入試験。公開・ロールバック手順。
## 再現・資料
node tools/probe_regional_profile_matrix.cjs / node --test tests/test_regional_route_plan.cjs tests/test_regional_stage_runner.cjs tests/test_kanmon_highway_preview.cjs
全体回帰 .github/workflows/regional-route-plan-phase3-regression.yml。
IC資料の生成 tools/export_kanmon_ic_reference.cjs / tools/reanalyse_kanmon_ic.cjs。再現試験 tools/probe_regional_ic_replay.cjs（Actionsの保存済み生応答が必要、artifact保持14日）。実通信試験を無条件に連打しない。
関連: docs/REGIONAL_PHASE3_LIVE_RESULTS.md, docs/KANMON_HIGHWAY_OSM_EVIDENCE.md。
注意：この資料は工程3途中時点。最新結果は追記・GitHub Actionsで確定、工程3完了と読み替えないこと。

## 最新試験の入口（2026-12-17）
- 全旅程実通信: https://github.com/Penta2026/b_navi/actions/runs/49942519920 （終了：案内成功・ディグ試験地点不適合）。
- 同一コミットの全体回帰: https://github.com/Penta2026/b_navi/actions/runs/49942519652 （成功確認済み）。
- 元コミット: 714a3fe7badc0d9e7089b9fc57d2c317b7709cbf。
- Actions artifactは期限付き。失敗時のsnapshot/raw/reportを確保し、次の開発ターンで再開に必要な資料を恒久保存する。現状、CLIのsnapshotは証拠であり、プロセスを跨いだ復元APIではない。
- 本試験は明示した島分類と固定地点を使う。実ブラウザの島判定・UI操作は未検証。15mの接続許容は計算段階の判定で、走行用に隙間を直線で結んではならない。

## 全旅程実通信 初回確定結果
- 案内 大型一般 広島→北九州：3/3区間、220233m（200576+5103+14554）、5005点合計（区間重複を含む）、HTTP 200×5。接続・道路監査合格。走行採用はfalse。
- ディグ 大型Smart：0/6区間。s1のBRF送信と経路取得はHTTP200、試験用出発点が道路から699m離れ、起終点監査で拒否。通信障害ではない。成功済み案内を再送しない。
- 生応答・snapshot・report: https://github.com/Penta2026/b_navi/actions/runs/49942519920/artifacts/17064654466 。保持期限14日。
- 修正試験はディグだけ。初回応答の道路上の座標を明示的に新しい試験用地点とし、同じ起終点制限を維持する。利用者の目的地を勝手に変更する機能ではない。再試験は結果確定後に追記。

## ディグ再試験の入口
- https://github.com/Penta2026/b_navi/actions/runs/49942814231 （道路上の試験地点に限定した再試験）。
- 同一コミットの回帰 https://github.com/Penta2026/b_navi/actions/runs/49942814219 は成功。
- 完了・成功（下記）。

## ディグ再試験確定・代表モード試験追加
- 大型Smart往復: 6/6区間、70,718m、HTTP200×9、出発帰着座標一致。道路上の試験用地点 [34.074044,130.945816]。run 49942814231 成功、artifact 17065751794。実走行採用なし。
- 代表モード試験: 50案内初心者/ディグAdventure（人道参考区間、道路のみ実通信）、125案内探索/ディグLuxury（車道）、大型高速優先案内（逆方向車道）。既に成功の大型一般案内・Smartディグは再送しない。全19種類の実通信網羅ではない。
- 共通ツール --representatives、workflow regional-representatives-live.yml。5秒間隔、最大26 HTTP要求、HTTP/通信異常後は全体停止。失敗時は生応答とsnapshotを保存。人道は780m参考線でありBRouterが人道を計算したものではない。周遊帰着誤差30m以下を追加確認。結果はActionsで確定。

### 代表モード試験の実行先
- 実通信: https://github.com/Penta2026/b_navi/actions/runs/49943389629
- 回帰: https://github.com/Penta2026/b_navi/actions/runs/49943389473
- 試験追加コミット: e7b67d0295a003ff903ec97aa2a916457776df29
- 2026-12-17 起動確認。最終結果は各ログの TRIP_RESULT を参照し、未完了区間を確認してから再試験すること。大型の成功済み案内・Smartは再送しない。

## 代表モード初回確定結果（run 49943389629）
- 50初心者案内 3/3、33808m（人道参考780m）、HTTP200×3。125探索案内 3/3、32306m、HTTP200×5。
- 50 Adventure周遊 5/6、50807m（人道参考1560m）。s6のHTTP400 watchdogで中断。125 Luxuryと大型高速優先は負荷抑制のため未実行。artifact 17066218124。
- 共通runnerに明示checkpoint入出力追加。30分以内、全計画一致、連続した完了prefix、全区間再監査、失敗時通信なし。ブラウザ永続保存は未実装。試験CLIでは元資料の照合後のみ復元する。
