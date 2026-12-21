import { describe, expect, it } from 'vitest';
import { GET, prerender } from './+server';

describe('GET /healthz', () => {
  it('runs on each request instead of being prerendered', () => {
    expect(prerender).toBe(false);
  });

  it('answers ok as uncached plain text', async () => {
    const response = GET();
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('ok\n');
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});
