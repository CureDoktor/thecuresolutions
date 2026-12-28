import { createWriteStream } from 'node:fs';
import { mkdir, rename, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/**
 * Downloads a file once. A finished download is reused on later runs; a partial one
 * never is, because the file only gets its final name after the last byte lands.
 */
export async function downloadOnce(url: string, destination: string): Promise<string> {
  if (await exists(destination)) return destination;
  await mkdir(dirname(destination), { recursive: true });
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`Download failed (${response.status}) for ${url}`);
  const partial = `${destination}.part`;
  await pipeline(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream), createWriteStream(partial));
  await rename(partial, destination);
  return destination;
}

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );
