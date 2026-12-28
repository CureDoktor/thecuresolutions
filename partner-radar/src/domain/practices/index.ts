/**
 * Finding the accountancy practices in a city and the companies tied to each.
 *
 * - `discover` runs the whole thing.
 * - `providers` ties identity-verification providers to practices.
 * - `sites` groups companies by the door they are registered at.
 * - `claims` decides which practice an address belongs to.
 * - `names` matches a name to a register entry.
 */
export { discoverPractices } from './discover';
export { indexNationalAccountancy, indexRegisteredNames } from './names';
export type * from './types';
