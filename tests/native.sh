#!/bin/sh
# Invoke the SDK in isolation. Shell utilities below are test harness tools.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
sdk=$(cd "${1:?Usage: tests/native.sh SDK}" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
cd "$tmp"
mkdir "second generation" parts
cp -R "$root/compiler/compiler.am" "$root/compiler/frontend" "$root/compiler/analysis" "$root/compiler/lowering" "$root/compiler/backend" parts/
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
echo 'import std.Arrays function main(){const b=Arrays.ints();let i=0;while(i<3){Arrays.appendInt(b,i);b[i]=9+i;i+=1;}print(b[0]+b[2]);}' > grow.am
native ./third grow.am x64 "$sdk/std/index" > grow.obj
# A region that adds to a list it views renews the view after each append. The
# object also holds std.Arrays, whose own loops may use views.
awk '/^:fn_/ { active=($0==":fn_main") } active && /^@rt_append_word$/ { count++ } END { exit count!=1 }' grow.obj
test "$(am run grow.am)" = 20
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
echo 'record P(let u:uint);function main(){const p=P(3);let i=0;while(i<9){p.u-=1;i+=1;}}' > invalid.am
reject 'expected uint' run invalid.am
echo 'record P(let n:int);function main(){const p=P(9007199254740990);let i=0;while(i<9){p.n+=1;i+=1;}}' > invalid.am
reject 'safe range' run invalid.am
# A native region resumes the checked code at the failed statement, which
# reports the checked path's failure: inexact and zero divisors, unsigned
# quotients, and overflow or bounds inside a nested loop. Unlike Node, the
# Linux conversion check does not name the variable.
echo 'function main(){let s=0;let i=1;while(i<4){let q:int=(i*2+1)/2;s+=q;i+=1;}print(s);}' > invalid.am
reject 'safe range' run invalid.am
echo 'function main(){let s=0;let i=1;while(i<4){let q:int=6/(i-2);s+=q;i+=1;}print(s);}' > invalid.am
reject 'safe range' run invalid.am
echo 'function main(){let s:uint=0;let i=1;while(i<4){let u:uint=(4-i*2)/2;s+=u;i+=1;}print(s);}' > invalid.am
reject 'expected uint' run invalid.am
echo 'function main(){let x=94906267;let i=0;while(i<2){let j=0;while(j<3){if(j==1){x=x*x;}j+=1;}i+=1;}print(x);}' > invalid.am
reject 'safe range' run invalid.am
echo 'import std.Arrays function main(){const b=Arrays.filled(3,0);let i=0;while(i<4){let j=0;while(j<2){b[i]+=j;j+=1;}i+=1;}print(b[0]);}' > invalid.am
reject 'index out of bounds: 3' run invalid.am
# A native swap checks both indices before it moves either word.
echo 'import std.Arrays function main(){const b=Arrays.filled(3,7);let i=0;while(i<4){Arrays.swap(b,0,i);i+=1;}}' > invalid.am
reject 'index out of bounds: 3' run invalid.am
am test "$root/tests/native-regions.am"
am test "$root/tests/native-functions.am"
am test "$root/tests/native-text.am"
am test "$root/tests/native-records.am"
am test "$root/tests/native-build.am"
am test "$root/tests/language.am"
# Counting loops with break, continue and bits are native. Only the twins that
# hide their types stay checked.
am loops "$root/tests/language.am" > language.loops
start=$(grep -n '^function churn(' "$root/tests/language.am" | cut -d: -f1)
[ "$(awk -F: -v a="$start" '$2>a && $2<a+13 && /: native integer loop$/' language.loops | wc -l)" = 2 ]
# Operators on values whose types are only known at run time.
if command -v node >/dev/null 2>&1; then
    am run "$root/tests/operators.am" > operators.native
    node "$root/am.cjs" run "$root/tests/operators.am" > operators.node
    cmp operators.native operators.node
fi
# A helper is as native as the loop that calls it. Its failures come from the
# checked code: after the first write, before it, and at the recursion limit.
echo 'function mix(x:int,i:int):int{return (x*31+i)%1009;}function main(){let x=1;let i=0;while(i<9){x=mix(x,i);i+=1;}print(x);}' > helper.am
native ./third helper.am x64 > helper.obj
awk '/^:fn_/ { active=($0==":fn_main") } active && /^@fn_mix$/ { calls++ } END { exit calls!=1 }' helper.obj
echo 'import std.Arrays function step(b:IntBuffer,i:int):void{b[0]+=1;b[i]=5;b[1]+=1;}function main(){const b=Arrays.filled(4,0);let i=2;while(i<9){step(b,i);i+=1;}}' > invalid.am
reject 'index out of bounds: 4' run invalid.am
echo 'function f(n:int):int requires(n>0){return n;}function main(){let i=3;let s=0;while(i>-3){s+=f(i);i-=1;}print(s);}' > invalid.am
reject 'f failed requires #1' run invalid.am
echo 'function f(n:int):int ensures(result<4){return n+1;}function main(){let i=0;let s=0;while(i<9){s+=f(i);i+=1;}print(s);}' > invalid.am
reject 'f failed ensures #1' run invalid.am
# Continuing a writer in checked code must leave the range checks intact.
echo 'import std.Arrays function zero(b:IntBuffer,x:int):int{b[0]+=1;return x*0;}function main(){const b=Arrays.filled(1,0);let i=-1;let s=94906267;while(i<1){let z=zero(b,i);s=s*s;i+=1;}print(s);}' > invalid.am
reject 'safe range' run invalid.am
echo 'function down(n:int):int{if(n==0){return 0;}return 1+down(n-1);}function main(){print(down(8000));print(down(9000));}' > invalid.am
reject 'recursion limit exceeded' run invalid.am
echo 'import std.Arrays function a(b:IntBuffer,n:int):int{b[0]=0*-1;const v=b[0];return c(b,n+1)+v;}function c(b:IntBuffer,n:int):int{return a(b,n);}function main(){print(a(Arrays.filled(2,0),0));}' > invalid.am
reject 'recursion limit exceeded' run invalid.am
# Building a string stays native, checks its pieces and keeps the range checks.
native ./third "$root/benchmarks/build.am" x64 "$sdk/std/index" > build.obj
for fn in letters escaped; do
    awk -v fn=":fn_$fn" '/^:fn_/ { active=($0==fn) }
        active && /^@rt_append_unit$/ { count++ } END { exit count==0 }' build.obj
done
# The runtime call loses the range bounds in r8 and r9. Wrong bounds can still
# fail safely, so look for the code that loads them again.
awk '/^@rt_append_unit$/ { left=8 } /^49b8ffffffffffff1f0049b9feffffffffff3f00$/ { left=0 }
    left>0 && --left==0 { lost=1 } END { exit lost }' build.obj
if am loops "$root/benchmarks/build.am" | grep 'checked loop'; then exit 1; fi
am run "$root/benchmarks/build.am" 2000 | sed 's/ [0-9]* us//' > build.native
if command -v node >/dev/null 2>&1; then
    node "$root/am.cjs" run "$root/benchmarks/build.am" 2000 | sed 's/ [0-9]* us//' > build.node
    cmp build.native build.node
fi
echo 'function main(){let s="";let t="ab";let i=0;while(i<4){s=s+"<"+t[i]+">";i+=1;}print(s);}' > invalid.am
reject 'index out of bounds: 2' run invalid.am
echo 'function main(){let s="";let n=94906267;let i=0;while(i<4){s+="x";n=n*n;i+=1;}print(n);}' > invalid.am
reject 'safe range' run invalid.am
echo 'function main(){let s="";let n=9007199254740985;let i=0;while(i<9){s=s+text(n)+",";n+=1;i+=1;}print(n);}' > invalid.am
reject 'safe range' run invalid.am
echo 'function f(x){return x;}function main(){let s:string="a";s=s+"b"+f(1);print(s);}' > invalid.am
reject 'expected string' run invalid.am
# Both spatial implementations append natively, as does Arrays.filled. The
# contact loop in Collisions.settle reads record fields and swaps natively. The
# lowering gives settle the fields of its record in place of the record.
native ./third "$root/examples/arena/collide.am" x64 "$sdk/std/index" > collide.obj
for fn in 'std$Spatial$allPairs' 'std$Spatial$gridPairs' 'std$Arrays$filled'; do
    awk -v fn=":fn_$fn" '/^:fn_/ { active=($0==fn) }
        active && /^@rt_append_word$/ { count++ } END { exit count==0 }' collide.obj
done
awk '/^:fn_/ { active=($0==":fn_settle$open") } active && /^@rt_view_i64$/ { count++ } END { exit count==0 }' collide.obj
settle=$(grep -n 'while (k < len(pairs))' "$root/examples/arena/Collisions.am" | cut -d: -f1)
am loops "$root/examples/arena/collide.am" | grep -F "Collisions.am:$settle:5: native integer loop" >/dev/null
# Conditions with && || ! and buffer writes inside if statements stay native.
# The town's pay, shopping, midnight and restocking loops are the regression workload.
native ./third "$root/examples/town/Town.am" x64 "$sdk/std/index" > town.obj
for fn in pay shop longWaits; do
    awk -v fn=":fn_$fn" '/^:fn_/ { active=($0==fn) }
        active && /^@rt_view_i64$/ { count++ } END { exit count==0 }' town.obj
done
am loops "$root/examples/town/Town.am" > town.loops
[ "$(grep -c ': native integer loop' town.loops)" = 5 ]
[ "$(am run "$root/examples/town/Town.am" | sed -n 2p)" = 'Meals sold per day [29488,29800,29519,29292,29077,28792,28779]' ]
# Each rejected shape names its first reason, and the report is not an error.
cat > explain.am <<'EOF'
import std.Arrays
function a(n:int):int{let i=0;while(i<n){print(i);i+=1;}return i;}
function b(n:int):int{let s=0;let i=0;while(i<n){if(i>1){let t=i;s+=t;}i+=1;}return s;}
function c(n:int):int{let s=0;let i=0;while(i<n){s=s+i/2;i+=1;}return s;}
function d(n:int):int{const x=Arrays.filled(9,0);let i=0;while(i<n){x[0]=1;x[1]=1;x[2]=1;x[3]=1;x[4]=1;x[5]=1;x[6]=1;x[7]=1;x[8]=1;i+=1;}return i;}
function e(n:int):int{let go=true;let i=0;while(go){i+=1;if(i>=n){go=false;}}return i;}
function f(n:int):int{let s=0;let i=0;while(i<n&&!(s>9||i==7)){s+=i;i+=1;}return s;}
function g(n:int):int{const x=Arrays.ints();let i=0;while(i<n){Arrays.appendInt(x,len(x));i+=1;}return len(x);}
function h(xs:Array<int>):int{let s=0;let i=0;while(i<len(xs)){for(const v of xs){s+=v;}i+=1;}return s;}
function k(n:int):int{let i=0;while(i<n){let j=0;while(j<i){j+=1;}i+=1;if(i>5){return i;}}return i;}
function main(){print(a(1)+b(3)+c(1)+d(1)+e(2)+f(9)+g(3)+h([1,2])+k(9));}
record P(xs:IntBuffer,w:int); function m(p:P):int{let i=1;while(i<len(p.xs)){if(abs(p.xs[i-1])>p.w){Arrays.swap(p.xs,i-1,i);}i+=1;}return i;}
EOF
am loops explain.am > explain.out
grep -Fx 'explain.am:2:31: checked loop: calls print' explain.out >/dev/null
grep -Fx 'explain.am:3:39: native integer loop' explain.out >/dev/null
grep -Fx 'explain.am:4:39: native integer loop' explain.out >/dev/null
grep -Fx 'explain.am:5:58: native integer loop' explain.out >/dev/null
grep -Fx 'explain.am:6:43: native integer loop' explain.out >/dev/null
grep -Fx 'explain.am:7:39: native integer loop' explain.out >/dev/null
grep -Fx 'explain.am:8:53: native integer loop' explain.out >/dev/null
grep -Fx 'explain.am:9:47: checked loop: contains a nested for loop' explain.out >/dev/null
grep -Fx 'explain.am:9:64: native integer loop' explain.out >/dev/null
grep -Fx 'explain.am:10:31: native integer loop, except a branch that contains a return statement' explain.out >/dev/null
grep -Fx 'explain.am:10:50: native integer loop' explain.out >/dev/null
grep -Fx 'explain.am:12:59: native integer loop' explain.out >/dev/null
[ "$(am run explain.am)" = '0
31' ]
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
# Cross the old one MiB limit separately with instructions and with a
# relocated constant. A jump over the padding exercises a long relocation.
{
    printf 'AM64-1\ne9\n@done\n'
    awk 'BEGIN {for (i=0;i<65537;i++) print "90909090909090909090909090909090"}'
    printf ':done\nc3\n'
} > large.obj
am --link large.obj large
native ./large
{
    printf 'AM64-1\nc3\n&'
    head -c 1048577 /dev/zero | tr '\000' a
    printf '\n'
} > constant.obj
am --link constant.obj constant
native ./constant
printf 'AM64-1\nc3\n' > tiny.obj
am --link tiny.obj tiny
native ./tiny
test "$(( $(wc -c <constant) - $(wc -c <tiny) ))" -eq 1048582
# Damage only the temporary SDK and verify that no output is published.
printf 'BAD!' | dd of="second generation/runtime.elf" conv=notrunc 2>/dev/null
reject 'invalid runtime ELF' --link tiny.obj rejected
[ ! -e rejected ]
echo 'Boundary cases and rejection tests passed'
