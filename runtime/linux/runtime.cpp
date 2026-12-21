// Runtime ABI for the AMLang AMD64 emitter. The build reserves a separate
// executable section for the static linker. No code is generated at run time.
#include "value.hpp"
#include <cstdint>
using namespace am;
#include <unordered_map>
#include <unordered_set>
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
// Implementations of an algorithm agree when scalars are equal or typed
// arrays have equal elements at every depth. Unpacked words keep -0 == 0.
static bool same(const Value& a, const Value& b) {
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
static Field& field(const Object& o,const char* key) {
    for (auto& item:o->fields) if (item.key==key) return item;
    fail(string("unknown field ")+key);
}

static Handle& intBuffer(unsigned slot) {
    auto& frame=frames.back();
    if (slot>=frame.size()) fail("unbound local");
    auto handle=get_if<Handle>(&frame[slot]);
    if (!handle || (*handle)->type!="IntBuffer") fail("expected IntBuffer");
    return *handle;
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
int64_t rt_unbox_i64() { return pack(num(take())); }
void rt_box_i64(int64_t value) { give(integer(static_cast<double>(value))); }
// System V returns the base in rax and the count in rdx. The caller must
// keep the owner in its frame and exclude resizing and calls during use.
struct WordView { int64_t* data; size_t size; };
WordView rt_view_i64(unsigned buffer) {
    auto owner=take();
    if (buffer) {
        auto handle=get_if<Handle>(&owner);
        if (!handle || (*handle)->type!="IntBuffer") fail("expected IntBuffer");
        auto& words=(*handle)->words;
        return {words.data(),words.size()};
    }
    auto xs=arrayOf(owner);
    if (!xs->packed()) fail("expected an integer snapshot");
    return {xs->words.data(),xs->words.size()};
}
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
void rt_binary(const char* op) { auto b=take(), a=take(); give(binary(op,a,b,false)); }
void rt_same() { auto b=take(), a=take(); give(same(a,b)); }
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
    auto next=check(v,f.writable);
    checkEdge(o.get(),next);
    f.value=move(next);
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
    if (auto h=get_if<Handle>(&value); h && (*h)->type=="IntBuffer") give(double((*h)->words.size()));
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
void rt_at() {
    double i=integer(num(take()));
    auto xs=take();
    if (i<0 || i>=length(xs)) fail("index out of bounds: "+format(i));
    if (holds_alternative<List>(xs)) give(arrayOf(xs)->at(size_t(i)));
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
        auto source=arrayOf(xs);
        copy->type=source->type;
        if (source->packed()) copy->words.assign(source->words.begin()+i,source->words.begin()+j);
        else copy->items.assign(source->items.begin()+i,source->items.begin()+j);
        give(copy);
    } else give(str(stringOf(xs).substr(i,j-i)));
}
void rt_contains() {
    auto x=take(), xs=take();
    if (holds_alternative<List>(xs)) {
        auto list=arrayOf(xs);
        for (size_t i=0;i<list->size();++i) if (equal(x,list->at(i))) { give(true); return; }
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
void rt_abs() { give(abs(num(take()))); }
void rt_floor() { give(floor(num(take()))); }
void rt_min() { double y=num(take()); give(min(num(take()),y)); }
void rt_max() { double y=num(take()); give(max(num(take()),y)); }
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
