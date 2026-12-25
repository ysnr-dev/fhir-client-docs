// 操作マニュアル「治療効果」(docs/manual/tumor-response.md)
// 外来の「見本 次郎」(撮影用の架空の患者。結腸癌)に、承認済のレジメン mFOLFOX6 を撮影日の 5 週前から適用し、
// 投与前の CT をベースラインに、撮影日の CT で効果判定(PR)を登録する。続けて時計を 8 週進め、進行(PD)と判定した評価を足して、
// 「治療効果」タブの推移と、レジメンを中止するときの根拠の評価を撮る(中止はしない)。
// 根拠にする読影レポート 3 件は写真の前提なので、シーンが直接作る。撮影の前後に、この患者のオーダー・読影レポート・評価を消す。
import { addDays, blur, dayGroup, fhirApi, labeled, menuItem, openKarte, patientIdOf, removeOrdersOf, settle } from "../lib/karte.mjs";
import { SHOOTING_DATE } from "../lib/session.mjs";

const PATIENT = "見本 次郎";
const REGIMEN = "mFOLFOX6";
const REGIMEN_START = addDays(SHOOTING_DATE, -35);
const BASELINE = addDays(SHOOTING_DATE, -40);
const PROGRESSED = addDays(SHOOTING_DATE, 56);

const REPORTS = [
  {
    date: BASELINE,
    findings: "肝 S6 に 42 mm、S8 に 28 mm の低吸収腫瘤を認める。\n上行結腸に壁肥厚あり。腹水なし。",
    conclusion: "多発肝転移",
  },
  {
    date: SHOOTING_DATE,
    findings: "肝 S6 の腫瘤は 26 mm(前回 42 mm)、S8 の腫瘤は 18 mm(前回 28 mm)に縮小。\n上行結腸の壁肥厚は残存。新たな病変なし。腹水なし。",
    conclusion: "肝転移は縮小",
  },
  {
    date: PROGRESSED,
    findings: "肝 S6 の腫瘤は 35 mm(前回 26 mm)、S8 の腫瘤は 24 mm(前回 18 mm)に増大。\n上行結腸の壁肥厚は残存。腹水なし。",
    conclusion: "肝転移は増大",
  },
];

