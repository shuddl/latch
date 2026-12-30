// "Check what we read" (docs/07, docs/09). Before a map can certify, a person confirms what
// each of the partner's own files means — once. Each file is shown as plain facts (what kind
// of record, then every value Latch read from it), never as raw EDI or JSON. Confirming locks
// that reading as the truth the map is graded against.

import './review.css';

export interface ReviewSample {
  index: number;
  hash: string;
  confirmedBy: 'operator' | 'reference' | null;
  /** What the map read from the file, or null if it could not read it. */
  reading: Record<string, unknown>[] | null;
  error?: string;
}

/** Plain names for the kinds of record a file can hold. */
const RECORD_NAMES: Record<string, string> = {
  StatusEvent: 'Shipment status',
  Tender: 'Load tender',
  TenderResponse: 'Tender response',
  Invoice: 'Freight invoice',
  BOL: 'Bill of lading',
};

/** Fields that describe the record's shape, not the partner's data. */
const HIDDEN_FIELDS: ReadonlySet<string> = new Set(['kind', 'canonicalVersion', 'raw']);

/** "postalCode" → "Postal code", "idQualifier" → "Id qualifier". */
function label(key: string): string {
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export interface Fact {
  path: string;
  value: string;
}

/** Flatten one record into "where → value" facts, in the order the record lists them. */
export function factsOf(record: Record<string, unknown>): Fact[] {
  const out: Fact[] = [];
  const walk = (value: unknown, trail: string[]): void => {
    if (value === null || value === undefined) return;
    if (Array.isArray(value)) {
      value.forEach((item, i) => walk(item, [...trail.slice(0, -1), `${trail[trail.length - 1] ?? 'Item'} ${i + 1}`]));
      return;
    }
    if (typeof value === 'object') {
      for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        if (trail.length === 0 && HIDDEN_FIELDS.has(key)) continue;
        walk(child, [...trail, label(key)]);
      }
      return;
    }
    out.push({ path: trail.join(' › '), value: String(value) });
  };
  walk(record, []);
  return out;
}

export function SampleReview({
  samples,
  onConfirm,
  onCertify,
  busyHash,
}: {
  samples: ReviewSample[];
  onConfirm: (sample: ReviewSample) => void;
  onCertify: () => void;
  busyHash?: string | null;
}) {
  const unreadable = samples.filter((s) => s.reading === null);
  const waiting = samples.filter((s) => s.reading !== null && s.confirmedBy === null);
  const ready = unreadable.length === 0 && waiting.length === 0;

  return (
    <section className="review" aria-labelledby="review-title">
      <header className="review-head">
        <h2 id="review-title">Check what we read</h2>
        <p className="muted">
          This is what Latch understood from {samples.length === 1 ? 'your file' : `each of your ${samples.length} files`}.
          Confirm it once and the map is tested against it from then on.
        </p>
      </header>

      {samples.map((sample) => {
        const confirmed = sample.confirmedBy !== null;
        return (
          <article
            key={sample.hash}
            className="review-file"
            data-state={sample.reading === null ? 'unreadable' : confirmed ? 'confirmed' : 'waiting'}
            aria-label={`File ${sample.index}`}
          >
            <div className="review-file-head">
              <h3>File {sample.index}</h3>
              {confirmed && (
                <span className="review-badge" data-tone="proven">
                  <span aria-hidden>✓</span> Confirmed
                </span>
              )}
              {!confirmed && sample.reading !== null && (
                <span className="review-badge" data-tone="attention">
                  <span aria-hidden>●</span> Needs your check
                </span>
              )}
            </div>

            {sample.reading === null ? (
              <p className="review-unreadable">
                Latch could not read this file{sample.error ? `: ${sample.error}` : '.'} Remove it or upload a corrected
                copy.
              </p>
            ) : (
              sample.reading.map((record, r) => (
                <div className="review-record" key={`${sample.hash}-${r}`}>
                  <p className="review-kind">{RECORD_NAMES[String(record['kind'])] ?? String(record['kind'])}</p>
                  <dl className="review-facts">
                    {factsOf(record).map((fact) => (
                      <div className="review-fact" key={fact.path}>
                        <dt>{fact.path}</dt>
                        <dd>{fact.value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ))
            )}

            {!confirmed && sample.reading !== null && (
              <button className="btn" onClick={() => onConfirm(sample)} disabled={busyHash === sample.hash}>
                {busyHash === sample.hash ? 'Confirming…' : 'This is right'}
              </button>
            )}
          </article>
        );
      })}

      <div className="wizard-actions">
        <button className="btn btn-primary" onClick={onCertify} disabled={!ready}>
          Certify
        </button>
        {!ready && (
          <span className="muted review-hint">
            {unreadable.length > 0
              ? `${unreadable.length} ${unreadable.length === 1 ? 'file' : 'files'} could not be read.`
              : `${waiting.length} ${waiting.length === 1 ? 'file' : 'files'} still to confirm.`}
          </span>
        )}
      </div>
    </section>
  );
}
