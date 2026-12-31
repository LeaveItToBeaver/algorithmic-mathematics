#pragma once
// Keep map/set iteration deterministic. Native entries are ordered by UTF-16,
// matching the lexical sort of the JS snapshots. Sets store only keys.
static Handle collection(const string& type) {
    auto value=take();
    if (auto h=get_if<Handle>(&value); h && (*h)->type==type) return move(*h);
    fail("expected "+type);
}
static void keys(const string& type) {
    auto source=collection(type);
    auto xs=strings();
    for (const auto& item:source->entries) xs->items.push_back(str(item.first));
    give(xs);
}
static void hasEntry(const string& type) {
    auto key=take();
    give(collection(type)->entries.count(stringOf(key))!=0);
}
static void removeEntry(const string& type) {
    auto key=take();
    give(collection(type)->entries.erase(stringOf(key))!=0);
}
// Consume a checked integer before converting it to an unsigned index.
static size_t intIndex() {
    double i=integer(num(take()));
    if (i<0) fail("expected uint");
    return size_t(i);
}
extern "C" {
void rt_sys_newMap() { give(make_shared<Collection>("StringMap")); }
void rt_sys_mapSize() { give(double(collection("StringMap")->entries.size())); }
void rt_sys_mapHas() { hasEntry("StringMap"); }
void rt_sys_mapSet() {
    auto value=take(),key=take();
    collection("StringMap")->entries[stringOf(key)]=get<String>(value);
    rt_unit();
}
void rt_sys_mapGet() {
    auto fallback=take(),key=take();
    auto source=collection("StringMap");
    auto it=source->entries.find(stringOf(key));
    give(it==source->entries.end() ? fallback : it->second);
}
void rt_sys_mapRemove() { removeEntry("StringMap"); }
void rt_sys_mapKeys() { keys("StringMap"); }
void rt_sys_newSet() { give(make_shared<Collection>("StringSet")); }
void rt_sys_setSize() { give(double(collection("StringSet")->entries.size())); }
void rt_sys_setHas() { hasEntry("StringSet"); }
void rt_sys_setAdd() {
    auto key=take();
    give(collection("StringSet")->entries.emplace(stringOf(key),nullptr).second);
}
void rt_sys_setRemove() { removeEntry("StringSet"); }
void rt_sys_setValues() { keys("StringSet"); }
void rt_sys_newStrings() { give(make_shared<Collection>("StringBuffer")); }
void rt_sys_appendString() {
    auto item=take();
    collection("StringBuffer")->items.push_back(move(item));
    rt_unit();
}
void rt_sys_strings() {
    const bool drain=boolean(take());
    auto xs=strings();
    auto b=collection("StringBuffer");
    if (drain) xs->items.swap(b->items);
    else xs->items=b->items;
    give(xs);
}
void rt_sys_newInts() { give(make_shared<Collection>("IntBuffer")); }
void rt_sys_appendInt() {
    auto word=pack(num(take()));
    collection("IntBuffer")->words.push_back(word);
    rt_unit();
}
void rt_sys_intAt() {
    size_t i=intIndex();
    auto buffer=collection("IntBuffer");
    if (i>=buffer->words.size()) fail("index out of bounds: "+to_string(i));
    give(unpack(buffer->words[i]));
}
void rt_sys_setInt() {
    auto word=pack(num(take()));
    size_t i=intIndex();
    auto buffer=collection("IntBuffer");
    if (i>=buffer->words.size()) fail("index out of bounds: "+to_string(i));
    buffer->words[i]=word;
    rt_unit();
}
// A list of numbers keeps their bits in words. One of references is an array.
void rt_sys_newNums() { give(make_shared<Collection>("NumBuffer")); }
void rt_sys_appendNum() {
    int64_t word;
    const double d=num(take());
    memcpy(&word,&d,8);
    collection("NumBuffer")->words.push_back(word);
    rt_unit();
}
void rt_sys_numAt() {
    size_t i=intIndex();
    auto buffer=collection("NumBuffer");
    if (i>=buffer->words.size()) fail("index out of bounds: "+to_string(i));
    double d;
    memcpy(&d,&buffer->words[i],8);
    give(d);
}
void rt_sys_setNum() {
    const double d=num(take());
    size_t i=intIndex();
    auto buffer=collection("NumBuffer");
    if (i>=buffer->words.size()) fail("index out of bounds: "+to_string(i));
    memcpy(&buffer->words[i],&d,8);
    rt_unit();
}
void rt_sys_append() {
    auto item=take();
    arrayOf(take())->items.push_back(move(item));
    rt_unit();
}
void rt_sys_setAt() {
    auto item=take();
    size_t i=intIndex();
    auto xs=arrayOf(take());
    if (i>=xs->items.size()) fail("index out of bounds: "+to_string(i));
    xs->items[i]=move(item);
    rt_unit();
}
void rt_sys_link() {
    auto item=take();
    checkEdge(arrayOf(take()).get(),item);
    rt_unit();
}
void rt_sys_cut() {
    size_t n=intIndex();
    auto value=take();
    if (auto h=get_if<Handle>(&value)) {
        if (n<(*h)->words.size()) (*h)->words.resize(n);
    } else if (auto xs=arrayOf(value); n<xs->items.size()) xs->items.resize(n);
    rt_unit();
}
void rt_sys_ints() {
    const bool drain=boolean(take());
    auto xs=make_shared<Array>();
    xs->type="List:Z";
    auto b=collection("IntBuffer");
    if (drain) xs->words.swap(b->words);
    else xs->words=b->words;
    give(xs);
}
// std.Arrays checks the width. Rows copy packed words, keeping negative zero.
void rt_sys_chunks() {
    size_t width=intIndex();
    auto xs=arrayOf(take());
    if (!xs->packed() || width==0) fail("expected an integer snapshot and a positive width");
    auto rows=make_shared<Array>();
    rows->type="List:List:Z";
    const auto& words=xs->words;
    for (size_t i=0;i<words.size();i+=width) {
        auto row=make_shared<Array>();
        row->type="List:Z";
        row->words.assign(words.begin()+i,words.begin()+min(words.size(),i+width));
        rows->items.push_back(move(row));
    }
    give(rows);
}
}
