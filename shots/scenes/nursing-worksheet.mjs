// 操作マニュアル「ワークシート」(docs/manual/nursing-worksheet.md)
// 看護 次郎が見本病棟の看護ワークシートを開き、遅れている「見本 秋子」の口腔清拭を印から記録する。
// 続けて、医師 四郎が 14 時の点滴を足し、看護 次郎が 10 時の点滴を投与中にして、注射の印を撮る。
// 撮影の前後に、撮影日 8 時以降の看護の実施と、撮影日に出した注射・10 時の点滴の実施を消す。
import { dayGroup, logout, openKarte } from "../lib/karte.mjs";
import {
  cancelInjectionPerforms,
  findShootingDayInjection,
  injectionBarcodes,
  NURSING_PATIENT,
  nursingPatientId,
  openNursingMenu,
  removeShootingDayInjections,
  removeShootingDayNursing,
  verifyInjection,
  wardField,
} from "../lib/nursing.mjs";
import { registerInjection } from "../lib/pharmacy.mjs";
import { SHOOTING_DATE } from "../lib/session.mjs";

const ANTIBIOTIC = "ユナシン";
const MORNING_DOSE = new Date(`${SHOOTING_DATE}T10:05:00+09:00`);

export default async function ({ page, login, mark, clearMarks, shot }) {
  await login("nurse");
  const patientId = await nursingPatientId(page);
  const cleanUp = async () => {
    await openKarte(page, NURSING_PATIENT);
    await cancelInjectionPerforms(
      page,
      dayGroup(page, SHOOTING_DATE).locator(".karte-card").filter({ hasText: ANTIBIOTIC }).first(),
    );
    await removeShootingDayInjections(page, patientId);
    await removeShootingDayNursing(page, patientId);
  };
  await cleanUp();

  // ワークシートを開く
  await openNursingMenu(page, "ワークシート");
  const grid = page.locator("table.nursing-worksheet, .nursing-worksheet table, table").filter({ hasText: "随時" }).first();
  const lateMark = grid.locator(".nursing-worksheet__mark--late").first();
  await lateMark.waitFor();
  await page.waitForLoadState("networkidle");
  const field = (text) => page.locator("label").filter({ hasText: new RegExp(`^${text}`) }).first();
  await mark(wardField(page), { label: 1, place: "corner" });
  await mark(field("勤務帯"), { label: 2, place: "corner" });
  await mark(field("担当"), { label: 3, place: "corner" });
  await mark(field("区分"), { label: 4, place: "corner" });
  await mark(field("状態"), { label: 5, place: "corner" });
  await mark(grid.locator(".nursing-worksheet__patient").filter({ hasText: "見本 秋子" }), { label: 6, place: "corner" });
  await shot("01-sheet", { target: [page.locator(".page__header"), grid] });
  await clearMarks();

  // 印の見方
  const injection = grid.locator(".nursing-worksheet__mark").filter({ hasText: "注" }).first();
  await mark(lateMark, { label: 1, place: "corner" });
  await mark(injection, { label: 2, place: "corner" });
  await shot("02-marks", { target: grid.getByRole("row").filter({ hasText: "見本 秋子" }) });
  await clearMarks();

  // 印から実施を記録する
  await lateMark.click();
  const modal = page.locator(".modal").filter({ hasText: "実施記録" }).last();
  await modal.waitFor();
  await modal.locator("tr").filter({ hasText: "口腔清拭" }).getByRole("checkbox").check();
  await shot("03-perform", { target: modal, padding: 24 });
  await modal.getByRole("button", { name: "記録", exact: true }).click();
  await modal.waitFor({ state: "detached" });
  await page.waitForLoadState("networkidle");
  const doneMark = grid.locator(".nursing-worksheet__mark--done").filter({ hasText: "口腔清拭" }).first();
  await doneMark.waitFor();
  await mark(doneMark, { label: 1, place: "corner" });
  await shot("04-done", { target: grid.getByRole("row").filter({ hasText: "見本 秋子" }) });
  await clearMarks();

  // すべての勤務帯
  await field("勤務帯").locator("select").selectOption({ label: "すべて" });
  await page.waitForLoadState("networkidle");
  await shot("05-all-day", { target: grid });
  await logout(page);

  // 注射の印: 医師が足した指示受け前の点滴と、投与中の点滴
  await login("doctor");
  await openKarte(page, NURSING_PATIENT);
  await registerInjection(page, {
    medicines: [{ query: "ソルデム3A輸液 500mL", row: "ソルデム３Ａ輸液　５００ｍＬ", dose: 1 }],
    time: "14:00",
  });
  await logout(page);
  await page.clock.setSystemTime(MORNING_DOSE);
  await login("nurse");
  const barcodes = await injectionBarcodes(page, await findShootingDayInjection(page, patientId, ANTIBIOTIC));
  await openNursingMenu(page, "ワークシート");
  const antibiotic = grid.locator(".nursing-worksheet__mark").filter({ hasText: ANTIBIOTIC }).first();
  await antibiotic.click();
  const perform = page.locator(".modal").filter({ hasText: "注射の実施入力" }).last();
  await verifyInjection(perform, barcodes);
  await perform.getByRole("button", { name: "投与中", exact: true }).click();
  await perform.getByRole("button", { name: "実施登録" }).click();
  await perform.waitFor({ state: "detached" });
  const running = grid.locator(".nursing-worksheet__mark--running").first();
  await running.waitFor();
  await page.waitForLoadState("networkidle");
  await page.mouse.move(960, 1000);
  await mark(running, { label: 1, place: "corner" });
  await mark(grid.locator(".nursing-worksheet__mark").filter({ hasText: "未指示受け" }).first(), { label: 2, place: "corner" });
  await shot("06-injection", { target: grid.getByRole("row").filter({ hasText: NURSING_PATIENT }) });
  await clearMarks();

  await cleanUp();
}
