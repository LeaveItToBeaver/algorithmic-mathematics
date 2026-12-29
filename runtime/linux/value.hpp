#pragma once
#include <algorithm>
#include <charconv>
#include <cmath>
#include <codecvt>
#include <cstdint>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <limits>
#include <locale>
#include <memory>
#include <map>
#include <set>
#include <string>
#include <variant>
#include <vector>

namespace am {
using namespace std;
using Text = u16string;
using String = shared_ptr<const Text>;
struct Array;
struct Record;
using List = shared_ptr<Array>;
using Object = shared_ptr<Record>;
struct Collection;
using Handle = shared_ptr<Collection>;
using Value = variant<monostate, bool, double, String, List, Object, Handle>;
// A safe integer never occupies INT64_MIN. Keep the observable sign of
// zero in a spare word, including across snapshots and ordinary indexing.
using Words = vector<int64_t>;
inline double unpack(int64_t word) {
    return word==INT64_MIN ? -0.0 : static_cast<double>(word);
}
struct Collection : enable_shared_from_this<Collection> {
    string type;
    map<Text,String> entries;
    vector<Value> items;
    Words words;
    // The memory of a Bytes, which it owns or shares with another one.
    unsigned char* bytes=nullptr;
    size_t size=0;
    Handle owner;
    explicit Collection(string name):type(move(name)) {}
    Collection(const Collection&)=delete;
    ~Collection() { if (!owner) free(bytes); }
};
struct Array : enable_shared_from_this<Array> {
    vector<Value> items;
    Words words;
    string type;
    bool packed() const { return type=="List:Z" || type=="List:N"; }
    size_t size() const { return words.size()+items.size(); }
    Value at(size_t i) const { return words.empty() ? items.at(i) : Value(unpack(words.at(i))); }
};
// What the records made by one constructor have in common. writable holds the
// type of each field that can be assigned and is empty for the others.
struct Layout { string type; vector<string> keys, writable; };
struct Record { const Layout* layout; vector<Value> values; };

[[noreturn]] inline void fail(const string& message) {
    cerr << message << '\n';
    exit(1);
}
inline Text decode(const string& s) {
    try { return wstring_convert<codecvt_utf8_utf16<char16_t>,char16_t>().from_bytes(s); }
    catch (const range_error&) { fail("invalid UTF-8"); }
}
inline string utf8(const Text& s) {
    try { return wstring_convert<codecvt_utf8_utf16<char16_t>,char16_t>().to_bytes(s); }
    catch (const range_error&) { fail("invalid UTF-16"); }
}
// The text itself is not const, so that its only owner can let it grow.
inline String str(Text s) { return make_shared<Text>(move(s)); }
inline String str(const string& s) { return str(decode(s)); }
inline const Text& stringOf(const Value& v) {
    if (auto p = get_if<String>(&v)) return **p;
    fail("expected string");
}
inline double num(const Value& v) {
    if (auto p = get_if<double>(&v)) return *p;
    fail("expected number");
}
inline bool boolean(const Value& v) {
    if (auto p = get_if<bool>(&v)) return *p;
    fail("expected boolean");
}
// Whether d is a finite integer. The conversion avoids a library call for safe
// values.
inline bool whole(double d) {
    if (abs(d) <= 9007199254740991.) return static_cast<double>(static_cast<int64_t>(d)) == d;
    return isfinite(d) && trunc(d) == d;
}
inline double integer(double d) {
    if (!(abs(d) <= 9007199254740991.) || !whole(d)) fail("integer outside the safe range or invalid integer operation");
    return d;
}
inline int64_t pack(double d) {
    integer(d);
    return d==0 && signbit(d) ? INT64_MIN : static_cast<int64_t>(d);
}
inline List arrayOf(const Value& v) {
    if (auto p = get_if<List>(&v)) return *p;
    fail("expected array");
}
inline Object recordOf(const Value& v) {
    if (auto p = get_if<Object>(&v)) return *p;
    fail("expected record");
}
inline bool equal(const Value& a, const Value& b) {
    if (holds_alternative<String>(a) && holds_alternative<String>(b)) return stringOf(a) == stringOf(b);
    return a == b;
}
inline Value check(Value v, const string& type) {
    if (type == "Any") return v;
    if (type == "Z" || type == "N") {
        if (type == "N" && num(v) < 0) fail("expected uint");
        integer(num(v));
    } else if (type == "String") stringOf(v);
    else if (type == "Bool") boolean(v);
    else if (type == "Number") num(v);
    else if (type == "R") {
        if (!isfinite(num(v))) fail("expected finite number");
    } else if (type == "Unit") {
        if (v.index() != 0) fail("expected void");
    } else if (type == "List" || type == "Vec") arrayOf(v);
    else if (type.rfind("List:",0) == 0) {
        auto xs = arrayOf(v);
        if (xs->type != type) {
            auto copy = make_shared<Array>();
            copy->type = type;
            const auto scalar=type.substr(5);
            const bool packed=copy->packed();
            if (packed) copy->words.reserve(xs->size());
            else copy->items.reserve(xs->size());
            for (size_t i=0;i<xs->size();++i) {
                auto x=check(xs->at(i),scalar);
                if (packed) copy->words.push_back(pack(num(x)));
                else copy->items.push_back(move(x));
            }
            return copy;
        }
    } else if (auto h=get_if<Handle>(&v)) {
        if ((*h)->type!=type) fail("expected " + type);
    } else if (recordOf(v)->layout->type != type) fail("expected " + type);
    return v;
}
inline string quoteText(const Text& s) {
    string out = "\"";
    for (size_t i=0; i<s.size(); ++i) {
        const char16_t ch = s[i];
        switch(ch) {
        case '"': out += "\\\""; break;
        case '\\': out += "\\\\"; break;
        case '\n': out += "\\n"; break;
        case '\t': out += "\\t"; break;
        case '\r': out += "\\r"; break;
        case '\b': out += "\\b"; break;
        case '\f': out += "\\f"; break;
        default:
            if (ch >= 0xd800 && ch <= 0xdbff && i+1<s.size() && s[i+1]>=0xdc00 && s[i+1]<=0xdfff) {
                out += utf8(s.substr(i,2));
                ++i;
            } else if (ch<32 || (ch>=0xd800 && ch<=0xdfff)) {
                const char* hex="0123456789abcdef";
                out += "\\u";
                for (int shift=12;shift>=0;shift-=4) out += hex[(ch>>shift)&15];
            } else if (ch<128) out += char(ch);
            else out += utf8(Text(1,ch));
        }
    }
    return out + "\"";
}
inline string formatValue(const Value& v, bool json, set<const void*>& seen) {
    if (v.index()==0) return json ? "null" : "undefined";
    if (auto p=get_if<bool>(&v)) return *p ? "true" : "false";
    if (auto p=get_if<double>(&v)) {
        if (!isfinite(*p)) return json ? "null" : (isnan(*p) ? "NaN" : (*p<0 ? "-Infinity" : "Infinity"));
        if (*p==0) return "0";
        char buf[64];
        // JavaScript pads the shortest digits with zeros where to_chars would
        // write out every digit of a large integer.
        if (abs(*p)>=9007199254740992. && abs(*p)<1e21) {
            const auto end=to_chars(buf,buf+64,*p,chars_format::scientific).ptr;
            string digits(buf,end);
            const auto e=digits.find('e'), point=digits.find('.');
            size_t zeros=stoul(digits.substr(e+2));
            digits.erase(e);
            if (point!=string::npos) {
                zeros-=digits.size()-point-1;
                digits.erase(point,1);
            }
            return digits.append(zeros,'0');
        }
        auto result=to_chars(buf,buf+64,*p, abs(*p)>=1e-6 && abs(*p)<1e21 ? chars_format::fixed : chars_format::general);
        if (result.ec != errc()) fail("number formatting failed");
        string shown(buf,result.ptr);
        // JavaScript writes 1e-8 where to_chars pads the exponent to 1e-08.
        const auto e=shown.find('e');
        if (e!=string::npos && shown[e+2]=='0') shown.erase(e+2,1);
        return shown;
    }
    if (auto p=get_if<String>(&v)) return json ? quoteText(**p) : utf8(**p);
    if (holds_alternative<Handle>(v)) fail("use a snapshot to encode a collection");
    const bool list=holds_alternative<List>(v);
    const void* id=list ? static_cast<void*>(arrayOf(v).get()) : static_cast<void*>(recordOf(v).get());
    if (!seen.insert(id).second) fail("cyclic value");
    string out=list ? "[" : "{";
    if (list) {
        auto xs=arrayOf(v);
        for (size_t i=0;i<xs->size();++i) {
            if (out.size()>1) out += ',';
            out += formatValue(xs->at(i),true,seen);
        }
    } else {
        const auto o=recordOf(v);
        for (size_t i=0;i<o->values.size();++i) {
            if (o->values[i].index()==0) continue;
            if (out.size()>1) out += ',';
            out += "\"" + o->layout->keys[i] + "\":" + formatValue(o->values[i],true,seen);
        }
    }
    seen.erase(id);
    return out + (list ? "]" : "}");
}
inline string format(const Value& v,bool json=false) {
    set<const void*> seen;
    return formatValue(v,json,seen);
}

inline vector<Value> stack;
// Every frame's locals share one array. frames holds where each one starts.
inline vector<Value> locals;
inline vector<size_t> frames;
inline vector<string> args;
inline Value take() {
    if (stack.empty()) fail("empty operand stack");
    Value v=move(stack.back());
    stack.pop_back();
    return v;
}
inline void give(Value v) { stack.push_back(move(v)); }
// The top operand, for operations that replace it in place.
inline Value& top() {
    if (stack.empty()) fail("empty operand stack");
    return stack.back();
}
inline size_t length(const Value& v) {
    if (holds_alternative<List>(v)) return arrayOf(v)->size();
    return stringOf(v).size();
}
} // namespace am
