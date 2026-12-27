// 操作マニュアル「注射の実施入力」(docs/manual/nursing-injection.md)
// 看護 次郎が「見本 秋子」(撮影用の架空の患者。抗菌薬の点滴が 1 日 2 回)の 10 時の点滴を、注射バーコード実施で
// 患者番号と注射ラベルを読んで記録する。ブラウザの時計を 10 時過ぎに進める。
// 続けて 22 時の点滴を「投与中」で始め、投与経過の画面で速度の変更を記録して撮る。
// 撮影の前後に、カルテの注射カードの「実施記録」で撮影日の実施を取り消す。
import { blur, dayGroup, menuItem, openKarte } from "../lib/karte.mjs";
import {
  cancelInjectionPerforms,
  findShootingDayInjection,
  injectionBarcodes,
  NURSING_PATIENT,
  nursingPatientId,
  verifyInjection,
} from "../lib/nursing.mjs";
import { SHOOTING_DATE } from "../lib/session.mjs";

const MORNING_DOSE = new Date(`${SHOOTING_DATE}T10:05:00+09:00`);
const NIGHT_START = new Date(`${SHOOTING_DATE}T22:00:00+09:00`);
const RATE_CHANGE = new Date(`${SHOOTING_DATE}T22:10:00+09:00`);

