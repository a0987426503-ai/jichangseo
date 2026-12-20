import type { APIRoute } from 'astro';
import { getAllSiteFaqs } from '@/lib/data/ssot';

export const GET: APIRoute = () => {
  const entries = getAllSiteFaqs();
  return new Response(JSON.stringify(entries), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8'
    }
  });
};
