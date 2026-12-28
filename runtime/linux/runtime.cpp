// Runtime ABI for the AMLang AMD64 emitter. The build reserves a separate
// executable section for the static linker. No code is generated at run time.
#include "value.hpp"
#include <cstdint>
#include <cstring>
#include <sys/resource.h>
using namespace am;
#include <unordered_map>
#include <unordered_set>
// Checked code between native frames does not count them, so also bound the
// machine stack. A native frame takes less than 700 bytes.
static char* stackFloor;
static bool stackLeft(size_t bytes) { char here; return &here>stackFloor+bytes; }
extern "C" void am_entry();
asm(".pushsection .amtext,\"ax\",@progbits\n"
    ".balign 4096\n.global am_entry\nam_entry:\n"
    ".space 1048576,0xcc\n.popsection\n");

int main(int argc, char** argv) {
    for (int i=1;i<argc;++i) args.emplace_back(argv[i]);
    // Leave a quarter of the stack to the runtime and the host library.
    rlimit limit{};
    size_t bytes=8u<<20;
    if (!getrlimit(RLIMIT_STACK,&limit) && limit.rlim_cur!=RLIM_INFINITY) bytes=min<size_t>(limit.rlim_cur,bytes);
    char here;
    stackFloor=&here-bytes/4*3;
    am_entry();
    if (!frames.empty() || !stack.empty()) fail("unbalanced function return");
}

