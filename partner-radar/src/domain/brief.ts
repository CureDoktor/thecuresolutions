import { whyNotRead } from './accountancy';
import { OFFER, PRODUCTS, type ProductKey } from '@/config/capzy';
import type { LegalForm } from './accountancy';
import type { Footprint } from './footprint';
import type { Person } from './people';
import type { Brief } from './published';
import { industryOf, isCapzyIndustry, SECTOR_LABELS } from './sectors';

/** Everything a brief may say about a practice. Nothing outside this object reaches the text. */
export interface BriefFacts {
  cityName: string;
  /** Readable name for prose. */
  tradingName: string;
  footprint: Footprint;
  people: Person[];
  supervisedBy: string[];
  hasCompanyRecord: boolean;
  /** With no record matched: the legal form the practice's own name ends with, if any. */
  unreadForm: LegalForm | null;
  /** The present name of its company, when the practice is shown under one the company has since given up. */
  renamedTo: string | null;
  /** With no record matched: an accountancy company of the same name registered elsewhere, and where. */
  namesake: { name: string; where: string } | null;
  /** The entry is registered outside the city; holds its postcode. */
  registeredOutside: string | null;
  /** Other accountancy entries at its main address. */
  sharesAddressWith: string[];
  shortlist: number;
  shortlisted: boolean;
  stability: number;
  /** On the shortlist, but only just: see `MODEL.stability.closeCallBelow`. */
  closeCall: boolean;
  newBusinessMonths: number;
  checks: Brief['checks'];
}

/** Property borrowers before the brief suggests raising property finance as well. */
const PROPERTY_NOTE_MIN = 5;

const list = new Intl.ListFormat('en-GB', { style: 'long', type: 'conjunction' });
const either = new Intl.ListFormat('en-GB', { style: 'long', type: 'disjunction' });
const n = (value: number) => value.toLocaleString('en-GB');
/** Picks the verb form that agrees with a count: "1 has", "2 have". */
const agree = (count: number, one: string, many: string) => (count === 1 ? one : many);

/**
 * Writes the conversation kit for one practice. The text is assembled from the facts,
 * not generated, so every number in it is a number we can show a source for; the audit
 * re-reads the finished text and fails the run if it finds a figure that is not.
 */
