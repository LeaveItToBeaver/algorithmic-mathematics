#pragma once
// Bytes and system calls. A kind is the width of an integer, plus 16 if it is
// signed. See compiler/frontend/System.am and $load in runtime/node.
static_assert(__BYTE_ORDER__==__ORDER_LITTLE_ENDIAN__);
static size_t popKind() { return size_t(num(take())); }
// The memory of width bytes at an index, after the arguments that follow it.
static unsigned char* place(size_t width) {
    const size_t at=intIndex();
    auto bytes=collection("Bytes");
    if (width>bytes->size || at>bytes->size-width) fail("index out of bounds: "+to_string(at));
    return bytes->bytes+at;
}
static void noFit(double value, size_t kind) {
    fail(format(value)+" does not fit in "+(kind>16 ? "an int" : "a uint")+to_string((kind&15)*8));
}
extern "C" {
void rt_sys_newBytes() {
    const size_t size=intIndex();
    auto made=make_shared<Collection>("Bytes");
    made->bytes=static_cast<unsigned char*>(calloc(size ? size : 1,1));
    if (!made->bytes) fail("out of memory");
    made->size=size;
    give(made);
}
void rt_sys_span() {
    const size_t to=intIndex(), from=intIndex();
    auto all=collection("Bytes");
    if (from>to || to>all->size)
        fail("no bytes from "+to_string(from)+" to "+to_string(to)+" in "+to_string(all->size));
    auto made=make_shared<Collection>("Bytes");
    made->bytes=all->bytes+from;
    made->size=to-from;
    made->owner=all->owner ? all->owner : all;
    give(made);
}
void rt_sys_copyBytes() {
    auto from=collection("Bytes");
    const size_t at=intIndex();
    auto to=collection("Bytes");
    if (from->size>to->size || at>to->size-from->size)
        fail("no room for "+to_string(from->size)+" bytes at "+to_string(at)+" in "+to_string(to->size));
    memmove(to->bytes+at,from->bytes,from->size);
    rt_unit();
}
void rt_sys_load() {
    const size_t kind=popKind(), width=kind&15;
    uint64_t raw=0;
    memcpy(&raw,place(width),width);
    int64_t value=int64_t(raw);
    if (kind>16 && width<8) {
        const unsigned spare=unsigned(64-width*8);
        value=int64_t(raw<<spare)>>spare;
    }
    if (width==8 && (value>9007199254740991 || value<(kind==8 ? 0 : -9007199254740991))) fail("the 8 bytes hold no int");
    give(double(value));
}
void rt_sys_store() {
    const double value=integer(num(take()));
    const size_t kind=popKind(), width=kind&15;
    auto to=place(width);
    const double limit=width==8 ? 9007199254740992. : double(uint64_t(1)<<(kind>16 ? width*8-1 : width*8));
    if (value>=limit || value<(kind>16 ? -limit : 0)) noFit(value,kind);
    const int64_t word=int64_t(value);
    memcpy(to,&word,width);
    rt_unit();
}
void rt_sys_loadReal() {
    const size_t width=popKind();
    const auto from=place(width);
    float small;
    double value;
    if (width==4) { memcpy(&small,from,4); value=small; }
    else memcpy(&value,from,8);
    give(value);
}
void rt_sys_storeReal() {
    const double value=num(take());
    const size_t width=popKind();
    auto to=place(width);
    const float small=float(value);
    if (width==4 && !isfinite(small)) fail(format(value)+" does not fit in 4 bytes");
    if (width==4) memcpy(to,&small,4);
    else memcpy(to,&value,8);
    rt_unit();
}
// The result of the kernel, which is below zero for an error.
void rt_sys_call() {
    auto args=arrayOf(take());
    const long number=long(num(take()));
    long words[6]={};
    if (args->size()>6) fail("a system call takes at most 6 arguments");
    for (size_t i=0;i<args->size();++i) {
        const Value v=args->at(i);
        if (auto h=get_if<Handle>(&v); h && (*h)->type=="Bytes") words[i]=reinterpret_cast<long>((*h)->bytes);
        else words[i]=long(integer(num(v)));
    }
    long result;
    register long r10 asm("r10")=words[3];
    register long r8 asm("r8")=words[4];
    register long r9 asm("r9")=words[5];
    asm volatile("syscall" : "=a"(result) : "a"(number),"D"(words[0]),"S"(words[1]),"d"(words[2]),"r"(r10),"r"(r8),"r"(r9)
        : "rcx","r11","memory");
    give(double(result));
}
}
