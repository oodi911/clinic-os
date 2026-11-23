import test from 'node:test';
import assert from 'node:assert/strict';
import { isListNavigationKey, moveListIndex } from './listNavigation';

test('arrow keys wrap through a non-empty list', () => {
  assert.equal(moveListIndex(-1, 3, 'ArrowDown'), 0);
  assert.equal(moveListIndex(0, 3, 'ArrowDown'), 1);
  assert.equal(moveListIndex(2, 3, 'ArrowDown'), 0);
  assert.equal(moveListIndex(-1, 3, 'ArrowUp'), 2);
  assert.equal(moveListIndex(0, 3, 'ArrowUp'), 2);
  assert.equal(moveListIndex(1, 3, 'ArrowUp'), 0);
});

test('home and end jump to list boundaries', () => {
  assert.equal(moveListIndex(1, 4, 'Home'), 0);
  assert.equal(moveListIndex(1, 4, 'End'), 3);
});

test('empty lists have no active index', () => {
  assert.equal(moveListIndex(-1, 0, 'ArrowDown'), -1);
  assert.equal(moveListIndex(2, 0, 'End'), -1);
});

test('navigation key guard only accepts supported keys', () => {
  assert.equal(isListNavigationKey('ArrowDown'), true);
  assert.equal(isListNavigationKey('Enter'), false);
  assert.equal(isListNavigationKey('ArrowLeft'), false);
});
