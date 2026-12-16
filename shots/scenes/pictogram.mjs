// 操作マニュアル「ピクトグラム」(docs/manual/pictogram.md)
// 外来の「見本 恵子」(ピクトグラムの写真専用の撮影用の患者。記録を持たない)に、患者の帯にピクトグラムを出す記録
// (診療上の注意すべて・アレルギー・感染症・化学療法・透析・留置物・早期警告・Web 問診)を直接作り、帯と吹き出し、
// ピクトグラムを 1 つずつ撮る。施設の規則は、尿道カテーテルを 7 日を超えて留置したときの規則(foley-over-7)で出す
// (開発環境では有効にしてある)。早期警告は施設設定で有効にしてあることが前提。判断支援は外部のサービスが要るので撮らない。
// 撮影の前後に、この患者の記録を直接消し、取込待ちの問診は破棄にする。
import { addDays, fhirApi, openKarte, patientIdOf } from "../lib/karte.mjs";
import { SHOOTING_DATE } from "../lib/session.mjs";

const PATIENT = "見本 恵子";
const S = "http://fhir-client.local/CodeSystem";

// 注意区分マスタ(開発環境の初期値)のうち、ピクトグラムを持つもの。区分は帯の色を決める。
const CAUTIONS = [
  ["fall", "転倒リスク", "safety"],
  ["violence", "暴力・粗暴歴", "safety"],
  ["elopement", "離院リスク", "safety"],
  ["implant", "体内金属・ペースメーカー", "clinical"],
  ["contrast", "造影剤注意", "clinical"],
  ["anticoagulant", "抗凝固薬内服", "clinical"],
  ["cognition", "認知症・せん妄", "clinical"],
  ["wheelchair", "車椅子・移動介助", "clinical"],
  ["hearing", "聴覚障害", "clinical"],
  ["vision", "視覚障害", "clinical"],
  ["dnar", "DNAR", "advance-directive"],
  ["no-transfusion", "輸血拒否", "advance-directive"],
  ["unpaid", "未収金", "administrative"],
  ["privacy", "要配慮(個人情報制限)", "administrative"],
  ["alert", "その他の注意", "administrative"],
];

export default async function ({ page, login, mark, clearMarks, shot }) {
  await login("doctor");
  await openKarte(page, PATIENT);
  const patientId = patientIdOf(page);
  await cleanUp(page, patientId);
  await createRecords(page, patientId);
  await page.reload();

  const header = page.locator(".karte-page__header");
  const badge = (label) => header.locator(`button.patient-header__caution[aria-label^="${label}"]`);
  const ordered = [
    ...CAUTIONS.map(([code, name]) => [code, badge(name)]),
    ["allergy-medication", badge("薬剤アレルギー:")],
    ["allergy-other", badge("アレルギー:")],
    ["infection", badge("MRSA 陽性")],
    ["chemotherapy", badge("化学療法:")],
    ["dialysis", badge("透析:")],
    ["line-drain", header.locator("button.patient-header__caution--line-drain")],
    ["early-warning", badge("早期警告:")],
    ["intake", badge("取込待ちの問診")],
  ];
  for (const [, locator] of ordered) await locator.waitFor();
  await page.waitForLoadState("networkidle");
  await page.mouse.move(1500, 700);

  // ピクトグラムを 1 つずつ
  for (const [key, locator] of ordered) await shot(iconName(key), { target: locator, padding: 4 });

  // 留置日数が警告日数を超えた管を足すと、留置物が危険色になり、施設の規則が出る
  await createOverdueCatheter(page, patientId);
  await page.reload();
  const rule = header.locator("button[class*='patient-header__caution--rule-']");
  await rule.waitFor();
  const lineDrainOver = header.locator("button.patient-header__caution--line-drain-over");
  await lineDrainOver.waitFor();
  await page.waitForLoadState("networkidle");
  await page.mouse.move(1500, 700);
  await shot(iconName("line-drain-over"), { target: lineDrainOver, padding: 4 });
  await shot(iconName("rule"), { target: rule, padding: 4 });

  // 帯の全体
  const strip = [header.getByText("氏名", { exact: true }).first(), rule];
  await mark(lineDrainOver, { label: 1, place: "corner" });
  await shot("01-header", { target: strip, padding: 16 });
  await clearMarks();

  // 吹き出し
  const allergyBadge = badge("薬剤アレルギー:");
  await allergyBadge.click();
  const popover = header.locator(".patient-header__popover");
  await popover.waitFor();
  await mark(allergyBadge, { label: 1, place: "corner" });
  await mark(popover.locator(".patient-header__popover-name").first(), { label: 2 });
  await mark(popover.getByRole("link", { name: "アレルギーを開く" }), { label: 3 });
  await shot("02-popover", { target: [allergyBadge, popover], padding: 24 });
  await clearMarks();
  await page.keyboard.press("Escape");

  await cleanUp(page, patientId);
}

/** ピクトグラムを 1 つずつ撮った写真の名前。 */
function iconName(key) {
  return `icon-${key}`;
}

