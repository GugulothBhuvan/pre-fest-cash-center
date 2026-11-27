import { useState } from 'react';
import { FileUp, X } from 'lucide-react';
import { useStore } from '../state/store';
import { buildDataset, CSV_TO_TABLE, type ValidationResult } from '../data/convert';
import { clean } from '../engine/engine';
import type { RawDataset } from '../engine/types';

/** Upload an XLSX workbook or the CSV copies of its tables (same schema). Validates before replacing. */
export default function UploadDialog({ onClose }: { onClose: () => void }) {
  const { uploadDataset, raw, datasetId } = useStore();
  const [result, setResult] = useState<ValidationResult | null>(null);
  const [ready, setReady] = useState<RawDataset | null>(null);
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState<string[]>([]);

  async function onFiles(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true);
    setReady(null);
    setResult(null);
    try {
      const XLSX = await import('xlsx');
      const sheets: Record<string, Record<string, unknown>[]> = {};
      const names: string[] = [];
      for (const f of Array.from(list)) {
        names.push(f.name);
        if (f.size > 15_000_000) throw new Error(`${f.name} is larger than 15 MB`);
        const buf = await f.arrayBuffer();
        if (/\.csv$/i.test(f.name)) {
          const wb = XLSX.read(new TextDecoder().decode(buf), { type: 'string', raw: true });
          const base = f.name.toLowerCase().replace(/^.*[\\/]/, '');
          if (!CSV_TO_TABLE[base]) throw new Error(`${f.name}: unknown table. Expected one of ${Object.keys(CSV_TO_TABLE).join(', ')}`);
          sheets[base] = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: null, raw: true });
        } else {
          const wb = XLSX.read(buf, { type: 'array', cellDates: false });
          for (const n of wb.SheetNames) if (n !== 'Read me' && n !== 'Field guide') sheets[n] = XLSX.utils.sheet_to_json(wb.Sheets[n], { defval: null, raw: true });
        }
      }
      setFiles(names);
      // CSV sets may omit unchanged tables: fill them from the active dataset so the result is complete.
      const onlyCsv = names.every((n) => /\.csv$/i.test(n));
      if (onlyCsv) {
        const tableToCsv: Record<string, string> = { targets: 'targets.csv', brands: 'brands.csv', contacts: 'contacts.csv', campaigns: 'sponsor_campaigns.csv', interactions: 'sponsor_interactions.csv', qualification: 'brand_qualification_history.csv', opportunities: 'opportunities.csv', opp_history: 'opportunity_history.csv', activations: 'sponsor_activations.csv' };
        const provided = new Set(Object.keys(sheets).map((k) => CSV_TO_TABLE[k]));
        for (const [t, csv] of Object.entries(tableToCsv)) if (!provided.has(t as never)) sheets[csv] = (raw.tables as unknown as Record<string, Record<string, unknown>[]>)[t];
        if (!provided.has('event')) sheets['event.csv'] = [raw.event as unknown as Record<string, unknown>];
      }
      const { dataset, validation } = buildDataset(sheets, { id: datasetId, label: `${names.length === 1 ? names[0] : `${names.length} files`} (uploaded)`, source: names.join(', ') });
      if (dataset) {
        // keep payments only if the replaced dataset had them and opportunities still match
        if (raw.payments_recorded && onlyCsv) {
          const ids = new Set(dataset.tables.opportunities.map((o) => o.opportunity_id));
          dataset.payments = raw.payments.filter((p) => ids.has(p.opportunity_id));
          dataset.payments_recorded = true;
          dataset.plan = raw.plan;
          dataset.stall_reasons = raw.stall_reasons;
          dataset.synthetic = raw.synthetic;
        }
        try {
          clean(dataset);
          setReady(dataset);
        } catch (e) {
          validation.errors.push(String((e as Error).message));
        }
      }
      setResult(validation);
    } catch (e) {
      setResult({ errors: [String((e as Error).message)], warnings: [] });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label="Upload dataset">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <div className="card relative w-full max-w-[560px] p-4 shadow-2xl">
        <div className="mb-2 flex items-start justify-between">
          <div>
            <h2 className="text-[15px] font-semibold">Upload data (same schema)</h2>
            <p className="muted mt-0.5 text-xs">
              Replaces the active dataset (<b>{raw.label}</b>) until you press Reset. Accepts the source workbook (.xlsx with sheets Event, Targets, Brands, Sponsor contacts, Sponsor campaigns, Sponsor
              interactions, Brand qualification, Partner opportunities, Opportunity history, Sponsor activations) or one or more CSV copies (brands.csv, opportunity_history.csv, …). Missing CSV tables are
              kept from the active dataset.
            </p>
          </div>
          <button className="btn" onClick={onClose} aria-label="Close">
            <X size={14} />
          </button>
        </div>
        <label className="flex cursor-pointer flex-col items-center gap-1 rounded-lg border border-dashed px-4 py-6 text-center text-[13px]" style={{ borderColor: 'var(--border)' }}>
          <FileUp size={20} className="faint" />
          <span className="font-medium">{busy ? 'Reading…' : 'Choose .xlsx or .csv files'}</span>
          <span className="faint text-xs">Parsed in your browser; nothing is uploaded to a server.</span>
          <input type="file" className="sr-only" accept=".xlsx,.xls,.csv" multiple onChange={(e) => onFiles(e.target.files)} />
        </label>
        {files.length > 0 && <p className="faint mt-2 text-xs">Files: {files.join(', ')}</p>}
        {result && (
          <div className="mt-3 max-h-56 overflow-y-auto text-[12.5px]">
            {result.errors.length > 0 ? (
              <>
                <p className="font-semibold" style={{ color: 'var(--critical)' }}>
                  {result.errors.length} validation error{result.errors.length > 1 ? 's' : ''}. Nothing was replaced.
                </p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {result.errors.slice(0, 25).map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                  {result.errors.length > 25 && <li>… {result.errors.length - 25} more</li>}
                </ul>
              </>
            ) : (
              <p style={{ color: 'var(--good)' }} className="font-semibold">
                Valid: {ready?.tables.opportunities.length} opportunities, {ready?.tables.brands.length} brands, {ready?.tables.opp_history.length} history versions.
              </p>
            )}
            {result.warnings.length > 0 && (
              <ul className="faint mt-1 list-disc pl-5">
                {result.warnings.slice(0, 10).map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        <div className="mt-3 flex justify-end gap-2">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            disabled={!ready}
            onClick={() => {
              if (ready) uploadDataset(ready);
              onClose();
            }}
          >
            Replace active dataset
          </button>
        </div>
      </div>
    </div>
  );
}
