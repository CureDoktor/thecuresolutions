import { describe, expect, it } from 'vitest';
import { safePath } from '@/app/sign-in/safe-path';

describe('where sign-in sends people next', () => {
  it('keeps a path on this site, with its query and fragment', () => {
    expect(safePath('/liverpool/bibby-co-north-west')).toBe('/liverpool/bibby-co-north-west');
    expect(safePath('/liverpool?x=1#team')).toBe('/liverpool?x=1#team');
  });

  it('falls back to the front page when there is nothing to go on', () => {
    expect(safePath(null)).toBe('/');
    expect(safePath('')).toBe('/');
  });

  it('refuses every way of leaving the site', () => {
    for (const next of [
      'https://evil.example/',
      '//evil.example',
      '/\\evil.example',
      '/\t/evil.example', // a browser drops the tab and reads //evil.example
      '/\n/evil.example',
      '\t//evil.example',
      'javascript:alert(1)',
      'data:text/html,hello',
    ]) {
      expect(safePath(next), JSON.stringify(next)).toBe('/');
    }
  });
});
