# 医事会計システム連携のシーケンス図

<!-- ../fhir-client/docs/order-flows/receipt-computer.md から scripts/sync-flows.mjs で作る。直接編集しない。 -->

運用の流れは[医事会計システム連携の業務フロー](../flows/receipt-computer.md)にあります。

## シーケンス図の前提

- **医事会計システム**: 図では製品を問わない名前で書きます。いま繋げられる製品は日レセ(WebORCA)で、製品ごとの電文と語彙は backend のアダプタ(`Integrations::Orca`)に閉じています。日レセの API との対応は「日レセの API との対応」にまとめます。
- **上流**: backend が読み書きする FHIR サーバーです。図では「上流 FHIR」と書きます。連携の backend は `Integrations::FhirStore` で上流を直接読み書きし、検索は `Prefer: handling=strict` で投げます(未対応の条件を黙殺させないため)。
- **独自 API**: 連携の入口は `/integrations/receipt/*` です(`Integrations::Receipt::*Controller`)。図のパスの `…` は `/integrations/receipt` です。ログインのセッションで認証し、連携が無効なら 404 を返します。
- **通知の入口だけは別の認証**: `POST …/events` はブラウザから呼ばれず、院内エージェントが受信トークン(Bearer)で呼びます。
- **状態はカルテに置かない**: 送信済みか・会計済みかは、そのつど医事会計システムに訊きます。例外は送った内容の指紋の控え(`receipt_billing_submissions`)で、送信後の変更の検知にだけ使います。
- **同期で処理する**: 送信も取り込みもジョブにせず、リクエストの中で終えます。記録は `log/integrations/receipt_computer.log` に JSON Lines で残ります。
- **中立の値**: アダプタから外へ出るのは `ReceiptComputer::Records` の値オブジェクトだけです。**剤**は医事会計システムへ送る診療行為のまとまり(`BillingItem`)、**登録キー**は同じ登録かを確かめる不透明な値(日レセでは `Medical_Uid`)です。
- **図の省略**: 上流と医事会計システムの応答は、判断に使うものだけ矢印にします。

## データの置き場

| 情報 | 置き場 | 書く部品 |
|---|---|---|
| 患者の基本情報 | 上流の `Patient` | `PatientImporter`、`PatientRegistrar` |
| 保険・公費 | 上流の `Coverage`(1 保険・1 公費に 1 つ) | `CoverageImporter` |
| 保険の組 | `Coverage.class`(`billing-set`。値は医事会計システムのキー) | `CoverageImporter` |
| 受付 | 上流の `Appointment`(当日受付と同じ形) | `ReceptionImporter` |
| 医事課あての通知 | 上流の `Task`(`receipt-patient-mismatch` / `receipt-patient-deleted`) | `PatientNotice` |
| 病名・診療行為・会計の結果 | 医事会計システム | アダプタ |
| 送った内容の指紋 | backend の `receipt_billing_submissions` | `BillingSender`、`BillingChanges` |
| 接続先・受信トークン・コード対応表 | backend の外部システム連携の設定 | 管理画面 |

- **取り込みのキー**: `Patient` は患者番号の `identifier`、`Coverage` は `<患者番号>:<保険の内容のハッシュ>`、`Appointment` は受付キーの `identifier` で条件付き更新します。同じ通知が 2 度届いても結果は同じです。
- **仮番号**: 専用の identifier system(`provisional-patient-number`)で持ちます。付け替えたあとも残すので、前の番号で検索できます。
- **身元不明**: `meta.tag` の `patient-tag|unidentified` です。

## 部品

| 操作 | 画面 | backend |
|---|---|---|
| 連携の有効・無効 | `useReceiptStatus`(`api/receiptQueries.ts`) | `StatusController` |
| 通知の受け取り | – | `EventsController`、`ReceiptComputer::EventHandler` |
| 医事から取込 | `components/KarteCoverageSection.tsx` | `PatientsController#refresh` |
| カルテで登録する患者 | `hooks/usePatientRegistration.tsx`、`components/PatientRegistration.tsx` | `PatientsController#create` / `#adopt`、`PatientRegistrar` |
| 医事へ登録 | `components/KarteCoverageSection.tsx` | `PatientsController#register` / `#adopt` |
| 医事送信 | `components/BillingSendModal.tsx` | `BillingsController`、`BillingSender`、`BillingClaimBuilder`、`DiagnosisCollector` |
| 一覧の表示 | `pages/OutpatientListPage.tsx`、`lib/receiptBillingState.ts` | `BillingsController#states` / `#changes`、`BillingChanges` |
| 病名だけの医事送信 | `components/DiagnosisSendModal.tsx` | `DiagnosesController`、`DiagnosisSync` |
| 接続・コード変換 | `pages/ExternalSystemSettingsPage.tsx`、`pages/ExternalCodeMappingPage.tsx` | `ExternalSystems`、`CodeMapper` |

