import type { Metadata } from 'next';
import Link from 'next/link';
import { RunCities } from '@/components/RunCities';
import { AccountMenu } from '@/components/team/AccountMenu';
import { listCatalogue } from '@/server/catalogue';
import { listCities } from '@/server/repository';
import { formatDate, formatNumber } from './format';
import styles from './page.module.css';

export const metadata: Metadata = { title: 'Cities' };

/** How far a city's list has been held against the live register, in a few words. */
function compared(city: { shortlisted: number; reviewedPlaces: number; reviewedNoRecord: number }): string {
  if (city.reviewedPlaces === 0) return 'Not yet';
  const places = city.reviewedPlaces >= city.shortlisted ? `All ${city.shortlisted}` : `First ${city.reviewedPlaces}`;
  return city.reviewedNoRecord > 0 ? `${places}, ${city.reviewedNoRecord} with no record` : places;
}

/** The front page: every city that has a published run. Choosing one opens its list. */
export default async function CitiesPage() {
  const [cities, catalogue] = await Promise.all([listCities(), listCatalogue()]);
  const published = new Set(cities.map((c) => c.slug));
  const notRun = catalogue.filter((c) => !published.has(c.slug)).map((c) => ({ slug: c.slug, name: c.name, areas: c.postcodeAreas.join(', ') }));
  const snapshot = cities[0]?.snapshotDate;

  return (
    <div className={styles.page}>
      <header className={styles.bar}>
        <span className={styles.brand}>
          Partner Radar <span className={styles.for}>for Capzy</span>
        </span>
        <AccountMenu />
      </header>

      <main className={styles.main}>
        <div className={styles.intro}>
          <h1>Choose a city</h1>
          <p>
            {cities.length > 0
              ? `Each city has its own list of the ${cities[0]?.shortlisted} accountancy practices to talk to first, ranked from the public register${snapshot ? ` as at ${formatDate(snapshot)}` : ''}.`
              : 'No city has been run yet. Run the pipeline for one and it will appear here.'}
          </p>
        </div>

        {cities.length > 0 && (
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">City</th>
                <th scope="col" className={styles.numeric}>
                  Companies registered
                </th>
                <th scope="col" className={styles.numeric}>
                  Practices found
                </th>
                <th scope="col">First on its list</th>
                <th scope="col">Checked against the live site</th>
              </tr>
            </thead>
            <tbody>
              {cities.map((city) => (
                <tr key={city.slug}>
                  <th scope="row">
                    <Link href={`/${city.slug}`} className={styles.city}>
                      {city.name}
                    </Link>
                  </th>
                  <td className={styles.numeric}>{formatNumber(city.companies)}</td>
                  <td className={styles.numeric}>{formatNumber(city.practices)}</td>
                  <td>{city.first ?? 'Nobody yet'}</td>
                  <td>{compared(city)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <p className={styles.note}>
          Every list passed the automatic checks against the register rows it was built from. The last column is how many places, from the top, were then
          compared with the live Companies House register: name, status, postcode and owners. A practice with no company record has nothing to compare.
        </p>
        <RunCities cities={notRun} />

        <p className={styles.note}>
          A city is four lines in a file: its name, its post town and its postcode area. Its districts are worked out from the register, and its list is
          unreviewed until somebody compares it with the live site.
        </p>
      </main>
    </div>
  );
}
