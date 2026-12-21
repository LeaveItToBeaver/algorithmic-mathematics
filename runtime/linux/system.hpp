#pragma once
// Linux counterparts of runtime/node/system.cjs. Return typed snapshots so a
// dynamically typed alias cannot mutate an array produced by the library.
#include <chrono>
#include <ctime>
#include <fcntl.h>
#include <unistd.h>
#include <sys/stat.h>
#include <csignal>

static List strings() {
    auto xs=make_shared<Array>();
    xs->type="List:String";
    return xs;
}
static void splitText(const Text& s,const Text& sep) {
    if (sep.empty()) fail("empty separator");
    auto xs=strings();
    size_t start=0;
    while (true) {
        auto pos=s.find(sep,start);
        auto end=pos==Text::npos ? s.size() : pos;
        xs->items.push_back(str(s.substr(start,end-start)));
        if (pos==Text::npos) break;
        start=pos+sep.size();
    }
    give(xs);
}
// wstring_convert can consume a truncated final character without throwing.
static bool validUtf8(const string& bytes,Text& out) {
    try {
        wstring_convert<codecvt_utf8_utf16<char16_t>,char16_t> codec;
        out=codec.from_bytes(bytes);
        // Reject surrogate code points, including separately encoded pairs.
        return codec.converted()==bytes.size() && codec.to_bytes(out)==bytes;
    } catch (const exception&) { return false; }
}
static bool readUtf8(istream& input,Text& out) {
    string bytes(istreambuf_iterator<char>(input),{});
    return !input.bad() && validUtf8(bytes,out);
}
static string fileName() {
    auto path=utf8(stringOf(take()));
    if (path.find('\0')!=string::npos) fail("invalid file name");
    return path;
}
static bool createNew(const string& path,const string& data) {
    int fd=open(path.c_str(),O_WRONLY|O_CREAT|O_EXCL|O_CLOEXEC,0600);
    if (fd<0) return false;
    size_t pos=0;
    while (pos<data.size()) {
        ssize_t n=write(fd,data.data()+pos,data.size()-pos);
        if (n<0 && errno==EINTR) continue;
        if (n<=0) break;
        pos+=size_t(n);
    }
    return close(fd)==0 && pos==data.size();
}
extern "C" {
void rt_sys_split() {
    auto sep=take();
    splitText(stringOf(take()),stringOf(sep));
}
void rt_sys_indexOf() {
    size_t start=size_t(num(take()));
    auto needle=take();
    auto pos=stringOf(take()).find(stringOf(needle),start);
    give(pos==Text::npos ? -1. : double(pos));
}
void rt_sys_decimal() {
    const auto input=utf8(stringOf(take()));
    char* end=nullptr;
    const auto result=strtod(input.c_str(),&end);
    if (end!=input.c_str()+input.size()) fail("invalid decimal");
    give(result);
}
void rt_sys_codeUnit() {
    size_t pos=size_t(num(take()));
    auto value=take();
    if (pos>=stringOf(value).size()) fail("index out of bounds");
    give(double(stringOf(value)[pos]));
}
void rt_sys_character() {
    unsigned n=unsigned(num(take()));
    if (n>0x10ffff || (n>=0xd800 && n<=0xdfff)) fail("invalid Unicode scalar");
    if (n<65536) give(str(Text(1,char16_t(n))));
    else {
        n-=65536;
        give(str(Text{char16_t(0xd800+(n>>10)),char16_t(0xdc00+(n&1023))}));
    }
}
void rt_sys_args() {
    auto xs=strings();
    for (const auto& s:args) xs->items.push_back(str(s));
    give(xs);
}
void rt_sys_stdin() {
    Text input;
    if (!readUtf8(cin,input)) fail("cannot read UTF-8 from stdin");
    give(str(move(input)));
}
void rt_sys_readLine() {
    const auto limit=size_t(num(take()));
    auto result=strings();
    string bytes;
    int ch;
    while ((ch=cin.get())!=EOF && ch!='\n') {
        // Keep at most one extra CR and one overflow byte, then drain.
        if (bytes.size()<limit+2) bytes.push_back(char(ch));
    }
    if (ch=='\n' && !bytes.empty() && bytes.back()=='\r') bytes.pop_back();
    Text value;
    if (cin.bad()) result->items.push_back(str("io"));
    else if (ch==EOF && bytes.empty()) result->items.push_back(str("eof"));
    else if (bytes.size()>limit) result->items.push_back(str("limit"));
    else if (!validUtf8(bytes,value)) result->items.push_back(str("utf8"));
    else result->items={str("ok"),str(move(value))};
    give(result);
}
void rt_sys_write() {
    auto& out=boolean(take()) ? cerr : cout;
    auto previous=signal(SIGPIPE,SIG_IGN);
    out<<utf8(stringOf(take()))<<flush;
    signal(SIGPIPE,previous);
    if (!out) fail("short write");
    rt_unit();
}
void rt_sys_exit() { exit(int(num(take()))); }
void rt_sys_env() {
    auto fallback=take();
    auto name=utf8(stringOf(take()));
    const char* value=getenv(name.c_str());
    give(value ? str(string(value)) : fallback);
}
void rt_sys_tryRead() {
    auto path=fileName();
    error_code ec;
    Text contents;
    bool ok=false;
    if (filesystem::is_regular_file(path,ec)) {
        ifstream input(path,ios::binary);
        ok=input && readUtf8(input,contents);
    }
    auto pair=strings();
    pair->items.push_back(str(ok ? move(contents) : Text{}));
    pair->items.push_back(str(ok ? "" : "cannot read UTF-8 file: "+path));
    give(pair);
}
void rt_sys_chunk() {
    const size_t limit=num(take());
    const off_t offset=num(take());
    const int fd=open(fileName().c_str(),O_RDONLY|O_CLOEXEC|O_NONBLOCK);
    struct stat info{};
    bool ok=fd>=0 && fstat(fd,&info)==0 && S_ISREG(info.st_mode) && offset<=info.st_size;
    string bytes(ok ? min(limit,size_t(info.st_size-offset)) : 0, '\0');
    size_t n=0;
    while (n<bytes.size()) {
        auto got=pread(fd,bytes.data()+n,bytes.size()-n,offset+n);
        if (got<0 && errno==EINTR) continue;
        if (got<=0) { ok=false; break; }
        n+=size_t(got);
    }
    if (fd>=0) close(fd);
    if (ok && n && offset+off_t(n)<info.st_size) {
        size_t i=n-1;
        while (i && (bytes[i]&192)==128) --i;
        const unsigned char lead=bytes[i];
        const size_t width=lead>=240 ? 4 : lead>=224 ? 3 : lead>=192 ? 2 : 1;
        if (i+width>n) bytes.resize(i);
    }
    Text value;
    ok=ok && validUtf8(bytes,value);
    auto result=strings();
    result->items={str(ok ? move(value) : Text{}),str(ok ? to_string(bytes.size()) : "")};
    give(result);
}
void rt_sys_create() {
    auto data=utf8(stringOf(take()));
    auto path=fileName();
    give(str(createNew(path,data) ? "" : "cannot create file: "+path));
}
void rt_sys_isFile() {
    error_code ec;
    give(filesystem::is_regular_file(fileName(),ec));
}
void rt_sys_entries() {
    auto path=fileName();
    auto xs=strings();
    error_code ec;
    for (filesystem::directory_iterator it(path,ec),end; !ec && it!=end; it.increment(ec)) {
        xs->items.push_back(str(it->path().filename().string()));
    }
    if (ec) fail("cannot list directory: "+path);
    sort(xs->items.begin(),xs->items.end(),[](const Value& a,const Value& b) {
        return stringOf(a)<stringOf(b);
    });
    give(xs);
}
void rt_sys_clock() {
    using namespace chrono;
    if (boolean(take())) give(double(duration_cast<microseconds>(steady_clock::now().time_since_epoch()).count()));
    else give(double(duration_cast<milliseconds>(system_clock::now().time_since_epoch()).count()));
}
void rt_sys_iso() {
    auto ms=static_cast<long long>(num(take()));
    time_t seconds=ms/1000;
    tm utc{};
    char date[32],fraction[8];
    if (!gmtime_r(&seconds,&utc) || !strftime(date,sizeof date,"%Y-%m-%dT%H:%M:%S",&utc))
        fail("invalid timestamp");
    snprintf(fraction,sizeof fraction,".%03dZ",int(ms%1000));
    give(str(string(date)+fraction));
}
}
