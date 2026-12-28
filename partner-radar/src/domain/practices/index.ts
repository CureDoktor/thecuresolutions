/**
 * Finding the accountancy practices in a city and the companies tied to each.
 *
 * - `discover` runs the whole thing, one kind of evidence at a time.
 * - `register` answers which register entry a name means.
 * - `drafts` holds the practices being assembled, and says who can be a client.
 * - `providers` ties identity-verification providers to practices.
 * - `sites` groups companies by the door they are registered at.
 * - `claims` decides which practice an address belongs to.
 */
export { discoverPractices } from './discover';
export { scannedRegister, type NameMatch, type ScannedRegister } from './register';
export type * from './types';
