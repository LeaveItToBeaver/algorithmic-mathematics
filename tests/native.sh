#!/bin/sh
# Invoke the SDK in isolation. Shell utilities below are test harness tools.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
sdk=$(cd "${1:?Usage: tests/native.sh SDK}" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
cd "$tmp"
mkdir "second generation" parts
cp -R "$root/compiler/compiler.am" "$root/compiler/frontend" "$root/compiler/analysis" "$root/compiler/backend" parts/
cp "$sdk"/am "$sdk"/runtime.* "second generation/"
cp -R "$sdk/std" "second generation/"
native() { env -i PATH=/nonexistent "$@"; }
am() { native "$tmp/second generation/am" "$@"; }
reject() {
    pattern=$1
    shift
    if am "$@" >stdout 2>stderr; then echo "Unexpected success: $*" >&2; exit 1; fi
    grep -F "$pattern" stderr >/dev/null || { cat stderr >&2; exit 1; }
}

native "$sdk/am" build parts/compiler.am "second generation/amc"
cmp "$sdk/amc" "second generation/amc"
am rebuild parts/compiler.am third
cmp third "second generation/amc"
am ir parts/compiler.am > native.json
grep -F '"name":"xProgram"' native.json >/dev/null
if command -v node >/dev/null 2>&1; then
    node "$root/compiler/out/amc.cjs" parts/compiler.am ir "$root/std/index" > seed.json
    cmp native.json seed.json
    native ./third parts/compiler.am "" "$root/std/index" > native.js
    node "$root/compiler/out/amc.cjs" parts/compiler.am "" "$root/std/index" > seed.js
    cmp native.js seed.js
fi
# An edited compiler must change behavior and converge. Exercise a syntax
# construct outside the Rust seed grammar in the new compiler, too.
sed 's/"unknown binding " + id/"unbound name " + id/' parts/frontend/Expressions.am > edited
mv edited parts/frontend/Expressions.am
echo '@ExtraDefinition() := 1' >> parts/compiler.am
am rebuild parts/compiler.am evolved
if cmp -s third evolved; then echo 'ignored compiler edit' >&2; exit 1; fi
echo 'function main(){print(missing);}' > unknown.am
if native ./evolved unknown.am x64 >stdout 2>stderr; then exit 1; fi
grep -F 'unbound name missing' stderr > /dev/null
echo 'Self-compilation, source edits and typed IR passed'

# Verify selection independently of timings. Computation that could change
# visible state must never be replayed after an exceptional result.
am test "$root/tests/integer-loops.am"
am test "$root/tests/buffer-loops.am"
native ./third "$root/examples/arena/simulate.am" x64 "$sdk/std/index" > motion.obj
# The step function and the immutable checksum must each use both views.
for fn in 'Motion$step' checksum; do
    awk -v fn=":fn_$fn" '/^:fn_/ { active=($0==fn) }
        active && /^@rt_view_i64$/ { count++ } END { exit count!=2 }' motion.obj
done
echo 'function sum(a:Array<int>):int{let n=0;for(const x of a){n+=x;}return n;}function main(){print(sum([1,2]));}' > fold.am
native ./third fold.am x64 > fold.obj
grep -Fx '@rt_view_i64' fold.obj >/dev/null
echo 'import std.Arrays function main(){const b=Arrays.ints();let i=0;while(i<3){Arrays.appendInt(b,i);b[i]=9;i+=1;}}' > grow.am
native ./third grow.am x64 "$sdk/std/index" > grow.obj
if grep -Fx '@rt_view_i64' grow.obj >/dev/null; then exit 1; fi
native ./third "$root/benchmarks/arithmetic.am" x64 > arithmetic.obj
grep -Fx '@rt_unbox_i64' arithmetic.obj >/dev/null
echo 'function main(){let i=0;while(i<3){print(i);i+=1;}}' > effect.am
native ./third effect.am x64 > effect.obj
if grep -Fx '@rt_unbox_i64' effect.obj >/dev/null; then exit 1; fi
[ "$(am run effect.am)" = '0
1
2' ]
echo 'function main(){let x=9007199254740990;let i=0;while(i<2){x=1+((x+1)-1);i+=1;}}' > invalid.am
reject 'safe range' run invalid.am
echo 'function main(){let x=4294967296;while(x>0){x=x*x;}}' > invalid.am
reject 'safe range' run invalid.am
echo 'function main(){let x=1;while(x>0){x=42+(x%0);}}' > invalid.am
reject 'safe range' run invalid.am
echo 'function main(){let x:uint=1;while(x>0){x-=2;}}' > invalid.am
reject 'expected uint' run invalid.am
echo 'Integer loop selection and checked replay passed'


ex="$root/examples"
am build "$ex/hello.am" hello
[ "$(native ./hello Jason)" = "Hello, Jason!" ]
reject 'cannot create' build "$ex/gcd.am" hello
[ "$(native ./hello Jason)" = "Hello, Jason!" ]
[ "$(am run "$root/examples/notation/Main.am")" = 175 ]
[ "$(am run "$ex/cart.am")" = 'Total in cents: 900' ]
[ "$(am run "$ex/gcd.am")" = 6 ]
[ "$(am run "$ex/stats.am")" = '100
12
3
8' ]
am test "$ex/search.am"
am test "$ex/ledger.am"
am check "$ex/ledger.am"
echo 'Programs, standard modules, tests and output protection passed'

am check "$root/tests/standard.am" --strict
am test "$root/tests/standard.am"
am check "$tmp/second generation/std/Json.am" --strict
for name in review rollup rank; do
    am check "$ex/$name.am" --strict
    am test "$ex/$name.am"
done
am build "$ex/review.am" review
printf '2\t3\ta\n-\t-\timage\n' | native ./review > review.out
grep -F '2 files  +2  -3  binary 1' review.out >/dev/null
am run "$ex/rollup.am" --input "$ex/expenses.csv" --output report.json
[ "$(cat report.json)" = '{"Food, groceries":2999,"Transit":550}' ]
reject 'cannot create file' run "$ex/rollup.am" --input "$ex/expenses.csv" --output report.json
echo 'function main(){const x=[1];}' > dynamic.am
reject 'strict mode requires a concrete type' check dynamic.am --strict
echo 'CLI and strict standard library checks passed'

cat > checks.am <<'AM'
part Data;
function main(){
    const raw = [3,1,2];
    const snap:Array<int> = raw;
    push(raw,9);
    assert(len(snap)==3);
    assert(lowerBound(sorted(snap),2)==1);
    assert(len("A😀")==3);
    assert(true || snap[5]==0);
    assert(!false && 2+3*4==14);
    const obj=Counter(4);
    obj.n = obj.n+3;
    let sum=0;
    for(const x of snap){sum+=x;}
    print(sum+obj.n);
}
AM
echo 'record Counter(let n:int);' > Data.am
[ "$(am run checks.am)" = 13 ]
echo 'record Counter(n:int);' > Data.am
reject 'read-only field' build checks.am rejected
[ ! -e rejected ]
echo 'function broken():int{return "oops";}' > Data.am
reject 'Data.am:1:' check checks.am
cat "$ex/broken-search.am" > invalid.am
echo 'function main(){print(hasValue([0],0));}' >> invalid.am
reject 'disagrees with reference' run invalid.am
echo 'function main(){print(9007199254740991+1);}' > invalid.am
reject 'safe range' run invalid.am
echo 'function main(){print([10][2]);}' > invalid.am
reject 'index out of bounds' run invalid.am
echo 'function f(n:int):int requires(n>0){return n;} function main(){print(f(0));}' > invalid.am
reject 'failed requires' run invalid.am
echo 'function f(n:int):int ensures(result>0){return n;} function main(){print(f(-1));}' > invalid.am
reject 'failed ensures' run invalid.am
echo 'function main(){const a:Array<int>=[1];const b:Array=a;push(b,2);}' > invalid.am
reject 'cannot mutate' run invalid.am
echo 'test bad {assert(false);}' > invalid.am
reject 'assertion failed' test invalid.am
echo 'AM64-1
e8
@missing' > invalid.obj
reject 'undefined symbol' --link invalid.obj rejected
[ ! -e rejected ]
echo 'Boundary cases and rejection tests passed'
