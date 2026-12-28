/**
 * What Capzy offers partners, and the industries and products Capzy publishes.
 * Every string here was read from capzy.com on the date below; drafted messages may only
 * make claims that appear in this file. Update it when the site changes.
 */
export const CAPZY_SOURCE = {
  partnerPage: 'https://capzy.com/partners/apply',
  homePage: 'https://capzy.com/',
  readOn: '2026-12-28',
} as const;

export const OFFER = {
  headline: 'Offer business finance under your own brand.',
  costToJoin: '£0 to join',
  noStrings: ['No platform fees', 'No minimum volumes', 'No exclusivity'],
  whatCapzyDoes: [
    'Speaks to your client and the lenders',
    'Handles the paperwork and chasing',
    'One application to a broad panel of UK lenders: banks, specialists and alternative lenders',
  ],
  whatPartnerGets: ['A page in your brand', 'Links and QR codes to share', 'A portal to track every referral'],
  earnings: 'You earn an agreed share of our commission when a customer is funded.',
  clientSide: 'A free Funding Score for your clients; getting started does not affect their credit score.',
  status: 'Capzy is a credit broker, not a lender, and is paid by the lender.',
} as const;

export type IndustryKey =
  | 'construction'
  | 'healthcare'
  | 'hospitality'
  | 'manufacturing'
  | 'professional-services'
  | 'recruitment'
  | 'retail'
  | 'transport-logistics'
  | 'workshops-garages';

export type ProductKey = 'asset-finance' | 'invoice-finance' | 'business-loans' | 'property-finance';

export interface Industry {
  key: IndustryKey;
  label: string;
  /** Capzy's own line for this industry on capzy.com. */
  capzyLine: string;
  /** Product to open with, read off Capzy's line for the industry. */
  leadProduct: ProductKey;
  /** SIC 2007 divisions (two digits) counted as this industry. */
  divisions: number[];
  /** Five-digit codes inside those divisions that are not this industry. */
  exceptCodes?: string[];
}

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** The nine industries Capzy has a page for (capzy.com/industries/…), mapped to SIC divisions. */
export const INDUSTRIES: readonly Industry[] = [
  { key: 'construction', label: 'Construction', capzyLine: 'Line up the kit before the job starts.', leadProduct: 'asset-finance', divisions: range(41, 43) },
  {
    key: 'manufacturing',
    label: 'Manufacturing',
    capzyLine: 'Scale the line without stalling the cash.',
    leadProduct: 'asset-finance',
    divisions: range(10, 33),
  },
  {
    key: 'transport-logistics',
    label: 'Transport & logistics',
    capzyLine: 'Add the truck. Keep the cash moving.',
    leadProduct: 'asset-finance',
    divisions: range(49, 53),
  },
  { key: 'workshops-garages', label: 'Workshops & garages', capzyLine: 'Upgrade the kit. Keep the ramps busy.', leadProduct: 'asset-finance', divisions: [45] },
  { key: 'healthcare', label: 'Healthcare', capzyLine: 'Better kit. Better care.', leadProduct: 'asset-finance', divisions: [75, 86, 87, 88] },
  { key: 'recruitment', label: 'Recruitment agencies', capzyLine: 'Run payroll before the client pays.', leadProduct: 'invoice-finance', divisions: [78] },
  { key: 'hospitality', label: 'Hospitality', capzyLine: 'Check the bills before the busy season.', leadProduct: 'business-loans', divisions: [55, 56] },
  { key: 'retail', label: 'Retail', capzyLine: 'Stock up without squeezing cash flow.', leadProduct: 'business-loans', divisions: [47] },
  {
    key: 'professional-services',
    label: 'Professional services',
    capzyLine: 'Grow the team. Smooth the cash.',
    leadProduct: 'business-loans',
    divisions: [69, 70, 71, 72, 73, 74],
    // Accountancy peers, head offices and "non-trading company" are not professional-services clients.
    exceptCodes: ['69201', '69202', '69203', '70100', '74990'],
  },
];

export const PRODUCTS: Record<ProductKey, { label: string; capzyNames: string }> = {
  'asset-finance': { label: 'Asset finance', capzyNames: 'Asset finance' },
  'invoice-finance': { label: 'Invoice finance', capzyNames: 'Invoice finance' },
  'business-loans': { label: 'Business loans', capzyNames: 'Business loans, VAT loans and Corporation Tax loans' },
  'property-finance': { label: 'Property finance', capzyNames: 'Commercial mortgages and bridging loans' },
};
