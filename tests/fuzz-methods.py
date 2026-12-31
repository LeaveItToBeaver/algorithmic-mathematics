"""Differential fuzzer for Algorithms.inspect: random algorithms, each method on random inputs.

Usage: python3 tests/fuzz-methods.py SDK/am FIRST_SEED END_SEED OUTPUT_DIR
Each seed is one source file with ten algorithms, which call each other. The
program itself checks that attempt gives the answer of run, that the least
sufficient number of steps is sufficient and one less is not, and that a guard
decides like accepts. It also counts the steps with a twin of each method,
written as ordinary functions that count where std/Algorithms.am says, since
both targets share the code that makes attempt. What it prints has to be the same on Node and Linux:
every answer, every failure with its message and every number of steps. Each
failure is then repeated with run in a process of its own, which has to stop
with the same message. If two things are wrong, such as a variant and the reference, the
targets do not tell of the same one first. That is only counted. Failing seeds stay in OUTPUT_DIR.
"""
import collections, concurrent.futures as cf, os, random, re, subprocess, sys

SDK = sys.argv[1]
AM = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'am.cjs')
OUT = sys.argv[4]
COUNT = 10

class Body:
    """Statements over xs: Array<int>, k: int and the names declared so far."""
    def __init__(self, r, known, me):
        self.r, self.known, self.me = r, known, me
        self.n = 0
        self.ints, self.lets, self.loops = ['k', 'k', 'len(xs)'], [], 0
    def fresh(self):
        self.n += 1
        return 'v%d' % self.n
    def index(self, name):
        r = self.r
        if r.random() < .96: return 'abs(%s) %% max(1, len(%s))' % (r.choice(self.ints), name)
        return r.choice(['0', '0', '1', r.choice(self.ints)])
    def call(self, d):
        r = self.r
        if r.random() < .12: return '%s(xs, k - %d)' % (self.me, r.choice([1, 2, 3]))
        if not self.known: return 'k'
        return '%s(%s, %s)' % (r.choice(self.known), r.choice(['xs', 'xs', 'Arrays.toInts(b)']), self.int(d + 1))
    def int(self, d=0):
        r, p = self.r, self.r.random()
        if d > 2 or p < .3: return r.choice(self.ints)
        if p < .42: return str(r.choice([0, 1, 2, 3, 7, 10, 255, 9007199254740991]) if r.random() < .3 else r.randrange(6))
        if p < .62: return '(%s %s %s)' % (self.int(d + 1), r.choice(['+', '-', '+', '-', '*', '&', 'xor']), self.int(d + 1))
        if p < .68: return '(%s %% %s)' % (self.int(d + 1), r.choice(['3', '5', '7', '9', '4', '6', self.int(d + 1)]))
        if p < .78: return 'b[%s]' % self.index('b')
        if p < .86: return 'xs[%s]' % self.index('xs')
        if p < .9: return '(%s ? %s : %s)' % (self.flag(d + 1), self.int(d + 1), self.int(d + 1))
        if p < .93: return '%s(%s, %s)' % (r.choice(['min', 'max']), self.int(d + 1), self.int(d + 1))
        return self.call(d)
    def flag(self, d=0):
        r, p = self.r, self.r.random()
        if d < 2 and p < .2: return '(%s %s %s)' % (self.flag(d + 1), r.choice(['&&', '||']), self.flag(d + 1))
        if p < .25: return 'isSorted(xs)'
        if p < .45 and self.known: return '%s %s %d' % (self.call(d), r.choice(['<', '>', '!=']), r.randrange(6))
        return '%s %s %s' % (self.int(d + 1), r.choice(['<', '>', '==', '!=', '<=']), self.int(d + 1))
    def block(self, pad, count):
        ints, lets = list(self.ints), list(self.lets)
        out = [line for _ in range(count) for line in self.line(pad)]
        self.ints, self.lets = ints, lets
        return out or [pad + 'b[0] = 1;']
    def line(self, pad):
        r, p = self.r, self.r.random()
        deep = len(pad) > 16
        if p < .16:
            name = self.fresh()
            kind = r.choice(['let', 'let', 'const'])
            made = '%s%s %s%s = %s;' % (pad, kind, name, r.choice(['', '', ': int', ': uint', ': i16'] if kind == 'const' else ['', ': int']), self.int())
            self.ints.append(name)
            if kind == 'let': self.lets.append(name)
            return [made]
        if p < .34 and self.lets: return ['%s%s %s %s;' % (pad, r.choice(self.lets), r.choice(['=', '+=', '-=']), self.int())]
        if p < .44: return ['%sb[%s] %s %s;' % (pad, self.index('b'), r.choice(['=', '+=']), self.int())]
        if p < .48: return ['%sArrays.appendInt(b, %s);' % (pad, self.int())]
        if p < .52:
            a, c = self.fresh(), self.fresh()
            made = ['%sconst %s = (%s, %s);' % (pad, a, self.int(), self.int()), '%slet %s = %s[%d];' % (pad, c, a, r.randrange(2))]
            self.ints.append(c); self.lets.append(c)
            return made
        if deep or p < .56: return ['%sif (%s) { return %s; }' % (pad, self.flag(), self.int())]
        if p < .7:
            made = ['%sif (%s) {' % (pad, self.flag())] + self.block(pad + '    ', r.randrange(1, 4))
            if r.random() < .5: made += [pad + '} else {'] + self.block(pad + '    ', r.randrange(1, 3))
            return made + [pad + '}']
        if self.loops and p < .76: return ['%sif (%s) { %s; }' % (pad, self.flag(), r.choice(['break', 'continue']))]
        name, self.loops = self.fresh(), self.loops + 1
        self.ints.append(name)
        inner = lambda: self.block(pad + '    ', r.randrange(1, 4))
        if p < .86: made = ['%sfor (let %s = 0; %s < %s; %s += 1) {' % (pad, name, name, r.choice(['5', 'len(xs)', 'len(b)', 'k']), name)] + inner() + [pad + '}']
        elif p < .93: made = ['%sfor (const %s of %s) {' % (pad, name, r.choice(['xs', 'xs', 'Arrays.toInts(b)']))] + inner() + [pad + '}']
        else:
            # Any condition, also one that calls. It may never become false.
            made = ['%slet %s = 0;' % (pad, name), '%swhile (%s < %d && %s) {' % (pad, name, r.choice([3, 9]), self.flag()),
                    '%s    %s += %s;' % (pad, name, r.choice(['1', '1', '1', '0']))] + inner() + [pad + '}']
        self.loops -= 1
        self.ints.remove(name)
        return made
    def whole(self, size):
        start = '    const b = %s;' % self.r.choice(['Arrays.filled(4, 2)'] * 3 + ['Arrays.filled(len(xs) + 1, k)'] * 2 + ['Arrays.ints()'])
        return [start] + self.block('    ', size) + ['    return %s;' % self.result]

