"""Differential fuzzer: random native loops and functions on Node and the Linux SDK must agree.

Usage: python3 tests/fuzz-regions.py SDK/am FIRST_SEED END_SEED OUTPUT_DIR
Each seed is one source file with 25 programs. Failing seeds stay in OUTPUT_DIR.
A mistake in the lowering pass gives both targets the same wrong answer. So Node
also runs each program with its struct written as an immutable record, which the
compiler never splits into fields. The answers must be the same.
"""
import random, subprocess, sys, os, collections, concurrent.futures as cf
SDK=sys.argv[1]; AM=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','am.cjs'); OUT=sys.argv[4]
M=9007199254740991
class G:
    def __init__(s,r): s.r=r; s.n=0; s.ctr=[]; s.depth=0; s.calls=[]; s.writers=[]; s.reals=[]; s.flags=[]; s.bufs=['a','b','p.f']; s.pure=False; s.texts=['s0','s1']; s.jumps=[]; s.whole=False; s.focus=False
    # A field of a struct changes in place, and one of a record with the record.
    def part(s,p,place,f,op,e):
        if not s.whole: return ['%s%s.%s %s %s;'%(p,place,f,op,e)]
        new=e if op=='=' else '%s.%s %s %s'%(place,f,op[0],e)
        return ['%s%s = Vec2(%s);'%(p,place,'%s, %s.y'%(new,place) if f=='x' else '%s.x, %s'%(place,new))]
    def alike(s,a,b,op): return '%s %s %s'%(a,op,b) if not s.whole else ('' if op=='==' else '!')+'alike(%s, %s)'%(a,b)
    # Structs, lists of numbers, structs and booleans, and enums with data. The
    # function tame keeps numbers finite, because fields and lists need that.
    # An index of a list, nearly always one that exists.
    def spot(s,name):
        r=s.r;k=r.random()
        if k<.45 and s.ctr: return '%s %% len(%s)'%(r.choice(s.ctr),name)
        if k<.6: return 'abs(%s) %% len(%s)'%(r.choice(s.outer),name)
        if k<.75: return 'len(%s) - 1'%name
        if k<.95: return r.choice(['0','1','2','3'])
        return s.idx()
    def cell(s,*names):
        name=s.r.choice(names); return '%s[%s]'%(name,s.spot(name))
    def vec(s,d=0):
        r=s.r;k=r.random()
        if d>1 or k<.35: return r.choice(['v','v','pj.at','pk.at',s.cell('vs'),s.cell('pk.vs')])
        if k<.5: return 'Vec2(tame(%s), tame(%s))'%(s.re(2),s.re(2))
        if k<.65: return '(%s %s %s)'%(s.vec(d+1),r.choice('+-'),s.vec(d+1))
        if k<.75: return '(%s * tame(%s))'%(s.vec(d+1),s.re(2))
        if k<.85: return '%s(%s)'%(r.choice(['turn','calm']),s.vec(d+1))
        if k<.93: return 'bend(%s, %s)'%(s.vec(d+1),s.ex(2))
        return '(%s ? %s : %s)'%(s.cond(1),s.vec(d+1),s.vec(d+1))
    def item(s):
        r=s.r
        return r.choice(['Item.None','Item.Count(%s)'%s.ex(1),'Item.Spot(%s, tame(%s))'%(s.vec(1),s.re(1)),'Item.Both(%s, %s, %s)'%(s.ex(2),s.cond(1),s.vec(1))])
    def lists(s,p):
        r=s.r;k=r.random(); vs=r.choice(['vs','vs','pk.vs']); rs=r.choice(['rs','rs','ra']); op=r.choice(['=','+=','-=','*='])
        if k<.1: return ['%s%s %s tame(%s);'%(p,s.cell(rs),r.choice(['=','=','+=']),s.re(1))]
        if k<.18: return ['%spush(%s, tame(%s));'%(p,rs,s.re(1))]
        if k<.26: return ['%sif (len(%s) > %d) { z = pop(%s); }'%(p,rs,r.choice([5,5,5,5,0]),rs)]
        if k<.36: return s.part(p,s.cell(vs),r.choice('xy'),op,'0.5' if op=='*=' else 'tame(%s)'%s.re(1))
        if k<.38: return ['%s%s = Vec2(renew(pk, %s), 1);'%(p,s.cell('pk.vs','pk.vs','vs'),s.ex(2))]
        if k<.39: return ['%spush(pk.vs, Vec2(1, renew(pk, %s)));'%(p,s.ex(2))]
        if k<.46: return ['%s%s %s %s;'%(p,s.cell(vs),r.choice(['=','=','+=','-=']),s.vec())]
        if k<.52: return ['%spush(%s, %s);'%(p,vs,s.vec())]
        if k<.57: return ['%sif (len(%s) > 5) { v = pop(%s); }'%(p,vs,vs)]
        if k<.65: return ['%sv %s %s;'%(p,r.choice(['=','=','+=','-=']),s.vec())]
        if k<.7: return s.part(p,r.choice(['v','v','pj.at','pk.at']),r.choice('xy'),r.choice(['=','=','+=']),'tame(%s)'%s.re(1))
        if k<.75: return ['%s%s %s %s;'%(p,r.choice(['pj.at','pk.at']),r.choice(['=','+=']),s.vec())]
        if k<.8: return ['%s%s = %s;'%(p,r.choice([s.cell('fl'),'g']),r.choice([s.cond(1),s.cell('fl')]))]
        if k<.83: return ['%spush(fl, %s);'%(p,s.cond(1))]
        if k<.9: return ['%s%s = %s;'%(p,r.choice(['it',s.cell('its')]),r.choice([s.item(),s.cell('its')]))]
        at=r.choice(['it',s.cell('its')])
        if k<.95: return ['%s%s = match (%s) { None => %s, Count(k1) => k1 %% 7, Spot(k2, k3) => floor(tame(k2.x + k3)) == 1 ? 1 : 0, Both(k1, k4, k2) => k4 ? k1 : %s };'%(p,r.choice(s.outer),at,s.ex(1),s.ex(1))]
        return ['%smatch (%s) { Count(k1) { x = k1; } Spot(k2, k3) { v += k2 * k3; } else { %s } }'%(p,at,s.lists('')[0])]
    def lit(s):
        r=s.r
        return str(r.choice([0,1,2,3,5,7,10,64]) if r.random()<.93 else r.choice([97,1000003,4294967295,2147483648,1073741824,9007199254740991]))
    def rd(s):  # variable-ish
        r=s.r; k=r.random()
        if s.focus=='bytes' and not s.pure and r.random()<.45: return s.bytes()
        if not s.pure and r.random()<(.4 if s.focus=='sized' else .05): return r.choice(['k8','k16','k32',s.cell('bs'),s.cell('ws'),s.cell('ws')])
        if k<.55: return r.choice(s.vars)
        if k<.7: return r.choice(s.ctr) if s.ctr else r.choice(s.vars)
        if not s.pure and k<.74: return s.bytes()
        if not s.pure and k<.78: return r.choice(['p.w','m.h','n.h','m.u','n.k','both(n, x)'])
        if k<.76: return s.lit()
        if not s.bufs: return s.lit()
        if s.pure: return 'len(%s)'%r.choice(s.bufs) if k<.82 else '%s[%s]'%(r.choice(s.bufs),s.idx())
        if k<.82: return 'len(%s)'%r.choice(['a','b','xs','p.f'])
        return '%s[%s]'%(r.choice(['a','b','xs','p.f']),s.idx())
    # Numbers with a size of their own. A value that does not fit stops both.
    def sized(s,p):
        r=s.r;k=r.random(); ty,low,high=r.choice([('k8',0,255),('k16',-32768,32767),('k32',-2147483648,2147483647)])
        value=r.choice(['%s & %d'%(s.ex(1),min(high,65535)),'%s %% %d'%(s.ex(1),high),'%s %% %d'%(s.rd(),high),str(r.choice([low,high,0]))]) if r.random()<.94 else s.ex(1)
        if ty=='k8' and '%' in value: value='abs(%s)'%value
        if k<.35: return ['%s%s = %s;'%(p,ty,value)]
        if k<.45: return ['%s%s %s %s;'%(p,ty,r.choice(['+=','-=','%=','&=']),r.choice(['1','3','7']))]
        if k<.65: return ['%s%s %s %s;'%(p,s.cell('ws'),r.choice(['=','=','+=']),'%s %% 1000003'%s.ex(1) if r.random()<.95 else s.ex(1))]
        if k<.75: return ['%spush(ws, %s %% 99);'%(p,s.ex(1))]
        if k<.8: return ['%sif (len(ws) > 5) { x = pop(ws); }'%p]
        if k<.92: return ['%skf %s tame(%s);'%(p,r.choice(['=','=','+=','*=']),s.re(1))]
        return ['%s%s = %s;'%(p,s.cell('fs'),r.choice(['kf','tame(%s)'%s.re(1)]))]
    # Bytes, where yc can share the memory of yb, and characters by number.
    def bytes(s):
        r=s.r; b=r.choice(['yb','yb','yc','yd.data']); i=r.choice([s.idx(),s.idx(),'%s %% 9'%s.idx(),str(r.randint(0,17))])
        i='abs(%s)'%i if '-' in i and r.random()<.9 else i
        if r.random()<.02: i='(%s - 2)'%s.idx()
        k=r.random()
        if k<.3: return '%s[%s]'%(b,i)
        if k<.36: return 'len(%s)'%b
        if k<.42: return 'stir(%s, abs(%s), %s)'%(b,s.rd() if s.depth<2 else '2','5')
        return '%s.%s(%s)'%(b,r.choice(['u8','u16','u32','i8','i16','i32','i32','u16be','u32be','i64']),i)
    def store(s,p):
        r=s.r; b=r.choice(['yb','yb','yc','yd.data']); i=r.choice([s.idx(),s.idx(),str(r.randint(0,17))]); i='abs(%s)'%i if '-' in i and r.random()<.9 else i
        if r.random()<.02: i='(%s - 2)'%s.idx()
        k=r.random()
        if k<.2: return ['%s%s[%s] = %s;'%(p,b,i,r.choice(['%s & 255'%s.ex(1),s.bytes(),str(r.randint(0,256))]))]
        if k<.27: return ['%s%s[%s] %s %s;'%(p,b,i,r.choice(['&=','|=','-=','%=']),r.choice(['3','40',s.rd()]))]
        if k<.4: return ['%s%s.%s(%s, tame(%s));'%(p,b,r.choice(['setF32','setF64']),i,s.re(1))]
        if k<.46: return ['%sstir(%s, abs(%s), %s);'%(p,b,s.rd(),s.ex(1))]
        kind,mask=r.choice([('U8','255'),('U16','65535'),('U32','4294967295'),('I8','127'),('I16','32767'),('I32','2147483647'),('U64','1048575'),('U16be','65535'),('U32be','4294967295')])
        value='(%s & %s)'%(s.ex(1),mask)
        if kind[0]=='I' and r.random()<.5: value='(-%s)'%value
        if r.random()<.06: value=s.ex(1)
        if r.random()<.1: kind,value='I64',s.ex(1)
        return ['%s%s.set%s(%s, %s);'%(p,b,kind,i,value)]
    def idx(s):
        r=s.r
        if s.ctr and r.random()<.75: 
            c=r.choice(s.ctr); return r.choice([c,c,'%s %% 4'%c,'len(%s) - 1 - %s'%(s.bufs[0],c)])
        return r.choice(['0','1','2','3'] if r.random()<.93 else ['3 - 1','9','-1'])
    def ex(s,d=0):
        r=s.r; k=r.random()
        if d>2 or k<.25: return s.lit() if r.random()<.4 else s.rd()
        if k<.30: return '(-%s)'%s.ex(d+1)
        if k<.35: return 'whole(%s(%s, %s))'%(r.choice(['min','max']),s.ex(d+1),s.ex(d+1)) if s.calls else s.rd()
        if k<.41 and s.calls: return s.call(d+1)
        if k<.44: return '(%s ? %s : %s)'%(s.cond(1),s.ex(d+1),s.ex(d+1))
        if k<.51: return s.bits(d)
        if k<.55: return '(%s %% %s)'%(s.ex(d+1), r.choice(['2','8','7','1000003','97','(%s + 11)'%s.rd(),'(-5)']))
        return '((%s %s %s) %% %s)'%(s.ex(d+1),r.choice('++--*'),s.ex(d+1),r.choice(['97','1009'])) if r.random()<.85 else '(%s %s %s)'%(s.ex(d+1),r.choice('++--*'),s.ex(d+1))
    # A shift is checked like a product, and its count is sometimes out of range.
    def bits(s,d):
        r=s.r; k=r.random(); n=r.choice(['1','2','3','7','20','40','63']) if r.random()<.93 else r.choice(['64','(-1)','(%s %% 9)'%s.rd(),s.rd()])
        if k<.1: return '~%s'%s.ex(d+1)
        if k<.35: return '(%s >> %s)'%(s.ex(d+1),n)
        if k<.5: return '((%s & %s) << %s)'%(s.ex(d+1),r.choice(['7','255','65535']),r.choice(['0','1','3','8','30','36']))
        if k<.52: return '(%s << %s)'%(s.ex(d+1),n)
        return '(%s %s %s)'%(s.ex(d+1),r.choice(['&','&','|','xor']),s.ex(d+1))
    # Helpers take (int, int), (IntBuffer, int), (number) or (boolean, int).
    def call(s,d,want='int'):
        r=s.r; fs=[f for f in s.calls if f[2]==want]
        if not fs: return s.lit() if want=='int' else ('true' if want=='boolean' else '1.5')
        n,ps,_=r.choice(fs)
        def arg(p):
            if p=='int': return s.ex(d)
            if p=='uint': return 'abs(%s)'%s.ex(d)
            if p=='number': return s.re(d)
            if p=='boolean': return s.cond(d)
            return r.choice(s.bufs)
        return '%s(%s)'%(n,', '.join(arg(p) for p in ps))
    def re(s,d=0):
        r=s.r;k=r.random()
        if not s.pure and r.random()<.03: return '%s.%s(%s)'%(r.choice(['yb','yc']),r.choice(['f32','f64']),r.randint(0,9))
        if not s.pure and r.random()<(.3 if s.focus=='sized' else .03): return r.choice(['kf',s.cell('fs')])
        if not s.pure and r.random()<.12: return r.choice(['v.x','v.y','pj.at.x',s.cell('rs','ra'),s.cell('rs','ra'),s.cell('vs')+'.y',s.cell('pk.vs')+'.x','dot(v, %s)'%s.cell('vs'),'bend(v, %s).x'%s.rd()])
        if d>2 or k<.3: return r.choice(['0.5','1.25','3.0','1000000.5','0.0','NaN','inf']+(['z','z','z'] if 'z' in s.reals else [])+s.reals)
        if k<.45: return s.ex(d+1)
        if k<.55: return '%s(%s)'%(r.choice(['abs','floor','sqrt']),s.re(d+1))
        if k<.62: return '%s(%s, %s)'%(r.choice(['min','max']),s.re(d+1),s.re(d+1))
        if k<.68: return '(-%s)'%s.re(d+1)
        if k<.75 and s.calls: return s.call(d+1,'number')
        if k<.79: return '(%s ? %s : %s)'%(s.cond(1),s.re(d+1),s.re(d+1))
        return '(%s %s %s)'%(s.re(d+1),r.choice('+-*/%'),s.re(d+1))
    # A helper of each shape: one expression, branches, a loop, recursion.
    def helper(s,k):
        r=s.r; n='h%d'%k; ps=[r.choice(['int','int','uint','number','boolean','IntBuffer']) for _ in range(r.randint(1,3))]
        out=r.choice(['int','int','int','number','boolean','uint'])
        names=['q%d'%i for i in range(len(ps))]
        s.outer=[];s.scope=[[]];s.ctr=[];s.pure=True
        s.vars=[a for a,p in zip(names,ps) if p in('int','uint')] or ['3']
        s.reals=[a for a,p in zip(names,ps) if p=='number']; s.flags=[a for a,p in zip(names,ps) if p=='boolean']
        s.bufs=[a for a,p in zip(names,ps) if p=='IntBuffer']
        saved=s.calls
        if not s.bufs: s.calls=[f for f in saved if 'IntBuffer' not in f[1]]
        def value():
            if out=='int': return s.ex()
            if out=='uint': return 'abs(%s)'%s.ex(1)
            if out=='number': return s.re()
            return s.cond()
        o=['function %s(%s): %s'%(n,', '.join('%s: %s'%x for x in zip(names,ps)),out)]
        held=s.calls; s.calls=[]
        if r.random()<.15: o+=['    requires(%s)'%s.cond(1)]
        s.calls=held
        if r.random()<.15 and out!='boolean': o+=['    ensures(result %s 1000)'%r.choice(['<','!='])]
        o+=['{']; m=r.random()
        if m<.35: pass
        elif m<.6:
            for _ in range(r.randint(1,2)):
                o+=['    if (%s) { %sreturn %s; }'%(s.cond(),'print("cold"); ' if r.random()<.15 else '',value())]
        elif m<.8:
            s.outer=['acc']; s.vars=s.vars+['acc']; o+=['    let acc = %s;'%s.lit()]; s.depth=1
            o+=s.loop(1,True); s.depth=0
            if s.bufs and r.random()<.5: o+=['    for (const w of Arrays.toInts(%s)) { acc += w %% 5; }'%s.bufs[0]]
        elif ps[0]=='int':
            rest=['q%d'%i for i in range(1,len(ps))]
            step='%s(%s)'%(n,', '.join(['q0 - %d'%r.randint(1,3)]+rest))
            if out in('int','number'): o+=['    if (q0 > 0 && q0 < 12) { return %s %s %s; }'%(step,r.choice('+-*'),s.ex(1))]
            else: o+=['    if (q0 > 0 && q0 < 12) { return %s; }'%step]
        o+=['    return %s;'%value(),'}']
        s.calls=saved+[(n,ps,out)]; s.pure=False
        return '\n'.join(o)
    # Strings: texts holds s0, s1, t and t2, which grow, and constants declared in
    # a loop. c and d hold one character most of the time.
    def lit1(s): return s.r.choice(['"a"','"b"','"z"','"0"','"9"','" "','"\\n"','"\\""','"\\\\"','"_"'])
    def unit(s):
        r=s.r;k=r.random()
        if k<.55: return '%s[%s]'%(r.choice(['s0','s0','s1']+s.texts),s.idx() if r.random()<.6 else '(%s) %% 5'%s.ex(2))
        if k<.75: return r.choice(['c','d'])
        if k<.85: return 'pick(%s, %s)'%(r.choice(s.texts),s.idx())
        if k<.92: return 'sign(%s)'%r.choice(['65 + %s %% 26'%s.idx(),'abs(%s)'%s.rd(),'233','128512'])
        return s.lit1()
    def textual(s):
        r=s.r;k=r.random(); op=r.choice(['==','!=','==','!=','<','<=','>','>='])
        if k<.35: return '%s %s %s'%(s.unit(),op,s.unit())
        if k<.5: return 'contains(%s, %s)'%(r.choice(['"abz"','" \\t\\n"','""','"0123456789"']),s.unit())
        if k<.6: return '%s(%s)'%(r.choice(['small','vowel']),s.unit())
        if k<.7: return '%s %s %s'%(r.choice(s.texts),r.choice(['==','!=']),r.choice(['"abz"','""','"ab"','"a"','"0"']))
        if k<.78: return '%s %s %s'%(r.choice(s.texts),op,r.choice([s.lit1(),'c','""']))
        if k<.86: return '%s %s %s'%(s.lit1(),op,r.choice(['s0','c','s1[0]','t']))
        if k<.93: return 'Text.codeUnit(%s, abs(%s)) > %d'%(r.choice(s.texts),s.idx(),r.choice([48,97,300]))
        if k<.97: return 'len(%s) %s %d'%(r.choice(s.texts),op,r.randint(0,9))
        return 'grade(%s) > %d'%(r.choice([s.unit()]+s.texts),r.randint(0,4))
    # Pieces of a longer string, and statements that build one. A string that
    # joins itself is kept short, so that nested loops cannot make it explode.
    def piece(s):
        r=s.r;k=r.random()
        if k<.3: return s.unit()
        if k<.45: return r.choice(['""','"ab"','"é\\n"','"\\"-"','"x"'])
        if k<.6: return 'text(%s)'%r.choice([s.ex(1),s.ex(1),s.re(1),s.cond(1)])
        if k<.85: return 'slice(%s, %s, %s)'%(r.choice(s.texts),s.ex(2),s.ex(2))
        return r.choice(['s0','s1'])
    def build(s,p):
        r=s.r;k=r.random(); v=r.choice(['t','t','t2'])
        some=lambda: ' + '.join(s.piece() for _ in range(r.randint(1,3)))
        if k<.45: return ['%s%s %s;'%(p,v,r.choice(['+= %s','= '+v+' + %s'])%some())]
        if k<.55: return ['%s%s = %s;'%(p,v,r.choice(['""','"abz"','slice(%s, 1, len(%s))'%(v,v),s.piece(),'t','t2']))]
        if k<.65: return ['%sif (len(%s) < 40) { %s = %s; }'%(p,v,v,r.choice(['%s + %s'%(v,v),'%s + %s'%(s.piece(),v),'%s + "/" + t + t2'%v,'t + t2']))]
        if k<.85: return ['%sArrays.appendString(w, %s);'%(p,r.choice(['t','t2',some(),some()]))]
        n=s.fresh(); line='%sconst %s: string = %s;'%(p,n,r.choice(['slice(%s, %s, %s)'%(r.choice(['s0','t','t2']),s.ex(2),s.ex(2)),some(),'"" + '+some()]))
        s.scope[-1].append(n); s.texts.append(n)
        return [line]
    # Helpers that write, and helpers that take a record. A failed check inside
    # a writer must not repeat or lose a write.
    def writer(s,k):
        r=s.r; n='w%d'%k; out=r.choice(['void','void','int','int','number','boolean','uint'])
        s.pure=True; s.scope=[[]]; s.ctr=[]; s.depth=1; s.reals=[]; s.flags=[]; s.outer=['acc']; s.vars=['q1','q2','acc']
        if r.random()<.25:
            s.bufs=['p.f']; s.outer=[]; s.vars=['q1','q2']
            i=r.choice(['q1','q1 % 4','abs(q2) % 3'])
            if out=='int': body='return %s;'%r.choice(['p.f[%s] * p.w'%i,'p.f[%s] + q2'%i,s.ex(1)])
            else: out='void'; body=r.choice(['p.f[%s] = %s;'%(i,s.ex(1)),'p.f[%s] += %s;'%(i,s.ex(1)),'Arrays.swap(p.f, %s, 1);'%i])
            s.writers.append((n,'P',out)); s.pure=False
            return 'function %s(p: P, q1: int, q2: int): %s { %s }'%(n,out,body)
        s.bufs=['b0','b1']; ps=['b0: IntBuffer','b1: IntBuffer','q1: int','q2: int']
        o=['function %s(%s): %s {'%(n,', '.join(ps),out),'    let acc = %s;'%s.lit()]
        def stores(ind,count):
            out=[]
            for _ in range(count):
                j=r.random(); p='    '*ind
                if j<.35: out+=['%s%s[%s] %s %s;'%(p,r.choice(s.bufs),s.idx(),r.choice(['=','+=','-=']),s.ex(1))]
                elif j<.45: out+=['%sArrays.swap(%s, %s, %s);'%(p,r.choice(s.bufs),s.idx(),s.idx())]
                elif j<.6: out+=['%sacc = %s;'%(p,s.ex(1))]
                elif j<.72 and s.writers: out+=[p+s.write()]
                elif j<.88: out+=['%sif (%s) {'%(p,s.cond())]+stores(ind+1,r.randint(1,2))+[p+'}']
                elif ind<3:
                    s.n+=1; c='i%d'%s.n; s.ctr.append(c)
                    out+=['%slet %s = 0;'%(p,c),'%swhile (%s < 3) {'%(p,c)]+stores(ind+1,2)+['%s    %s += 1;'%(p,c),p+'}']
                    s.ctr.remove(c)
            return out
        o+=stores(1,r.randint(2,4))
        if out=='void':
            if r.random()<.3: o+=['    if (%s) { return; }'%s.cond(),'    b0[1] += 1;']
        elif out=='int' and any(w[2]=='int' and w[1]=='B' for w in s.writers) and r.random()<.3:
            o+=['    return %s(b1, b0, q2, acc);'%r.choice([w[0] for w in s.writers if w[2]=='int' and w[1]=='B'])]
        else: o+=['    return %s;'%{'int':s.ex(1),'uint':'abs(%s)'%s.ex(1),'number':s.re(1),'boolean':s.cond(1)}[out]]
        s.writers.append((n,'B',out)); s.pure=False; s.depth=0
        return '\n'.join(o+['}'])
    def write(s):
        r=s.r
        ws=[w for w in s.writers if w[1]=='B' or not s.pure]
        if not ws: return 'acc += 1;' if s.pure else 'x += 1;'
        n,shape,out=r.choice(ws)
        first='p' if shape=='P' else '%s, %s'%(r.choice(s.bufs),r.choice(s.bufs))
        call='%s(%s, %s, %s)'%(n,first,s.ex(2),s.ex(2))
        k=r.random()
        if out=='void' or k<.3: return call+';'
        if out in('int','uint') and k<.8: return '%s = %s;'%(r.choice(s.outer),call)
        if out=='number' and not s.pure and k<.8: return 'z = %s;'%call
        if out=='boolean' and not s.pure and k<.8: return 'g = %s;'%call
        s.n+=1
        return 'const v%d = %s;'%(s.n,call)
    def cond(s,d=0):
        r=s.r;k=r.random()
        if d<2 and k<.3: return '(%s %s %s)'%(s.cond(d+1),r.choice(['&&','||']),s.cond(d+1))
        if d<2 and k<.4: return '!(%s)'%s.cond(d+1)
        if not s.pure and r.random()<.2: return s.textual()
        if r.random()<.12 and s.calls: return s.call(1,'boolean')
        if not s.pure and r.random()<.06: return r.choice([s.cell('fl'),s.alike('v',s.cell('vs'),'=='),s.alike('v','pj.at','!='),'len(rs) > len(vs)'])
        if r.random()<.1 and s.flags: return r.choice(s.flags+([] if s.pure else ['m.b','n.b']))
        if r.random()<.12: return '%s %s %s'%(s.re(1),r.choice(['<','<=','>','>=','==','!=']),s.re(1))
        a,b=s.ex(1),s.ex(1)
        if r.random()<.2: a='abs(%s)'%a
        return '%s %s %s'%(a,r.choice(['<','<=','>','>=','==','!=']),b)
    def fresh(s): s.n+=1; return 'v%d'%s.n
    def st(s,ind):
        r=s.r;k=r.random();p='    '*ind
        if s.pure and .36<=k<.64: k*=.5
        # continue would skip the last line of a while loop, which counts.
        if s.jumps and r.random()<.07: return ['%sif (%s) { %s%s; }'%(p,s.cond(),'%s = %s; '%(r.choice(s.outer),s.ex(1)) if r.random()<.4 else '',r.choice(['break']+(['continue']*2 if s.jumps[-1] else [])))]
        if r.random()<.03: return [p+'{']+s.block(ind+1,2)+[p+'}']
        if not s.pure and r.random()<(.65 if s.focus=='lists' else .18): return s.lists(p)
        if not s.pure and r.random()<(.6 if s.focus=='bytes' else .1): return s.store(p)
        if not s.pure and r.random()<(.6 if s.focus=='sized' else .06): return s.sized(p)
        if not s.pure and r.random()<.14: return [p+s.write()]
        if not s.pure and r.random()<.12:
            a=r.choice(['m','n'])
            return [p+r.choice(['%s.h = %s;'%(a,s.ex(1)),'%s.h += %s;'%(a,s.ex(1)),'%s.r = %s;'%(a,s.re(1)),'%s.r -= %s;'%(a,s.re(1)),'%s.b = %s;'%(a,s.cond(1)),'%s.u = abs(%s);'%(a,s.ex(1)),'hit(%s, %s);'%(a,s.ex(1)),'%s.h = %s * 0;'%(a,s.rd())])]
        if not s.pure and r.random()<.16: return s.build(p)
        if not s.pure and r.random()<.04:
            return ['%sx = %s;'%(p,r.choice(['grade(%s)'%s.unit(),'Text.codeUnit(s0, 0)','len(s1)','mark(a, %s, s0)'%s.unit(),'mark(b, s1, %s)'%s.unit()]))]
        if not s.pure and r.random()<.1:
            j=r.random()
            if j<.5: return ['%sz = %s;'%(p,s.re())]
            if j<.62: return ['%sg = %s;'%(p,s.cond())]
            if j<.75: return ['%s%s = %s;'%(p,r.choice(['c','d']),s.unit())]
            if ind>2 and s.colds>0:
                s.colds-=1
                return ['%s%s'%(p,r.choice(['print("cold");','Arrays.appendInt(a, 5);','print(text(x) + "!");','if (x % 3 != 1) { return; }'] ))]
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
        for v in s.scope.pop(): (s.vars if v in s.vars else s.texts).remove(v)
        return out
    def loop(s,ind,nested):
        p='    '*ind; s.n+=1; c='i%d'%s.n; s.depth+=1
        if s.r.random()<.12 and not nested and not s.pure:
            out=['%sfor (const c%d of %s) {'%(p,s.n,s.r.choice(s.texts)),'%s    if (c%d %s %s) { y += 1; }'%(p,s.n,s.r.choice(['==','<','!=']),s.unit()),'%s    %s = c%d;'%(p,s.r.choice(['c','d']),s.n)]+s.block(ind+1,s.r.randint(1,3))+[p+'}']
        elif s.r.random()<.2 and not nested and not s.pure:
            v=s.fresh(); s.vars.append(v)
            s.jumps.append(True)
            out=['%sfor (const %s of xs) {'%(p,v)]+s.block(ind+1,s.r.randint(1,4))+[p+'}']
            s.jumps.pop()
            s.vars.remove(v)
        else:
            s.ctr.append(c)
            lim=s.r.choice(['4','6','4' if s.pure else 'len(xs)','4','5'])
            if s.r.random()<.5:
                s.jumps.append(True); head='let %s = 0'%c; step='%s += 1'%c
                if s.r.random()<.3: step+=', %s += %s'%(s.outer[0],s.ex(1))
                out=['%sfor (%s; %s < %s; %s) {'%(p,head,c,lim,step)]+s.block(ind+1,s.r.randint(1,4))+[p+'}']
            else:
                s.jumps.append(False)
                out=['%slet %s = 0;'%(p,c),'%swhile (%s < %s) {'%(p,c,lim)]+s.block(ind+1,s.r.randint(1,4))+['%s    %s += 1;'%(p,c),p+'}']
            s.jumps.pop()
            s.ctr.remove(c)
        s.depth-=1
        return out
    def fn(s,k):
        s.focus=s.r.choice(['lists','lists','bytes','bytes','sized','sized','']); s.outer=['x','y','u']; s.vars=['x','y','u']; s.scope=[[]]; s.ctr=[]; s.bufs=['a','b','p.f']; s.reals=['z','m.r','n.r']; s.flags=['g']; s.pure=False; s.depth=0; s.colds=2; s.texts=['s0','s1','t','t2']
        r=s.r
        val=(lambda: r.randint(-9,30)) if r.random()<.8 else lambda: r.choice([0,1,-1,2,-3,7,12,-40,M,-M,M-1,3037000499,-94906267,1<<31])
        vals=lambda n:'['+', '.join(str(val()) for _ in range(n))+']'
        o=['function f%d(): void {'%k,'    let x: int = %d; let y: int = %d; let u: int = %d; let z: number = %s; let g = %s; const s0 = %s; const s1 = %s; let c = %s; let d = %s;'%(val(),val(),val(),r.choice(['0.5','-2.25','1.0','100.0']),r.choice(['true','false']),r.choice(['"abz 09_"','"abz 09_"','"_9zab"','"abz"','"é€b\\t"','"a"','""']),r.choice(['"zz9\\"\\\\n"','"0123"','"ab" + text(x)']),r.choice(['"a"','""','"long"','s1[0]']),r.choice(['"b"','"9"']))]
        o+=['    const a = Arrays.ints(); for (const q of [%s]) { Arrays.appendInt(a, q); }'%vals(4)[1:-1],'    let t: string = %s; let t2 = %s; const w = Arrays.strings();'%(r.choice(['""','s0','"b" + s1','"12345"']),r.choice(['t','""','"zz"']))]
        o+=['    const b = %s;'%r.choice(['a','Arrays.filled(5, 1)','Arrays.filled(4, -2)']),'    const o = Arrays.ints();','    const al = %s;'%r.choice(['a','b','o','Arrays.ints()'])]
        o+=['    const m = Body(%d, %s, true, 3, 5); const n = %s;'%(val(),r.choice(['0.5','-4.0']),r.choice(['m','Body(2, 0.25, false, 0, 7)']))]
        o+=['    const p = P(%s, %d);'%(r.choice(['a','b','Arrays.filled(4, 3)']),val()),'    const xs: Array<int> = %s;'%vals(r.choice([3,4,5]))]
        num=lambda: r.choice(['0.5','2','-1.25','0','1000.5','-0.0'])
        two=lambda: 'Vec2(%s, %s)'%(num(),num())
        o+=['    let v = %s; const rs: List<number> = [%s]; const ra = %s; const vs: List<Vec2> = [%s];'%(two(),', '.join(num() for _ in range(7)),r.choice(['rs','slice(rs, 0, 9)']),', '.join(two() for _ in range(7)))]
        o+=['    const fl: List<boolean> = [true, false, false, true, true, false, true]; const pk = Pack(%s, %s); const pj = %s;'%(two(),r.choice(['vs','slice(vs, 0, 9)']),r.choice(['pk','Pack(%s, vs)'%two()]))]
        o+=['    let it = Item.Count(%d); const its: List<Item> = [Item.None, Item.Count(2), Item.Spot(v, 0.5), Item.Both(%d, true, Vec2(1, 2)), Item.None, it];'%(val(),val())]
        o+=['    const yb = Bytes.make(24); for (let q = 0; q < 24; q += 1) { yb[q] = q * %d %% 256; } const yc = %s; const yd = Held(%s);'%(r.choice([0,1,7,37,97]),r.choice(['yb','yb.span(3, 20)','yb.copyOf(2, 21)','yb.span(0, 24)']),r.choice(['yb','yb.span(5, 23)','Bytes.make(18)']))]
        o+=['    let k8: u8 = %d; let k16: i16 = %d; let k32: i32 = %d; let kf: f32 = %s; const bs: Array<u8> = [0, 255, 7, %d]; const ws: List<i32> = [2147483647, -2147483648, %d, 4, 5, 6]; const fs: List<f32> = [0.1, 2, %s, 4, 5];'%(r.choice([0,200,255]),r.choice([-32768,0,300]),r.choice([-2147483648,5,2147483000]),num(),r.randint(0,255),r.randint(-9,9),num())]
        for _ in range(r.randint(1,2)): o+=s.loop(1,False)
        o+=['    for (const q of [yb, yc, yd.data]) { let line = ""; for (const e of q) { line += text(e) + " "; } print(line); }']
        o+=['    print(k8); print(k16); print(k32); print(kf); print(1 / kf); print(ws); print(fs);']
        o+=['    print(v); print(rs); print(ra); print(vs); print(fl); print(pk); print(pj); print(it); print(its); print(1 / v.x); for (const d0 of vs) { print(1 / d0.y); }']
        o+=['    print(x); print(1 / x); print(y); print(1 / y); print(u); print(1 / u); print(z); print(1 / z); print(g); print(quote(c)); print(quote(d)); print(quote(s0)); print(quote(s1)); print(quote(t)); print(quote(t2)); print(encode(Arrays.toStrings(w)));','    for (const e of list(m, n)) { print(e.h); print(1 / e.h); print(e.r); print(e.b); print(e.u); }']
        for b in ['a','b','o','p.f']: 
            o+=['    { ' if 0 else '    show(%s);'%b]
        return '\n'.join(o+['}'])
