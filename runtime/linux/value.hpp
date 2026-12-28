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
// Keep a Choice one shared pointer wide in the boxed value stack.
struct Variant {
    string id;
    List payload;
    string tag() const { return id.substr(id.find('#')+1); }
};
struct Choice {
    shared_ptr<const Variant> value;
    bool operator==(const Choice& other) const {
        return value == other.value || (!value->payload && !other.value->payload && value->id == other.value->id);
    }
};
// The wide kinds share a 64-bit payload. Promote before operating so even
// signed minimum divided by -1 can be checked without undefined behavior.
struct Wide {
    uint64_t bits;
    bool signedKind;
    __int128 value() const {
        if (signedKind && bits > INT64_MAX) return __int128(bits) - (__int128(1) << 64);
        return bits;
    }
    bool operator==(const Wide& other) const { return value() == other.value(); }
};
using Value = variant<monostate, bool, double, String, List, Object, Handle, Choice, Wide>;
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
    explicit Collection(string name):type(move(name)) {}
};
[[noreturn]] inline void fail(const string& message);
// Checked code retains the nominal type. Native code only needs the
// ordinal of a nullary member between entry, exit and continuation points.
inline int64_t ordinal(const Value& value) {
    const auto& id=get<Choice>(value).value->id;
    size_t start=id.find(':',5)+1;
    const auto tag=id.substr(id.find('#')+1);
    for (int64_t n=0; ; ++n) {
        const auto end=id.find('.',start);
        if (end==string::npos) fail("invalid enum tag");
        if (id.compare(start,end-start,tag)==0) return n;
        start=end+1;
    }
}
inline Choice choiceAt(int64_t index, const string& id) {
    size_t start=id.find(':',5)+1;
    for (int64_t n=0; ; ++n) {
        const auto end=id.find('.',start);
        if (end==string::npos) fail("invalid enum ordinal");
        if (n==index) {
            return Choice{make_shared<const Variant>(Variant{id+"#"+id.substr(start,end-start),{}})};
        }
        start=end+1;
    }
}
struct Array : enable_shared_from_this<Array> {
    vector<Value> items;
    Words words;
    string type;
    bool choices() const { return type.rfind("List:Enum:",0)==0 && type.back()=='.'; }
    bool packed() const {
        return type=="List:Z" || type=="List:N" || type=="List:i8" || type=="List:u8" ||
            type=="List:i16" || type=="List:u16" || type=="List:i32" || type=="List:u32" || choices();
    }
    size_t size() const { return words.size()+items.size(); }
    Value at(size_t i) const {
        if (words.empty()) return items.at(i);
        if (choices()) return choiceAt(words.at(i), type.substr(5));
        return unpack(words.at(i));
    }
};
struct Field { string key, writable; Value value; };
struct Record { string type; vector<Field> fields; };

