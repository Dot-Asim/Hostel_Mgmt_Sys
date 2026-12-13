import assert from 'node:assert/strict';
import test from 'node:test';
import { previewAllocations } from './allocation.ts';

test('last bed goes to higher priority and next applicant is waitlisted', () => {
  const result = previewAllocations([
    { id:'later', priority:2, submitted_at:'2026-01-01', preferred_hostel_id:null },
    { id:'first', priority:1, submitted_at:'2026-01-02', preferred_hostel_id:null }
  ], [{ id:'bed-1', hostel_id:'hostel-1' }]);
  assert.deepEqual(result.map(x => x.bed_id), ['bed-1',null]);
  assert.equal(result[0].application_id,'first');
});
