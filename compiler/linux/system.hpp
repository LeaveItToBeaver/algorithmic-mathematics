#pragma once
// Linux counterparts of compiler/system.cjs. Return typed snapshots so a
// dynamically typed alias cannot mutate an array produced by the library.
#include <chrono>
#include <ctime>
#include <fcntl.h>
#include <unistd.h>
#include <spawn.h>
#include <sys/wait.h>

static List strings() {
    auto xs=make_shared<Array>();
    xs->type="List:String";
    return xs;
}
static void splitText(const Text& s,const Text& sep,bool lines) {
    if (sep.empty()) fail("empty separator");
    auto xs=strings();
    size_t start=0;
    while (!lines || start<s.size()) {
        auto pos=s.find(sep,start);
        auto end=pos==Text::npos ? s.size() : pos;
        if (lines && end>start && s[end-1]=='\r') --end;
        xs->items.push_back(str(s.substr(start,end-start)));
        if (pos==Text::npos) break;
        start=pos+sep.size();
    }
    give(xs);
}
// wstring_convert can consume a truncated final character without throwing.
static bool readUtf8(istream& input,Text& out) {
    try {
        string bytes(istreambuf_iterator<char>(input),{});
        wstring_convert<codecvt_utf8_utf16<char16_t>,char16_t> codec;
        out=codec.from_bytes(bytes);
        if (input.bad() || codec.converted()!=bytes.size()) return false;
        for (size_t i=0;i<out.size();++i) {
            if (out[i]>=0xd800 && out[i]<=0xdfff) {
                if (out[i]>=0xdc00 || ++i==out.size() || out[i]<0xdc00 || out[i]>0xdfff) return false;
            }
        }
        return true;
    } catch (const exception&) { return false; }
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
    splitText(stringOf(take()),stringOf(sep),false);
}
void rt_sys_lines() { splitText(stringOf(take()),u"\n",true); }
void rt_sys_indexOf() {
    size_t start=size_t(num(take()));
    auto needle=take();
    auto pos=stringOf(take()).find(stringOf(needle),start);
    give(pos==Text::npos ? -1. : double(pos));
}
void rt_sys_asciiCase() {
    bool upper=boolean(take());
    Text s=stringOf(take());
    for (auto& ch:s) {
        if (upper && ch>='a' && ch<='z') ch-=32;
        if (!upper && ch>='A' && ch<='Z') ch+=32;
    }
    give(str(move(s)));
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
void rt_sys_run() {
    auto params=arrayOf(take());
    vector<string> values={fileName()};
    for (const auto& arg:params->items) values.push_back(utf8(stringOf(arg)));
    vector<char*> argv;
    for (auto& value:values) argv.push_back(value.data());
    argv.push_back(nullptr);
    pid_t pid;
    if (posix_spawn(&pid,argv[0],nullptr,nullptr,argv.data(),environ)!=0) {
        give(-1.);
        return;
    }
    int status;
    while (waitpid(pid,&status,0)<0) {
        if (errno!=EINTR) fail("cannot wait for child process");
    }
    give(double(WIFEXITED(status) ? WEXITSTATUS(status) : 128+WTERMSIG(status)));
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
void rt_sys_write() {
    auto& out=boolean(take()) ? cerr : cout;
    out<<utf8(stringOf(take()))<<flush;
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
    auto ms=boolean(take()) ? duration_cast<milliseconds>(steady_clock::now().time_since_epoch())
                            : duration_cast<milliseconds>(system_clock::now().time_since_epoch());
    give(double(ms.count()));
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
