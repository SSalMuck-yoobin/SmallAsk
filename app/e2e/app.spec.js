import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const first = (page) => page.locator(".lines .first");
const second = (page) => page.locator(".lines .second");

test("the first screen already answers for the sample contract", async ({ page }) => {
  await page.goto("/");
  await expect(first(page)).toHaveText("Paid on day 30, you are fine. Paid on day 60, you are £2,200 short in week 13.");
  await expect(second(page)).toContainText("Ask for £2,880 up front");
  await expect(page.locator(".examples small")).toHaveText(["No change needed", "£2,880 up front", "£2,880 up front", "£5,280 up front"]);
});

test("choosing another customer changes the ask", async ({ page }) => {
  await page.goto("/");
  await page.locator('[data-example="ninety"]').click();
  await expect(second(page)).toContainText("Ask for £5,280 up front");
  await expect(page.locator(".ask").nth(1)).toContainText("Still £1,000 short");
  await expect(page.locator(".ask").nth(1).getByRole("button")).toHaveCount(0);
  await page.locator('[data-example="thirty"]').click();
  await expect(first(page)).toHaveText("No change needed on this contract");
  await expect(page.locator(".letter")).toHaveCount(0);
  await page.locator('[data-example="deposit"]').click();
  await expect(page.locator(".quote").first()).toContainText("shall not be permitted unless exceptional circumstances apply");
});

test("the first ask says what a slower deposit would need", async ({ page }) => {
  await page.goto("/");
  const card = page.locator(".ask").first();
  await expect(card).toContainText("If the deposit takes 14 days to arrive, you would need £3,600 up front.");
  await page.getByText("More settings").click();
  await page.getByLabel("Weeks until a deposit clears").fill("2");
  await expect(card).toContainText("£3,600 up front");
  await expect(card).toContainText("If the deposit takes 21 days to arrive");
  await page.getByLabel("Cash in the bank").fill("1,900");
  await expect(card.locator(".note").filter({ hasText: "to arrive" })).toHaveCount(0);
});

test("a card says when it asks for faster terms than the customer's standard", async ({ page }) => {
  await page.goto("/");
  const warning = page.locator(".ask").nth(1).getByText("standard terms start at 30 days, so 21 days would be an exception");
  await page.locator('[data-example="deposit"]').click();
  await expect(warning).toBeVisible();
  await page.getByRole("combobox").fill("zzqxv nobody");
  await page.getByRole("button", { name: "enter the payment day yourself" }).click();
  await expect(warning).toHaveCount(0);
});

test("leading with the second ask rewrites the result, chart and email", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Lead with this ask" }).click();
  await expect(second(page)).toHaveText("Ask for three invoices on 21-day terms. Nothing is paid up front. It costs your customer about £47 to finance.");
  await expect(page.locator(".paper")).toContainText("three equal invoices");
  await page.getByRole("button", { name: "Copy email" }).click();
  await expect(page.locator(".actions")).toContainText("Copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe((await page.locator(".paper p").allInnerTexts()).join("\n\n"));
});

test("a company can be found and chosen with the keyboard only", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("combobox").focus();
  await page.keyboard.type("ab world foods");
  await expect(page.getByRole("option").first()).toContainText("AB WORLD FOODS");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator(".record-line")).toContainText("AB World Foods");
  await expect(page.locator(".record-line")).toContainText("39% of its invoices were paid within 30 days, 98% within 60");
  await expect(page.getByRole("combobox")).toBeFocused();
});

test("an unlisted customer can still be checked", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("combobox").fill("zzqxv nobody");
  await page.getByRole("button", { name: "enter the payment day yourself" }).click();
  await expect(page.getByLabel("Plan for payment on day")).toBeFocused();
  await expect(page.locator(".record-line")).toContainText("says nothing about how they pay");
  await page.getByLabel("Plan for payment on day").fill("90");
  await expect(second(page)).toContainText("£5,280");
  await expect(page.locator(".paper")).not.toContainText("payment practices report");
});

for (const [name, label, value, message] of [
  ["empty", "Contract value", "", "Enter an amount, or 0"],
  ["negative", "Cash in the bank", "-5", "Enter 0 or more"],
  ["letters", "Costs to get started", "lots", "Use numbers only, like 24000 or 24,000.50"],
  ["too many weeks", "Weeks to deliver", "41", "Enter a whole number from 1 to 40"],
  ["fraction of a day", "Payment terms offered, in days", "30.5", "Enter a whole number from 1 to 120"],
]) {
  test(`bad input is explained and recovers: ${name}`, async ({ page }) => {
    await page.goto("/");
    const field = page.getByLabel(label, { exact: true });
    const before = await field.inputValue();
    await field.fill(value);
    await expect(page.locator(".field .error").filter({ hasText: message })).toBeVisible();
    await expect(first(page)).toHaveText("Fix one field to see the result");
    await field.fill(before);
    await expect(first(page)).toContainText("£2,200 short");
  });
}