# The lines of a body with steps counted in n.
def counted(lines):
    out = ['    n[0] += 1;']
    for line in lines:
        line = re.sub(r'\bf(\d)\(', r't\1(n, ', line).replace('Arrays.toInts(', 'toInts(n, ').replace('Arrays.filled(', 'filled(n, ')
        out.append(line)
        if re.match(r' *(for|while) \(', line): out.append('n[0] += 1;')
    return out
def twin(k, listed, requires, ensures, bodies):
    ty = 'Array<int>' if listed else 'int'
    head = '(n: IntBuffer, xs: Array<int>, k: int): %s {\n' % ty
    out = ''.join('function t%d%s%s%s\n}\n' % (k, name, head, '\n'.join(counted(lines))) for name, _, lines in bodies)
    out += 'function t%d%s    if (!(%s)) { fail("contract"); }\n    let result: %s = %s;\n    ' % (k, head, requires, ty, '[]' if listed else '0')
    for name, guard, _ in bodies[1:]: out += 'if (%s) { result = t%d%s(n, xs, k); t%dr(n, xs, k); } else ' % (guard, k, name, k)
    out += '{ result = t%dr(n, xs, k); }\n    if (!(%s)) { fail("contract"); }\n    return result;\n}\n' % (k, ensures)
    out += 'function cost%d(name: string, xs: Array<int>, k: int): int {\n    const n = Arrays.ints(); Arrays.appendInt(n, 0);\n' % k
    for name, _, _ in bodies: out += '    if (name == "%s") { t%d%s(n, xs, k); }\n' % ('reference' if name == 'r' else name, k, name)
    return out + '    if (name == "f%d") { t%d(n, xs, k); }\n    return n[0];\n}\n' % (k, k)

