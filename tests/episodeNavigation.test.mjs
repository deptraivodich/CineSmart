import test from 'node:test';
import assert from 'node:assert/strict';
import { deduplicateEpisodes, extractCleanEpisodeNumber, resolveEpisodeNavigation } from '../src/utils/textUtils.js';

const buildSeriesEpisodes = (count, formatter = (i) => `Tập ${String(i).padStart(2, '0')}`) =>
  deduplicateEpisodes(
    Array.from({ length: count }, (_, idx) => ({
      name: formatter(idx + 1),
      url: `https://example.com/ep-${idx + 1}.m3u8`,
    }))
  );

test('resolveEpisodeNavigation resolves prev and next episodes for "Tập 01".."Tập 10" format', () => {
  const episodes = buildSeriesEpisodes(10);

  const ep9 = resolveEpisodeNavigation(episodes, '9');
  assert.equal(ep9.activeIndex, 8);
  assert.equal(ep9.currentEpisodeNumber, '9');
  assert.equal(extractCleanEpisodeNumber(ep9.prevEpisode.name), '8');
  assert.equal(extractCleanEpisodeNumber(ep9.nextEpisode.name), '10');
});

test('resolveEpisodeNavigation handles first and last episode boundaries', () => {
  const episodes = buildSeriesEpisodes(10);

  const first = resolveEpisodeNavigation(episodes, '1');
  assert.equal(first.activeIndex, 0);
  assert.equal(first.prevEpisode, null);
  assert.equal(extractCleanEpisodeNumber(first.nextEpisode.name), '2');

  const last = resolveEpisodeNavigation(episodes, '10');
  assert.equal(last.activeIndex, 9);
  assert.equal(extractCleanEpisodeNumber(last.prevEpisode.name), '9');
  assert.equal(last.nextEpisode, null);
});

test('resolveEpisodeNavigation handles zero-padded and numeric episode fields', () => {
  const zeroPadded = buildSeriesEpisodes(3, (i) => String(i).padStart(2, '0'));
  const nav = resolveEpisodeNavigation(zeroPadded, '2');
  assert.equal(nav.activeIndex, 1);
  assert.equal(extractCleanEpisodeNumber(nav.prevEpisode.name), '1');
  assert.equal(extractCleanEpisodeNumber(nav.nextEpisode.name), '3');

  const numericOnly = [
    { number: 1, url: 'https://example.com/1.m3u8' },
    { number: 2, url: 'https://example.com/2.m3u8' },
  ];
  const navNum = resolveEpisodeNavigation(numericOnly, '1');
  assert.equal(navNum.activeIndex, 0);
  assert.equal(navNum.prevEpisode, null);
  assert.equal(navNum.nextEpisode.number, 2);
});

test('resolveEpisodeNavigation falls back consistently to first episode when episode param is unknown', () => {
  const episodes = buildSeriesEpisodes(4);
  const fallback = resolveEpisodeNavigation(episodes, '999');
  assert.equal(fallback.activeIndex, 0);
  assert.equal(fallback.currentEpisodeNumber, '1');
  assert.equal(fallback.prevEpisode, null);
  assert.equal(extractCleanEpisodeNumber(fallback.nextEpisode.name), '2');
});

test('resolveEpisodeNavigation returns no adjacent episodes for single-episode feature film', () => {
  const single = deduplicateEpisodes([{ name: 'Full', url: 'https://example.com/full.m3u8' }]);
  const nav = resolveEpisodeNavigation(single, '1');
  assert.equal(nav.activeIndex, 0);
  assert.equal(nav.prevEpisode, null);
  assert.equal(nav.nextEpisode, null);
});
