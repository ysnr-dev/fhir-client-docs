// 看護のシーンで共通に使う画面操作と片付け。
// 看護の写真は撮影用の病棟「見本病棟」と、そこに入院中の「見本 秋子」で撮る。見本 秋子は撮影用データ(manualShots)で
// 看護指示・点滴と、入院日から撮影日の朝(8 時前)までの実施の記録を持っている。シーンは撮影日に自分で作った記録だけを消す。
import { fhirApi, menuItem } from "./karte.mjs";
import { SHOOTING_DATE } from "./session.mjs";

export const NURSING_PATIENT = "見本 秋子";
export const SHOOTING_WARD = "見本病棟";

// 撮影用データが撮影日に入れてある実施(深夜勤の分)は、この時刻より前。
const SEEDED_BEFORE = `${SHOOTING_DATE}T08:00`;

/** ヘッダーの「看護業務」メニュー(マウスを乗せると開く)。 */
export function nursingMenu(page) {
  return page.locator(".app__header .hover-menu").filter({ hasText: "看護業務" });
}

/**
 * ヘッダーの「看護業務」メニューから画面を開き、病棟を見本病棟にする。病棟の欄が「病棟」でない画面
 * (看護必要度の「届出単位」など)は selectWard: false で開き、シーンで選ぶ。
 */
export async function openNursingMenu(page, item, { selectWard: select = true } = {}) {
  const menu = nursingMenu(page);
  await menu.locator(".hover-menu__trigger").hover();
  await menu.locator(".hover-menu__items").getByRole("link", { name: item, exact: true }).click();
  await page.mouse.move(960, 1000);
  if (select) await selectWard(page);
}

/** 病棟の画面の「病棟」の欄(項目名ごと)。 */
export function wardField(page) {
  return page.locator("label").filter({ has: page.locator("select") }).filter({ hasText: /^病棟/ }).first();
}

/** 病棟の画面の「病棟」を見本病棟にする。 */
export async function selectWard(page) {
  await wardField(page).locator("select").selectOption({ label: SHOOTING_WARD });
  await page.waitForURL(/[?&]ward=/);
  await page.waitForLoadState("networkidle");
}

/** 撮影日の 8 時以降のバイタル(経過表一括入力・バイタル登録で入れた測定)を消す。patients は患者名の配列。 */
export async function removeShootingDayVitals(page, patients) {
  const api = await fhirApi(page);
  for (const name of patients) {
    const [family, given] = name.split(" ");
    const [patient] = await api.search("Patient", { family, given });
    if (!patient) continue;
    const vitals = await api.search("Observation", {
      patient: patient.id,
      category: "vital-signs",
      date: `ge${SEEDED_BEFORE}`,
      _count: "500",
    });
    for (const vital of vitals.filter((v) => !v.basedOn?.length && (v.effectiveDateTime ?? "") >= SEEDED_BEFORE)) {
      await api.remove("Observation", vital.id);
    }
  }
}

/** 看護の患者の ID。 */
export async function nursingPatientId(page) {
  const api = await fhirApi(page);
  const [family, given] = NURSING_PATIENT.split(" ");
  const patients = await api.search("Patient", { family, given });
  if (patients.length !== 1) throw new Error(`患者「${NURSING_PATIENT}」が 1 人に絞れません`);
  return patients[0].id;
}

const isNursingOrder = (sr) =>
  sr.category?.some((c) => c.coding?.some((coding) => coding.system?.endsWith("/order-type") && coding.code === "nursing"));

/**
 * 看護の患者の、撮影日にシーンが作った看護の記録を消す。撮影日に出した看護指示(指示受けの Task・実施ごと)と、
 * 撮影用データの指示への撮影日 8 時以降の実施。撮影用データの指示そのものと、それより前の実施は残す。
 */
export async function removeShootingDayNursing(page, patientId) {
  const api = await fhirApi(page);
  const orders = (await api.search("ServiceRequest", { patient: patientId, _count: "500" })).filter(isNursingOrder);
  const records = async (type, orderId) => api.search(type, { "based-on": `ServiceRequest/${orderId}`, _count: "500" });
  for (const order of orders) {
    const createdToday = order.authoredOn?.startsWith(SHOOTING_DATE);
    for (const type of ["Observation", "Procedure"]) {
      for (const record of await records(type, order.id)) {
        const at = record.effectiveDateTime ?? record.performedDateTime ?? record.performedPeriod?.start ?? "";
        if (createdToday || at >= SEEDED_BEFORE) await api.remove(type, record.id);
      }
    }
    if (!createdToday) continue;
    for (const task of await api.search("Task", { focus: `ServiceRequest/${order.id}` })) await api.remove("Task", task.id);
    await api.remove("ServiceRequest", order.id);
  }
}