def algorithm(r, k):
    known = ['f%d' % i for i in range(k)]
    listed = r.random() < .15
    head = 'algorithm f%d(xs: Array<int>, k: int): %s' % (k, 'Array<int>' if listed else 'int')
    def body():
        b = Body(r, [f for f in known if f not in LISTED], 'k + ' + known[0] if listed and known else 'f%d' % k if not listed else 'max')
        if listed: b.call = lambda d: 'k'
        b.result = 'Arrays.toInts(b)' if listed else b.int()
        lines = b.whole(r.randrange(2, 6))
        return [re.sub(r'return (?!Arrays\.toInts)[^;]*;', 'return Arrays.toInts(b);', x) for x in lines] if listed else lines
    requires, ensures = 'true', 'true'
    if r.random() < .25: requires = 'k %s %s' % (r.choice(['<', '>', '!=']), r.randrange(-3, 9))
    if r.random() < .3 and not listed: ensures = 'result %s %s' % (r.choice(['!=', '<']), r.choice(['3', '1000000', 'k + 9']))
    bodies = [('r', '', body())]
    for v in range(r.choice([0, 0, 1, 2])):
        guard = r.choice(['isSorted(xs)', 'k > 2', 'len(xs) > 2 && xs[1] > k', 'true', 'k % 2 == 0'])
        bodies.append(('v%d' % v, guard, bodies[0][2] if r.random() < .6 else body()))
    out = head
    if requires != 'true' or r.random() < .2: out += ' requires (%s)' % requires
    if ensures != 'true': out += ' ensures (%s)' % ensures
    for name, guard, lines in bodies:
        if guard: out += 'variant %s when (%s)' % (name, guard)
        out += ' {\n' + '\n'.join(lines) + '\n}\n'
    if listed: LISTED.add('f%d' % k)
    return out + twin(k, listed, requires, ensures, bodies)
LISTED = set()

TOOLS = '''import std.Algorithms
import std.Arrays
use Algorithms.Method, Algorithms.Fault
function told(f: Fault): string { return match (f) { Refused => "refused", OutOfSteps => "steps", Failed(m) => m }; }
function enough<O>(m: Method<(Array<int>, int), O>, input: (Array<int>, int), limit: int): bool {
    match (m.attempt(input, limit)) { Ok(v) { return true; } Err(f) { return f != Fault.OutOfSteps; } }
}
function filled(n: IntBuffer, count: uint, value: int): IntBuffer { n[0] += count + 1; return Arrays.filled(count, value); }
function toInts(n: IntBuffer, b: IntBuffer): Array<int> { n[0] += len(b) + 1; return Arrays.toInts(b); }
function tell<O>(name: string, m: Method<(Array<int>, int), O>, input: (Array<int>, int), cost: (string, Array<int>, int) => int): void {
    let line = name + "." + m.name + " " + encode(input[1]) + " ";
    let steps = -1;
    match (m.attempt(input, 20000)) {
        Ok(v) {
            line += encode(v);
            if (encode(m.run(input)) != encode(v)) { line += " BUT RUN GIVES " + encode(m.run(input)); }
            if (!m.accepts(input)) { line += " BUT REFUSED"; }
            steps = cost(m.name, input[0], input[1]);
        }
        Err(f) {
            line += told(f);
            if ((f == Fault.Refused) == m.accepts(input) && f != Fault.OutOfSteps) { line += " BUT ACCEPTS SAYS " + text(m.accepts(input)); }
        }
    }
    let low = -1;
    let high = 20000;
    while (low + 1 < high) {
        const middle = half(low + 1 + high);
        if (enough(m, input, middle)) { high = middle; } else { low = middle; }
    }
    if (steps >= 0 && steps != high) { line += " BUT THE TWIN TOOK " + text(steps); }
    print(line + " in " + text(high));
}
'''
def program(seed):
    r = random.Random(seed)
    LISTED.clear()
    source = TOOLS + '\n'.join(algorithm(r, k) for k in range(COUNT))
    inputs = []
    for _ in range(7):
        xs = [r.randrange(-4, 12) for _ in range(r.choice([0, 1, 2, 3, 4, 5, 6, 6, 7]))]
        if r.random() < .5: xs.sort()
        inputs.append('([%s], %d)' % (', '.join(map(str, xs)), r.randrange(-3, 10)))
    source += 'function inputs(): List<(Array<int>, int)> { return [%s]; }\n' % ', '.join(inputs)
    source += 'function once(name: string, i: int): void {\n'
    for k in range(COUNT):
        source += '    for (const m of all%d()) { if ("f%d." + m.name == name) { print(encode(m.run(inputs()[i]))); } }\n' % (k, k)
    source += '}\nfunction main() {\n    if (arg(0) != "") { once(arg(0), len(arg(1))); return; }\n    for (const input of inputs()) {\n'
    for k in range(COUNT): source += '        for (const m of all%d()) { tell("f%d", m, input, cost%d); }\n' % (k, k, k)
    source += '    }\n}\n'
    for k in range(COUNT):
        ty = 'Array<int>' if 'f%d' % k in LISTED else 'int'
        source += ('function all%d(): List<Method<(Array<int>, int), %s>> { const a = Algorithms.inspect(f%d);'
            ' const ms = a.methods(); push(ms, a.whole); return ms; }\n') % (k, ty, k)
    return source

