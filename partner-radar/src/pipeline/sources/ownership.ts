import type { Owner, OwnerKind, Verification } from '@/domain/ownership';
import { openFirstEntry } from './zip';

/** The shape of one line of the PSC snapshot, as far as the radar reads it. */
interface PscLine {
  company_number: string;
  data: {
    kind?: string;
    name?: string;
    notified_on?: string;
    ceased_on?: string;
    natures_of_control?: string[];
    identity_verification_details?: {
      authorised_corporate_service_provider_name?: string;
      anti_money_laundering_supervisory_bodies?: string[];
    };
  };
}

const NUMBER_AT_START = /^\{"company_number":"([^"]+)"/;
const PROVIDER_KEY = '"authorised_corporate_service_provider_name"';

function ownerKind(kind = ''): OwnerKind {
  if (kind.startsWith('individual')) return 'individual';
  if (kind.startsWith('corporate-entity') || kind.startsWith('legal-person')) return 'corporate';
  return 'other';
}

function verificationOf(line: PscLine): Verification | null {
  const details = line.data.identity_verification_details;
  const provider = details?.authorised_corporate_service_provider_name?.replace(/\s+ACSP\s*$/i, '').trim();
  if (!details || !provider) return null;
  return {
    provider,
    supervisoryBodies: details.anti_money_laundering_supervisory_bodies ?? [],
  };
}

export function ownerFromLine(text: string): Owner | null {
  const line = JSON.parse(text) as PscLine;
  if (!line.data.name) return null;
  return {
    companyNumber: line.company_number,
    name: line.data.name,
    kind: ownerKind(line.data.kind),
    notifiedOn: line.data.notified_on ?? null,
    ceasedOn: line.data.ceased_on ?? null,
    naturesOfControl: line.data.natures_of_control ?? [],
    verification: verificationOf(line),
  };
}

export interface OwnershipVisitor {
  /** Called for every record of a company in `wanted`. May return a promise to make the reader wait (a file that has fallen behind). */
  owner(owner: Owner): void | Promise<void>;
  /** Called for every record, anywhere in the UK, that names an identity-verification provider. */
  verified(companyNumber: string, verification: Verification): void;
}

/**
 * Streams one part of the PSC snapshot. Each part holds about 400,000 records, so lines
 * are only parsed as JSON when a cheap text test says they matter.
 */
export async function readOwnershipPart(zipPath: string, wanted: ReadonlySet<string>, visit: OwnershipVisitor): Promise<number> {
  const stream = await openFirstEntry(zipPath);
  stream.setEncoding('utf8');
  let carry = '';
  let records = 0;
  // Returns a promise only when the visitor asks the reader to wait, so the other 16 million lines cost no extra turn of the loop.
  const handle = (text: string): void | Promise<void> => {
    if (!text) return;
    records++;
    const number = NUMBER_AT_START.exec(text)?.[1];
    if (!number) return;
    const isWanted = wanted.has(number);
    if (!isWanted && !text.includes(PROVIDER_KEY)) return;
    const owner = ownerFromLine(text);
    if (!owner) return;
    if (owner.verification) visit.verified(owner.companyNumber, owner.verification);
    if (isWanted) return visit.owner(owner);
  };
  for await (const chunk of stream as AsyncIterable<string>) {
    const lines = (carry + chunk).split('\n');
    carry = lines.pop() ?? '';
    for (const line of lines) {
      const wait = handle(line);
      if (wait) await wait;
    }
  }
  await handle(carry);
  return records;
}
