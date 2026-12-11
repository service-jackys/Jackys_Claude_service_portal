import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const wf = require('../../apps/web/src/form-workflow.js');

const rule = (label: string, ok: boolean) => ({ label, focus: label, test: () => ok });

test('a step with every required rule met is done', () => {
  const s = wf.stepState({ rules: [rule('a', true), rule('b', true)] });
  assert.equal(s.kind, 'done');
  assert.equal(s.required, 2);
});

test('a step with an unmet rule is todo and names what is missing', () => {
  const s = wf.stepState({ rules: [rule('a', true), rule('b', false)] });
  assert.equal(s.kind, 'todo');
  assert.deepEqual(
    s.missing.map((m: { label: string }) => m.label),
    ['b'],
  );
});

test('a rule that throws counts as not met, never as met', () => {
  const s = wf.stepState({
    rules: [
      {
        label: 'x',
        focus: 'x',
        test: () => {
          throw new Error('boom');
        },
      },
    ],
  });
  assert.equal(s.kind, 'todo');
});

test('a step with no rules is optional until something is typed', () => {
  assert.equal(wf.stepState({ rules: [] }).kind, 'optional');
  assert.equal(wf.stepState({ rules: [], hasValue: () => true }).kind, 'done');
});

test('progress holds Save back until every rule in every step is met', () => {
  const steps = [
    { title: 'One', rules: [rule('a', true)] },
    { title: 'Two', rules: [rule('b', false)] },
    { title: 'Three', rules: [] },
  ];
  const p = wf.progress(steps);
  assert.equal(p.allDone, false);
  assert.equal(p.missing.length, 1);
  assert.equal(p.missing[0].title, 'Two');
  assert.equal(p.requiredSteps, 2);
  assert.equal(p.doneRequired, 1);
  const ready = wf.progress([{ title: 'One', rules: [rule('a', true)] }, steps[2]]);
  assert.equal(ready.allDone, true);
});