def sh(*command):
    try:
        done = subprocess.run(command, capture_output=True, text=True, timeout=60)
        return done.returncode, done.stdout, done.stderr
    except subprocess.TimeoutExpired: return 'timeout', '', ''
# Node also names the place of a failed check.
def reason(text):
    text = text.strip()
    if 'call stack' in text: return 'recursion limit exceeded'
    if ' expected ' in text: text = text[text.rindex(' expected ') + 1:]
    return 'integer outside the safe range or invalid integer operation' if text == 'expected int' else text

def case(seed):
    os.makedirs(OUT, exist_ok=True)
    base = '%s/m%d' % (OUT, seed)
    for end in ('.cjs', '.bin'):
        if os.path.exists(base + end): os.remove(base + end)
    with open(base + '.am', 'w') as f: f.write(program(seed))
    count = collections.Counter()
    a, b = sh('node', AM, 'build', base + '.am', base + '.cjs'), sh(SDK, 'build', base + '.am', base + '.bin')
    if a[0] or b[0]: return collections.Counter({'does not compile': 1}), [(seed, a[2][-300:], b[2][-300:])]
    x, y = sh('node', base + '.cjs'), sh(base + '.bin')
    bad = []
    if x != y or x[0]:
        pairs = [p for p in zip(x[1].split('\n'), y[1].split('\n')) if p[0] != p[1]]
        bad.append((seed, 'targets differ', pairs[:3], x[2][-200:], y[2][-200:]))
    if x[0]: return count, bad
    per = len(x[1].splitlines()) // 7
    failures = []
    for i, line in enumerate(x[1].splitlines()):
        said = line.split(' ', 2)
        if ' BUT ' in line: bad.append((seed, line))
        text = said[2].rsplit(' in ', 1)[0]
        kind = 'steps' if text == 'steps' else 'refused' if text == 'refused' else 'answers' if re.match(r'^[-\d\[]', text) else 'failures'
        count[kind] += 1
        # Refusals have messages of their own, and recursion depends on the stack.
        if kind == 'failures' and 'recursion' not in text: failures.append((said[0], '-' * (i // per), text))
    for name, i, text in failures[::7][:6]:
        name = name.replace('.' + name.split('.')[0], '.' + name.split('.')[0])
        for command in (['node', base + '.cjs'], [base + '.bin']):
            alone = sh(*command, name, i)
            got = reason(alone[2])
            got = re.sub(r'\w+\.v\d failed on \[\[[-\d,]*\],-?\d+\]: ', '', got)
            other = got.split(' on [')[0] != text
            if alone[0] == 0 or (other and command[0] == 'node' and 'disagrees' not in text): bad.append((seed, name, len(i), 'alone', got, 'attempt', text))
            elif other: count['another failure came first'] += 1
            count['failures repeated alone'] += 1
    if not bad:
        for end in ('.am', '.cjs', '.bin'): os.remove(base + end)
    return count, bad

if __name__ == '__main__':
    total, bad = collections.Counter(), []
    # Seeds share nothing but the generator's table of names, so use processes.
    with cf.ProcessPoolExecutor(3) as pool:
        for c, b in pool.map(case, range(int(sys.argv[2]), int(sys.argv[3]))):
            total += c
            bad += b
    for key, n in total.most_common(): print(n, key)
    for item in bad[:12]: print(item)
    print(len(bad), 'mismatches')
    sys.exit(bool(bad))
