"""Differential fuzzer: random integer/buffer loops on Node and the Linux SDK must agree.

Usage: python3 tests/fuzz-regions.py SDK/am FIRST_SEED END_SEED OUTPUT_DIR
Each seed is one source file with 25 programs. Failing seeds stay in OUTPUT_DIR.
"""
import random, subprocess, sys, os, collections, concurrent.futures as cf
SDK=sys.argv[1]; AM=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','am.cjs'); OUT=sys.argv[4]
M=9007199254740991
class G:
    def __init__(s,r): s.r=r; s.n=0; s.ctr=[]; s.depth=0
    def lit(s):
        r=s.r
        return str(r.choice([0,1,2,3,5,7,10,97,1000003,4294967295,2147483648]) if r.random()<.9 else r.randint(0,4294967295))
    def rd(s):  # variable-ish
        r=s.r; k=r.random()
        if k<.55: return r.choice(s.vars)
        if k<.7: return r.choice(s.ctr) if s.ctr else r.choice(s.vars)
        if k<.76: return 'p.w'
        if k<.82: return 'len(%s)'%r.choice(['a','b','xs','p.f'])
        return '%s[%s]'%(r.choice(['a','b','xs','p.f']),s.idx())
    def idx(s):
        r=s.r
        if s.ctr and r.random()<.75: 
            c=r.choice(s.ctr); return r.choice([c,c,'%s %% 4'%c,'len(a) - 1 - %s'%c])
        return r.choice(['0','1','2','3'] if r.random()<.93 else ['i0','9','-1'])
    def ex(s,d=0):
        r=s.r; k=r.random()
        if d>2 or k<.25: return s.lit() if r.random()<.4 else s.rd()
        if k<.32: return '(-%s)'%s.ex(d+1)
        if k<.55: return '(%s %% %s)'%(s.ex(d+1), r.choice(['7','1000003','97',s.rd(),'(-5)']))
        return '((%s %s %s) %% %s)'%(s.ex(d+1),r.choice('++--*'),s.ex(d+1),r.choice(['97','1009'])) if r.random()<.6 else '(%s %s %s)'%(s.ex(d+1),r.choice('++--*'),s.ex(d+1))
    def cond(s,d=0):
        r=s.r;k=r.random()
        if d<2 and k<.3: return '(%s %s %s)'%(s.cond(d+1),r.choice(['&&','||']),s.cond(d+1))
        if d<2 and k<.4: return '!(%s)'%s.cond(d+1)
        a,b=s.ex(1),s.ex(1)
        if r.random()<.2: a='abs(%s)'%a
        return '%s %s %s'%(a,r.choice(['<','<=','>','>=','==','!=']),b)
    def fresh(s): s.n+=1; return 'v%d'%s.n
    def st(s,ind):
        r=s.r;k=r.random();p='    '*ind
        if k<.28:
            return ['%s%s = %s;'%(p,r.choice(s.outer),s.ex())]
        if k<.36: return ['%s%s %s %s;'%(p,r.choice(s.outer),r.choice(['+=','-=','*=','%=']),s.ex(1))]
        if k<.52: return ['%s%s[%s] %s %s;'%(p,r.choice(['a','b','p.f']),s.idx(),r.choice(['=','=','+=','-=','%=']),s.ex(1))]
        if k<.58: return ['%sArrays.swap(%s, %s, %s);'%(p,r.choice(['a','b','p.f']),s.idx(),s.idx())]
        if k<.64: return ['%sArrays.appendInt(%s, %s);'%(p,r.choice(['o','o','o','al']) ,s.ex(1))]
        if k<.74:
            v=s.fresh(); kind=r.random()
            if kind<.4: e='%s: int = %s'%(v,s.ex())
            elif kind<.6: d=r.choice(['3','(-2)',s.rd()]); e='%s: int = (%s * %s) / %s'%(v,s.rd(),d,d)
            elif kind<.8: e='%s: uint = %s'%(v,r.choice(['abs(%s)'%s.ex(1),'(%s %% 9) * (%s %% 9)'%(s.rd(),s.rd())]))
            else: e='%s: int = abs(%s)'%(v,s.ex(1))
            s.vars.append(v); s.scope[-1].append(v)
            return ['%sconst %s;'%(p,e)]
        if k<.9 or s.depth>=2:
            out=['%sif (%s) {'%(p,s.cond())]+s.block(ind+1,r.randint(1,2))
            if r.random()<.5: out+=['%s} else {'%p]+s.block(ind+1,r.randint(1,2))
            return out+[p+'}']
        return s.loop(ind,s.depth>0)
    def block(s,ind,n):
        s.scope.append([]); out=[]
        for _ in range(n): out+=s.st(ind)
        for v in s.scope.pop(): s.vars.remove(v)
        return out
    def loop(s,ind,nested):
        p='    '*ind; s.n+=1; c='i%d'%s.n; s.depth+=1
        if s.r.random()<.2 and not nested:
            v=s.fresh(); s.vars.append(v)
            out=['%sfor (const %s of xs) {'%(p,v)]+s.block(ind+1,s.r.randint(1,4))+[p+'}']
            s.vars.remove(v)
        else:
            s.ctr.append(c)
            lim=s.r.choice(['4','6','len(xs)','4','5'])
            out=['%slet %s = 0;'%(p,c),'%swhile (%s < %s) {'%(p,c,lim)]+s.block(ind+1,s.r.randint(1,4))+['%s    %s += 1;'%(p,c),p+'}']
            s.ctr.remove(c)
        s.depth-=1
        return out
    def fn(s,k):
        s.outer=['x','y','u']; s.vars=['x','y','u']; s.scope=[[]]; s.ctr=[]
        r=s.r
        val=(lambda: r.randint(-9,30)) if r.random()<.6 else lambda: r.choice([0,1,-1,2,-3,7,12,-40,M,-M,M-1,3037000499,-94906267,1<<31])
        vals=lambda n:'['+', '.join(str(val()) for _ in range(n))+']'
        o=['function f%d(): void {'%k,'    let x: int = %d; let y: int = %d; let u: int = %d; const i0 = 2;'%(val(),val(),val())]
        o+=['    const a = Arrays.ints(); for (const q of [%s]) { Arrays.appendInt(a, q); }'%vals(4)[1:-1]]
        o+=['    const b = %s;'%r.choice(['a','Arrays.filled(5, 1)','Arrays.filled(4, -2)']),'    const o = Arrays.ints();','    const al = %s;'%r.choice(['a','b','o','Arrays.ints()'])]
        o+=['    const p = P(%s, %d);'%(r.choice(['a','b','Arrays.filled(4, 3)']),val()),'    const xs: Array<int> = %s;'%vals(r.choice([3,4,5]))]
        for _ in range(r.randint(1,2)): o+=s.loop(1,False)
        o+=['    print(x); print(1 / x); print(y); print(1 / y); print(u); print(1 / u);']
        for b in ['a','b','o','p.f']: 
            o+=['    { ' if 0 else '    show(%s);'%b]
        return '\n'.join(o+['}'])
