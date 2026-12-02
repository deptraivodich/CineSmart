import test from 'node:test';
import assert from 'node:assert/strict';
import { MAL_GENRES, findGenreJumpTarget } from '../src/utils/malGenres.js';

test('findGenreJumpTarget jumps to first genre starting with pressed letter (case-insensitive)', () => {
  const lower = findGenreJumpTarget(MAL_GENRES, 'l', {}, 1000);
  assert.equal(lower?.genre, 'Love Polygon');

  const upper = findGenreJumpTarget(MAL_GENRES, 'L', {}, 1000);
  assert.equal(upper?.genre, 'Love Polygon');
});

test('findGenreJumpTarget cycles through genres starting with the same letter on repeated presses', () => {
  const first = findGenreJumpTarget(MAL_GENRES, 'l', {}, 1000);
  assert.equal(first?.genre, 'Love Polygon');

  const second = findGenreJumpTarget(MAL_GENRES, 'l', first.nextState, 2000);
  assert.equal(second?.genre, 'Love Status Quo');

  const third = findGenreJumpTarget(MAL_GENRES, 'l', second.nextState, 3000);
  assert.equal(third?.genre, 'Love Polygon');
});

test('findGenreJumpTarget supports rapid multi-letter type-ahead and resets on new letter', () => {
  const first = findGenreJumpTarget(MAL_GENRES, 'm', {}, 1000);
  assert.equal(first?.genre, 'Magical Sex Shift');

  const second = findGenreJumpTarget(MAL_GENRES, 'u', first.nextState, 1250);
  assert.equal(second?.genre, 'Music');

  const reset = findGenreJumpTarget(MAL_GENRES, 'v', second.nextState, 1400);
  assert.equal(reset?.genre, 'Vampire');
});

test('findGenreJumpTarget ignores non-alphanumeric keys and unmatched letters', () => {
  assert.equal(findGenreJumpTarget(MAL_GENRES, 'Enter', {}, 1000), null);
  assert.equal(findGenreJumpTarget(MAL_GENRES, ' ', {}, 1000), null);
  assert.equal(findGenreJumpTarget(MAL_GENRES, 'z', {}, 1000), null);
});
