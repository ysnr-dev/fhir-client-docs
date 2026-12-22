// 操作マニュアル「マトリックスビュー」(docs/manual/matrix-view.md)
// 入院中の「見本 太郎」(撮影用の架空の患者。入院日にバイタル)に、撮影日の処方 2 件・3 日間の注射・検体検査・食事を出し、
// カルテの「診療情報」>「マトリックスビュー」で撮る。撮影の前後に、この患者のオーダーをまとめて消す。
import { addDays, blur, labeled, patientIdOf, settle } from "../lib/karte.mjs";
import { registerLabOrder } from "../lib/lab.mjs";
import { openPharmacyKarte, registerInjection, registerPrescription, removePharmacyRecords } from "../lib/pharmacy.mjs";
import { SHOOTING_DATE } from "../lib/session.mjs";

const DIET = "胃潰瘍食1600kcal";
const STAPLE = "全粥";

export default async function ({ page, login, mark, clearMarks, shot }) {
  await login("doctor");
  await openPharmacyKarte(page);
  const patientId = patientIdOf(page);

  await registerPrescription(page, [
    {
      medicines: [{ query: "ランソプラゾールOD錠15mg「トーワ」", row: "トーワ", dose: 1 }],
      usage: "1日1回朝食後",
      usageRow: /朝食後\s+服用/,
      days: 7,
    },
  ]);
  await registerPrescription(page, [
    {
      medicines: [{ query: "マグミット錠330mg", row: "マグミット", dose: 3 }],
      usage: "1日3回朝昼夕食後",
      usageRow: /朝昼夕食後\s+服用/,
      days: 7,
    },
  ]);
  await registerInjection(page, {
    medicines: [{ query: "ソルデム3A輸液 500mL", row: "ソルデム３Ａ輸液　５００ｍＬ", dose: 1 }],
    time: "10:00",
    endDate: addDays(SHOOTING_DATE, 2),
  });
  await registerLabOrder(page, ["血算", "AST", "ALT", "Cre", "CRP"]);
  await registerMeal(page);

  // マトリックスビューを開く(登録で送った右側のボタンの列を、開き直して元の位置に戻す)
  await page.reload();
  await page.locator(".karte-right").waitFor();
  await openMatrix(page);
  const panel = page.locator(".karte-matrix");
  const table = panel.locator(".karte-matrix__table");
  const toolbar = panel.locator(".patient-chart__toolbar");
  const row = (kind) => table.locator("tbody tr").filter({ has: page.locator(".karte-matrix__kind-name", { hasText: new RegExp(`^${kind}$`) }) });
  const columnOf = async (day) => {
    const titles = await table.locator("thead .karte-matrix__date").evaluateAll((els) => els.map((el) => el.title));
    const index = titles.findIndex((title) => title.startsWith(day));
    if (index < 0) throw new Error(`表に ${day} の列がありません`);
    return index;
  };
  const cell = async (kind, day) => row(kind).locator("td").nth(await columnOf(day));
  await page.mouse.move(1500, 900);

  // 画面の全体
  await mark(toolbar.locator(".patient-chart__nav"), { label: 1, place: "corner" });
  await mark(toolbar.locator(".patient-chart__unit"), { label: 2, place: "corner" });
  await mark(toolbar.locator(".karte-matrix__toggle"), { label: 3, place: "corner" });
  await mark(panel.locator(".karte-matrix__scale"), { label: 4 });
  await shot("01-overview", { target: panel });
  await clearMarks();

  // 表の読み方(記録のある行だけにして、表の全体を写す)
  await toolbar.getByLabel("記録のある行のみ").check();
  await page.mouse.move(1500, 900);
  await mark(table.locator("thead tr"), { label: 1, place: "corner" });
  await mark(await cell("バイタル", addDays(SHOOTING_DATE, -4)), { label: 2 });
  await mark(await cell("処方", SHOOTING_DATE), { label: 3 });
  await mark(await cell("食事", SHOOTING_DATE), { label: 4 });
  await shot("02-table", { target: [toolbar, table] });
  await clearMarks();

  // セルのカードを読む
  const rxCell = await cell("処方", SHOOTING_DATE);
  await rxCell.locator(".karte-matrix__mark").click();
  const popover = page.locator(".karte-matrix-popover");
  await popover.locator(".karte-card").first().waitFor();
  await page.waitForLoadState("networkidle");
  await page.mouse.move(1500, 900);
  await mark(rxCell, { label: 1 });
  await mark(popover, { label: 2, place: "corner" });
  await shot("03-popover", { target: [table.locator("thead tr"), row("注射"), popover], padding: 24 });
  await clearMarks();
  await page.keyboard.press("Escape");
  await popover.waitFor({ state: "detached" });

  // セルから登録する
  const newCell = await cell("検体検査", addDays(SHOOTING_DATE, 2));
  await newCell.click();
  const create = toolbar.getByRole("button", { name: "新規", exact: true });
  await mark(newCell, { label: 1 });
  await mark(create, { label: 2, place: "corner" });
  await shot("04-select", { target: [toolbar, table] });
  await clearMarks();
  await create.click();
  const pane = page.locator(".karte-right");
  const form = pane.locator(".prescription-form");
  await form.getByRole("checkbox", { name: "血算", exact: true }).first().waitFor();
  await page.waitForLoadState("networkidle");
  await page.mouse.move(1500, 900);
  await mark(newCell, { label: 1 });
  await mark(labeled(form, "検査日"), { label: 2, place: "corner" });
  await shot("05-create");
  await clearMarks();
  await pane.getByRole("button", { name: "閉じる", exact: true }).click();
  await form.waitFor({ state: "detached" });

  // 全画面(記録の無い行も出して、表を画面いっぱいに広げる)
  await toolbar.getByRole("button", { name: "全画面", exact: true }).click();
  await page.locator(".karte-matrix--fullscreen").waitFor();
  await toolbar.getByLabel("記録のある行のみ").uncheck();
  await page.waitForLoadState("networkidle");
  await page.mouse.move(1500, 1070);
  await mark(toolbar.getByRole("button", { name: "全画面終了" }), { label: 1, place: "corner" });
  await shot("06-fullscreen");
  await clearMarks();

  // 全画面のまま登録する(登録の画面が重なって開く)
  await (await cell("検体検査", addDays(SHOOTING_DATE, 2))).dblclick();
  const modal = page.locator(".modal").filter({ hasText: "検体検査登録" });
  await modal.getByRole("checkbox", { name: "血算", exact: true }).first().waitFor();
  await page.waitForLoadState("networkidle");
  await settle(modal);
  await page.mouse.move(1900, 1070);
  await shot("07-fullscreen-form");
  await modal.getByRole("button", { name: "閉じる" }).first().click();
  await modal.waitFor({ state: "detached" });
  await toolbar.getByRole("button", { name: "全画面終了" }).click();

  await removePharmacyRecords(page, patientId);
}

