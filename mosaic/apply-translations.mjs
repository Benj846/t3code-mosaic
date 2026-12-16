// Puts Mosaic's translations back after `vp run i18n:generate` in apps/web seeded their keys with
// English, which happens when an upstream update replaces the catalogs: node mosaic/apply-translations.mjs
// A key is filled only while it still holds the English this file was written for.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

const here = NodePath.dirname(NodeURL.fileURLToPath(import.meta.url));
const catalogs = NodePath.join(here, "../apps/web/src/i18n/translations");
const { en, ...locales } = JSON.parse(
  NodeFS.readFileSync(NodePath.join(here, "translations.json"), "utf8"),
);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

for (const [locale, translated] of Object.entries(locales)) {
  const file = NodePath.join(catalogs, `${locale}.json`);
  const catalog = JSON.parse(NodeFS.readFileSync(file, "utf8"));
  let filled = 0;
  let stale = 0;
  for (const [key, value] of Object.entries(translated)) {
    if (!(key in catalog)) stale += 1;
    else if (same(catalog[key], en[key]) && !same(value, en[key])) {
      catalog[key] = value;
      filled += 1;
    }
  }
  if (filled > 0) NodeFS.writeFileSync(file, `${JSON.stringify(catalog, null, 2)}\n`);
  console.log(`${locale}: filled ${filled}, no longer in source ${stale}`);
}
console.log("Now run: vp fmt apps/web/src/i18n");
