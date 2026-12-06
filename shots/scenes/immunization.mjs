// 操作マニュアル「予防接種」(docs/manual/immunization.md)
// 小児の外来患者「見本 さくら」(撮影日に 1 歳 1 か月。撮影用データに 2〜8 か月の接種歴と、過ぎた次回接種予定日がある)に、
// 医師 四郎が撮影日の麻しん風しん混合と水痘を同時接種で登録し、カード・予防接種歴タブ・予防接種一覧を撮る。
// 撮影の前後に、撮影日の接種記録をカルテから削除して、毎回同じ画面から始める。
import { blur, dayGroup, deleteAllCards, labeled, menuItem, openKarte } from "../lib/karte.mjs";
import { SHOOTING_DATE } from "../lib/session.mjs";

const PATIENT = "見本 さくら";
const CARD = ".karte-card--immunization";
const VACCINES = [
  { type: "麻しん風しん混合", lot: "MM0201A", expiration: "2027-08-31", site: "左上腕", dose: "0.5" },
  { type: "水痘", lot: "MV0201B", expiration: "2027-06-30", site: "右上腕", dose: "0.5" },
];

export default async function ({ page, login, mark, clearMarks, shot }) {
  await login("doctor");
  await openKarte(page, PATIENT);
  const todaysCards = dayGroup(page, SHOOTING_DATE).locator(CARD);
  await deleteAllCards(page, todaysCards);

  const right = page.locator(".karte-right");
  await right.getByRole("button", { name: "予防接種", exact: true }).click();
  const form = right.locator("form.vital-form");
  await form.waitFor();
  await page.waitForLoadState("networkidle");

  // 接種の共通の項目と、ワクチン 1
  await labeled(form, "予診医").locator("select").selectOption({ label: "医師 四郎" });
  const rows = form.locator("fieldset.immunization-form__row");
  await fillVaccine(rows.nth(0), VACCINES[0]);
  await form.getByRole("button", { name: "追加", exact: true }).click();
  await fillVaccine(rows.nth(1), VACCINES[1]);
  await blur(page);

  const first = rows.nth(0);
  await form.evaluate((el) => el.scrollIntoView({ block: "start" }));
  const control = (scope, text) => labeled(scope, text).locator("input, select").first();
  await mark(control(form, "接種日時"), { label: 1, place: "corner" });
  await mark(control(form, "接種者"), { label: 2, place: "corner" });
  await mark(control(form, "予診医"), { label: 3, place: "corner" });
  await mark(control(form, "予診票"), { label: 4, place: "corner" });
  await mark(control(first, "種類"), { label: 5, place: "corner" });
  await mark(control(first, "製品"), { label: 6, place: "corner" });
  await mark(control(first, "ロット番号"), { label: 7, place: "corner" });
  await mark(control(first, "部位"), { label: 8, place: "corner" });
  await mark(control(first, "次回接種予定日"), { label: 9, place: "corner" });
  await shot("01-form", { target: [form.locator(".immunization-form__check").first(), labeled(first, "次回接種予定日"), labeled(first, "製品")], padding: 24 });
  await clearMarks();

  // ワクチン 2 と登録
  const second = rows.nth(1);
  const add = form.getByRole("button", { name: "追加", exact: true });
  const submit = form.getByRole("button", { name: "登録", exact: true });
  await submit.scrollIntoViewIfNeeded();
  await mark(second.locator("legend"), { label: 1, place: "corner" });
  await mark(second.getByRole("button", { name: "ワクチンを削除" }), { label: 2 });
  await mark(add, { label: 3, place: "corner" });
  await mark(submit, { label: 4, place: "corner" });
  await shot("02-form-add", { target: [second, submit], padding: 28 });
  await clearMarks();
  await submit.click();

  // 登録した接種記録のカード
  await todaysCards.nth(1).waitFor();
  await page.waitForLoadState("networkidle");
  await shot("03-cards", { target: [todaysCards.first(), todaysCards.last()] });

  const card = todaysCards.first();
  await card.getByRole("button", { name: /の操作$/ }).click();
  const menu = page.locator("[role=menu]").last();
  await menu.waitFor();
  await mark(menuItem(page, "予診票"), { label: 1 });
  await mark(menuItem(page, "編集"), { label: 2 });
  await mark(menuItem(page, "削除"), { label: 3 });
  await shot("04-card-menu", { target: [card, menu] });
  await clearMarks();
  await page.keyboard.press("Escape");

  // 予防接種歴タブ
  const tabs = page.locator(".karte-tabs__list");
  await tabs.getByRole("tab", { name: /患者情報/ }).hover();
  const tabMenu = page.locator(".karte-tabs__menu");
  await tabMenu.waitFor();
  await tabMenu.getByText("予防接種歴", { exact: true }).click();
  await page.mouse.move(1500, 700);
  const left = page.locator(".karte-left");
  const history = left.locator("table.immunization-history");
  await history.getByText("麻しん風しん混合").waitFor();
  await page.waitForLoadState("networkidle");
  await mark(left.getByRole("link", { name: "印刷" }), { label: 1 });
  await mark(history.locator(".immunization-history__dose").first(), { label: 2, place: "corner" });
  await mark(history.locator("tr", { hasText: "小児用肺炎球菌" }).locator("td").last(), { label: 3, place: "corner" });
  await shot("05-history", { target: [left.getByRole("heading", { name: "予防接種歴" }), history], padding: 24 });
  await clearMarks();

  const schedule = left.locator(".immunization-schedule__block");
  await schedule.scrollIntoViewIfNeeded();
  await shot("06-schedule", { target: schedule, padding: 24 });

  // 予防接種一覧
  await page.goto("/immunization-list");
  const listPage = page.locator(".page");
  await listPage.getByText("乾燥弱毒生水痘ワクチン「ビケン」").first().waitFor();
  await page.waitForLoadState("networkidle");
  await shot("07-list", { target: [listPage, listPage.locator("table").nth(1)], padding: 16 });

  // 片付け
  await openKarte(page, PATIENT);
  await deleteAllCards(page, dayGroup(page, SHOOTING_DATE).locator(CARD));
}

async function fillVaccine(row, vaccine) {
  await labeled(row, "種類").locator("select").selectOption({ label: vaccine.type });
  await labeled(row, "ロット番号").locator("input").fill(vaccine.lot);
  await labeled(row, "有効期限").locator("input").fill(vaccine.expiration);
  await labeled(row, "部位").locator("select").selectOption({ label: vaccine.site });
  await labeled(row, "接種量").locator("input").fill(vaccine.dose);
}