/**
 * カルテの注射のカードの「実施記録」から、その注射の実施をすべて取り消す(記録が無ければ何もしない)。
 * card は注射のカード。取り消しの確認の画面は OK で答える。
 */
export async function cancelInjectionPerforms(page, card) {
  await page.waitForLoadState("networkidle");
  await card.getByRole("button", { name: /の操作$/ }).click();
  await menuItem(page, "編集").waitFor();
  const records = menuItem(page, "実施記録");
  if (!(await records.count())) {
    await page.keyboard.press("Escape");
    return;
  }
  await records.click();
  const modal = page.locator(".modal").filter({ hasText: "実施記録" }).last();
  await modal.locator("tbody tr").first().waitFor();
  const all = modal.getByRole("button", { name: "すべて取消" });
  page.once("dialog", (dialog) => dialog.accept());
  await ((await all.count()) ? all : modal.getByRole("button", { name: "取消", exact: true })).click();
  await modal.waitFor({ state: "detached" });
  await page.waitForLoadState("networkidle");
}

/** 看護の患者の、撮影日の注射オーダー。medicine は薬剤名の一部。 */
export async function findShootingDayInjection(page, patientId, medicine) {
  const api = await fhirApi(page);
  const requests = (await api.search("MedicationRequest", { patient: patientId, _count: "500" })).filter((mr) => {
    const { text, coding = [] } = mr.medicationCodeableConcept ?? {};
    return [text, ...coding.map((c) => c.display)].some((name) => name?.includes(medicine));
  });
  const orderIds = new Set(requests.flatMap((mr) => (mr.basedOn ?? []).map((r) => r.reference?.split("/").pop())));
  const orders = await api.search("ServiceRequest", { patient: patientId, _count: "500" });
  const order = orders.find((sr) => orderIds.has(sr.id) && sr.occurrenceDateTime?.startsWith(SHOOTING_DATE));
  if (!order) throw new Error(`撮影日の注射(${medicine})がありません。撮影用データを流し直してください`);
  return order;
}

/** 注射の照合で読むバーコード(患者番号と、注射ラベルの RP1)。 */
export async function injectionBarcodes(page, order) {
  const patient = await (await fhirApi(page)).read(order.subject.reference);
  return [patient.identifier?.[0]?.value ?? "", `INJ-${order.id.replaceAll("-", "").toUpperCase().slice(0, 12)}-1`];
}

/** 注射の実施入力の照合の画面で、バーコードを続けて読んで照合を済ませ、実施の欄を出す。 */
export async function verifyInjection(modal, barcodes) {
  // 患者を読み込む前に読ませると照合できないので、読み込みを待ち、1 つ読むごとに結果の行が変わるのを待つ。
  const rows = modal.locator(".injection-verify__table tr");
  await rows.first().filter({ hasNotText: "読み込み中" }).waitFor();
  const field = modal.getByLabel("バーコードの読み取り");
  for (const [code, row] of [
    [barcodes[0], rows.first()],
    [barcodes[1], rows.filter({ hasText: /^RP1/ })],
  ]) {
    await field.fill(code);
    await field.press("Enter");
    await row.filter({ hasNotText: "未読取" }).waitFor();
  }
  await modal.getByRole("button", { name: "照合完了" }).click();
  await modal.getByRole("button", { name: "実施登録" }).waitFor();
  await modal.page().waitForLoadState("networkidle");
}

const isInjectionOrder = (sr) =>
  sr.category?.some((c) => c.coding?.some((coding) => coding.system?.endsWith("/order-type") && coding.code === "injection"));

/** 看護の患者に、撮影日に出した注射(進捗と指示受けの記録・薬剤ごと)を消す。撮影用データの注射は残す。 */
export async function removeShootingDayInjections(page, patientId) {
  const api = await fhirApi(page);
  const orders = (await api.search("ServiceRequest", { patient: patientId, _count: "500" })).filter(
    (sr) => isInjectionOrder(sr) && sr.authoredOn?.startsWith(SHOOTING_DATE),
  );
  for (const order of orders) {
    const reference = `ServiceRequest/${order.id}`;
    for (const task of await api.search("Task", { focus: reference })) await api.remove("Task", task.id);
    for (const mr of await api.search("MedicationRequest", { "based-on": reference })) await api.remove("MedicationRequest", mr.id);
    await api.remove("ServiceRequest", order.id);
  }
}