static Value literal(const string& s) {
    if (s.rfind("i64:",0)==0 || s.rfind("u64:",0)==0) {
        const bool negative = s.size()>4 && s[4]=='-';
        uint64_t magnitude = 0;
        const char* end = s.data()+s.size();
        const auto parsed = from_chars(s.data()+(negative ? 5 : 4), end, magnitude);
        if (parsed.ec != errc() || parsed.ptr != end) fail("invalid 64-bit integer literal");
        return wide(negative ? -__int128(magnitude) : __int128(magnitude), s[0]=='i');
    }
    if (s.rfind("Enum:",0)==0) return Choice{make_shared<const Variant>(Variant{s,{}})};
    if (s=="true") return true;
    if (s=="false") return false;
    if (s=="pi") return acos(-1.);
    if (s=="inf") return numeric_limits<double>::infinity();
    if (s=="NaN") return numeric_limits<double>::quiet_NaN();
    if (s.size()>=2 && s.front()=='"' && s.back()=='"') {
        string out;
        for (size_t i=1;i+1<s.size();++i) {
            if (s[i]!='\\') out+=s[i];
            else {
                char c=s[++i];
                out+=c=='n'?'\n':c=='r'?'\r':c=='t'?'\t':c;
            }
        }
        return str(out);
    }
    char* end=nullptr;
    double d=strtod(s.c_str(),&end);
    if (s.empty() || *end) fail("invalid numeric literal");
    return s.find('.')==string::npos ? integer(d) : d;
}
// C defines 1 ^ y as 1 for every y. JavaScript, and so AMLang, does not.
static double power(double x,double y) {
    if (isnan(y) || (abs(x)==1 && isinf(y))) return numeric_limits<double>::quiet_NaN();
    return pow(x,y);
}
static Value wideBinary(string_view op, Wide a, Wide b) {
    const auto x = a.value(), y = b.value();
    const bool sign = a.signedKind;
    if (op=="<") return x<y;
    if (op==">") return x>y;
    if (op=="<=") return x<=y;
    if (op==">=") return x>=y;
    if (op=="+") return wide(x+y, sign);
    if (op=="-") return wide(x-y, sign);
    if (op=="*") {
        __int128 product;
        if (__builtin_mul_overflow(x, y, &product)) fail(sign ? "i64 overflow" : "u64 overflow");
        return wide(product, sign);
    }
    if (!y) fail(sign ? "i64 division by zero" : "u64 division by zero");
    if (op=="/") return wide(x/y, sign);
    if (op=="%") return wide(x%y, sign);
    fail("unsupported wide integer operator");
}
static Value binary(string_view op, const Value& a, const Value& b, bool checked) {
    if (op=="==") return equal(a,b);
    if (op=="!=") return !equal(a,b);
    if (!checked && holds_alternative<Wide>(a) && holds_alternative<Wide>(b))
        return wideBinary(op, get<Wide>(a), get<Wide>(b));
    if (holds_alternative<String>(a)) {
        const auto& x=stringOf(a);
        const auto& y=stringOf(b); // Joining two strings never gets here.
        if (op=="<") return x<y;
        if (op==">") return x>y;
        if (op=="<=") return x<=y;
        if (op==">=") return x>=y;
    }
    double x=num(a), y=num(b);
    if (op=="<") return x<y;
    if (op==">") return x>y;
    if (op=="<=") return x<=y;
    if (op==">=") return x>=y;
    if (op=="/") return x/y;
    if (op=="^") return power(x,y);
    double result;
    if (op=="+") result=x+y;
    else if (op=="-") result=x-y;
    else if (op=="*") result=x*y;
    else if (op=="%") result=fmod(x,y);
    else fail("unknown operator");
    if (checked && whole(x) && whole(y)) return integer(result);
    return result;
}
// The text of a string to append to. Strings are immutable, so only one that
// nothing else refers to grows in place, with its capacity doubling. A variable,
// a field, a list or a pending operand that shares it is a reference and gets
// to keep the old text. The owner of a native view is one of those.
static Text& growing(String& s, size_t more) {
    if (s.use_count()!=1) {
        auto copy=make_shared<Text>();
        copy->reserve(s->size()+more);
        copy->append(*s);
        s=move(copy);
    }
    return const_cast<Text&>(*s);
}
// Join two strings on the stack. In a + b + c the left operand is a temporary.
static bool strings(const char* op) {
    const size_t n=stack.size();
    if (*op!='+' || n<2) return false;
    auto a=get_if<String>(&stack[n-2]), b=get_if<String>(&stack[n-1]);
    if (!a || !b) return false;
    growing(*a,(*b)->size()).append(**b);
    stack.pop_back();
    return true;
}
// Almost every operator sees two numbers. Decide on the operator's first
// character and reuse the left operand's place. Anything else takes the
// general path above, which also reports every failure.
static bool numbers(const char* op, bool checked) {
    const size_t n=stack.size();
    if (n<2) return false;
    auto a=get_if<double>(&stack[n-2]), b=get_if<double>(&stack[n-1]);
    if (!a || !b) return false;
    const double x=*a, y=*b;
    Value result;
    switch (*op) {
    case '<': result=op[1] ? x<=y : x<y; break;
    case '>': result=op[1] ? x>=y : x>y; break;
    case '=': result=x==y; break;
    case '!': result=x!=y; break;
    case '+': case '-': case '*': {
        const double r=*op=='+' ? x+y : *op=='-' ? x-y : x*y;
        result=checked && whole(x) && whole(y) ? integer(r) : r;
        break;
    }
    // A quotient of two integers is a number, so nothing is checked.
    case '/': result=x/y; break;
    case '%': {
        // The remainder keeps the sign of the dividend, including for zero.
        if (!(abs(x)<=9007199254740991. && abs(y)<=9007199254740991. && y!=0 && whole(x) && whole(y))) return false;
        result=copysign(static_cast<double>(static_cast<int64_t>(x)%static_cast<int64_t>(y)),x);
        break;
    }
    default: return false;
    }
    stack.pop_back();
    stack.back()=move(result);
    return true;
}
// Implementations of an algorithm agree when scalars are equal or typed
// arrays have equal elements at every depth. Unpacked words keep -0 == 0.
static bool dataRecord(const Value& value) {
    auto r = get_if<Object>(&value);
    return r && (*r)->type.rfind("Rec:", 0) == 0;
}
static bool same(const Value& a, const Value& b) {
    if (auto left = get_if<Choice>(&a)) {
        auto right = get_if<Choice>(&b);
        if (!right || left->value->id != right->value->id) return false;
        if (!left->value->payload || !right->value->payload) return *left == *right;
        return same(left->value->payload, right->value->payload);
    }
    if (dataRecord(a)) {
        if (!dataRecord(b)) return false;
        auto left = recordOf(a), right = recordOf(b);
        if (left->type != right->type || left->fields.size() != right->fields.size()) return false;
        for (size_t i=0; i<left->fields.size(); ++i) {
            if (!same(left->fields[i].value, right->fields[i].value)) return false;
        }
        return true;
    }
    auto x=get_if<List>(&a), y=get_if<List>(&b);
    if (!x || !y) return equal(a,b);
    if (*x==*y) return true;
    if ((*x)->size()!=(*y)->size()) return false;
    if ((*x)->packed() && (*y)->packed()) {
        const auto& left=(*x)->words;
        const auto& right=(*y)->words;
        for (size_t i=0;i<left.size();++i) {
            if (left[i]!=right[i] && unpack(left[i])!=unpack(right[i])) return false;
        }
        return true;
    }
    for (size_t i=0;i<(*x)->size();++i) if (!same((*x)->at(i),(*y)->at(i))) return false;
    return true;
}
// Only two operations can close a cycle. Immutable typed arrays and
// primitive-only handles have no references back to a mutable owner.
static void checkEdge(const void* owner,const Value& value) {
    if (!holds_alternative<List>(value) && !holds_alternative<Object>(value)) return;
    vector<const Value*> work{&value};
    unordered_set<const void*> seen;
    while (!work.empty()) {
        auto item=work.back();
        work.pop_back();
        if (auto a=get_if<List>(item)) {
            if (a->get()==owner) fail("cyclic reference");
            if ((*a)->type.empty() && seen.insert(a->get()).second)
                for (auto& child:(*a)->items) work.push_back(&child);
        } else if (auto o=get_if<Object>(item)) {
            if (o->get()==owner) fail("cyclic reference");
            if (seen.insert(o->get()).second)
                for (auto& child:(*o)->fields) work.push_back(&child.value);
        }
    }
}
// One UTF-16 unit. Share the strings for the first 256.
static String character(char16_t unit) {
    static String common[256];
    if (unit>=256) return str(Text(1,unit));
    if (!common[unit]) common[unit]=str(Text(1,unit));
    return common[unit];
}
static Field& field(const Object& o,const char* key) {
    for (auto& item:o->fields) if (item.key==key) return item;
    fail(string("unknown field ")+key);
}

