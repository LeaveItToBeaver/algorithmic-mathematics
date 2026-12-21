// Runtime ABI for the AMLang AMD64 emitter. The build reserves a separate
// executable section for the static linker. No code is generated at run time.
#include "value.hpp"
#include <cstdint>
using namespace am;
#include <unordered_map>
extern "C" void am_entry();
asm(".pushsection .amtext,\"ax\",@progbits\n"
    ".balign 4096\n.global am_entry\nam_entry:\n"
    ".space 1048576,0xcc\n.popsection\n");

int main(int argc, char** argv) {
    for (int i=1;i<argc;++i) args.emplace_back(argv[i]);
    am_entry();
    if (!frames.empty() || !stack.empty()) fail("unbalanced function return");
}

static Value literal(const string& s) {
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
static Value binary(string_view op, const Value& a, const Value& b, bool checked) {
    if (op=="==") return equal(a,b);
    if (op=="!=") return !equal(a,b);
    if (holds_alternative<String>(a)) {
        const auto& x=stringOf(a);
        const auto& y=stringOf(b);
        if (op=="+") return str(x+y);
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
    if (op=="^") return pow(x,y);
    double result;
    if (op=="+") result=x+y;
    else if (op=="-") result=x-y;
    else if (op=="*") result=x*y;
    else if (op=="%") result=fmod(x,y);
    else fail("unknown operator");
    if (checked && trunc(x)==x && trunc(y)==y) return integer(result);
    return result;
}
static Field& field(const Object& o,const char* key) {
    for (auto& item:o->fields) if (item.key==key) return item;
    fail(string("unknown field ")+key);
}

extern "C" {
void rt_enter() {
    if (frames.size()>=8192) fail("recursion limit exceeded");
    frames.emplace_back();
}
void rt_leave() { frames.pop_back(); }
void rt_load(unsigned i) {
    if (i>=frames.back().size()) fail("unbound local");
    give(frames.back()[i]);
}
void rt_store(unsigned i) {
    auto& frame=frames.back();
    if (i>=frame.size()) frame.resize(size_t(i)+1);
    frame[i]=take();
}
// Private emitter ABI. Negative zero cannot round-trip through an integer.
int64_t rt_unbox_i64() {
    const double d=integer(num(take()));
    return d==0 && signbit(d) ? INT64_MIN : static_cast<int64_t>(d);
}
void rt_box_i64(int64_t value) { give(integer(static_cast<double>(value))); }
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
void rt_binary(const char* op) { auto b=take(), a=take(); give(binary(op,a,b,false)); }
void rt_checked(const char* op) { auto b=take(), a=take(); give(binary(op,a,b,true)); }
void rt_unary(const char* op) {
    if (*op=='!') give(!boolean(take()));
    else give(-num(take()));
}
void rt_check(const char* type) { give(check(take(),type)); }
void rt_record(const char* name) { give(make_shared<Record>(Record{name,{}})); }
void rt_define(const char* desc) {
    auto v=take();
    string spec(desc);
    auto i=spec.find(' ');
    recordOf(stack.back())->fields.push_back({spec.substr(0,i),spec.substr(i+1),move(v)});
}
void rt_field(const char* key) {
    auto o=recordOf(take());
    give(field(o,key).value);
}
void rt_set(const char* key) {
    auto v=take();
    auto o=recordOf(take());
    auto& f=field(o,key);
    if (f.writable.empty()) fail(string("read-only field ")+key);
    f.value=check(v,f.writable);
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
    auto value=take();
    if (auto h=get_if<Handle>(&value); h && (*h)->type=="IntBuffer") give(double((*h)->items.size()));
    else give(double(length(value)));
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
void rt_at() {
    double i=integer(num(take()));
    auto xs=take();
    if (i<0 || i>=length(xs)) fail("index out of bounds: "+format(i));
    if (holds_alternative<List>(xs)) give(arrayOf(xs)->items[size_t(i)]);
    else give(str(stringOf(xs).substr(size_t(i),1)));
}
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
        copy->type=arrayOf(xs)->type;
        auto begin=arrayOf(xs)->items.begin();
        copy->items.assign(begin+i,begin+j);
        give(copy);
    } else give(str(stringOf(xs).substr(i,j-i)));
}
void rt_contains() {
    auto x=take(), xs=take();
    if (holds_alternative<List>(xs)) {
        for (auto& item:arrayOf(xs)->items) if (equal(x,item)) { give(true); return; }
        give(false);
    } else give(stringOf(xs).find(stringOf(x))!=Text::npos);
}
void rt_join() {
    auto sep=take();
    auto xs=arrayOf(take());
    Text s;
    for (size_t i=0;i<xs->items.size();++i) {
        if (i) s+=stringOf(sep);
        auto& v=xs->items[i];
        if (holds_alternative<String>(v)) s+=stringOf(v);
        else if (v.index()) s+=decode(format(v));
    }
    give(str(move(s)));
}
void rt_half() { give(floor(num(take())/2)); }
void rt_sqrt() { give(sqrt(num(take()))); }
void rt_abs() { give(abs(num(take()))); }
void rt_floor() { give(floor(num(take()))); }
void rt_min() { double y=num(take()); give(min(num(take()),y)); }
void rt_max() { double y=num(take()); give(max(num(take()),y)); }
static bool lessNumber(const Value& a,const Value& b) { return num(a)<num(b); }
void rt_sorted() {
    auto copy=make_shared<Array>(*arrayOf(take()));
    sort(copy->items.begin(),copy->items.end(),lessNumber);
    copy->type="List:Z";
    give(copy);
}
void rt_isSorted() {
    auto xs=arrayOf(take());
    give(is_sorted(xs->items.begin(),xs->items.end(),lessNumber));
}
void rt_lowerBound() {
    auto key=take();
    auto xs=arrayOf(take());
    const auto& v=xs->items;
    if (!is_sorted(v.begin(),v.end(),lessNumber)) fail("lowerBound requires sorted input");
    give(double(lower_bound(v.begin(),v.end(),key,lessNumber)-v.begin()));
}
}

// std.* host functions use the same take/give ABI as the core primitives.
#include "system.hpp"
#include "collections.hpp"
#include "process.hpp"
