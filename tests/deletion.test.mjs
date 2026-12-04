// Run: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jobResult, MAX_DELETE_ATTEMPTS } from '../supabase/functions/_shared/deletionLogic.ts';

test('a deleted file closes its job', () => assert.equal(jobResult(1, null).status, 'done'));
test('a failed delete is retried with growing pauses, then given up', () => {
  assert.equal(Date.parse(jobResult(1, 'x', 0).next_attempt_at), 60000);
  assert.equal(Date.parse(jobResult(3, 'x', 0).next_attempt_at), 240000);
  assert.equal(jobResult(MAX_DELETE_ATTEMPTS, 'x').status, 'failed');
});
