// 操作マニュアル「インシデント報告」(docs/manual/incident-report.md)
// 看護 次郎が見本病棟の「見本 秋子」(撮影用の架空の患者)の与薬のヒヤリ・ハット(レベル 0)を撮影日に報告し、
// 看護 夏子がインシデント集計で確認して、集計を撮る。報告は backend に持つので、撮影の前後に撮影日の報告を
// 報告者の看護 次郎で消す(確認済みの報告は未確認に戻してから消す)。
import { blur, fhirApi, labeled, logout, settle } from "../lib/karte.mjs";
import { masterApi } from "../lib/data.mjs";
import { NURSING_PATIENT, SHOOTING_WARD, nursingPatientId } from "../lib/nursing.mjs";
import { SHOOTING_DATE } from "../lib/session.mjs";

const MORNING = new Date(`${SHOOTING_DATE}T11:00:00+09:00`);

export default async function ({ page, login, mark, clearMarks, shot }) {
  await page.clock.setSystemTime(MORNING);
  await login("nurse");
  await removeShootingReports(page);
  const patient = await (await fhirApi(page)).read(`Patient/${await nursingPatientId(page)}`);
  const patientNumber = patient.identifier?.[0]?.value;

  // 報告を書く
  await page.goto("/incident-reports");
  await page.getByRole("button", { name: "報告", exact: true }).click();
  const modal = page.locator(".modal").filter({ hasText: "インシデント報告" });
  const form = modal.locator("form");
  await labeled(form, "発生日").locator("input").waitFor();
  await page.waitForLoadState("networkidle");
  await labeled(form, "発生日").locator("input").fill(SHOOTING_DATE);
  await labeled(form, "発生時刻").locator("input").fill("08:10");
  await labeled(form, "発生部署").locator("select").selectOption({ label: SHOOTING_WARD });
  await labeled(form, "発生場所").locator("select").selectOption({ label: "病室" });
  await labeled(form, "患者番号").locator("input").fill(patientNumber);
  await form.getByText(NURSING_PATIENT).waitFor();
  await labeled(form, "概要").locator("select").selectOption({ label: "薬剤" });
  await labeled(form, "内容").locator("select").selectOption({ label: "与薬" });
  await labeled(form, "影響度レベル").locator("select").selectOption({ label: "0 実施されなかった" });
  await labeled(form, "実施されていた場合の影響").locator("select").selectOption({ label: "軽微な処置・治療または不要" });
  await labeled(form, "報告者の職種").locator("select").selectOption({ label: "看護師" });
  await labeled(form, "事例の内容").locator("textarea").fill(
    "朝食後の内服薬を配薬するとき、同室の別の患者の薬を準備していた。配薬前に患者に名乗ってもらい、薬袋の氏名と照合して気付いた。",
  );
  await labeled(form, "行った対応").locator("textarea").fill("正しい薬に取り替えて配薬した。患者に変わりは無い。");
  await labeled(form, "背景・要因").locator("textarea").fill("朝の配薬が重なる時間で、2 人分の薬を同時に準備していた。");
  const factors = form.locator(".incident-form__factors");
  await factors.getByRole("checkbox", { name: "確認を怠った" }).check();
  await labeled(form, "改善策").locator("textarea").fill("配薬の準備は 1 患者ずつ行い、準備した薬は薬袋に戻してから次の患者に移る。");
  await blur(page);
  await settle(modal);
  const submit = form.getByRole("button", { name: "報告", exact: true });
  await mark(form.locator(".lab-order-item__fields").first(), { label: 1, place: "corner" });
  await mark(labeled(form, "患者番号"), { label: 2, place: "corner" });
  await mark(labeled(form, "概要"), { label: 3, place: "corner" });
  await mark(labeled(form, "影響度レベル"), { label: 4, place: "corner" });
  await mark(labeled(form, "実施されていた場合の影響"), { label: 5, place: "corner" });
  await mark(labeled(form, "事例の内容"), { label: 6, place: "corner" });
  await mark(factors, { label: 7, place: "corner" });
  await mark(submit, { label: 8, place: "corner" });
  await shot("01-form", { target: modal, padding: 24 });
  await clearMarks();
  await submit.click();
  await modal.waitFor({ state: "detached" });
  await page.waitForLoadState("networkidle");

  // 自分の報告の一覧
  const mine = page.locator(".lab-worklist tbody tr").filter({ hasText: "与薬" });
  await mine.waitFor();
  await mark(page.getByRole("button", { name: "報告", exact: true }), { label: 1, place: "corner" });
  await mark(mine.locator("td").nth(5), { label: 2, place: "corner" });
  await mark(mine.getByRole("button", { name: "編集" }), { label: 3, place: "corner" });
  await shot("02-mine", { target: [page.locator(".page__header"), page.locator(".lab-worklist")], padding: 24 });
  await clearMarks();
  await logout(page);

  // 確認する
  await login("headNurse");
  await page.goto(`/incident-review?from=${SHOOTING_DATE}&to=${SHOOTING_DATE}`);
  const rows = page.locator(".lab-worklist tbody tr");
  const row = rows.filter({ hasText: NURSING_PATIENT });
  await row.waitFor();
  await page.waitForLoadState("networkidle");
  if ((await rows.count()) !== 1) throw new Error("インシデント集計の一覧に撮影用でない行があります");
  const tabs = page.locator(".order-select__tabs");
  const filters = page.locator(".patient-search-form");
  await blur(page);
  await mark(tabs, { label: 1, place: "corner" });
  await mark(filters, { label: 2, place: "corner" });
  await mark(row.locator("td").last().getByRole("button", { name: "確認" }), { label: 3, place: "corner" });
  await shot("03-review-list", { target: [page.locator(".page__header"), tabs, filters, page.locator(".lab-worklist")], padding: 24 });
  await clearMarks();

  await row.getByRole("button", { name: "確認" }).click();
  const review = page.locator(".modal").filter({ hasText: "インシデント報告 #" });
  await labeled(review, "所見").locator("textarea").waitFor();
  await page.waitForLoadState("networkidle");
  await labeled(review, "状態").locator("select").selectOption({ label: "確認済" });
  await labeled(review, "所見").locator("textarea").fill("病棟で配薬の手順を周知する。");
  await blur(page);
  await settle(review);
  const save = review.getByRole("button", { name: "保存" });
  await mark(labeled(review, "概要"), { label: 1, place: "corner" });
  await mark(labeled(review, "影響度レベル"), { label: 2, place: "corner" });
  await mark(labeled(review, "状態"), { label: 3, place: "corner" });
  await mark(labeled(review, "医療事故情報の報告"), { label: 4, place: "corner" });
  await mark(labeled(review, "所見"), { label: 5, place: "corner" });
  await mark(save, { label: 6, place: "corner" });
  await shot("04-review", { target: review, padding: 24 });
  await clearMarks();
  await save.click();
  await review.waitFor({ state: "detached" });
  await row.getByText("確認済").waitFor();
  await page.waitForLoadState("networkidle");

  // 集計
  await tabs.getByRole("tab", { name: "集計" }).click();
  const statTable = page.locator(".stat-table").first();
  await statTable.waitFor();
  await page.waitForLoadState("networkidle");
  await mark(page.locator(".stat-tiles").first(), { label: 1, place: "corner" });
  await mark(statTable, { label: 2, place: "corner" });
  await shot("05-stats", { target: [page.locator(".page__header"), tabs, statTable], padding: 24 });
  await clearMarks();
  await logout(page);

  await login("nurse");
  await removeShootingReports(page);
}

/** 撮影日のインシデント報告を消す。報告者(看護 次郎)でログインして呼ぶ。確認済みは未確認に戻してから消す。 */
async function removeShootingReports(page) {
  const api = await masterApi(page);
  const { csrf_token: csrf } = await (await page.request.get("/auth/session")).json();
  const { items } = await api.get("incident_reports", { from: SHOOTING_DATE, to: SHOOTING_DATE });
  for (const report of items) {
    if (report.status !== "submitted") {
      const response = await page.request.patch(`/master/incident_reports/${report.id}/review`, {
        headers: { "X-CSRF-Token": csrf },
        data: { status: "submitted" },
      });
      if (!response.ok()) throw new Error(`インシデント報告を未確認に戻せません: ${response.status()}`);
    }
    await api.remove("incident_reports", report.id);
  }
}
