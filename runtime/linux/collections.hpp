#pragma once
// Keep map/set iteration deterministic. Native entries are ordered by UTF-16,
// matching the lexical sort of the JS snapshots. Sets store only keys.
static Handle collection(const string& type) {
    return get<Handle>(check(take(),type));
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
static void appendItem(const string& type) {
    auto item=take();
    collection(type)->items.push_back(move(item));
    rt_unit();
}
static void snapshot(const string& type,const string& target) {
    auto xs=make_shared<Array>();
    xs->type=target;
    xs->items=collection(type)->items;
    give(xs);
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
void rt_sys_appendString() { appendItem("StringBuffer"); }
void rt_sys_strings() { snapshot("StringBuffer","List:String"); }
void rt_sys_newInts() { give(make_shared<Collection>("IntBuffer")); }
void rt_sys_appendInt() { appendItem("IntBuffer"); }
void rt_sys_intAt() {
    size_t i=size_t(num(take()));
    auto buffer=collection("IntBuffer");
    if (i>=buffer->items.size()) fail("index out of bounds");
    give(buffer->items[i]);
}
void rt_sys_setInt() {
    auto value=take();
    size_t i=size_t(num(take()));
    auto buffer=collection("IntBuffer");
    if (i>=buffer->items.size()) fail("index out of bounds");
    buffer->items[i]=move(value);
    rt_unit();
}
void rt_sys_ints() { snapshot("IntBuffer","List:Z"); }
}