[[noreturn]] inline void fail(const string& message) {
    cerr << message << '\n';
    exit(1);
}
inline Wide wide(__int128 n, bool sign) {
    if (sign ? n < INT64_MIN || n > INT64_MAX : n < 0 || n > __int128(UINT64_MAX))
        fail(sign ? "i64 overflow" : "u64 overflow");
    return Wide{static_cast<uint64_t>(n), sign};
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
inline void bounded(const Value& v, const string& type, double lo, double hi) {
    auto n = get_if<double>(&v);
    if (!n || !whole(*n) || *n < lo || *n > hi) fail("expected " + type);
}
inline bool oneScalar(const Text& s) {
    if (s.size() == 1) return s[0] < 0xd800 || s[0] > 0xdfff;
    return s.size() == 2 && s[0] >= 0xd800 && s[0] <= 0xdbff && s[1] >= 0xdc00 && s[1] <= 0xdfff;
}
inline Value check(Value v, const string& type) {
    if (type == "Any") return v;
    if (type == "i64" || type == "u64") {
        if (auto w = get_if<Wide>(&v)) return wide(w->value(), type == "i64");
        if (!holds_alternative<double>(v)) fail("expected " + type);
        return wide(static_cast<int64_t>(integer(num(v))), type == "i64");
    }
    if (auto w = get_if<Wide>(&v); w && (type == "Z" || type == "N" || type == "i8" || type == "u8"
          || type == "i16" || type == "u16" || type == "i32" || type == "u32")) {
        const auto n = w->value();
        if (n < -9007199254740991LL || n > 9007199254740991LL) fail("integer outside the safe range");
        v = static_cast<double>(n);
    }
    if (type == "Z" || type == "N") {
        if (type == "N" && num(v) < 0) fail("expected uint");
        integer(num(v));
    } else if (type == "i8") bounded(v, type, -128, 127);
    else if (type == "u8") bounded(v, type, 0, 255);
    else if (type == "i16") bounded(v, type, -32768, 32767);
    else if (type == "u16") bounded(v, type, 0, 65535);
    else if (type == "i32") bounded(v, type, -2147483648., 2147483647.);
    else if (type == "u32") bounded(v, type, 0, 4294967295.);
    else if (type == "f32") {
        const double x = num(v);
        // Halfway from the largest finite binary32 value to 2^128.
        // The tie rounds to infinity. Values just below it round down.
        if (!(abs(x) < 0x1.ffffffp127)) fail("expected f32");
        if (abs(x) > numeric_limits<float>::max()) return copysign(double(numeric_limits<float>::max()), x);
        return static_cast<double>(static_cast<float>(x));
    } else if (type == "char") {
        if (!holds_alternative<String>(v) || !oneScalar(stringOf(v))) fail("expected char");
    } else if (type == "String") stringOf(v);
    else if (type == "Bool") boolean(v);
    else if (type == "Number") num(v);
    else if (type == "R") {
        if (!isfinite(num(v))) fail("expected finite number");
    } else if (type == "Unit") {
        if (v.index() != 0) fail("expected void");
    } else if (type.rfind("Enum:", 0) == 0) {
        auto e = get_if<Choice>(&v);
        if (!e || e->value->id.compare(0, e->value->id.find('#'), type) != 0)
            fail("expected " + type.substr(5, type.find(':', 5) - 5));
    } else if (!type.empty() && type[0] == '(') {
        auto xs = arrayOf(v);
        if (xs->type == type) return v;
        auto copy = make_shared<Array>();
        copy->type = type;
        size_t start = 1, depth = 0;
        for (size_t i = 1; i < type.size(); ++i) {
            if (depth == 0 && (type[i] == ',' || type[i] == ')')) {
                if (copy->size() == xs->size()) fail("wrong tuple length");
                copy->items.push_back(check(xs->at(copy->size()), type.substr(start, i-start)));
                start = i + 1;
            } else if (type[i] == '(') ++depth;
            else if (type[i] == ')') --depth;
        }
        if (copy->size() != xs->size()) fail("wrong tuple length");
        return copy;
    } else if (type == "List") arrayOf(v);
    else if (type.rfind("List:",0) == 0) {
        auto xs = arrayOf(v);
        if (xs->type != type) {
            auto copy = make_shared<Array>();
            copy->type = type;
            const auto scalar=type.substr(5);
            const bool packed=copy->packed(), choices=copy->choices();
            if (packed) copy->words.reserve(xs->size());
            else copy->items.reserve(xs->size());
            for (size_t i=0;i<xs->size();++i) {
                auto x=check(xs->at(i),scalar);
                if (packed) copy->words.push_back(choices ? ordinal(x) : pack(num(x)));
                else copy->items.push_back(move(x));
            }
            return copy;
        }
    } else if (auto h=get_if<Handle>(&v)) {
        if ((*h)->type!=type) fail("expected " + type);
    } else if (recordOf(v)->type != type) fail("expected " + type);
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
    if (auto p=get_if<Wide>(&v)) {
        const auto digits = p->signedKind ? to_string(static_cast<int64_t>(p->value())) : to_string(p->bits);
        return json ? quoteText(decode(digits)) : digits;
    }
    if (auto p=get_if<Choice>(&v)) {
        const auto name = p->value->tag();
        if (p->value->payload) {
            return "{\"tag\":" + quoteText(decode(name)) + ",\"values\":" +
                formatValue(p->value->payload, true, seen) + "}";
        }
        return json ? quoteText(decode(name)) : name;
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
        for (auto& field:recordOf(v)->fields) {
            if (field.value.index()==0) continue;
            if (out.size()>1) out += ',';
            out += "\"" + field.key + "\":" + formatValue(field.value,true,seen);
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
