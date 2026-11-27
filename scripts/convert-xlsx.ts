// Build-time conversion: Sponsor Dataset.xlsx → src/data/campusfest2025.json (raw rows, duplicates kept;
// the engine removes them with an audit). The source workbook is only read, never written.
// Usage: npx vite-node scripts/convert-xlsx.ts [path/to/Sponsor Dataset.xlsx]
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as XLSX from 'xlsx';
import { buildDataset } from '../src/data/convert';

const src = process.argv[2] ?? process.env.SPONSOR_XLSX ?? '/home/claude/in/zip/Sponsor Dataset.xlsx';
const out = resolve(import.meta.dirname ?? '.', '../src/data/campusfest2025.json');
const wb = XLSX.read(readFileSync(src), { type: 'buffer', cellDates: false });
const sheets: Record<string, Record<string, unknown>[]> = {};
for (const name of wb.SheetNames) {
  if (name === 'Read me' || name === 'Field guide') continue;
  sheets[name] = XLSX.utils.sheet_to_json(wb.Sheets[name], { defval: null, raw: true });
}
const readme = XLSX.utils.sheet_to_json<Record<string, string>>(wb.Sheets['Read me'], { defval: null }).filter((r) => r.topic);
const { dataset, validation } = buildDataset(sheets, {
  id: 'campusfest2025',
  label: 'CampusFest 2025 (source data)',
  source: 'Sponsor Dataset.xlsx',
});
if (!dataset) {
  console.error(validation.errors.join('\n'));
  process.exit(1);
}
dataset.synthetic_note = readme.map((r) => r.description).join(' ');
writeFileSync(out, JSON.stringify(dataset));
console.log(`wrote ${out}`, Object.fromEntries(Object.entries(dataset.tables).map(([k, v]) => [k, v.length])));
