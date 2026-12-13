# 工程16.4 進行方向・車線規制解析
16.2/16.3を継承。lane-rules-core.jsは独立エンジン。既存のapp.js、HTML、SW、通常ルート検索、GPS監視、保存データは変更しない。
## 入力と出力
BNaviLaneRules.analyze(candidate,junction,{vehicle,jartic,sourceStatus})。candidateは16.2の検出結果、junctionは16.3のOSM原本由来の接続レコード。junctionId、approachId/WayId、departureId/WayIdを照合する。vehicleは明示的moped/motorcycleのみ（排気量からは決めない）。sourceStatus指定時はreadyかつcomplete必須。各laneはindex（進行方向左から1）、turns（複合方向、未知null）、access、changeLeft/Right（true/false/null）、destination。boundariesは左右の移動を別々に保持。state=unknown/partial/reference/restricted。compatibleは地図上の矢印と経路方向が一致する参考車線番号のみ。recommendedは常に空、legalPermissionはunknownまたはmapped-prohibition。法的許可や安全な車線変更を断定しない。
## 規則
- 方向別lanes/turn:lanes/change:lanes/destination:lanesを優先。一方通行の場合のみ無方向の車線タグを使用。逆方向一方通行-1も進行方向左からの並びを反転しない。双方向合計数を片方向に流用しない。空欄/noneは直進扱いしない。車線数不一致、共用中央車線、可変・複雑車線は推奨しない。
- change:lanesはyes/no/not_left/not_right/only_left/only_rightを左右別に解釈。隣接車線で非対称でも保持。両方向禁止と物理的な黄色実線を同一視しない。色・路面標示はこのデータだけでは断定しない。
- access/vehicle/motor_vehicle/moped/motorcycleの一般・方向別・車線別タグを解析。bus/psv/taxi/hov/bicycleの特別指定は保守的にspecial-use。アクセス欠損はunknown。条件付き・時間帯・例外の完全な評価は未実装、該当タグがあれば参考候補を抑止。50cc等一般原付の右折は二段階右折判定に必要な条件が未確認のため候補を抑止。
- via-nodeのrestriction関係でfrom/via/toを照合し、no_*とonly_*、対応車種の指定/exceptを解釈する。条件付き、同じway、未対応connectivity等は保留。16.3抽出のrestrictionCoverageはpartialで、規制関係がないことは合法の証明でない。
- JARTIC原文は未解釈。近い座標だけから車線や方向へ紐付けしない。原文入力があれば参考候補を抑止。正式データ変換と照合、時間帯条件、via-wayやconnectivityの追加解析は今後の課題。
## 検証
合成データで複合方向、逆方向、一方通行-1、空欄、車線数矛盾、非対称進路変更、車種別アクセス、特別車線、条件付き、原付右折、規制関係/例外、鮮度・接続不一致を検証。実全国データの配信・JARTIC変換・実走は未検証。16.5では参考表示と不明表示を分離し、compatibleを通行許可と表現しない。
## 参考
https://wiki.openstreetmap.org/wiki/Key:turn
https://wiki.openstreetmap.org/wiki/Key:change
https://wiki.openstreetmap.org/wiki/Directional
https://wiki.openstreetmap.org/wiki/Relation:restriction
https://wiki.openstreetmap.org/wiki/Conditional_restrictions
