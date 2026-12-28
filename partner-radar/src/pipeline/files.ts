import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createInterface } from 'node:readline';

/** Small file helpers the pipeline's readers and writers share. */

export const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

/** Ends a stream and waits until everything written to it is on disk. */
export function close(stream: NodeJS.WritableStream): Promise<void> {
  return new Promise((resolve, reject) => {
    stream.once('error', reject);
    stream.end(resolve);
  });
}

/** Reads a file of one JSON value per line. The caller says what the lines are: these are files this pipeline wrote. */
export async function readLines<T>(path: string): Promise<T[]> {
  const items: T[] = [];
  for await (const line of createInterface({ input: createReadStream(path), crlfDelay: Infinity })) {
    if (line) items.push(JSON.parse(line) as T);
  }
  return items;
}
