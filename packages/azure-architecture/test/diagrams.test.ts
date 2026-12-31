import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { parseDiagram } from '../src/diagrams.ts';

const ok = 'flowchart LR\n  a["A"]\n  b["B"]\n  a --> b\n';

describe('reading a drawing', () => {
  test('reads boxes, classes, subgraphs and the three kinds of arrow', () => {
    const d = parseDiagram('flowchart TB\n  subgraph s["Group"]\n    a["A"]:::drawn\n    b["B"]\n  end\n  c["C"]\n  a --> b\n  b -.-> c\n  c --- s\n  classDef drawn stroke-dasharray: 5 3\n');
    assert.deepEqual(d.problems, []);
    assert.deepEqual(d.nodes.map((n) => [n.id, n.cls, n.isSubgraph]), [['s', null, true], ['a', 'drawn', false], ['b', null, false], ['c', null, false]]);
    assert.equal(d.edges.length, 3);
    assert.equal(d.direction, 'TB');
  });
  test('an arrow with a label is read', () => {
    assert.deepEqual(parseDiagram('flowchart LR\n  a["A"]\n  b["B"]\n  a -->|"yes"| b\n').problems, []);
  });
  test('comments and blank lines are skipped, and windows line endings are fine', () => {
    assert.deepEqual(parseDiagram(ok.replace(/\n/g, '\r\n') + '\n%% a note\n').problems, []);
  });
  test('a drawing must start with flowchart and a direction', () => {
    assert.match(parseDiagram('graph LR\n a["A"]\n').problems[0]!, /line 1: a drawing starts with "flowchart LR"/);
    assert.match(parseDiagram('').problems.join(), /the drawing is empty/);
  });
  test('a line outside the part this checker reads is an error with its line number', () => {
    assert.match(parseDiagram('flowchart LR\n  a["A"]\n  a --> b[B]\n').problems.join(), /line 3: not a line this checker reads/);
  });
  test('an arrow to a box that is never declared is an error', () => {
    assert.match(parseDiagram('flowchart LR\n  a["A"]\n  a --> ghost\n').problems.join(), /an arrow uses ghost, which is never declared/);
  });
  test('a box declared twice, a box with no arrow and a drawing with no arrows are errors', () => {
    assert.match(parseDiagram(ok + '  a["Again"]\n').problems.join(), /the id a is declared twice/);
    assert.match(parseDiagram(ok + '  c["C"]\n').problems.join(), /c \("C"\) has no arrow, so it floats alone/);
    assert.match(parseDiagram('flowchart LR\n  a["A"]\n').problems.join(), /the drawing has no arrows/);
  });
  test('a subgraph never closed, or closed twice, is an error; a subgraph needs no arrow of its own', () => {
    assert.match(parseDiagram(ok + '  subgraph s["S"]\n').problems.join(), /1 subgraph never closed/);
    assert.match(parseDiagram(ok + '  end\n').problems.join(), /"end" with no subgraph to close/);
    assert.deepEqual(parseDiagram('flowchart LR\n  subgraph s["S"]\n    a["A"]\n  end\n  b["B"]\n  a --> b\n').problems, []);
  });
});
