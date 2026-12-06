// 操作マニュアル「有害事象・安全性情報報告」(docs/manual/adverse-event.md)
// 外来の「見本 花子」(撮影用データで撮影日の 8 週前・4 週前にアムロジピンを処方)に、医師 四郎が撮影日の有害事象
// (四肢浮腫 Grade 2、被疑薬アムロジピン)を右ペインで登録し、カード・有害事象タブ・安全性情報報告の一覧と報告書を撮る。
// 報告書は開いたところだけを撮り、保存しない。撮影の前後に、撮影日の有害事象と、この患者の報告書の回答を消す。
import { blur, dayGroup, deleteAllCards, fhirApi, labeled, menuItem, openKarte, patientIdOf, settle } from "../lib/karte.mjs";
import { SHOOTING_DATE } from "../lib/session.mjs";

const PATIENT = "見本 花子";
const CARD = ".karte-card--adverse-event";
const REPORT_TEMPLATES = ["pmda-adr-01", "vaccine-aefi-01"];

export default async function ({ page, login, mark, clearMarks, shot }) {
  await login("doctor");
  await openKarte(page, PATIENT);
  const patientId = patientIdOf(page);
  await removeReports(page, patientId);
  const todaysCards = dayGroup(page, SHOOTING_DATE).locator(CARD);
  await deleteAllCards(page, todaysCards);

  const right = page.locator(".karte-right");
  await right.getByRole("button", { name: "有害事象", exact: true }).click();
  const form = right.locator(".regimen-adverse").first();
  await form.waitFor();
  await page.waitForLoadState("networkidle");

  // CTCAE の用語と Grade を選ぶ
  await form.getByRole("button", { name: "CTCAE から選択" }).click();
  let modal = page.locator(".modal").filter({ hasText: "有害事象(CTCAE)の選択" });
  await modal.locator("input").first().fill("四肢浮腫");
  const termRow = modal.locator("tbody.ctcae-search__group").filter({ hasText: "Edema limbs" });
  await termRow.waitFor();
  const gradeButton = termRow.getByRole("button", { name: "Grade" });
  await gradeButton.click();
  const grade2 = termRow.locator(".ctcae-search__grade").filter({ hasText: "Grade 2" });
  await grade2.waitFor();
  await settle(modal);
  await mark(termRow.locator("tr").first().locator("td").first(), { label: 1, place: "corner" });
  await mark(termRow.getByRole("button", { name: "閉じる" }), { label: 2 });
  await mark(grade2, { label: 3, place: "corner" });
  await shot("01-ctcae", { target: modal, padding: 0 });
  await clearMarks();
  await grade2.click();
  await modal.waitFor({ state: "detached" });

  await labeled(form, "対処・経過").locator("input, textarea").first().fill("アムロジピンを中止し、経過を観察する。");

  // 被疑薬を選ぶ
  await form.getByRole("button", { name: "被疑薬追加" }).click();
  modal = page.locator(".modal").filter({ hasText: "被疑薬の選択" });
  const drugRow = modal.locator("tr.master-search__row").filter({ hasText: "アムロジピン" });
  await drugRow.first().waitFor();
  await page.waitForLoadState("networkidle");
  await mark(drugRow.first(), { label: 1, place: "corner" });
  await shot("02-suspect", { target: modal, padding: 0 });
  await clearMarks();
  await drugRow.first().click();
  await modal.waitFor({ state: "detached" });
  await blur(page);

  // 入れ終えたフォーム
  const submit = form.getByRole("button", { name: "登録", exact: true });
  await mark(labeled(form, "用語(CTCAE)").locator("input").first(), { label: 1, place: "corner" });
  await mark(labeled(form, "Grade").locator("select"), { label: 2, place: "corner" });
  await mark(labeled(form, "発現日").locator("input"), { label: 3, place: "corner" });
  await mark(labeled(form, "回復日").locator("input"), { label: 4, place: "corner" });
  await mark(labeled(form, "対処・経過").locator("input, textarea").first(), { label: 5, place: "corner" });
  await mark(labeled(form, "種別").locator("select"), { label: 6, place: "corner" });
  await mark(form.getByRole("button", { name: "被疑薬追加" }), { label: 7, place: "corner" });
  await mark(submit, { label: 8, place: "corner" });
  await shot("03-form", { target: [right.getByText("有害事象登録", { exact: true }), form], padding: 24 });
  await clearMarks();
  await submit.click();

  // 登録した有害事象のカード
  const card = todaysCards.first();
  await card.waitFor();
  await page.waitForLoadState("networkidle");
  await card.getByRole("button", { name: /の操作$/ }).click();
  const menu = page.locator("[role=menu]").last();
  await menu.waitFor();
  await mark(menuItem(page, "編集"), { label: 1 });
  await mark(menuItem(page, "削除"), { label: 2 });
  await shot("04-card", { target: [card, menu] });
  await clearMarks();
  await page.keyboard.press("Escape");

  // 有害事象タブ
  const tabs = page.locator(".karte-tabs__list");
  await tabs.getByRole("tab", { name: /患者情報/ }).hover();
  const tabMenu = page.locator(".karte-tabs__menu");
  await tabMenu.waitFor();
  await tabMenu.getByText("有害事象", { exact: true }).click();
  await page.mouse.move(1500, 700);
  const left = page.locator(".karte-left");
  const item = left.locator(".regimen-adverse__item").filter({ hasText: "四肢浮腫" });
  await item.waitFor();
  await page.waitForLoadState("networkidle");
  const showResolved = left.getByText("回復したものも表示");
  await mark(showResolved, { label: 1, place: "corner" });
  await mark(item.getByRole("button", { name: "回復" }), { label: 2 });
  await shot("05-tab", { target: [showResolved, item], padding: 24 });
  await clearMarks();

  // 安全性情報報告の一覧
  await page.goto("/safety-reports");
  const list = page.locator(".page");
  const filters = list.locator("form.patient-search-form");
  await filters.locator("input[type=date]").first().fill(SHOOTING_DATE);
  await labeled(filters, "重症度").locator("select").selectOption({ label: "すべて" });
  await blur(page);
  const rows = list.locator("table tbody tr");
  const row = rows.filter({ hasText: "見本 花子" });
  await row.waitFor();
  await page.waitForLoadState("networkidle");
  if ((await rows.count()) !== 1) throw new Error("安全性情報報告の一覧に撮影用でない行があります");
  await mark(labeled(filters, "発現日"), { label: 1, place: "corner" });
  await mark(labeled(filters, "重症度"), { label: 2, place: "corner" });
  await mark(row.getByRole("link", { name: "報告" }), { label: 3 });
  await shot("06-list", { target: [list.locator(".page__header"), list.locator("table")], padding: 16 });
  await clearMarks();

  // 報告書を開く(保存しない)
  await row.getByRole("link", { name: "報告" }).click();
  const pane = page.locator(".karte-right");
  await pane.getByText("医薬品安全性情報報告書").first().waitFor();
  await page.waitForLoadState("networkidle");
  const section = (title) =>
    pane.locator("fieldset").filter({ has: page.locator("legend", { hasText: new RegExp(`^${title}$`) }) }).first();
  const event = section("副作用等 1");
  await event.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await shot("07-report-event", { target: event, padding: 16 });
  const drug = section("被疑薬 1");
  await drug.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await shot("08-report-drug", { target: drug, padding: 16 });

  // 片付け
  await openKarte(page, PATIENT);
  await deleteAllCards(page, dayGroup(page, SHOOTING_DATE).locator(CARD));
  await removeReports(page, patientId);
}

/** この患者の安全性情報報告・副反応疑い報告の回答を消す。撮影用データには無いので、すべて消してよい。 */
async function removeReports(page, patientId) {
  const api = await fhirApi(page);
  for (const response of await api.search("QuestionnaireResponse", { patient: patientId, _count: "200" })) {
    if (REPORT_TEMPLATES.some((name) => response.questionnaire?.includes(name))) {
      await api.remove("QuestionnaireResponse", response.id);
    }
  }
}
