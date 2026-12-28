import type { Readable } from 'node:stream';
import yauzl from 'yauzl';

/** Opens the first file inside a zip archive as a stream, without unpacking it to disk. */
export function openFirstEntry(zipPath: string): Promise<Readable> {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true }, (openError, zip) => {
      if (openError || !zip) return reject(openError ?? new Error(`Cannot open ${zipPath}`));
      zip.once('error', reject);
      zip.once('entry', (entry) => {
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) return reject(streamError ?? new Error(`Cannot read ${zipPath}`));
          stream.once('end', () => zip.close());
          resolve(stream);
        });
      });
      zip.once('end', () => reject(new Error(`${zipPath} is empty`)));
      zip.readEntry();
    });
  });
}
