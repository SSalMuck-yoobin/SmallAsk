const whole = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const exact = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** £2,200, or £2,880.06 when there are pence. */
export function money(pence) {
  const abs = Math.abs(pence);
  const text = abs % 100 === 0 ? whole.format(abs / 100) : exact.format(abs / 100);
  return `${pence < 0 ? "−" : ""}£${text}`;
}

/** Axis labels: £20,000, £500k, £1.5m. */
export function moneyShort(pence) {
  const pounds = Math.abs(pence) / 100;
  const sign = pence < 0 ? "−" : "";
  if (pounds >= 1e6) return `${sign}£${+(pounds / 1e6).toFixed(2)}m`;
  if (pounds >= 1e5) return `${sign}£${+(pounds / 1e3).toFixed(1)}k`;
  return money(pence);
}

export const moneyExact = (pence) => `£${exact.format(pence / 100)}`;

/** Financing costs are estimates, so sentences round them to the pound. */
export const about = (pence) => (pence < 100 ? "less than £1" : `about £${whole.format(pence / 100)}`);

export const count = (n) => whole.format(n);

const WORDS = ["zero", "one", "two", "three", "four"];
export const word = (n) => WORDS[n] ?? String(n);

export const date = (iso) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const KEEP = /^(UK|GB|LLP|PLC|HR|IT|USA|EU|BP|AB|ITV|BBC|NHS|II|III|IV|L\.E\.A\.D\.)$/;
const SMALL_WORDS = /^(and|of|the|for|in|on|to|at|by)$/i;

/** Filed names are mostly in capitals. Buttons and sentences use a readable form without the legal suffix. */
export function shortName(name) {
  const trimmed = name
    .replace(/^THE /i, "")
    .replace(/[\s,]+(LIMITED|LTD\.?|PLC|P\.L\.C\.)$/i, "")
    .trim();
  if (trimmed !== trimmed.toUpperCase()) return trimmed;
  return trimmed
    .split(" ")
    .map((w, i) => {
      if (KEEP.test(w)) return w;
      if (i > 0 && SMALL_WORDS.test(w)) return w.toLowerCase();
      return w.toLowerCase().replace(/(^|[.\-(/&])([a-z])/g, (_, a, b) => a + b.toUpperCase());
    })
    .join(" ");
}

/** "£24,000.50" -> 2400050 pence. Returns null for anything that is not a plain, non-negative amount. */
export function parseMoney(text) {
  const cleaned = String(text).replace(/[£,\s]/g, "");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(cleaned)) return null;
  const [pounds, pence = ""] = cleaned.split(".");
  return Number(pounds) * 100 + Number(pence.padEnd(2, "0"));
}