static Value& local(unsigned slot) {
    const size_t i=frames.back()+slot;
    if (i>=locals.size()) fail("unbound local");
    return locals[i];
}
// The same for a store, which may come before the first load.
static Value& variable(unsigned slot) {
    const size_t i=frames.back()+slot;
    if (i>=locals.size()) locals.resize(i+1);
    return locals[i];
}
static Handle& intBuffer(unsigned slot) {
    auto handle=get_if<Handle>(&local(slot));
    if (!handle || (*handle)->type!="IntBuffer") fail("expected IntBuffer");
    return *handle;
}
static constexpr size_t frameLimit=8192;
// Write the base, the count and the address of a collection to view. The
// caller must keep the owner alive and exclude resizing during use.
static bool viewWords(const Value& v, bool buffer, int64_t* view) {
    auto handle=get_if<Handle>(&v);
    auto list=get_if<List>(&v);
    if (buffer ? !handle || (*handle)->type!="IntBuffer" : !list || !(*list)->packed()) return false;
    const Words& words=buffer ? (*handle)->words : (*list)->words;
    view[0]=reinterpret_cast<int64_t>(words.data());
    view[1]=static_cast<int64_t>(words.size());
    view[2]=buffer ? reinterpret_cast<int64_t>(handle->get()) : reinterpret_cast<int64_t>(list->get());
    return true;
}
// The address and length of a string, returned in rax and rdx.
struct TextView { int64_t base, count; };
static TextView viewText(const Text& s) {
    return {reinterpret_cast<int64_t>(s.data()),static_cast<int64_t>(s.size())};
}
extern "C" {
void rt_enter() {
    if (frames.size()>=frameLimit || !stackLeft(0)) fail("recursion limit exceeded");
    frames.push_back(locals.size());
}
void rt_leave() {
    locals.resize(frames.back());
    frames.pop_back();
}
void rt_load(unsigned i) {
    const Value& v=local(i);
    if (auto d=get_if<double>(&v)) stack.emplace_back(*d);
    else stack.push_back(v);
}
void rt_store(unsigned slot) {
    Value& target=variable(slot);
    Value& v=top();
    auto from=get_if<double>(&v), to=get_if<double>(&target);
    if (from && to) *to=*from;
    else target=move(v);
    stack.pop_back();
}
int64_t rt_unbox_choice() { return ordinal(take()); }
void rt_box_choice(int64_t index, const char* type) { give(choiceAt(index,type)); }
void rt_return_choice(unsigned count, int64_t word, unsigned, const char* type) {
    stack.resize(stack.size()-count);
    rt_box_choice(word,type);
}
// Private emitter ABI. Negative zero cannot round-trip through an integer.
int64_t rt_unbox_i64() { return pack(num(take())); }
// The emitter passes a literal below 2^32 or a safe integer it has checked.
void rt_box_i64(int64_t value) { stack.emplace_back(static_cast<double>(value)); }
double rt_unbox_f64() { return num(take()); }
void rt_box_f64(double value) { stack.emplace_back(value); }
void rt_box_flag(int value) { give(value!=0); }
// Calls that remain before the recursion limit. Native code counts down.
int64_t rt_depth() {
    char here;
    const int64_t room=(&here-stackFloor)/700;
    return min(static_cast<int64_t>(frameLimit-frames.size()),room);
}
// Copy the arguments of a native function from the value stack to words, the
// last one first, and return the remaining depth. A value without a native
// form returns zero and leaves the call to checked code.
int64_t rt_args_native(int64_t* words, const char* kinds) {
    const size_t n=strlen(kinds);
    if (n>stack.size()) fail("insufficient arguments");
    for (size_t i=n;i-->0;) {
        const Value& v=stack[stack.size()-n+i];
        switch (kinds[i]) {
        case 'i': if ((*words++=pack(num(v)))==INT64_MIN) return 0; break;
        case 'r': { const double d=num(v); memcpy(words++,&d,8); break; }
        case 'f': *words++=boolean(v); break;
        case 'e': *words++=ordinal(v); break;
        case 's': {
            auto s=get_if<String>(&v);
            if (!s) return 0;
            *words++=reinterpret_cast<int64_t>((*s)->data());
            *words++=static_cast<int64_t>((*s)->size());
            *words++=0;
            break;
        }
        default:
            if (!viewWords(v,kinds[i]=='b',words)) return 0;
            words+=3;
        }
    }
    return rt_depth();
}
void rt_return_native(unsigned count, int64_t word, unsigned kind) {
    stack.resize(stack.size()-count);
    double d=static_cast<double>(word);
    if (kind==1) memcpy(&d,&word,8);
    if (kind==0) d=unpack(word);
    if (kind==2) give(word!=0);
    else if (kind==3) give(monostate{});
    else stack.emplace_back(d);
}
// A region that leaves native code runs one checked iteration before it is
// entered again. When it keeps leaving, wait for up to three more.
struct Retry { unsigned char wait=0, left=0; };
static vector<Retry> retries;
void rt_bail(unsigned loop) {
    if (loop>=retries.size()) retries.resize(size_t(loop)+1);
    auto& r=retries[loop];
    r.left=r.wait;
    r.wait=min(r.wait*2+1,3);
}
int rt_retry(unsigned loop) {
    if (loop>=retries.size()) return 1;
    auto& r=retries[loop];
    if (!r.left) return 1;
    --r.left;
    return 0;
}
void rt_view_i64(unsigned buffer, int64_t* view) {
    if (!viewWords(take(),buffer,view)) fail(buffer ? "expected IntBuffer" : "expected an integer snapshot");
}
void rt_view_text(int64_t* view) {
    const auto s=viewText(stringOf(top()));
    view[0]=s.base;
    view[1]=s.count;
    view[2]=0;
    // The frame or the record that this came from still owns the string.
    stack.pop_back();
}
void rt_box_text(const char16_t* base, int64_t count) { give(str(Text(base,static_cast<size_t>(count)))); }
void rt_box_unit(int64_t unit) { give(character(static_cast<char16_t>(unit))); }
int64_t rt_unbox_unit() {
    const Value v=take();
    const auto& s=stringOf(v);
    return s.size()==1 ? s[0] : INT64_MIN;
}
void rt_box_buffer(Collection* owner) { give(owner->shared_from_this()); }
void rt_box_list(Array* owner) { give(owner->shared_from_this()); }
// A native region appends only to buffers it does not view. Before entering,
// it pushes each appended and viewed buffer pair to rule out aliases.
int rt_alias_i64() {
    auto viewed=take(), appended=take();
    auto a=get_if<Handle>(&appended), b=get_if<Handle>(&viewed);
    if (!a || !b) fail("expected IntBuffer");
    return *a==*b;
}
// The word is a safe integer other than negative zero.
void rt_append_i64(unsigned buffer, int64_t word) { intBuffer(buffer)->words.push_back(word); }
void rt_drop() { take(); }
void rt_dup() { Value v=take(); give(v); give(v); }
void rt_unit() { give(monostate{}); }
int rt_condition() { return boolean(take()); }
void rt_require(const char* message) { if (!rt_condition()) fail(message); }
void rt_assert() { rt_require("assertion failed"); rt_unit(); }
void rt_passed(const char* name) { cout<<"PASS "<<name<<'\n'; }
void rt_fail() { fail(utf8(stringOf(take()))); }
void rt_print() { cout<<format(take())<<'\n'; rt_unit(); }
void rt_text() { give(str(format(take()))); }
void rt_encode() { give(str(format(take(),true))); }
void rt_quote() { give(str(quoteText(stringOf(take())))); }
void rt_literal(const char* raw) {
    static unordered_map<const char*,Value> cache;
    auto it=cache.find(raw);
    if (it==cache.end()) it=cache.emplace(raw,literal(raw)).first;
    give(it->second);
}
void rt_variant() {
    auto payload = arrayOf(take());
    auto member = get<Choice>(take()).value;
    give(Choice{make_shared<const Variant>(Variant{member->id,move(payload)})});
}
void rt_is_tag(const char* tag) { give(get<Choice>(take()).value->tag()==tag); }
void rt_payload(unsigned i) {
    auto member = get<Choice>(take()).value;
    if (!member->payload || i>=member->payload->size()) fail("invalid enum payload");
    give(member->payload->at(i));
}
void rt_binary(const char* op) {
    if (numbers(op,false) || strings(op)) return;
    auto b=take(), a=take(); give(binary(op,a,b,false));
}
// Assign the pieces on the stack to a string variable, after its own text when
// keep is set, as in s = s + a + b. A piece that is the variable's own string
// is a second reference to it. The result is the view of rt_view_text.
TextView rt_build(unsigned slot, unsigned count, int keep) {
    if (!count || count>stack.size()) fail("insufficient arguments");
    const size_t first=stack.size()-count;
    size_t next=first, more=0;
    for (size_t i=first;i<stack.size();++i) more+=stringOf(stack[i]).size();
    if (!keep) variable(slot)=move(stack[next++]);
    auto s=get_if<String>(&local(slot));
    if (!s) fail("expected string");
    if (next<stack.size()) {
        Text& out=growing(*s,more);
        for (size_t i=next;i<stack.size();++i) out+=stringOf(stack[i]);
    }
    stack.resize(first);
    return viewText(**s);
}
// s = s + c for one character from a native region.
TextView rt_append_unit(unsigned slot, int64_t unit) {
    auto s=get_if<String>(&local(slot));
    if (!s) fail("expected string");
    Text& out=growing(*s,1);
    out.push_back(static_cast<char16_t>(unit));
    return viewText(out);
}
void rt_same() { auto b=take(), a=take(); give(same(a,b)); }
void rt_checked(const char* op) {
    if (numbers(op,true) || strings(op)) return;
    auto b=take(), a=take(); give(binary(op,a,b,true));
}
void rt_unary(const char* op) {
    if (*op=='!') give(!boolean(take()));
    else if (holds_alternative<Wide>(top())) {
        const auto w = get<Wide>(take());
        give(wide(-w.value(), w.signedKind));
    } else give(-num(take()));
}
void rt_check(const char* type) {
    // Conversions that keep the value need no copy of it.
    const Value& v=top();
    if (!type[1] && !holds_alternative<Wide>(v)) {
        if (*type=='Z') { integer(num(v)); return; }
        if (*type=='N') {
            if (num(v)<0) fail("expected uint");
            integer(num(v));
            return;
        }
    }
    if (auto xs=get_if<List>(&v); xs && (*xs)->type==type) return;
    give(check(take(),type));
}
void rt_record(const char* name) { give(make_shared<Record>(Record{name,{}})); }
void rt_define(const char* desc) {
    auto v=take();
    string spec(desc);
    auto i=spec.find(' ');
    recordOf(stack.back())->fields.push_back({spec.substr(0,i),spec.substr(i+1),move(v)});
}
void rt_field(const char* key) {
    Value& owner=top();
    Value value=field(recordOf(owner),key).value;
    owner=move(value);
}
void rt_set(const char* key) {
    auto v=take();
    auto o=recordOf(take());
    auto& f=field(o,key);
    if (f.writable.empty()) fail(string("read-only field ")+key);
    auto next=check(v,f.writable);
    checkEdge(o.get(),next);
    f.value=move(next);
}
// The storage of a writable scalar field for a native region. Kinds are those
// of rt_return_native. A read-only field is fine to read and never written,
// because the front end rejects that.
void* rt_cell(const char* key, unsigned kind) {
    auto& value=field(recordOf(take()),key).value;
    if (kind==2) return get_if<bool>(&value);
    return get_if<double>(&value);
}
void rt_arg() {
    double i=integer(num(take()));
    give(str(i>=0 && i<args.size() ? args[size_t(i)] : string()));
}
void rt_sibling() {
    auto file=utf8(stringOf(take()));
    auto base=utf8(stringOf(take()));
    give(str(filesystem::absolute(filesystem::path(base).parent_path()/file).lexically_normal().string()));
}
void rt_read() {
    auto path=utf8(stringOf(take()));
    if (path.find('\0')!=string::npos) fail("invalid file name");
    ifstream f(path,ios::binary);
    if (!f) fail("cannot read "+path);
    give(str(string(istreambuf_iterator<char>(f),{})));
}
void rt_len() {
    Value& value=top();
    auto h=get_if<Handle>(&value);
    const double n=h && (*h)->type=="IntBuffer" ? (*h)->words.size() : length(value);
    value=n;
}
void rt_list(unsigned n) {
    if (n>stack.size()) fail("insufficient arguments");
    auto xs=make_shared<Array>();
    xs->items.assign(stack.end()-n,stack.end());
    stack.resize(stack.size()-n);
    give(xs);
}
void rt_push() {
    auto item=take();
    auto xs=arrayOf(take());
    if (!xs->type.empty()) fail("cannot mutate typed array");
    checkEdge(xs.get(),item);
    xs->items.push_back(move(item));
    rt_unit();
}
void rt_pop() {
    auto xs=arrayOf(take());
    if (!xs->type.empty()) fail("cannot mutate typed array");
    if (xs->items.empty()) fail("cannot pop an empty list");
    give(move(xs->items.back()));
    xs->items.pop_back();
}
static void readAt(bool iterate, unsigned cursor) {
    double i=integer(num(take()));
    Value& xs=top();
    if (i<0 || i>=length(xs)) fail("index out of bounds: "+format(i));
    Value item;
    if (auto list=get_if<List>(&xs)) item=(*list)->at(size_t(i));
    else {
        const auto& s=stringOf(xs);
        const size_t n=size_t(i);
        if (iterate && s[n]>=0xd800 && s[n]<=0xdbff && n+1<s.size() &&
            s[n+1]>=0xdc00 && s[n+1]<=0xdfff) {
            item=str(s.substr(n,2));
            // Consume one extra unit. The regular loop increment consumes
            // the other one, including after resuming from a native loop.
            variable(cursor)=i+1;
        } else item=character(s[n]);
    }
    xs=move(item);
}
void rt_at() { readAt(false,0); }
void rt_iterate(unsigned cursor) { readAt(true,cursor); }
void rt_slice() {
    double end=num(take()), start=num(take());
    auto xs=take();
    double n=length(xs);
    auto bound=[n](double d) {
        if (isnan(d)) return size_t(0);
        d=trunc(d);
        return size_t(clamp(d<0 ? n+d : d,0.,n));
    };
    auto i=bound(start), j=max(i,bound(end));
    if (holds_alternative<List>(xs)) {
        auto copy=make_shared<Array>();
        auto source=arrayOf(xs);
        if (source->type.rfind("List:",0)==0) copy->type=source->type;
        if (source->packed()) copy->words.assign(source->words.begin()+i,source->words.begin()+j);
        else copy->items.assign(source->items.begin()+i,source->items.begin()+j);
        give(copy);
    } else give(str(stringOf(xs).substr(i,j-i)));
}
void rt_contains() {
    auto x=take(), xs=take();
    if (holds_alternative<List>(xs)) {
        auto list=arrayOf(xs);
        const bool structural=holds_alternative<Choice>(x) || dataRecord(x);
        for (const auto& item:list->items) if (structural ? same(x,item) : equal(x,item)) { give(true); return; }
        if (list->choices()) {
            auto member=get_if<Choice>(&x);
            if (member && member->value->id.compare(0,member->value->id.find('#'),list->type.substr(5))==0) {
                const auto index=ordinal(x);
                give(find(list->words.begin(),list->words.end(),index)!=list->words.end());
                return;
            }
        } else {
            for (auto word:list->words) if (equal(x,unpack(word))) { give(true); return; }
        }
        give(false);
    } else give(stringOf(xs).find(stringOf(x))!=Text::npos);
}
void rt_join() {
    auto sep=take();
    auto xs=arrayOf(take());
    Text s;
    for (size_t i=0;i<xs->size();++i) {
        if (i) s+=stringOf(sep);
        auto v=xs->at(i);
        if (holds_alternative<String>(v)) s+=stringOf(v);
        else if (v.index()) s+=decode(format(v));
    }
    give(str(move(s)));
}
void rt_half() { give(floor(num(take())/2)); }
void rt_sqrt() { give(sqrt(num(take()))); }
void rt_abs() {
    auto x=take();
    if (auto n=get_if<Wide>(&x)) give(wide(n->value()<0 ? -n->value() : n->value(),n->signedKind));
    else give(abs(num(x)));
}
void rt_floor() { give(floor(num(take()))); }
// As in JavaScript, NaN wins and negative zero is below zero.
static double least(double x, double y) {
    if (isnan(x) || isnan(y)) return x+y;
    return x<y || (x==y && signbit(x)) ? x : y;
}
static void extreme(bool minimum) {
    auto y=take(), x=take();
    if (auto n=get_if<Wide>(&x)) {
        give((n->value()<get<Wide>(y).value())==minimum ? x : y);
    } else give(minimum ? least(num(x),num(y)) : -least(-num(x),-num(y)));
}
void rt_min() { extreme(true); }
void rt_max() { extreme(false); }
static bool lessWord(int64_t a,int64_t b) { return unpack(a)<unpack(b); }
void rt_sorted() {
    auto copy=make_shared<Array>(*arrayOf(take()));
    stable_sort(copy->words.begin(),copy->words.end(),lessWord);
    give(copy);
}
void rt_isSorted() {
    auto xs=arrayOf(take());
    give(is_sorted(xs->words.begin(),xs->words.end(),lessWord));
}
void rt_lowerBound() {
    auto key=take();
    auto xs=arrayOf(take());
    const auto& v=xs->words;
    if (!is_sorted(v.begin(),v.end(),lessWord)) fail("lowerBound requires sorted input");
    give(double(lower_bound(v.begin(),v.end(),pack(num(key)),lessWord)-v.begin()));
}
}

// std.* host functions use the same take/give ABI as the core primitives.
#include "system.hpp"
#include "collections.hpp"
#include "process.hpp"