export default async function ({ page, login, mark, clearMarks, shot }) {
  await page.clock.setSystemTime(MORNING_DOSE);
  await login("nurse");
  const patientId = await nursingPatientId(page);
  // 撮影日の注射は抗菌薬の点滴と血糖スケールのインスリンの 2 つ。抗菌薬の点滴を撮る。
  const barcodes = await injectionBarcodes(page, await findShootingDayInjection(page, patientId, "ユナシン"));
  const [patientNumber, rpBarcode] = barcodes;

  const card = () => dayGroup(page, SHOOTING_DATE).locator(".karte-card").filter({ hasText: "ユナシン" }).first();
  const cancelPerforms = async () => {
    await openKarte(page, NURSING_PATIENT);
    await cancelInjectionPerforms(page, card());
  };
  await cancelPerforms();

  // 注射バーコード実施を開く
  const menu = page.locator(".app__header .hover-menu").filter({ hasText: "看護業務" });
  await menu.locator(".hover-menu__trigger").hover();
  await menu.locator(".hover-menu__items").getByRole("link", { name: "注射バーコード実施" }).click();
  await page.mouse.move(960, 1000);
  const field = page.getByLabel("バーコードの読み取り");
  await field.waitFor();
  await mark(field, { label: 1, place: "corner" });
  await shot("01-scan", { target: [page.locator(".page__header"), field], padding: 24 });
  await clearMarks();

  // 患者番号を読む
  await field.fill(patientNumber);
  await field.press("Enter");
  const rows = page.locator("table").first();
  await rows.getByText("RP1").first().waitFor();
  await page.waitForLoadState("networkidle");
  await mark(page.getByText(NURSING_PATIENT, { exact: true }).first().locator(".."), { label: 1, place: "corner" });
  await mark(rows, { label: 2, place: "corner" });
  await shot("02-patient", { target: [page.locator(".page__header"), rows], padding: 24 });
  await clearMarks();

  // 注射ラベルを読む
  await field.fill(rpBarcode);
  await field.press("Enter");
  const modal = page.locator(".modal").filter({ hasText: "注射の実施入力" }).last();
  const verified = modal.getByRole("button", { name: "照合完了" });
  await verified.waitFor();
  await mark(modal.locator("table, .injection-verify").first(), { label: 1, place: "corner" });
  await mark(modal.getByRole("button", { name: "スキップ" }), { label: 2, place: "corner" });
  await mark(verified, { label: 3, place: "corner" });
  await shot("03-verify", { target: modal });
  await clearMarks();
  await verified.click();

  // 実施を入れる
  const submit = modal.getByRole("button", { name: "実施登録" });
  await submit.waitFor();
  const label = (text) => modal.locator("label").filter({ hasText: new RegExp(`^${text}`) }).first();
  await mark(modal.getByText(/^照合:/).first(), { label: 1, place: "corner" });
  await mark(label("開始時刻"), { label: 2, place: "corner" });
  await mark(label("実施者"), { label: 3, place: "corner" });
  await mark(modal.locator("section").filter({ hasText: "予定 *" }).locator("label").first(), { label: 4, place: "corner" });
  await mark(modal.getByRole("group", { name: "実施の結果" }), { label: 5, place: "corner" });
  await mark(modal.locator(".injection-perform__rate").first(), { label: 6, place: "corner" });
  await mark(modal.locator("table").first(), { label: 7, place: "corner" });
  await mark(submit, { label: 8, place: "corner" });
  await shot("04-perform", { target: modal });
  await clearMarks();
  await submit.click();
  await modal.waitFor({ state: "detached" });
  await page.waitForLoadState("networkidle");
  await rows.getByText("1/2").waitFor();
  await shot("05-done", { target: [page.locator(".page__header"), rows], padding: 24 });

  // カルテの注射カード
  await openKarte(page, NURSING_PATIENT);
  await page.waitForLoadState("networkidle");
  await card().getByRole("button", { name: /の操作$/ }).click();
  const cardMenu = card().locator(".row-menu__items");
  await cardMenu.waitFor();
  await mark(card().getByText("照合済").first(), { label: 1, place: "corner" });
  await mark(menuItem(page, "実施入力"), { label: 2 });
  await mark(menuItem(page, "実施記録"), { label: 3 });
  await shot("06-card", { target: [card(), cardMenu] });
  await clearMarks();

  // 実施記録
  await menuItem(page, "実施記録").click();
  const records = page.locator(".modal").filter({ hasText: "実施記録" }).last();
  await records.locator("tbody tr").first().waitFor();
  await page.mouse.move(0, 0);
  await mark(records.getByRole("button", { name: "訂正" }), { label: 1, place: "corner" });
  await mark(records.getByRole("button", { name: "取消", exact: true }), { label: 2, place: "corner" });
  await shot("07-records", { target: records });
  await clearMarks();
  await page.keyboard.press("Escape");
  await records.waitFor({ state: "detached" });

  // 22 時の点滴を投与中で始める
  await page.clock.setSystemTime(NIGHT_START);
  await page.reload();
  await page.waitForLoadState("networkidle");
  await card().getByRole("button", { name: /の操作$/ }).click();
  await menuItem(page, "実施入力").click();
  await verifyInjection(modal, barcodes);
  await modal.getByRole("button", { name: "投与中", exact: true }).click();
  await blur(page);
  await mark(modal.getByRole("button", { name: "投与中", exact: true }), { label: 1, place: "corner" });
  await mark(modal.locator(".injection-perform__rate").first(), { label: 2, place: "corner" });
  await mark(modal.getByRole("button", { name: "実施登録" }), { label: 3, place: "corner" });
  await shot("08-start", { target: modal });
  await clearMarks();
  await modal.getByRole("button", { name: "実施登録" }).click();
  await modal.waitFor({ state: "detached" });
  await page.waitForLoadState("networkidle");

  // 投与経過に速度の変更を記録する
  await page.clock.setSystemTime(RATE_CHANGE);
  await page.reload();
  await page.waitForLoadState("networkidle");
  await card().getByRole("button", { name: /の操作$/ }).click();
  await mark(menuItem(page, "投与経過"), { label: 1 });
  await shot("09-infusion-open", { target: [card(), card().locator(".row-menu__items")] });
  await clearMarks();
  await menuItem(page, "投与経過").click();
  const infusion = page.locator(".modal").filter({ hasText: "投与経過" }).last();
  const entry = (text) => infusion.locator("label").filter({ hasText: new RegExp(`^${text}`) }).first();
  await infusion.locator("tbody tr").first().waitFor();
  await entry("速度").locator("input").fill("100");
  await entry("コメント").locator("input").fill("血管痛の訴えあり");
  await infusion.getByRole("button", { name: "登録", exact: true }).click();
  const events = infusion.locator("tbody tr");
  await events.filter({ hasText: "速度変更" }).waitFor();
  await page.waitForLoadState("networkidle");
  await blur(page);
  await mark(infusion.locator(".injection-infusion__summary"), { label: 1, place: "corner" });
  await mark(events.filter({ hasText: "速度変更" }), { label: 2, place: "corner" });
  await mark(infusion.getByRole("group", { name: "内容" }), { label: 3, place: "corner" });
  await mark(infusion.locator(".injection-infusion__entry"), { label: 4, place: "corner" });
  await mark(infusion.getByRole("button", { name: "終了", exact: true }), { label: 5, place: "corner" });
  await shot("10-infusion", { target: infusion });
  await clearMarks();
  await page.keyboard.press("Escape");
  await infusion.waitFor({ state: "detached" });

  await cancelPerforms();
}
