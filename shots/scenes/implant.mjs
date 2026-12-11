// 操作マニュアル「植込み機器」(docs/manual/implant.md)
// 医師 四郎が外来の「見本 次郎」(撮影用の架空の患者。結腸癌で化学療法)に、撮影日に植え込んだ植込み型ポートを
// バーコードから登録し、カード・植込み機器タブ・患者の帯の印・ロット管理での逆引きを撮る。時計を 2 週間進めて
// 区分「不具合」で取り出し、安全性情報報告の一覧と医療機器安全性情報報告書(開いたところだけ、保存しない)を撮る。
// バーコードの GTIN は架空のもの(製品の台帳と医療機器標準コードマスタに無い)。
// 撮影の前後に、この患者の植込み機器の記録と機器・医療機器の報告書、登録で覚えた製品を直接消す。
import { addDays, blur, dayGroup, fhirApi, labeled, menuItem, openKarte, patientIdOf, settle } from "../lib/karte.mjs";
import { masterApi } from "../lib/data.mjs";
import { SHOOTING_DATE } from "../lib/session.mjs";

const PATIENT = "見本 次郎";
const GTIN = "04599991000015";
const LOT = "VP2701A";
const SERIAL = "S000123";
const BARCODE = `(01)${GTIN}(17)300131(10)${LOT}(21)${SERIAL}`;
const TYPE = "植込み型ポート";
const REMOVED_ON = addDays(SHOOTING_DATE, 14);

