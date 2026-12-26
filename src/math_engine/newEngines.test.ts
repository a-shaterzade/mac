import test from 'node:test';
import assert from 'node:assert/strict';
import { solveProblem } from './solver';
import { DEFAULT_SETTINGS } from './types';
import {
  getImplementedCommands,
  searchCommands,
} from '../services/commandRegistry';
import { buildSearchIndex, searchTensorIndex } from '../services/searchRegistry';

const run = (expr: string) => solveProblem(expr, 'auto', DEFAULT_SETTINGS, { includeGraph: true });

test('One-sided & two-sided mandatory limit cases', () => {
  assert.match(run('Limit(1/x, x, 0, left)').final_display, /−∞|-\s*∞/);
  assert.match(run('Limit(1/x, x, 0, right)').final_display, /\+∞|∞/);
  assert.match(run('Limit(1/x, x, 0)').final_display, /Does Not Exist/i);
  assert.match(run('Limit(abs(x)/x, x, 0, left)').final_display, /^[−-]1$/);
  assert.equal(run('Limit(abs(x)/x, x, 0, right)').final_display, '1');
  assert.equal(run('Limit(sin(x)/x, x, 0)').final_display, '1');
  assert.equal(run('Limit((x^2 - 1)/(x - 1), x, 1)').final_display, '2');
});

test('Finite & Infinite Series Engine mandatory cases', () => {
  const harm = run('Sum(1/n, (n, 1, oo))');
  assert.match(harm.final_display, /Divergent/i);

  const basel = run('Sum(1/n^2, (n, 1, oo))');
  assert.match(basel.final_display, /π²\/6|π\^2\/6/);
  assert.equal(basel.is_exact, true);

  const geom = run('Sum(1/2^n, (n, 0, oo))');
  assert.equal(geom.final_answer, '2');
  assert.equal(geom.is_exact, true);

  const altHarm = run('Sum((-1)^(n+1)/n, (n, 1, oo))');
  assert.match(altHarm.final_display, /ln\(2\)/i);
  assert.equal(altHarm.is_exact, true);

  const finite = run('Sum(1/n, (n, 1, 5))');
  assert.equal(finite.final_answer, '137/60');
  assert.equal(finite.is_exact, true);

  const prodInf = run('Product(1 - 1/n^2, (n, 2, oo))');
  assert.equal(prodInf.final_answer, '1/2');

  const wallis = run('Product((4*n^2)/(4*n^2 - 1), (n, 1, oo))');
  assert.match(wallis.final_display, /π\/2/);

  const expSum = run('Sum(1/n!, (n, 0, oo))');
  assert.equal(expSum.final_display, 'e');
});

test('Number Theory Engine (BigInt exact) & polynomial factor separation', () => {
  assert.equal(run('isprime(97)').final_answer, 'true');
  assert.equal(run('isprime(100)').final_answer, 'false');
  assert.equal(run('isprime(1000000007)').final_answer, 'true');

  const factInt = run('factor(360)');
  assert.equal(factInt.final_answer, '2^3 * 3^2 * 5');
  assert.equal(factInt.final_display, '2³ × 3² × 5');

  const factPoly = run('factor(x^2 - 9)');
  assert.match(factPoly.final_answer, /x/);

  assert.equal(run('nthprime(100)').final_answer, '541');
  assert.equal(run('primecount(100)').final_answer, '25');
  assert.equal(run('gcd(48, 180)').final_answer, '12');
  assert.equal(run('lcm(12, 18)').final_answer, '36');
  assert.equal(run('mod(-7, 5)').final_answer, '3');
  assert.equal(run('modinverse(3, 11)').final_answer, '4');
  assert.throws(() => run('modinverse(2, 6)'), /does not exist|gcd/i);
  assert.equal(run('modpow(3, 200, 13)').final_answer, '9');
  assert.match(run('diophantine(6, 9, 15)').final_display, /t ∈ ℤ/);
  assert.match(run('diophantine(6, 9, 14)').final_answer, /No integer solutions/i);
  assert.equal(run('totient(36)').final_answer, '12');
  assert.equal(run('numdivisors(360)').final_answer, '24');
  assert.equal(run('divsum(28)').final_answer, '56');
  assert.equal(run('mobius(30)').final_answer, '-1');
  assert.equal(run('mobius(12)').final_answer, '0');
  assert.equal(run('crt([2, 3, 2], [3, 5, 7])').final_answer, '23');
});

