import assert from 'node:assert/strict';
import { test } from 'node:test';
import { documentedDepartment } from '../src/documented-department.js';

test('institution-specific departments win regardless of source order', () => {
  const shared = { institutions: ['A', 'B'], department: 'General' };
  const specific = { departments: { B: 'Specific' } };
  for (const refs of [[shared, specific], [specific, shared]]) {
    assert.equal(documentedDepartment(refs, 'A'), 'General');
    assert.equal(documentedDepartment(refs, 'B'), 'Specific');
    assert.equal(documentedDepartment(refs, 'C'), undefined);
  }
});