export function composeBrief(facts: BriefFacts): Brief {
  const { footprint: f, tradingName, cityName } = facts;
  const industries = f.sectors.filter((s) => isCapzyIndustry(s.sector)).map((s) => ({ label: SECTOR_LABELS[s.sector].toLowerCase(), count: s.count }));
  const topIndustries = industries.slice(0, 3);
  const lead = f.products[0];
  const firstPerson = facts.people.find((p) => !p.isCompany);

  // The strongest thing the register says about the link, in the practice's own terms.
  const link =
    f.links.verified > 0
      ? `Companies House lists ${tradingName} as the identity-verification provider for the owners of ${n(f.links.verified)} ${cityName} ${agree(f.links.verified, 'company', 'companies')}`
      : f.links.named > 0
        ? `${n(f.links.named)} ${cityName} ${agree(f.links.named, 'company gives', 'companies give')} ${tradingName} as their registered “care of” address`
        : `${n(f.links.address)} ${cityName} ${agree(f.links.address, 'company is', 'companies are')} registered at your office address`;

  const reasons: string[] = [];
  if (f.links.verified > 0)
    reasons.push(
      `Companies House names it as the identity-verification provider for the owners of ${n(f.links.verified)} active ${cityName} ${agree(f.links.verified, 'company', 'companies')}.`,
    );
  if (f.links.named > 0)
    reasons.push(`${n(f.links.named)} active ${agree(f.links.named, 'company gives it as its', 'companies give it as their')} “care of” address.`);
  if (f.links.address > 0) reasons.push(`${n(f.links.address)} more ${agree(f.links.address, 'is', 'are')} registered at its address.`);
  if (f.fitBook.count > 0) {
    const led = topIndustries.length > 0 ? `, led by ${list.format(topIndustries.map((i) => `${i.label} (${n(i.count)})`))}` : '';
    reasons.push(`${n(f.fitBook.count)} of the ${n(f.active)} ${agree(f.fitBook.count, 'trades', 'trade')} in an industry Capzy publishes${led}.`);
  }
  if (f.borrowing.count > 0) {
    const outside = f.borrowingOutsideProperty < f.borrowing.count ? ` (${n(f.borrowingOutsideProperty)} outside property)` : '';
    reasons.push(
      `${n(f.borrowing.count)} ${agree(f.borrowing.count, 'has', 'have')} a charge outstanding at Companies House${outside}, so ${agree(f.borrowing.count, 'it already borrows', 'they already borrow')}.`,
    );
  }
  if (f.newBusinesses.count > 0)
    reasons.push(`${n(f.newBusinesses.count)} ${agree(f.newBusinesses.count, 'was', 'were')} incorporated in the last ${facts.newBusinessMonths} months.`);

  // Charges on property companies are mortgages: a different product, and one Capzy also arranges.
  const property = f.sectors.find((s) => s.sector === 'property');
  const propertyNote =
    property && property.borrowing >= PROPERTY_NOTE_MIN
      ? `${n(property.borrowing)} of its property companies already carry a charge, so raise ${PRODUCTS['property-finance'].capzyNames.toLowerCase()} too.`
      : null;
  const leadWith = lead
    ? {
        product: PRODUCTS[lead.product].label,
        why: `${n(lead.count)} of its companies ${agree(lead.count, 'is', 'are')} in ${list.format(lead.industries.map((key) => SECTOR_LABELS[key].toLowerCase()))}.`,
        capzyLine: industryOf(lead.industries[0] ?? '')?.capzyLine ?? null,
        also: propertyNote,
      }
    : null;

  const individuals = facts.people.filter((p) => !p.isCompany);
  const corporate = facts.people.find((p) => p.isCompany);
  const askFor =
    individuals.length > 0
      ? `Ask for ${either.format(individuals.slice(0, 3).map((p) => p.name))}. The register names ${individuals.length === 1 ? 'them' : 'each'} as a person with significant control of ${individuals[0]?.entryName}.`
      : corporate
        ? `The register shows ${corporate.entryName} is owned by ${corporate.name}, not by a named person. Ask for a director or partner.`
        : facts.hasCompanyRecord
          ? 'The register names no owner. Ask for a director or partner.'
          : facts.unreadForm
            ? `Its own register entry was not read, so nobody is named here. Look ${facts.tradingName} up at Companies House, or ask for a director or partner.`
            : 'No company record was matched to it, so nobody is named here. Ask for a partner.';

  const hook =
    f.borrowing.count >= 5
      ? `${n(f.borrowing.count)} of the ${cityName} companies tied to you at Companies House already have borrowing on file`
      : topIndustries.length > 0
        ? `${n(f.fitBook.count)} of the ${cityName} companies tied to you at Companies House are in industries we arrange finance for, such as ${list.format(topIndustries.slice(0, 2).map((i) => i.label))}`
        : `${n(f.active)} ${cityName} companies are tied to you at Companies House`;

  const greeting = firstPerson?.firstName ? `Hi ${firstPerson.firstName}` : 'Hello';
  const opener = `${greeting}, it’s [your name] from Capzy. We arrange business finance, and we partner with accountants because clients usually ask you about funding first. I’m calling ${tradingName} in particular because ${hook}. Could I take two minutes to explain how you could offer that under your own brand?`;

  const borrowingClause =
    f.borrowing.count > 0 ? `, and ${n(f.borrowing.count)} of the ${n(f.active)} companies tied to you this way already have a lender’s charge on file` : '';
  const industryLine =
    topIndustries.length > 0
      ? ` ${n(f.fitBook.count)} of them are in industries we arrange finance for, led by ${list.format(topIndustries.slice(0, 2).map((i) => i.label))}.`
      : '';
  const email = {
    subject: `Business finance for ${tradingName} clients, under your own brand`,
    body: [
      `${greeting},`,
      `I’m [your name] at Capzy. We arrange business finance for UK companies, and we partner with accountants because clients usually ask you about funding first.`,
      `I’m writing to you for a reason. ${link}${borrowingClause}.${industryLine}`,
      `The arrangement is simple. You introduce a client; we find the lender, handle the paperwork and do the chasing. It runs under your own brand, it costs nothing to join, there are no minimum volumes and no exclusivity, and you earn an agreed share of our commission when a client is funded.`,
      `Would a short call next week be useful? I can show you what your branded page would look like.`,
      `[Your name]\nCapzy`,
    ].join('\n\n'),
  };

  return {
    headline: `${n(f.active)} ${cityName} companies are tied to it on the register: ${n(f.fitBook.count)} in Capzy’s industries, ${n(f.borrowing.count)} already borrowing.`,
    reasons,
    leadWith,
    askFor,
    opener,
    email,
    questions: questionsFor(lead?.product ?? null),
    objections: OBJECTIONS,
    caveats: caveatsFor(facts),
    checks: facts.checks,
  };
}

