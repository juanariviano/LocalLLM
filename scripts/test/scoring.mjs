import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cases, evaluateAnswer } from '../eval/fixtures.mjs';

test('bilingual abstention accepts common formulations and rejects an asserted answer', () => {
  const unknown = cases.find(({ id }) => id === 'unknown-2');
  assert.ok(evaluateAnswer(unknown, 'I could not find information about that owner.'));
  assert.ok(evaluateAnswer(unknown, 'Saya tidak menemukan informasi mengenai pemiliknya.'));
  assert.equal(evaluateAnswer(unknown, 'I could find the owner. The owner is Bamboo Corp.'), false);
});

test('answer scoring distinguishes exact labels and conflicting facts', () => {
  const literal = cases.find(({ id }) => id === 'selasih-1');
  assert.ok(evaluateAnswer(literal, 'Labelnya **LENTERA-5729** [S1].'));
  assert.equal(evaluateAnswer(literal, 'Labelnya LENTERA-57291.'), false);
  const conflict = cases.find(({ id }) => id === 'biru-new-3');
  assert.equal(evaluateAnswer(conflict, 'Gedung Teratai atau Gedung Kenanga.'), false);
});