- 画面の呼び出しは `api/receiptClient.ts`、hook は `api/receiptQueries.ts` にまとめてあります。
- backend の部品は `app/services/integrations/receipt_computer/`、日レセのアダプタは `app/services/integrations/orca/` にあります。
- 院内エージェントは別リポジトリ(`fhir-client-agent`)です。医事会計システムの PUSH 通知(WebSocket)を、製品に依らない形のイベントに直して送ります。

## 患者と保険の取り込み

```mermaid
sequenceDiagram
  autonumber
  participant RC as 医事会計システム
  participant Ag as 院内エージェント
  participant BE as backend
  participant FHIR as 上流 FHIR

  RC-)Ag: 患者が変わった通知
  Ag->>BE: POST …/events(patient.changed)
  BE->>BE: 同じ患者の通知を直列にする
  BE->>RC: 患者と保険の組を読む
  RC-->>BE: 患者・保険・公費
  BE->>FHIR: 患者番号で Patient を検索
  FHIR-->>BE: カルテの患者(いれば)
  BE->>BE: 同じ人かを確かめる
  alt 同じ人、またはカルテにいない
    BE->>FHIR: Patient を作成または更新
    BE->>FHIR: Coverage を条件付き PUT
    BE->>FHIR: 無くなった Coverage を cancelled
    BE-->>Ag: 202
  else 別人
    BE->>FHIR: 医事課あての Task を POST
    BE-->>Ag: 422
  end
```

イベントは 5 種類で、どれも患者番号を持ちます。

| イベント | backend がすること |
|---|---|
| `patient.changed` | 上の図。中身は通知に入っていないので、必ず医事会計システムから読み直す |
| `patient.deleted` | カルテの患者には触らず、いれば Task「医事の患者削除」を作る |
| `reception.created` / `reception.updated` | 患者と保険を取り込んでから、`Appointment` を条件付き PUT する |
| `reception.canceled` | 診察(`Encounter?appointment=`)が無いときだけ `cancelled` にする |

