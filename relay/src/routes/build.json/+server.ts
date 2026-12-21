import { json } from '@sveltejs/kit';

const commit = process.env.SOURCE_COMMIT;
if (!/^(?:local|[a-fA-F0-9]{40})$/.test(String(commit))) {
  throw new Error('SOURCE_COMMIT must be a full GitHub commit SHA or local');
}

export const prerender = true;
export const GET = () => json({ commit });
