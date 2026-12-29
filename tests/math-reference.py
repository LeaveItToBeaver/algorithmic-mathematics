"""Print the reference table of tests/math.am, computed with 60 digits.

Usage: python3 tests/math-reference.py
Each row is an argument, or two, and the result rounded to the nearest number.
"""
import random
from decimal import Decimal as D, getcontext


def machin(digits):
    one = 10 ** digits

    def arc(n):
        term = one // n
        total, k, sign = term, 3, -1
        while term:
            term //= n * n
            total += sign * (term // k)
            k, sign = k + 2, -sign
        return total
    return D(4 * (4 * arc(5) - arc(239))) / D(one)


getcontext().prec = 420
WIDE = machin(430)
getcontext().prec = 60
PI = +WIDE


def wave(x):
    getcontext().prec = 400
    r = x % (2 * WIDE)
    getcontext().prec = 60
    r = +r
    out = []
    for term, k in ((r, 1), (D(1), 0)):
        total = term
        while abs(term) > D(10) ** -58:
            term = -term * r * r / ((k + 1) * (k + 2))
            k += 2
            total += term
        out.append(total)
    return out


def atan(x):
    halvings = 0
    while abs(x) > D('0.05'):
        x = x / (1 + (1 + x * x).sqrt())
        halvings += 1
    term, total, k = x, x, 1
    while abs(term) > D(10) ** -60:
        term = -term * x * x
        k += 2
        total += term / k
    return total * 2 ** halvings


FUNCTIONS = {
    'sin': lambda x: wave(x)[0], 'cos': lambda x: wave(x)[1], 'tan': lambda x: wave(x)[0] / wave(x)[1],
    'asin': lambda x: atan(x / (1 - x * x).sqrt()), 'acos': lambda x: PI / 2 - atan(x / (1 - x * x).sqrt()),
    'atan': atan, 'sinh': lambda x: (x.exp() - (-x).exp()) / 2, 'cosh': lambda x: (x.exp() + (-x).exp()) / 2,
    'tanh': lambda x: (x.exp() - (-x).exp()) / (x.exp() + (-x).exp()), 'exp': lambda x: x.exp(),
    'log': lambda x: x.ln(), 'log2': lambda x: x.ln() / D(2).ln(), 'log10': lambda x: x.log10(),
    'cbrt': lambda x: (x.ln() / 3).exp(),
}
r = random.Random(7)
wide = lambda low, high: r.choice([-1, 1]) * 10 ** r.uniform(low, high)
ARGUMENTS = {
    'sin': [0.5, 1.0, 3.141592653589793, 100.0, 1e6, 1e22, 6.771117499990362e+131, 1.7976931348623157e308],
    'cos': [0.5, 1.0, 1.5707963267948966, 100.0, 1e6, 1e22, 2.923295198544816e+189, 7.207827255482748e+203],
}
for name, make in {
    'sin': lambda: wide(-3, 9), 'cos': lambda: wide(-3, 9), 'tan': lambda: r.uniform(-9, 9),
    'asin': lambda: r.uniform(-1, 1), 'acos': lambda: r.uniform(-1, 1), 'atan': lambda: wide(-2, 3),
    'sinh': lambda: wide(-2, 2), 'cosh': lambda: wide(-2, 2), 'tanh': lambda: wide(-2, 1),
    'exp': lambda: wide(-2, 2.8), 'log': lambda: abs(wide(-300, 300)), 'log2': lambda: abs(wide(-9, 9)),
    'log10': lambda: abs(wide(-9, 9)), 'cbrt': lambda: abs(wide(-90, 90)),
}.items():
    rows = []
    for x in ARGUMENTS.get(name, []) + [float('%.6g' % make()) for _ in range(12)]:
        rows += [x, float(FUNCTIONS[name](D(x)))]
    print('const %s: Array<number> = [%s];' % (name.upper(), ', '.join(repr(v).replace('e+', 'e') for v in rows)))
rows = []
for k in range(24):
    x = float('%.6g' % 10 ** r.uniform(-3, 3))
    y = float(r.randint(-12, 12)) if k % 2 else float('%.4g' % r.uniform(-30, 30))
    rows += [x, y, float((D(x).ln() * D(y)).exp())]
print('const POW: Array<number> = [%s];' % ', '.join(repr(v).replace('e+', 'e') for v in rows))