const PRODUCT_QUESTION: Record<ProductKey, string> = {
  'asset-finance': 'Which of your clients are about to buy vehicles, plant or equipment?',
  'invoice-finance': 'Which of your clients wait a month or more to be paid by their customers?',
  'business-loans': 'Which of your clients have a VAT or Corporation Tax bill coming that will squeeze their cash?',
  'property-finance': 'Which of your clients are buying or refinancing premises?',
};

function questionsFor(product: ProductKey | null): string[] {
  return [
    'When a client asks you about funding today, what do you tell them?',
    PRODUCT_QUESTION[product ?? 'business-loans'],
    'Would you want this as a page in your own brand, or as a link you can send?',
    'Who else in the practice speaks to clients about cash flow?',
  ];
}

/** Each answer restates something Capzy says on its partner page; see `config/capzy.ts`. */
const OBJECTIONS: Brief['objections'] = [
  {
    objection: 'We are accountants, not finance brokers.',
    answer: `You stay that way. You make the introduction; Capzy ${lower(OFFER.whatCapzyDoes[0])} and ${lower(OFFER.whatCapzyDoes[1])}.`,
  },
  { objection: 'What does it cost us?', answer: `${OFFER.costToJoin}. ${OFFER.noStrings.join('. ')}.` },
  { objection: 'How do we get paid?', answer: `${OFFER.earnings} ${OFFER.status}` },
  { objection: 'We already send clients to the bank.', answer: `${OFFER.whatCapzyDoes[2]}.` },
  { objection: 'Will it mark the client’s credit file?', answer: OFFER.clientSide },
  { objection: 'We do not want to lose sight of the client.', answer: `You get ${list.format(OFFER.whatPartnerGets.map(lower))}.` },
];

function lower(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function caveatsFor(facts: BriefFacts): string[] {
  const { footprint: f } = facts;
  const caveats: string[] = [];
  if (f.links.address > f.links.verified + f.links.named) {
    caveats.push(
      'Most of this book is read from a shared address, which the register does not state is a client relationship. Open two or three of the companies before you quote a number.',
    );
  }
  if (!facts.hasCompanyRecord) {
    const where = facts.supervisedBy.length > 0 ? ` Check the firm on the ${facts.supervisedBy[0]} directory.` : '';
    if (facts.namesake) {
      caveats.push(
        `A company called ${facts.namesake.name} is registered in ${facts.namesake.where}. It may be the same firm, but nothing on the register ties the two together, so it is not shown as this practice’s record and nobody is named from it.`,
      );
    }
    caveats.push(
      facts.unreadForm
        ? `Its own register entry was not read: ${whyNotRead(facts.unreadForm)}. The address shown is where the companies tied to it are registered.${where}`
        : `No company record was matched to it, so no partners are named, and the address shown is where the companies tied to it are registered.${where}`,
    );
  }
  if (facts.renamedTo) {
    caveats.push(
      `Its company has since been renamed ${facts.renamedTo}; the name shown is the one the PSC register still lists it under. Check which name it trades under, and who owns it now, before you write.`,
    );
  }
  if (facts.registeredOutside)
    caveats.push(`Its registered office is outside ${facts.cityName} (${facts.registeredOutside}); its ${facts.cityName} presence is the address shown here.`);
  if (facts.sharesAddressWith.length > 0) {
    caveats.push(
      `Other accountancy companies are registered at its address: ${list.format(facts.sharesAddressWith.slice(0, 4))}. Confirm which name the practice trades under.`,
    );
  }
  if (facts.closeCall) {
    caveats.push(`A close call: it makes the top ${facts.shortlist} in ${Math.round(facts.stability * 100)}% of the runs that re-weigh the evidence.`);
  }
  return caveats;
}