export default async function ({ page, login, mark, clearMarks, shot }) {
  await login("doctor");
  await openKarte(page, PATIENT);
  const patientId = patientIdOf(page);
  const cleanUp = () => removeTumorRecords(page, patientId);
  await cleanUp();
  await createReports(page, patientId);
  await page.reload();
  const pane = page.locator(".karte-right");
  await pane.waitFor();
  await applyRegimen(page, pane);

  // 化学療法タブのレジメン詳細から評価を始める
  const tab = page.locator(".karte-left .karte-tabpanel");
  await openTab(page, "化学療法");
  await tab.getByRole("tab", { name: "レジメン詳細" }).click();
  const summary = tab.locator(".regimen-detail__summary").first();
  const evaluate = summary.getByRole("button", { name: "評価", exact: true });
  await evaluate.waitFor();
  await page.waitForLoadState("networkidle");
  await mark(evaluate, { label: 1, place: "right" });
  await shot("01-open", { target: [tab.locator(".chemo-views"), summary], padding: 24 });
  await clearMarks();
  await evaluate.click();

  // ベースライン
  const modal = page.locator(".modal").filter({ hasText: "治療効果(評価)" });
  const fieldset = (legend) => modal.locator("fieldset").filter({ has: page.locator("legend", { hasText: legend }) });
  await fieldset("評価").waitFor();
  await page.waitForLoadState("networkidle");
  await labeled(modal, "評価日").locator("input").fill(BASELINE);
  const problem = labeled(modal, "病名").locator("select");
  await problem.selectOption({ label: "#1 結腸癌" });
  const source = modal.getByLabel("根拠の読影レポート").first();
  await source.selectOption({ label: `${BASELINE} 多発肝転移` });
  await modal.locator(".tumor-response__report").getByText("低吸収腫瘤").waitFor();
  await addLesion(modal, "標的", { site: "肝", name: "S6", longest: 42, short: 35 });
  await addLesion(modal, "標的", { site: "肝", name: "S8", longest: 28, short: 22 });
  await addLesion(modal, "非標的", { site: "大腸", name: "上行結腸" });
  await openTall(page, modal);
  await mark(labeled(modal, "評価日"), { label: 1, place: "corner" });
  await mark(labeled(modal, "判定方式"), { label: 2, place: "corner" });
  await mark(labeled(modal, "病名"), { label: 3, place: "corner" });
  await mark(modal.locator(".tumor-response__checks"), { label: 4 });
  await mark(source, { label: 5 });
  await mark(modal.locator(".tumor-response__reports"), { label: 6, place: "corner" });
  await mark(modal.locator(".tumor-response__lesions"), { label: 7 });
  await mark(modal.getByRole("button", { name: "標的追加", exact: true }), { label: 8 });
  await mark(modal.getByRole("button", { name: "登録", exact: true }), { label: 9, place: "corner" });
  await shot("02-baseline", { target: modal });
  await clearMarks();
  await register(modal);

  // 効果判定
  await evaluate.click();
  await fieldset("評価(効果判定)").waitFor();
  await page.waitForLoadState("networkidle");
  await source.selectOption({ label: `${SHOOTING_DATE} 肝転移は縮小` });
  await modal.locator(".tumor-response__report").getByText("縮小").first().waitFor();
  await fillDiameters(modal, { S6: [26, 21], S8: [18, 14] });
  await openTall(page, modal);
  await mark(labeled(modal, "系列"), { label: 1, place: "corner" });
  await mark(modal.locator(".tumor-response__lesions"), { label: 2 });
  await mark(modal.getByRole("button", { name: "新病変追加" }), { label: 3, place: "right" });
  await mark(modal.locator(".tumor-response__calc"), { label: 4 });
  await mark(labeled(modal, "総合効果"), { label: 5 });
  await mark(modal.getByRole("button", { name: "登録", exact: true }), { label: 6, place: "corner" });
  await shot("03-response", { target: modal });
  await clearMarks();
  await register(modal);

  // カルテのカード
  await page.locator(".karte-tabs__list").getByRole("tab", { name: "カルテ", exact: true }).click();
  const card = dayGroup(page, SHOOTING_DATE).locator(".karte-card").filter({ hasText: "径和" }).first();
  await card.waitFor();
  await page.waitForLoadState("networkidle");
  await card.getByRole("button", { name: /の操作$/ }).click();
  await menuItem(page, "治療効果表示").waitFor();
  await mark(menuItem(page, "治療効果表示"), { label: 1 });
  await shot("04-card", { target: [card, page.locator(".row-menu__items").last()] });
  await clearMarks();
  await page.keyboard.press("Escape");

  // 8 週後の CT で進行と判定する
  await page.clock.setSystemTime(new Date(`${PROGRESSED}T09:00:00+09:00`));
  await page.reload();
  await pane.waitFor();
  await openTab(page, "治療効果");
  await tab.getByRole("button", { name: "評価", exact: true }).click();
  await fieldset("評価(効果判定)").waitFor();
  await page.waitForLoadState("networkidle");
  await source.selectOption({ label: `${PROGRESSED} 肝転移は増大` });
  await fillDiameters(modal, { S6: [35, 28], S8: [24, 19] });
  await register(modal);

  // 治療効果タブ
  const table = tab.locator(".tumor-response__table");
  await table.locator("tbody").nth(2).waitFor();
  await page.waitForLoadState("networkidle");
  await mark(tab.locator(".tumor-response__summary"), { label: 1, place: "corner" });
  await mark(tab.locator(".tumor-response__chart"), { label: 2, place: "corner" });
  await mark(table, { label: 3, place: "corner" });
  await mark(table.getByRole("button", { name: `${PROGRESSED} の評価の操作` }), { label: 4, place: "corner" });
  await mark(tab.getByRole("button", { name: "評価", exact: true }), { label: 5, place: "corner" });
  await shot("05-tab", { target: [tab.locator(".karte-tabpanel__header"), table], padding: 24 });
  await clearMarks();

  // レジメンの中止: 根拠の評価(中止はしない)
  await openTab(page, "化学療法");
  await tab.getByRole("tab", { name: "レジメン詳細" }).click();
  await tab.getByRole("button", { name: "レジメン中止" }).click();
  const revoke = page.locator(".modal").filter({ hasText: "レジメンの中止" });
  await labeled(revoke, "理由").locator("select").selectOption({ label: "病勢進行" });
  await page.waitForLoadState("networkidle");
  await blur(page);
  await mark(labeled(revoke, "理由"), { label: 1 });
  await mark(labeled(revoke, "根拠の評価"), { label: 2, place: "right" });
  await shot("06-discontinue", { target: revoke });
  await clearMarks();
  await revoke.getByRole("button", { name: "キャンセル" }).click();
  await revoke.waitFor({ state: "detached" });

  await cleanUp();
}

/** 「診療情報」にまとめたタブを開く。 */
async function openTab(page, name) {
  await page.locator(".karte-tabs__group").filter({ hasText: "診療情報" }).locator(".karte-tabs__tab").hover();
  await page.locator(".karte-tabs__menu").getByText(name, { exact: true }).click();
  await page.mouse.move(960, 1070);
  await page.waitForLoadState("networkidle");
}

