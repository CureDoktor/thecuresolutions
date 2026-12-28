import { MODEL, type Model } from '@/config/model';
import { audit } from '@/domain/audit';
import type { CityDefinition } from '@/domain/city';
import type { Company } from '@/domain/company';
import { compareWithLive, type LiveRegister } from '@/domain/livecheck';
import type { Owner, Verifier } from '@/domain/ownership';
import type { PracticeDetail, RunSummary } from '@/domain/published';
import { runRadar } from '@/domain/radar';
import { buildRun, type BuildContext } from './build';

/** The register rows one city's run reads. */
export interface CityRows {
  city: CityDefinition;
  /** Date of the companies snapshot (ISO). */
  asOf: string;
  /** Every company registered in the city's postcode areas. */
  areaCompanies: readonly Company[];
  /** Entries read wherever in the UK they are registered: accountancy entries and limited liability partnerships. */
  nationalEntries: readonly Company[];
  /** PSC records for both of those. */
  owners: readonly Owner[];
  verifiers: readonly Verifier[];
}

export type CityRun =
  /** The audit failed. Nothing may be published. */
  | { publish: false; audit: RunSummary['audit'] }
  | {
      publish: true;
      run: RunSummary;
      details: PracticeDetail[];
      /** Why the comparison with the live register was not finished, when one was asked for and was not. */
      liveCheckFailed: string | null;
    };

/**
 * One city from register rows to what may be published, in the order that makes the
 * promises true: rank, lay out, audit, and only then (if the audit passed) compare the
 * shortlist with the live register. A failed audit publishes nothing. A comparison that
 * cannot be finished is left out altogether, so a run never claims a check it did not finish.
 */
export async function runCity(rows: CityRows, context: Omit<BuildContext, 'owners'>, live: LiveRegister | null = null, model: Model = MODEL): Promise<CityRun> {
  const result = runRadar(rows, model);
  const built = buildRun(result, { ...context, owners: rows.owners });

  // The audit reads the same rows the model did, by company number.
  const companies = new Map<string, Company>([...rows.nationalEntries, ...rows.areaCompanies].map((c) => [c.number, c]));
  const verdict = audit({ summary: built.summary, details: built.details, companies, owners: rows.owners });
  if (!verdict.passed) return { publish: false, audit: verdict };

  let comparison: Awaited<ReturnType<typeof compareWithLive>> | null = null;
  let liveCheckFailed: string | null = null;
  if (live) {
    try {
      comparison = await compareWithLive(
        built.details.filter((p) => p.shortlisted),
        live,
        context.generatedAt.slice(0, 10),
      );
    } catch (error) {
      liveCheckFailed = error instanceof Error ? error.message : 'unknown error';
    }
  }

  const checkedOn = comparison?.summary.checkedOn ?? '';
  const details = built.details.map((p) => {
    const found = comparison?.bySlug.get(p.slug);
    return found ? { ...p, live: { checkedOn, differences: found } } : p;
  });
  return { publish: true, run: { ...built.summary, audit: verdict, liveCheck: comparison?.summary ?? null }, details, liveCheckFailed };
}