受付の取り込みの図は [外来の受付から会計までのシーケンス図](outpatient.md)「[レセコンからの受付](outpatient.md#レセコンからの受付)」にあります。

| 応答 | 意味 | 院内エージェント |
|---|---|---|
| 202 | 処理した | 次へ進む |
| 400 | イベントの形が不正 | 再送しない |
| 401 | 受信トークンが違う | 再送しない |
| 404 | 連携が無効(受信トークンが無い) | 再送しない |
| 422 | 別人だった・医事会計システムに患者がいない | 再送しない(再送しても直らない) |
| 503 | 医事会計システムか上流につながらない | 退避して、復旧後に送り直す |

- **直列化**: 患者番号ごとの `pg_advisory_xact_lock` です。同じ患者の通知が同時に走ると、条件付き作成が二重に成立するためです。
- **登録との排他**: 通知は `receipt:patient-registration` の鍵を共有で取り、カルテからの患者登録は排他で取ります。登録の直後に届く通知が、先に同じ番号の患者を作ることはありません。
- **本人確認**: `PatientResource.identity_differences` です。別人なら `PatientMismatch` を上げ、`PatientNotice` が Task を作ります。
- **残すもの**: `Patient` は旧姓・通称名・携帯電話・メールを残します。`Coverage` は丸ごと書き直しますが、資格確認の拡張だけ今ある値を引き継ぎます。
- **取りこぼしの回復**: 患者 1 人は「医事から取込」(次の図)、まとめては `bin/rails integrations:receipt:resync`(取り込み済みの患者を洗い直す)です。

## 医事から取込

```mermaid
sequenceDiagram
  autonumber
  actor Mc as 医事課
  participant UI as ブラウザ
  participant BE as backend
  participant RC as 医事会計システム
  participant FHIR as 上流 FHIR

  Mc->>UI: 「医事から取込」
  UI->>BE: POST …/patients/refresh
  BE->>FHIR: Patient を読む(患者番号)
  BE->>RC: 患者と保険の組を読む
  RC-->>BE: 患者・保険・公費
  BE->>FHIR: Patient と Coverage を書く
  BE-->>UI: 取り込んだ保険と無効にした数
  UI->>UI: 患者と保険を読み直す
```

- 通知と同じ `EventHandler#import_patient` を通ります。直列化の鍵は取りません。
- 別人だったときは 409(`code: mismatch`)で、違っていた項目を文言で返します。Task は作りません。
- 仮番号の患者は医事会計システムにいないので、画面は「医事から取込」の代わりに「医事へ登録」を出します。

## カルテで登録する患者

```mermaid
sequenceDiagram
  autonumber
  actor St as 受付
  participant UI as ブラウザ
  participant BE as backend
  participant RC as 医事会計システム
  participant FHIR as 上流 FHIR

  St->>UI: 患者情報を入れて「登録」
  UI->>BE: POST …/patients(Patient)
  BE->>RC: 同じ氏名・生年月日・性別を探す
  RC-->>BE: 候補(いなければ空)
  BE->>BE: 登録の排他の鍵を取る
  BE->>RC: 患者を登録
  RC-->>BE: 払い出した患者番号
  BE->>FHIR: その番号の Patient を検索
  FHIR-->>BE: なし
  BE->>FHIR: POST Patient(払い出した番号)
  FHIR-->>BE: Patient
  BE-->>UI: 201 Patient
  RC-)BE: 患者が変わった通知(エージェント経由)
```

図は候補がいないときの流れです。分かれ道は応答で決まります。

| 応答 | 意味 | 画面の続き |
|---|---|---|
| 201 | 登録できた | 登録した患者で先へ進む |
| 409 `duplicates` | 候補がいる(登録していない) | 「選択」→ `POST …/patients/adopt`、「別の患者として登録」→ `force=true` で送り直す |
| 502 `unreachable` | 医事会計システムにつながらない | 「仮番号で登録」→ ブラウザが仮番号を採番して `Patient` を作る(`createProvisionalPatient`) |
| 409 `number_taken` | 払い出した番号をカルテの別の患者が使っている | エラーを出す。医事会計システムの登録は残る |
| 409 `mismatch` | `adopt` で、仮番号の患者と候補が別人 | エラーを出す |

| 呼び出し | すること |
|---|---|
| `POST …/patients` | 重複を確かめ、医事会計システムに登録し、払い出された番号で `Patient` を作る |
| `POST …/patients/register` | 仮番号の患者を登録し、`Patient` の患者番号を付け替える(PUT)。身元不明・登録済みは 502 で断る |
| `POST …/patients/adopt` | 候補の患者を取り込む。`patient_id` があれば、その仮番号の患者を候補の番号に付け替えてから取り込む |

- **登録の直後の通知**: 医事会計システムは、自分への登録も通知します。通知の取り込みは登録の鍵が外れるまで待ち、できた患者を上書きします(カルテだけが持つ値は残ります)。
- **身元不明の救急患者**: backend を通らず、はじめから仮番号で作ります。
- **連携が無効なとき**: カルテが患者番号を採番して作ります(`createPatientWithNumber`)。
- **仮番号の患者の送信**: `PatientRegistrar.receipt_number!` が医事送信と病名の送信を 404 で断ります。

## 医事送信の画面を開く

```mermaid
sequenceDiagram
  autonumber
  actor Mc as 医事課
  participant UI as ブラウザ
  participant BE as backend
  participant FHIR as 上流 FHIR
  participant RC as 医事会計システム

  Mc->>UI: 「医事送信」
  par 送る内容
    UI->>BE: GET …/billings/preview
    BE->>FHIR: その日の実施記録とオーダーを読む
    BE->>FHIR: 有効な保険病名を読む
    BE->>BE: 剤を組み、指紋を作る
    BE-->>UI: 病名・剤・送れない項目・指紋
  and 医事会計システムの状態
    UI->>BE: GET …/billings/status
    BE->>RC: 送信済みの登録を訊く
    BE->>RC: 会計済みかを訊く
    opt 会計済み
      BE->>RC: 会計の結果を読む
    end
    BE-->>UI: 状態・会計の結果・送ったときの指紋
  end
  UI->>UI: 指紋を比べて「送信後の変更」を出す
```

| 呼び出し | 渡すもの | 返るもの |
|---|---|---|
| `GET …/billings/preview` | `patient_id`・`date`・`practitioner_id` | 剤(区分つき)・病名・送れない項目・担当医の対応付け・いまの指紋 |
| `GET …/billings/status` | `patient_id`・`date`・`department_code` | `state`・会計の結果・送ったときの指紋 |

`state` と画面の対応です。

| `state` | 意味 | 画面 |
|---|---|---|
| `none` | 送っていない | 「送信」 |
| `sent` | 送ってあり、カルテから消せる | 「再送信」「送信取消」 |
| `opened` | 医事会計システムの画面で開いて保存された | 送信・取消を止め、理由を出す |
| `settled` | 会計済み | 送信・取消を止め、会計の結果を出す |

- **剤の組み立て**: `BillingClaimBuilder` が、実施記録から組む種別とオーダーから組む種別を `OrderCatalog` で振り分けます。区分名はアダプタの `describe_billing` が付けます。
- **指紋**: `ClaimFingerprint` が、剤と病名を並べ替えてから作ります。保険の組・担当医・診療開始時刻と「送れない項目」は入れません。
- **送ったときの指紋**: 控えの登録キーが、医事会計システムの登録キーと一致したときだけ返します。返らなければ、画面は「判定できません」と出します。
- **保険の組**: 画面が上流の `Coverage` から読みます(`fhir/coverageHelpers.ts`)。受付に保険の組があれば、初めから選びます。
- **プレビューの副作用**: 控えがあれば、いまの指紋と比べた結果(`content_changed`)を書き直します。外来患者一覧が拾えない削除も、これで一覧に反映されます。

## 送信・再送信

```mermaid
sequenceDiagram
  autonumber
  actor Mc as 医事課
  participant UI as ブラウザ
  participant BE as backend
  participant FHIR as 上流 FHIR
  participant RC as 医事会計システム

  Mc->>UI: 保険の組を選んで「送信」
  UI->>BE: POST …/billings
  BE->>BE: 患者番号と医師コードを確かめる
  BE->>FHIR: 有効な保険病名を読む
  BE->>RC: 病名を送る
  RC-->>BE: 病名の結果
  BE->>FHIR: その日の実施記録とオーダーを読む
  BE->>RC: 同じ日・同じ科の登録を訊く
  opt 登録がある(再送信)
    BE->>RC: 前の登録を消す(無くなるまで)
  end
  BE->>RC: 診療行為を登録
  opt 40 剤を超える
    BE->>RC: 残りの剤を追記
  end
  RC-->>BE: 結果・警告・登録キー
  BE->>BE: 指紋を控え、ログに残す
  BE-->>UI: 病名と診療行為の結果
  UI->>UI: 状態と一覧の表示を読み直す
```

| `POST …/billings` に渡すもの | 中身 |
|---|---|
| `patient_id`・`date` | 患者と診療日 |
| `department_code` | カルテの診療科コード。backend が対応表で読み替える |
| `practitioner_id` | 担当医。対応表に無ければ、送る前に `physician_unmapped` で止める |
| `coverage_set_key` | 選んだ保険の組のキー。アダプタだけが中身を解釈する |

| 結果(`outcome`) | 意味 | HTTP |
|---|---|---|
| `succeeded` | 送れた | 200 |
| `warning` | 送れたが、警告か送れなかった項目がある | 200 |
| `failed` | 診療行為を送れなかった | 502(本文に理由) |

- **「送信」と「再送信」は同じ呼び出し**: 登録の前に、同じ日・同じ科の登録を消し切ります。保険の組を変えた送り直しで、前の分が残らないようにするためです。
- **消せない登録**: 医事会計システムの画面で開いて保存された登録は、API から消せません。横に別の登録を並べないよう、失敗を返します。
- **消したあとに登録が落ちたとき**: 「医事会計側のデータは消えています」と返します。追記の途中で落ちたときは、何剤まで登録されたかを返します。
- **成功と言わない警告**: 保険の組がゼロのまま登録された警告などは、医事会計システムが成功と答えても失敗にします。応答の保険の組が送った値と違うときも失敗です。
- **病名の結果**: 病名と診療行為は別の電文なので、結果も別に返します。病名だけ落ちたときは控えを消し、次に開いたとき「判定できません」にします。
- **診療開始時刻**: その日の外来の `Encounter` の `period.start` を添えます。時間外などの判定は医事会計システムに任せます。
- **初診料・再診料**: 自動算定を頼む印を付けて送ります(`auto_basic_fee`)。

## 送信取消

```mermaid
sequenceDiagram
  autonumber
  actor Mc as 医事課
  participant UI as ブラウザ
  participant BE as backend
  participant RC as 医事会計システム

  Mc->>UI: 「送信取消」
  UI->>BE: DELETE …/billings
  BE->>RC: 同じ日・同じ科の登録を訊く
  BE->>RC: 登録を消す(無くなるまで)
  RC-->>BE: 結果
  BE->>BE: 指紋の控えを消し、ログに残す
  BE-->>UI: 結果
  UI->>UI: 状態と一覧の表示を読み直す
```

- 消す登録が無ければ `not_found`、途中で止まれば `partially_deleted` を返します。どちらも 502 で、理由を画面に出します。
- 病名は消しません。病名を消すのは、病名だけの医事送信です。

## 外来患者一覧の表示

```mermaid
sequenceDiagram
  autonumber
  participant UI as ブラウザ
  participant BE as backend
  participant RC as 医事会計システム
  participant FHIR as 上流 FHIR

  par 受診ごとの状態
    UI->>BE: GET …/billings/states?date
    BE->>RC: その日の会計済みの受付を読む
    BE->>RC: その日の送信済みの登録を読む
    BE-->>UI: 受診ごとの状態
  and 送信後の変更
    UI->>BE: GET …/billings/changes?date
    BE->>FHIR: 控えのある患者の更新を検索
    BE->>FHIR: 更新のあった患者の送信内容を読む
    BE->>BE: 指紋を作り直し、控えに書く
    BE-->>UI: 受診ごとの「変更あり」
  end
  UI->>UI: 行と突き合わせて印を出す
```

- **問い合わせは日付で 1 回ずつ**: 患者ごとに訊くと、行の数だけ往復するためです。未送信の受診は応答に並びません。
- **行との突き合わせ**: 患者番号と診療科で当てます。どちらかに診療科が無ければ患者番号だけで当て、会計済 > 開かれた登録 > 送信済の順に採ります。どれにも当たらない診察終了済みの行が「未送信」です(`lib/receiptBillingState.ts`)。
- **読み替え**: 患者番号はゼロ埋めを外してカルテの形に、診療科はカルテのコードに読み替えて返します。
- **「変更あり」の絞り方**: 送信内容の材料になる型を、控えのある患者を 50 人ずつ束ねて、控えより後の更新だけ検索します。更新のあった患者だけ指紋を作り直します。
- **拾えない変更**: 物理削除は更新の検索に出ないので、一覧では拾えません。医事送信の画面を開いたときに拾います。
- **読み直し**: 30 秒は読み直さず、「自動更新」がオンの端末では一覧と一緒に 1 分ごとに読み直します。送信・取消のあとはすぐ読み直します。

## 病名だけの医事送信

```mermaid
sequenceDiagram
  autonumber
  actor Mc as 医事課
  participant UI as ブラウザ
  participant BE as backend
  participant FHIR as 上流 FHIR
  participant RC as 医事会計システム

  Mc->>UI: 病名タブの「医事送信」
  UI->>BE: GET …/diagnoses/preview
  BE->>RC: 登録済みの病名を読む
  BE->>FHIR: 患者の保険病名をすべて読む
  BE->>BE: 病名と開始日で突き合わせる
  BE-->>UI: 病名ごとの状態・医事会計にだけある病名
  Mc->>UI: 保険の組と消す病名を選んで「送信」
  UI->>BE: POST …/diagnoses
  BE->>BE: 読み直して突き合わせ直す
  BE->>RC: 追加・更新・削除を送る
  RC-->>BE: 結果・警告
  BE-->>UI: 結果と送れなかった病名
  UI->>UI: 突き合わせを読み直す
```

| `POST …/diagnoses` に渡すもの | 中身 |
|---|---|
| `patient_id` | 患者 |
| `coverage_set_key` | 追加する病名に付ける保険の組 |
| `delete_keys` | 「医事会計にだけある病名」のうち、消すもののキー |

- **控えを持たない**: 開くたび・送るたびに突き合わせます(`DiagnosisSync`)。カルテの病名の削除は物理削除で跡が残らないので、「医事会計にだけある病名」として出し、消すかは利用者が選びます。
- **突き合わせのキー**: アダプタの `diagnosis_key` が返す不透明な値です。日レセでは、病名のコードの並びと開始日です。
- **送る日付**: 診療日ではなく `FacilityClock.today` です(病名は診療日に結び付きません)。
- **更新と削除の写し方**: 更新は、登録済みの病名の診療科と保険の組をそのまま写します。削除は、読んだ値をそのまま写して送ります(一致しないと医事会計システムが対象を見つけられません)。
- **主病名**: カルテの印が正です。印の無い病名を送ると、医事会計システムの主病名の印も外れます。

## 日レセの API との対応

アダプタ(`Integrations::Orca::Adapter`)が使う日レセの API です。連携は HTTP の XML と PUSH 通知で行います。

| すること | 日レセの API | 部品 |
|---|---|---|
| 接続テスト、診療科・医師の候補 | `system01lstv2` | `SystemApi` |
| 患者の基本情報 | `patientgetv2` | `PatientApi` |
| 保険と公費の組み合わせ | `patientlst6v2` | `PatientApi` |
| 同じ氏名・生年月日の患者を探す | `patientlst3v2` | `PatientApi` |
| 患者の登録(番号の払い出し) | `patientmodv2` | `PatientApi` |
| 診療行為の登録・追記・削除 | `medicalmodv2`(class 01 / 04 / 02) | `MedicalApi`、`MedicalMessage` |
| 送信済みの登録を訊く | `tmedicalgetv2` | `MedicalApi` |
| 会計済みの受付 | `acceptlstv2`(class 02) | `AcceptApi` |
| 会計の結果 | `incomeinfv2` | `IncomeApi` |
| 病名の登録・更新・削除 | `diseasev2` | `DiseaseApi`、`DiseaseMessage` |
| 登録済みの病名 | `diseasegetv2` | `DiseaseApi` |
| 入院・訂正・担当医・転科転棟転室・異動取消・退院・退院取消・入院取消 | `hsptinfmodv2`(01 / 12 / 03 / 08 / 09 / 02 / 07 / 05) | `AdmissionApi`、`AdmissionMessage` |
| 入院 1 件の今の姿 | `hsptinfv2` | `AdmissionApi` |
| その日に在院していた入院(一覧の印) | `hsfindv3` | `AdmissionApi` |
| 病棟・病室の候補 | `hsconfwardv2` | `AdmissionApi` |

- **診療行為は中途終了データ**: カルテが送るのは会計の前のデータで、医事課が日レセの画面で開いて会計します。
- **送り直し**: 外来は置換(class 03)が使えないので、削除(02)してから登録(01)します。入院(`InOut=I`)は同じ日の登録が弾かれずに重なるので、同じく消し切ってから登録します。入院の中途終了データは `tmedicalgetv2` に `InOut=1` を付けたときだけ返ります。
- **送信済みの見分け**: `tmedicalgetv2` に `Medical_Uid` つきで並べば送信済み、`Medical_Uid` が消えているか展開の印があれば、日レセの画面で開かれています。
- **入院は 1 件を揃える**: 操作 1 つを電文 1 つにせず、`Encounter` から入院の経過を組み、日レセの今の姿と比べて足りない処理を古い順に送ります(`AdmissionSync`)。
- **ほかの製品を足すとき**: アダプタを 1 つ書き、外部システムの定義(`external_systems.rb`)に登録します。画面と `ReceiptComputer` の部品は変わりません。
- **検証環境**: 別リポジトリ(`weborca-dev`)の WebORCA です。点数計算の正しさは検証の対象外で、電文の形と往復の確認に使います。

## 医事会計と SS-MIX2

この文書の流れそのものが医事会計への送信で、何を剤にするかは各種別の文書の「医事会計と SS-MIX2」に書いてあります。SS-MIX2 には、連携の操作(取り込み・医事送信・病名の送信)そのものは出しませんが、取り込みで書いた `Patient` と受付の `Appointment` は、カルテで登録したときと同じく上流への書き込みなので、有効にしている施設では患者情報の更新と受付のメッセージになります。