test("old asks cannot be used while a field is wrong", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Contract value").fill("");
  await page.locator(".ask button.lead").nth(1).click({ force: true });
  await expect(first(page)).toHaveText("Fix one field to see the result");
  await expect(page.locator(".asks")).toHaveAttribute("inert", "");
  await page.setViewportSize({ width: 900, height: 800 });
  await expect(first(page)).toHaveText("Fix one field to see the result");
});

for (const typed of ["leonardo uk limited", "Marks and Spencer plc", "asda stores ltd", "J Barbour and Sons", "02426132"]) {
  test(`search accepts the way people type names: ${typed}`, async ({ page }) => {
    await page.goto("/");
    await page.getByRole("combobox").fill(typed);
    const wanted = { "Marks and Spencer plc": "MARKS AND SPENCER", "asda stores ltd": "ASDA STORES", "J Barbour and Sons": "J.BARBOUR" }[typed] ?? "LEONARDO UK";
    await expect(page.getByRole("option").first()).toContainText(wanted);
  });
}

test("a limit you set is not reported as an impossible job", async ({ page }) => {
  await page.goto("/");
  await page.getByText("More settings").click();
  await page.getByRole("checkbox", { name: "a deposit" }).check();
  await page.getByLabel("splitting the invoice").check();
  await expect(second(page)).toContainText("Nothing within your limits closes this gap");
  await expect(second(page)).toContainText("£2,880 up front would work");
  await expect(page.locator(".asks")).not.toContainText("already needs nothing up front");
});

test("typing your own planning day updates its explanation, and a bad one does not stick", async ({ page }) => {
  await page.goto("/");
  const day = page.getByLabel("Plan for payment on day");
  await day.fill("90");
  await expect(page.locator(".plan-reason")).toHaveText("You changed this. The filing points to day 60.");
  await expect(page.locator(".paper")).not.toContainText("65%");
  await day.fill("abc");
  await page.locator('[data-example="ninety"]').click();
  await expect(day).toHaveValue("90");
});

test("the search list does not open after you have left the box", async ({ page }) => {
  await page.route("**/companies.json", async (r) => {
    await new Promise((done) => setTimeout(done, 600));
    await r.continue();
  });
  await page.goto("/");
  await page.getByRole("combobox").fill("tesco");
  const loaded = page.waitForResponse("**/companies.json");
  await page.keyboard.press("Tab");
  await (await loaded).finished();
  await page.waitForTimeout(200);
  await expect(page.getByRole("listbox")).toBeHidden();
});

test("a contract of zeros still draws a chart", async ({ page }) => {
  const problems = [];
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  await page.goto("/");
  for (const label of ["Cash in the bank", "Never go below", "Costs to get started", "Weekly cost of the job", "Other weekly outgoings"]) {
    await page.getByLabel(label, { exact: true }).fill("0");
  }
  await expect(first(page)).toHaveText("No change needed on this contract");
  expect(await page.locator("svg.chart").evaluate((el) => el.outerHTML.includes("NaN"))).toBe(false);
  expect(problems).toEqual([]);
});

test("a pasted amount with pence and commas works", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Contract value").fill("£24,000.55");
  await expect(second(page)).toContainText("£2,880.06 up front");
});

test("a contract longer than a year is refused, not guessed", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Weeks to deliver").fill("40");
  await page.getByLabel("Plan for payment on day").fill("120");
  await expect(first(page)).toHaveText("This contract runs past one year");
});

test("what you typed survives a visit to the evidence page", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Cash in the bank").fill("20000");
  await page.getByRole("link", { name: "How well does this hold up?" }).click();
  await expect(page.getByRole("heading", { level: 2 }).first()).toHaveText("A company’s last filing is a useful guide to its next one");
  await expect(page.getByText("9 of 9 match")).toBeVisible();
  await page.getByRole("link", { name: "Check a contract" }).click();
  await expect(page.getByLabel("Cash in the bank")).toHaveValue("20000");
});

test("a failed download of the company list says so", async ({ page }) => {
  await page.route("**/companies.json", (r) => r.abort());
  await page.goto("/");
  await expect(first(page)).toContainText("£2,200 short");
  await page.getByRole("combobox").fill("tesco");
  await expect(page.locator(".search-status")).toContainText("did not load");
});

for (const width of [375, 1280]) {
  test(`accessible and without sideways scrolling at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ["/", "/#/evidence"]) {
      await page.goto(path);
      await page.locator(path === "/" ? ".paper" : ".verdict").waitFor();
      for (const d of await page.locator("details > summary").all()) await d.click();
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => `${v.impact} ${v.id}: ${v.nodes[0].html.slice(0, 120)}`)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    }
  });
}
