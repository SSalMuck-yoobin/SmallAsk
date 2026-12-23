import uFuzzy from "@leeoniya/ufuzzy";
import examplesFile from "./examples.json";

const toFiling = (fields, row) => Object.fromEntries(fields.map((f, i) => [f, row[i]]));

export const examples = Object.fromEntries(
  Object.entries(examplesFile.rows).map(([key, row]) => [key, toFiling(examplesFile.fields, row)]),
);
export const exampleRules = examplesFile.rules;

let loading;
export function loadCompanies() {
  loading ??= fetch(`${import.meta.env.BASE_URL}companies.json`)
    .then((res) => {
      if (!res.ok) throw new Error(`companies.json: ${res.status}`);
      return res.json();
    })
    .then((file) => ({ ...file, haystack: file.rows.map((r) => `${plain(r[0])} ${r[1].toLowerCase()}`) }))
    .catch((error) => {
      loading = undefined;
      throw error;
    });
  return loading;
}

export const loadBacktest = () =>
  fetch(`${import.meta.env.BASE_URL}backtest.json`).then((res) => {
    if (!res.ok) throw new Error(`backtest.json: ${res.status}`);
    return res.json();
  });

const matcher = new uFuzzy({ intraMode: 1 });

/** Filed names and typed names differ in "Ltd" or "Limited", "&" or "and", and full stops. Compare them in one form. */
export const plain = (name) =>
  name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’.]/g, "")
    .replace(/\bpublic limited company\b/g, "plc")
    .replace(/\bltd?\b/g, "limited")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

function ranked(haystack, needle) {
  const [ids, info, order] = matcher.search(haystack, needle, 0, Infinity);
  if (!ids) return [];
  return order ? order.map((i) => info.idx[i]) : ids;
}

export function search(file, query, limit = 8) {
  const needle = plain(query);
  if (needle.length < 2) return [];
  let found = ranked(file.haystack, needle);
  // "Example Limited" may be filed as "Example PLC".
  if (!found.length) found = ranked(file.haystack, needle.replace(/ (limited|plc|llp)$/, ""));
  return found.slice(0, limit).map((i) => toFiling(file.fields, file.rows[i]));
}