/** 右側でレジメンを適用する(適用の操作は「化学療法」のページで撮る)。 */
async function applyRegimen(page, pane) {
  await pane.getByRole("button", { name: "化学療法", exact: true }).click();
  await pane.locator(".regimen-picker__item").filter({ hasText: REGIMEN }).click();
  const form = pane.locator(".regimen-apply");
  await form.waitFor();
  await page.waitForLoadState("networkidle");
  await labeled(form, "開始日").locator("input").fill(REGIMEN_START);
  await labeled(form, "対象プロブレム").locator("select").selectOption({ label: "#1 結腸癌" });
  await page.waitForLoadState("networkidle");
  await form.getByRole("button", { name: "レジメン適用" }).click();
  const confirm = page.locator(".modal").filter({ hasText: "警告の確認" });
  await Promise.race([confirm.waitFor(), form.waitFor({ state: "detached" })]);
  if (await confirm.isVisible()) {
    for (const select of await confirm.locator("select").all()) await select.selectOption({ index: 1 });
    await confirm.getByRole("button", { name: "登録", exact: true }).click();
  }
  await form.waitFor({ state: "detached" });
  await page.waitForLoadState("networkidle");
}

/** 病変の行を足して入れる。径の無い区分(非標的)は部位と名前だけ。 */
async function addLesion(modal, role, { site, name, longest, short }) {
  await modal.getByRole("button", { name: `${role}追加`, exact: true }).click();
  const row = modal.locator(".tumor-response__lesions tbody tr").last();
  await row.getByLabel("部位").selectOption({ label: site });
  await row.getByLabel("名前").fill(name);
  if (longest) await row.getByLabel(/長径$/).fill(String(longest));
  if (short) await row.getByLabel(/短径/).fill(String(short));
}

/** 前の評価から並んだ標的の行に、今回の長径・短径を入れる。 */
async function fillDiameters(modal, diameters) {
  for (const [name, [longest, short]] of Object.entries(diameters)) {
    const row = modal.locator(".tumor-response__lesions tbody tr").filter({ hasText: name });
    await row.getByLabel(/長径$/).fill(String(longest));
    await row.getByLabel(/短径/).fill(String(short));
  }
}

/** 縦に長い評価の画面が全部入るよう、画面の高さを広げる(登録したら register が戻す)。 */
async function openTall(page, modal) {
  await page.setViewportSize({ width: 1920, height: 1400 });
  await blur(page);
  await settle(modal);
}

async function register(modal) {
  await modal.getByRole("button", { name: "登録", exact: true }).click();
  await modal.waitFor({ state: "detached" });
  await modal.page().setViewportSize({ width: 1920, height: 1080 });
  await modal.page().waitForLoadState("networkidle");
}

/** 根拠にする腹部 CT の読影レポート(所見と診断だけ)を作る。 */
async function createReports(page, patientId) {
  const api = await fhirApi(page);
  const subject = { reference: `Patient/${patientId}` };
  for (const { date, findings, conclusion } of REPORTS) {
    const effectiveDateTime = `${date}T08:30:00+09:00`;
    const observation = await api.create({
      resourceType: "Observation",
      status: "final",
      category: [
        { coding: [{ system: "http://terminology.hl7.org/CodeSystem/observation-category", code: "imaging", display: "Imaging" }] },
      ],
      code: {
        coding: [{ system: "http://fhir-client.local/CodeSystem/rad-report-item", code: "findings", display: "所見" }],
        text: "所見",
      },
      subject,
      effectiveDateTime,
      valueString: findings,
    });
    await api.create({
      resourceType: "DiagnosticReport",
      status: "final",
      category: [
        { coding: [{ system: "http://loinc.org", code: "LP29684-5", display: "Radiology" }] },
        { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v2-0074", code: "RAD", display: "Radiology" }] },
      ],
      code: {
        coding: [{ system: "http://jpfhir.jp/fhir/core/CodeSystem/JP_DocumentCodes_CS", code: "18748-4", display: "画像検査報告書" }],
        text: "腹部造影CT",
      },
      subject,
      effectiveDateTime,
      issued: `${date}T14:00:00+09:00`,
      result: [{ reference: `Observation/${observation.id}`, display: "所見" }],
      conclusion,
    });
  }
}

/** 治療効果の評価と病変、読影レポートと所見、オーダー(レジメンの適用)を消す。指している側から先に消す。 */
async function removeTumorRecords(page, patientId) {
  const api = await fhirApi(page);
  const remove = async (type, params) => {
    for (const row of await api.search(type, { patient: patientId, _count: "500", ...params })) await api.remove(type, row.id);
  };
  await remove("Observation", { category: "tumor-response" });
  await remove("Observation", { category: "tumor-lesion" });
  await remove("DiagnosticReport", { category: "http://loinc.org|LP29684-5" });
  await remove("Observation", { category: "http://terminology.hl7.org/CodeSystem/observation-category|imaging" });
  await removeOrdersOf(page, patientId);
}
