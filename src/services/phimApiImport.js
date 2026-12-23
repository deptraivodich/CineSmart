import { normalizePhimApiMovie, movieToTSV, phimApiImagesPath } from '../utils/movieImport.js';

export function detailsToTSV(details) {
  const tables = details.map(data => movieToTSV(normalizePhimApiMovie(data)));
  return tables.map((table, i) => i ? table.split('\n').slice(1).join('\n') : table).join('\n');
}

export async function fetchPhimApiDetail(slug, readJson) {
  const imagesPath = phimApiImagesPath(slug);
  const detail = await readJson('/phim/' + slug);
  if (detail?.movie?.slug !== slug) throw new Error('Source identity mismatch');
  const gallery = await readJson(imagesPath, 5000).catch(() => null);
  return { ...detail, gallery };
}

// Browser fallback remains independent of the cloud worker and Firebase credentials.
export async function crawlManualUrl(target, fetchImpl = fetch) {
  const input = new URL(target);
  const path = input.pathname.replace(/\/+$/, '');
  const list = /\/(danh-sach|quoc-gia|the-loai)\//.test(path);
  async function json(path, timeoutMs = 15000) {
    const response = await fetchImpl('https://phimapi.com' + path, { signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) throw new Error('PhimAPI HTTP ' + response.status);
    return response.json();
  }
  let details;
  if (list) {
    const apiPath = path.replace(/^\/v1\/api/, '');
    const response = await json('/v1/api' + apiPath + input.search);
    const items = response.data?.items || response.items;
    if (!Array.isArray(items) || !items.length || items.length > 100) throw new Error('Danh sách phim không hợp lệ');
    details = [];
    for (const item of items) {
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.slug)) throw new Error('Slug phim không hợp lệ');
      details.push(await fetchPhimApiDetail(item.slug, json));
    }
  } else {
    const slug = path.split('/').pop();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error('Slug phim không hợp lệ');
    details = [await fetchPhimApiDetail(slug, json)];
  }
  return { tsv: detailsToTSV(details), count: details.length };
}