export default async function ({ page, login, mark, clearMarks, shot }) {
  await page.clock.setSystemTime(new Date(`${SHOOTING_DATE}T14:00:00+09:00`));
  await login("doctor");
  await openKarte(page, PATIENT);
  const patientId = patientIdOf(page);
  await removeImplants(page, patientId);
  await page.reload();
  await page.locator(".karte-right__actions").waitFor();

  // 植込み機器を登録する
  const pane = page.locator(".karte-right");
  await pane.getByRole("button", { name: "植込み機器", exact: true }).click();
  const body = pane.locator(".karte-right__body");
  const field = (text) => body.locator("label").filter({ has: page.locator(".qp-field__label", { hasText: new RegExp(`^${text}$`) }) }).first();
  await field("バーコード").locator("input").waitFor();
  await page.waitForLoadState("networkidle");
  await field("バーコード").locator("input").fill(BARCODE);
  await field("バーコード").locator("input").press("Enter");
  await field("GTIN").locator("input").and(page.locator(`[value="${GTIN}"]`)).waitFor();
  await page.waitForLoadState("networkidle");
  await field("植込み日時").locator("input").fill(`${SHOOTING_DATE}T11:30`);
  await field("植え込んだ医師").locator("select").selectOption({ label: "医師 四郎" });
  await field("種別").locator("select").selectOption({ label: TYPE });
  await field("部位").locator("input").fill("右前胸部");
  await field("製品名").locator("input").fill("見本ポート");
  await field("製造販売業者").locator("input").fill("見本メディカル");
  await field("型式").locator("input").fill("VP-01");
  await field("MRI の条件").locator("input").fill("3T 以下");
  await field("コメント").locator("textarea").fill("化学療法のため右鎖骨下静脈から留置");
  await blur(page);
  const submit = body.getByRole("button", { name: "登録", exact: true });
  await mark(field("バーコード"), { label: 1, place: "corner" });
  await mark(body.locator(".immunization-form__check"), { label: 2, place: "corner" });
  await mark(field("植込み日時"), { label: 3, place: "corner" });
  await mark(field("植え込んだ医師"), { label: 4, place: "corner" });
  await shot("01-form", { target: [pane.getByText("植込み機器登録", { exact: true }), field("植え込んだ医師")], padding: 24 });
  await clearMarks();

  // 機器の枠
  const deviceSet = body.locator("fieldset").first();
  await deviceSet.evaluate((el) => el.scrollIntoView({ block: "start" }));
  const pair = (label) => body.locator(".immunization-form__pair").filter({ has: page.locator(".qp-field__label", { hasText: new RegExp(`^${label}$`) }) });
  await mark(pair("種別"), { label: 1, place: "corner" });
  await mark(field("製品名"), { label: 2, place: "corner" });
  await mark(pair("ロット"), { label: 3, place: "corner" });
  await mark(pair("MRI 対応"), { label: 4, place: "corner" });
  await mark(body.getByRole("button", { name: "追加", exact: true }), { label: 5, place: "corner" });
  await mark(submit, { label: 6, place: "corner" });
  await shot("02-device", { target: [deviceSet, submit], padding: 24 });
  await clearMarks();
  await submit.click();
  await submit.waitFor({ state: "detached" });
  await page.waitForLoadState("networkidle");

  // カルテのカード
  const card = dayGroup(page, SHOOTING_DATE).locator(".karte-card--implant").first();
  await card.waitFor();
  await card.getByRole("button", { name: /の操作$/ }).click();
  const cardMenu = page.locator(".row-menu__items").last();
  await cardMenu.waitFor();
  await mark(menuItem(page, "編集"), { label: 1 });
  await mark(menuItem(page, "削除"), { label: 2 });
  await shot("03-card", { target: [card, cardMenu] });
  await clearMarks();
  await page.keyboard.press("Escape");

  // 植込み機器タブ
  await page.goto(`/patients/${patientId}/karte?tab=implant`);
  const section = page.locator(".karte-profile__section").filter({ has: page.locator("h3", { hasText: "植込み機器" }) });
  const item = section.locator(".regimen-adverse__item").filter({ hasText: TYPE });
  await item.waitFor();
  await page.waitForLoadState("networkidle");
  await item.getByRole("button", { name: "操作" }).click();
  const tabMenu = page.locator(".row-menu__items").last();
  await tabMenu.waitFor();
  await mark(section.locator(".profile-tab__toggle"), { label: 1, place: "corner" });
  await mark(item.locator(".regimen-adverse__term"), { label: 2, place: "corner" });
  await mark(item.locator(".implant__mri"), { label: 3, place: "corner" });
  await mark(item.getByRole("button", { name: "取り出し" }), { label: 4, place: "corner" });
  await mark(tabMenu, { label: 5, place: "corner" });
  await shot("04-tab", { target: [section.locator(".karte-tabpanel__header"), item, tabMenu], padding: 24 });
  await clearMarks();
  await page.keyboard.press("Escape");

  // 患者の帯の印
  const header = page.locator(".karte-page__header");
  const badge = header.locator(".patient-header__cautions").getByRole("button", { name: new RegExp(TYPE) });
  await badge.click();
  const popover = header.locator(".patient-header__popover-list").locator("..");
  await popover.first().waitFor();
  await mark(badge, { label: 1, place: "corner" });
  await mark(header.getByRole("link", { name: "植込み機器を開く" }), { label: 2 });
  await shot("05-header", { target: [header.getByText("性別").first(), header.locator(".patient-header__cautions").last(), popover.first()], padding: 24 });
  await clearMarks();
  await page.keyboard.press("Escape");

  // ロット管理で回収の対象の患者を探す
  await page.goto("/lot-management");
  await page.getByRole("tab", { name: "植込み機器" }).click();
  const recall = page.locator("form.patient-search-form");
  await labeled(recall, "バーコード").locator("input").fill(BARCODE);
  await labeled(recall, "バーコード").locator("input").press("Enter");
  await labeled(recall, "GTIN").locator("input").and(page.locator(`[value="${GTIN}"]`)).waitFor();
  await recall.getByRole("button", { name: "検索" }).click();
  const recallRows = page.locator(".lot-management__table tbody tr");
  const recallRow = recallRows.filter({ hasText: PATIENT });
  await recallRow.waitFor();
  await page.waitForLoadState("networkidle");
  if ((await recallRows.count()) !== 1) throw new Error("植込み機器の逆引きに撮影用でない行があります");
  await blur(page);
  await mark(labeled(recall, "バーコード"), { label: 1, place: "corner" });
  await mark(labeled(recall, "ロット"), { label: 2, place: "corner" });
  await mark(recall.locator("label").filter({ hasText: "完全一致" }), { label: 3, place: "corner" });
  await mark(recall.getByRole("button", { name: "検索" }), { label: 4, place: "corner" });
  await mark(recallRow.locator("td").nth(3), { label: 5, place: "corner" });
  await mark(recallRow.getByRole("link", { name: "カルテ" }), { label: 6, place: "corner" });
  await shot("06-recall", { target: [page.locator(".page__header"), page.locator(".inpatient-tabs"), recall, page.locator(".lot-management__table")], padding: 24 });
  await clearMarks();

  // 2 週間後に不具合で取り出す
  await page.clock.setSystemTime(new Date(`${REMOVED_ON}T10:00:00+09:00`));
  await page.goto(`/patients/${patientId}/karte?tab=implant`);
  await item.waitFor();
  await page.waitForLoadState("networkidle");
  await item.getByRole("button", { name: "取り出し" }).click();
  const removal = page.locator(".modal").filter({ hasText: "取り出し" });
  await labeled(removal, "区分").locator("select").selectOption({ label: "不具合" });
  await labeled(removal, "コメント").locator("input").fill("カテーテルの断裂");
  await blur(page);
  await settle(removal);
  const removeButton = removal.getByRole("button", { name: "取り出し", exact: true });
  await mark(labeled(removal, "取り出し日時"), { label: 1, place: "corner" });
  await mark(labeled(removal, "区分"), { label: 2, place: "corner" });
  await mark(labeled(removal, "コメント"), { label: 3, place: "corner" });
  await mark(removeButton, { label: 4, place: "corner" });
  await shot("07-removal", { target: removal, padding: 24 });
  await clearMarks();
  await removeButton.click();
  await removal.waitFor({ state: "detached" });
  await page.waitForLoadState("networkidle");

  // 安全性情報報告の一覧
  await page.goto(`/safety-reports?from=${SHOOTING_DATE}&to=${REMOVED_ON}`);
  const rows = page.locator(".page table tbody tr");
  const row = rows.filter({ hasText: PATIENT });
  await row.waitFor();
  await page.waitForLoadState("networkidle");
  if ((await rows.count()) !== 1) throw new Error("安全性情報報告の一覧に撮影用でない行があります");
  const cell = (header) => row.locator("td").nth(headerIndex[header]);
  const headerIndex = Object.fromEntries(
    (await page.locator(".page table thead th").allInnerTexts()).map((text, i) => [text.trim(), i]),
  );
  await blur(page);
  await mark(cell("区分"), { label: 1, place: "corner" });
  await mark(cell("副作用・不具合"), { label: 2, place: "corner" });
  await mark(row.getByRole("link", { name: "報告" }), { label: 3 });
  await shot("08-safety-list", { target: [page.locator(".page__header"), page.locator(".page table")], padding: 16 });
  await clearMarks();

  // 医療機器安全性情報報告書を開く(保存しない)
  await row.getByRole("link", { name: "報告" }).click();
  const right = page.locator(".karte-right");
  const form = right.locator("form").first();
  await form.locator(".qp-meta").waitFor();
  await page.waitForLoadState("networkidle");
  const groups = form.locator("fieldset");
  await groups.nth(1).waitFor();
  const deviceGroup = groups.filter({ has: page.locator("legend", { hasText: /^原因と考えられる医療機器 1$/ }) }).first();
  await deviceGroup.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await blur(page);
  await shot("09-device-report", { target: deviceGroup, padding: 16 });

  await removeImplants(page, patientId);
}

/** この患者の植込み機器の記録(Procedure と Device)・医療機器の報告書と、登録で覚えた製品を消す。 */
async function removeImplants(page, patientId) {
  const api = await fhirApi(page);
  for (const response of await api.search("QuestionnaireResponse", { patient: patientId, _count: "200" })) {
    if (response.questionnaire?.includes("pmda-dev-01")) await api.remove("QuestionnaireResponse", response.id);
  }
  const procedures = (await api.search("Procedure", { patient: patientId, _count: "200" })).filter((p) =>
    p.category?.coding?.some((c) => c.code === "implant"),
  );
  for (const procedure of procedures) await api.remove("Procedure", procedure.id);
  for (const device of await api.search("Device", { patient: patientId, _count: "200" })) {
    await api.remove("Device", device.id);
  }
  const master = await masterApi(page);
  const products = await master.get("implant_products", { gtin: GTIN });
  for (const product of products.items ?? products) await master.remove("implant_products", product.id);
}