TEXT='''function pick(s: string, i: uint): string { return s[i]; }
function small(c: string): boolean { return c >= "a" && c <= "z"; }
function vowel(c: string): boolean { if (c == "a") { return true; } return contains("eiou", c[0]); }
function grade(s: string): int {
    if (s == "") { return 0; }
    if (s == "abz") { return 1; }
    if (s <= "9") { return 2; }
    let n = 0;
    for (const c of s) { if (c == "z" || small(c)) { n += 1; } }
    return n + 2;
}
function mark(b: IntBuffer, s: string, t: string): int {
    b[0] += 1;
    b[len(s) % 3] = -len(t) * 0;
    if (t <= "c" && s != "zz") { b[1] += Text.codeUnit(s, 0); }
    return b[0] * 0;
}
'''
MEMORY='''record Held(let data: Bytes);
function sign(n: uint): string { return Text.character(n); }
// Writes, may fail halfway, and gives back what it read.
function stir(b: Bytes, i: uint, k: int): int {
    const at = i % (len(b) - 3);
    b[at] = b[at + 1] xor k & 15;
    if (k % 5 == 0) { b.setI16(at + 1, b.i16(at) >> 1); }
    b.setU16(at, b.u16(at + 1));
    b[at + 2] = k % 300;
    return b.u16(at) - b.i8(at);
}
'''
FIELDS='''function hit(m: Body, by: int): void { m.h += by; }
function both(m: Body, i: int): int { return m.h * 2 - m.k + i; }
'''
LISTS='''struct Vec2(x: number, y: number);
function alike(a: Vec2, b: Vec2): boolean { return a.x == b.x && a.y == b.y; }
record Pack(let at: Vec2, let vs: List<Vec2>);
enum Item { None, Count(n: int), Spot(at: Vec2, r: number), Both(n: int, b: boolean, at: Vec2) }
operator +(a: Vec2, b: Vec2): Vec2 { return Vec2(tame(a.x + b.x), tame(a.y + b.y)); }
operator -(a: Vec2, b: Vec2): Vec2 { return Vec2(tame(a.x - b.x), tame(a.y - b.y)); }
operator *(a: Vec2, k: number): Vec2 { return Vec2(tame(a.x * k), tame(a.y * k)); }
function tame(x: number): number { return x > -1000000 && x < 1000000 ? x : 1; }
function dot(a: Vec2, b: Vec2): number { return tame(a.x * b.x + a.y * b.y); }
function turn(a: Vec2): Vec2 { return Vec2(-a.y, a.x); }
function calm(a: Vec2): Vec2 {
    const n = sqrt(dot(a, a));
    if (!(n > 1)) { return a; }
    return a * (1 / n);
}
function bend(a: Vec2, k: int): Vec2 {
    let out = a;
    for (let i = 0; i < abs(k) % 4; i += 1) {
        out = turn(out) + a * 0.5;
        if (out.x > 50) { return calm(turn(out)); }
    }
    return Vec2(out.y, tame(out.x));
}
'''
LISTS+='''// Replaces a list while the statement that called this may be using it.
function renew(p: Pack, k: int): int {
    if (k % 3 == 0) { p.vs = slice(p.vs, 0, 5); push(p.vs, p.at); push(p.vs, p.at); }
    return k % 5;
}
'''
def prog(seed,n,whole=False):
    r=random.Random(seed); g=G(r); g.whole=whole
    s='import std.Arrays\nimport std.Bytes\nimport std.Text\n'+TEXT+MEMORY+FIELDS+(LISTS.replace('struct Vec2','record Vec2') if whole else LISTS)+'record P(f: IntBuffer, w: int);\nrecord Body(let h: int, let r: number, let b: boolean, let u: uint, k: int);\nfunction show(z: IntBuffer): void { print(encode(Arrays.toInts(z))); for (const q of Arrays.toInts(z)) { if (q == 0) { print(1 / q); } } }\n'
    s+='function whole(v: number): int { return v; }\n'
    s+='\n'.join(g.helper(k) for k in range(7))+'\n'
    s+='\n'.join(g.writer(k) for k in range(6))+'\n'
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
    f=f'{d}/{seed}.am'; open(f,'w').write(prog(seed,n)); w=f'{d}/{seed}-whole.am'; open(w,'w').write(prog(seed,n,True))
    for x in (f'{d}/{seed}.cjs',f'{d}/{seed}-whole.cjs',f'{d}/{seed}.bin'):
        if os.path.exists(x): os.remove(x)
    a=sh(['node',AM,'build',f,f'{d}/{seed}.cjs']); b=sh([SDK,'build',f,f'{d}/{seed}.bin']); t=sh(['node',AM,'build',w,f'{d}/{seed}-whole.cjs'])
    if t[0]: return collections.Counter({'build-fail-whole':1}),[(seed,'build',t[2][-300:],'')]
    c=collections.Counter(); bad=[]
    if a[0] or b[0]:
        return collections.Counter({'build-fail-node' if a[0] else 'build-fail-native-only':1}),[(seed,'build',a[2][-300:],b[2][-300:])]
    lo=sh([SDK,'loops',f])[1]; c['native loops']+=lo.count('native integer loop'); c['with a cold branch']+=lo.count('except a branch'); c['checked loops']+=lo.count('checked loop'); c['report']=0
    for k in range(n):
        x=sh(['node',f'{d}/{seed}.cjs',str(k)]); y=sh([f'{d}/{seed}.bin',str(k)])
        c['ok' if x[0]==0 else 'err']+=1
        z=sh(['node',f'{d}/{seed}-whole.cjs',str(k)])
        if x[:2]!=z[:2]: bad.append((seed,k,'struct',x,'record',z)); c['LOWERING MISMATCH']+=1
        if x[0]!=y[0] or x[1]!=y[1]: bad.append((seed,k,x,y)); c['MISMATCH']+=1
        elif norm(x[2])!=norm(y[2]): c['same failure, different message']+=1
    if not bad:
        for end in ('.am','.cjs','.bin','-whole.am','-whole.cjs'): os.remove(f'{d}/{seed}{end}')
    return c,bad
if __name__=='__main__':
    a,b=int(sys.argv[2]),int(sys.argv[3]); T=collections.Counter(); B=[]
    with cf.ThreadPoolExecutor(3) as ex:
        for c,bad in ex.map(case,range(a,b)): T+=c; B+=bad
    for k,v in T.most_common(): print(v,k)
    for x in B[:12]: print(x)
    sys.exit(bool(B))