def prog(seed,n):
    r=random.Random(seed); g=G(r)
    s='import std.Arrays\nrecord P(f: IntBuffer, w: int);\nfunction show(z: IntBuffer): void { print(encode(Arrays.toInts(z))); for (const q of Arrays.toInts(z)) { if (q == 0) { print(1 / q); } } }\n'
    s+='\n'.join(g.fn(k) for k in range(n))
    s+='\nfunction main() {\n    const w = arg(0);\n'+'\n'.join('    if (w == "%d") { f%d(); }'%(k,k) for k in range(n))+'\n}\n'
    return s
def sh(c):
    try:
        q=subprocess.run(c,capture_output=True,text=True,timeout=10); return q.returncode,q.stdout,q.stderr
    except subprocess.TimeoutExpired: return 'timeout','',''
def norm(e): 
    e=e.strip(); 
    return e
def case(seed,n=25):
    d=OUT; os.makedirs(d,exist_ok=True)
    f=f'{d}/{seed}.am'; open(f,'w').write(prog(seed,n))
    for x in (f'{d}/{seed}.cjs',f'{d}/{seed}.bin'):
        if os.path.exists(x): os.remove(x)
    a=sh(['node',AM,'build',f,f'{d}/{seed}.cjs']); b=sh([SDK,'build',f,f'{d}/{seed}.bin'])
    c=collections.Counter(); bad=[]
    if a[0] or b[0]:
        return collections.Counter({'build-fail-node' if a[0] else 'build-fail-native-only':1}),[(seed,'build',a[2][-300:],b[2][-300:])]
    lo=sh([SDK,'loops',f])[1]; c['native loops']+=lo.count('native integer loop'); c['report']=0
    for k in range(n):
        x=sh(['node',f'{d}/{seed}.cjs',str(k)]); y=sh([f'{d}/{seed}.bin',str(k)])
        c['ok' if x[0]==0 else 'err']+=1
        if x[0]!=y[0] or x[1]!=y[1]: bad.append((seed,k,x,y)); c['MISMATCH']+=1
        elif norm(x[2])!=norm(y[2]): c['same failure, different message']+=1
    if not bad:
        for x in ('am','cjs','bin'): os.remove(f'{d}/{seed}.{x}')
    return c,bad
if __name__=='__main__':
    a,b=int(sys.argv[2]),int(sys.argv[3]); T=collections.Counter(); B=[]
    with cf.ThreadPoolExecutor(3) as ex:
        for c,bad in ex.map(case,range(a,b)): T+=c; B+=bad
    for k,v in T.most_common(): print(v,k)
    for x in B[:12]: print(x)
    sys.exit(bool(B))