test('Discrete Mathematics Engine (logic, combinatorics, recurrences, sets)', () => {
  const tt = run('truthTable((A AND B) OR NOT(A))');
  assert.match(tt.final_answer, /Contingency \(3\/4 True\)/);
  assert.equal(run('tautology(A OR NOT(A))').final_answer, 'true');
  assert.equal(run('contradiction(A AND NOT(A))').final_answer, 'true');
  assert.equal(run('equivalent(NOT(A AND B), NOT(A) OR NOT(B))').final_answer, 'true');
  assert.equal(run('implies(A AND B, A OR B)').final_answer, 'true');
  assert.equal(run('multinomial(2, 3, 1)').final_answer, '60');
  assert.equal(run('recurrence([1, 1], [0, 1], 10)').final_answer, '[0, 1, 1, 2, 3, 5, 8, 13, 21, 34]');
  assert.equal(run('union({1, 2, 3}, {3, 4, 5})').final_answer, '{1, 2, 3, 4, 5}');
  assert.equal(run('intersection({1, 2, 3}, {2, 3, 4})').final_answer, '{2, 3}');
  assert.equal(run('setdiff({1, 2, 3, 4}, {2, 4})').final_answer, '{1, 3}');
  assert.equal(run('powerset({1, 2})').final_answer, '{{}, {1}, {2}, {1, 2}}');
  assert.equal(run('cartesian({1, 2}, {a, b})').final_answer, '{(1, a), (1, b), (2, a), (2, b)}');
});

test('Graph Theory Engine (traversal, shortest path, MST, DAG, cycles, bipartite)', () => {
  const dj = run('dijkstra([[A, B, 4], [A, C, 2], [C, B, 1], [B, D, 5]], A, D)');
  assert.match(dj.final_display, /A → C → B → D \(cost = 8\)/);
  assert.ok(dj.graph && dj.graph.traces.length >= 2);

  const bf = run('bellmanford([[A, B, 4], [A, C, 2], [C, B, -1]], A, B, true)');
  assert.match(bf.final_display, /cost = 1/);

  assert.match(run('kruskal([[A, B, 4], [A, C, 2], [C, B, 1], [B, D, 5]])').final_display, /cost = 8/);
  assert.match(run('prim([[A, B, 4], [A, C, 2], [C, B, 1], [B, D, 5]], A)').final_display, /cost = 8/);
  assert.equal(run('connected([[A, B], [C, D]])').final_answer, 'false');
  assert.equal(run('hascycle([[A, B], [B, C], [C, A]])').final_answer, 'true');
  assert.equal(run('bipartite([[A, B], [B, C], [C, D], [D, A]])').final_answer, 'true');
  assert.equal(run('toposort([[A, C], [B, C], [C, D]])').final_answer, '[A, B, C, D]');
});

test('Transforms & Laplacian Engine', () => {
  assert.match(run('laplacian(x^3 + y^2 + z^2, [x, y, z])').final_display, /6x\s*\+\s*4|4\s*\+\s*6x/);
  assert.match(run('Laplace(sin(2*t) + exp(-3*t), t, s)').final_answer, /2\/\(s\^2\+4\)/);
  assert.match(run('InverseLaplace(1/(s+3) + s/(s^2+4), s, t)').final_answer, /cos\(2\*t\)/);
  assert.match(run('Fourier(exp(-2*abs(t)), t, w)').final_answer, /4\/\(4\+w\^2\)/);
  assert.match(run('InverseFourier(4/(4+w^2), w, t)').final_answer, /exp\(-2\*abs\(t\)\)/);
});

test('Unified Command Registry: EVERY Implemented command example executes cleanly', () => {
  const implemented = getImplementedCommands();
  assert.ok(implemented.length >= 60, `Expected ≥60 implemented commands, got ${implemented.length}`);

  const failures: string[] = [];
  for (const cmd of implemented) {
    try {
      const res = run(cmd.example);
      if (!res || !res.success) {
        failures.push(`${cmd.command}: returned unsuccessful for "${cmd.example}"`);
      }
    } catch (err) {
      failures.push(`${cmd.command} ("${cmd.example}"): ${(err as Error).message}`);
    }
  }
  assert.deepEqual(failures, [], `Commands failed execution:\n${failures.join('\n')}`);
});

test('Command Registry & Header Search alias resolution (Single Source of Truth)', () => {
  const idx = buildSearchIndex([]);

  assert.ok(searchCommands('root').some((c) => ['newton', 'bisection', 'secant'].includes(c.command)));
  assert.ok(searchCommands('range').some((c) => c.command === 'range'));
  assert.ok(searchCommands('derivative').some((c) => c.command === 'diff' || c.command === 'nthderiv'));
  assert.ok(searchCommands('eigenvalue').some((c) => c.command === 'Matrix'));
  assert.ok(searchCommands('prime').some((c) => c.command === 'isprime'));

  const headerDomain = searchTensorIndex('domain', idx);
  assert.ok(headerDomain.some((m) => m.item.id === 'cmd-domain'));

  const headerDijkstra = searchTensorIndex('dijkstra', idx);
  assert.ok(headerDijkstra.some((m) => m.item.id === 'cmd-dijkstra'));
});