/** カルテの「診療情報」>「マトリックスビュー」を開く。 */
async function openMatrix(page) {
  await page.locator(".karte-tabs__group").filter({ hasText: "診療情報" }).locator(".karte-tabs__tab").hover();
  await page.locator(".karte-tabs__menu").getByText("マトリックスビュー", { exact: true }).click();
  await page.locator(".karte-matrix__table").waitFor();
  await page.waitForLoadState("networkidle");
}

/** 撮影日の昼食から、終了日を入れない食事を登録する(表に期間の帯が出る)。 */
async function registerMeal(page) {
  const pane = page.locator(".karte-right");
  await pane.getByRole("button", { name: "食事", exact: true }).click();
  const form = pane.locator(".prescription-form");
  const fieldset = (legend) => form.locator("fieldset").filter({ has: page.locator("legend", { hasText: legend }) }).first();
  await fieldset("食事内容").waitFor();
  await page.waitForLoadState("networkidle");
  await fieldset("食事内容").getByRole("button", { name: "食種選択" }).click();
  const picker = page.locator(".modal").filter({ hasText: "食種選択" }).last();
  await labeled(picker, "種別").locator("select").selectOption({ label: "特別食" });
  const dietRow = picker.getByRole("row").filter({ hasText: DIET });
  await dietRow.locator("td").nth(1).click();
  await picker.waitFor({ state: "detached" });
  for (const meal of ["朝", "昼", "夕"]) await labeled(fieldset("主食"), meal).locator("select").selectOption({ label: STAPLE });
  await blur(page);
  await form.getByRole("button", { name: "登録", exact: true }).click();
  await form.waitFor({ state: "detached" });
  await page.waitForLoadState("networkidle");
}