/** 帯にピクトグラムを出す記録を作る。 */
async function createRecords(page, patientId) {
  const api = await fhirApi(page);
  const subject = { reference: `Patient/${patientId}` };

  for (const [code, name, category] of CAUTIONS) {
    await api.create({
      resourceType: "Flag",
      status: "active",
      category: [{ coding: [{ system: `${S}/flag-category`, code: category }] }],
      code: { coding: [{ system: `${S}/patient-caution`, code, display: name }] },
      subject,
      period: { start: addDays(SHOOTING_DATE, -30) },
    });
  }

  const allergy = (category, text, manifestation) => ({
    resourceType: "AllergyIntolerance",
    clinicalStatus: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical", code: "active" }] },
    verificationStatus: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/allergyintolerance-verification", code: "confirmed" }] },
    type: "allergy",
    category: [category],
    criticality: "high",
    code: { text },
    patient: subject,
    recordedDate: addDays(SHOOTING_DATE, -30),
    reaction: [{ manifestation: [{ text: manifestation }] }],
  });
  await api.create(allergy("medication", "ペニシリン系抗菌薬", "薬疹"));
  await api.create(allergy("food", "卵", "蕁麻疹"));

  await api.create({
    resourceType: "Observation",
    status: "final",
    category: [{ coding: [{ system: "http://terminology.hl7.org/CodeSystem/observation-category", code: "exam" }] }],
    code: { coding: [{ system: `${S}/infection-type`, code: "mrsa", display: "MRSA" }] },
    subject,
    effectiveDateTime: addDays(SHOOTING_DATE, -10),
    valueCodeableConcept: { coding: [{ system: `${S}/infection-result`, code: "positive", display: "陽性" }] },
    method: { coding: [{ system: `${S}/infection-source`, code: "referred", display: "他院からの情報" }] },
  });

  await api.create({
    resourceType: "ServiceRequest",
    status: "active",
    intent: "order",
    category: [{ coding: [{ system: `${S}/order-type`, code: "chemo-regimen", display: "化学療法" }] }],
    code: { text: "見本レジメン" },
    subject,
    authoredOn: addDays(SHOOTING_DATE, -14),
    occurrenceDateTime: addDays(SHOOTING_DATE, -14),
  });

  await api.create({
    resourceType: "ServiceRequest",
    status: "active",
    intent: "order",
    category: [{ coding: [{ system: `${S}/order-type`, code: "dialysis", display: "透析" }] }],
    code: { coding: [{ system: `${S}/dialysis-modality`, code: "hd", display: "血液透析(HD)" }], text: "血液透析(HD)" },
    subject,
    authoredOn: addDays(SHOOTING_DATE, -14),
    occurrenceDateTime: addDays(SHOOTING_DATE, -14),
  });

  await api.create(lineDrain(subject, "cvc", "中心静脈カテーテル", "vascular-central", "右内頸", addDays(SHOOTING_DATE, -5)));

  await api.create({
    resourceType: "Observation",
    status: "final",
    code: { coding: [{ system: `${S}/early-warning-score`, code: "news2", display: "NEWS2" }], text: "NEWS2" },
    subject,
    effectiveDateTime: `${SHOOTING_DATE}T08:30:00+09:00`,
    valueInteger: 6,
    interpretation: [{ coding: [{ system: `${S}/early-warning-band`, code: "medium", display: "中" }] }],
    component: [
      { code: { coding: [{ system: "http://loinc.org", code: "9279-1" }] }, valueInteger: 3 },
      { code: { coding: [{ system: "http://loinc.org", code: "2708-6" }] }, valueInteger: 3 },
    ],
  });

  await createIntakeResponse(page, patientId);
}

/** 警告日数(7 日)を超えて留置している尿道カテーテル。 */
async function createOverdueCatheter(page, patientId) {
  const api = await fhirApi(page);
  const subject = { reference: `Patient/${patientId}` };
  await api.create(lineDrain(subject, "foley", "尿道留置カテーテル", "urinary", "尿道", addDays(SHOOTING_DATE, -9)));
}

function lineDrain(subject, code, name, kind, site, start) {
  return {
    resourceType: "Procedure",
    status: "in-progress",
    category: { coding: [{ system: `${S}/procedure-category`, code: "line-drain", display: "留置物" }] },
    code: {
      coding: [
        { system: `${S}/line-drain-type`, code, display: name },
        { system: `${S}/line-drain-kind`, code: kind },
      ],
      text: name,
    },
    subject,
    performedPeriod: { start: `${start}T10:00:00+09:00` },
    bodySite: [{ text: site }],
  };
}

/** 患者が答えた Web 問診(取込待ち)。職員がリンクを発行し、患者として生年月日で確かめて回答する。 */
async function createIntakeResponse(page, patientId) {
  const { csrf_token: csrf } = await (await page.request.get("/auth/session")).json();
  const ok = async (response) => {
    if (!response.ok()) throw new Error(`${response.url()}: ${response.status()} ${await response.text()}`);
    return response.json();
  };
  const link = await ok(
    await page.request.post("/intake/links", { headers: { "X-CSRF-Token": csrf }, data: { patient_id: patientId } }),
  );
  const token = link.path.split("/").pop();
  const patient = await ok(await page.request.get(`/fhir/Patient/${patientId}`));
  await ok(
    await page.request.post("/intake/public/verify", {
      headers: { "X-Intake-Token": token },
      data: { birth_date: patient.birthDate },
    }),
  );
  await ok(
    await page.request.post("/intake/public/responses", {
      headers: { "X-Intake-Token": token },
      data: { questionnaire_url: link.questionnaire_urls[0], answers: [] },
    }),
  );
}

/** この患者の記録をすべて消し、取込待ちの問診を破棄にする(撮影用の患者は記録を持たない)。 */
async function cleanUp(page, patientId) {
  const api = await fhirApi(page);
  for (const type of ["Flag", "AllergyIntolerance", "Observation", "Procedure", "ServiceRequest"]) {
    for (const row of await api.search(type, { patient: patientId, _count: "500" })) await api.remove(type, row.id);
  }
  const { csrf_token: csrf } = await (await page.request.get("/auth/session")).json();
  const { items } = await (await page.request.get(`/intake/responses?patient_id=${patientId}&status=pending`)).json();
  for (const item of items) {
    await page.request.patch(`/intake/responses/${item.id}`, {
      headers: { "X-CSRF-Token": csrf },
      data: { status: "discarded" },
    });
  }
}
