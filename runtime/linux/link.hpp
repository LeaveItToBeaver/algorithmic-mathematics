#pragma once
// A minimal static linker for the AM64-1 object stream. The runtime's
// executable section and symbol addresses are fixed when the SDK is built.
#include <charconv>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <map>
#include <sstream>
#include <stdexcept>
#include <vector>
#include <fcntl.h>
#include <unistd.h>

namespace am {
using namespace std;
namespace fs=std::filesystem;
inline string contents(const fs::path& path) {
    ifstream in(path,ios::binary);
    if (!in) throw runtime_error("cannot read "+path.string());
    return string(istreambuf_iterator<char>(in),{});
}
inline uint32_t number(string_view s,int radix) {
    uint32_t n=0;
    auto end=s.data()+s.size();
    auto r=from_chars(s.data(),end,n,radix);
    if (r.ec!=errc() || r.ptr!=end) throw runtime_error("invalid AM64 number");
    return n;
}
struct Fixup { size_t offset; string name; };
inline string linkProgram(const fs::path& home, const string& input) {
    string image=contents(home/"runtime.elf");
    ifstream symbols(home/"runtime.map");
    uint32_t base,offset,capacity;
    if (!(symbols>>hex>>base>>offset>>capacity) || capacity>image.size() ||
        offset>image.size()-capacity || capacity!=1048576)
        throw runtime_error("invalid runtime map");
    map<string,int64_t> targets;
    string name;
    uint32_t address;
    while (symbols>>address>>name) targets.emplace(name,address);

    istringstream object(input);
    string line,code;
    vector<Fixup> fixes;
    if (!getline(object,line) || line!="AM64-1") throw runtime_error("expected AM64-1 object");
    auto word=[&](uint32_t x) { code.append(reinterpret_cast<const char*>(&x),4); };
    while (getline(object,line)) {
        if (line.empty() || line.find('\0')!=string::npos) throw runtime_error("invalid AM64 line");
        switch(line.front()) {
        case ':':
            if (!targets.emplace(line.substr(1),base+code.size()).second)
                throw runtime_error("duplicate symbol "+line);
            break;
        case '#': word(number(line.substr(1),10)); break;
        case '$': case '%': {
            char bytes[8];
            const char* end=line.data()+line.size();
            if (line.front()=='$') {
                int64_t n=0;
                auto r=from_chars(line.data()+1,end,n);
                if (r.ec==errc::result_out_of_range) n=INT64_MAX;
                else if (r.ec!=errc() || r.ptr!=end) throw runtime_error("invalid AM64 integer");
                memcpy(bytes,&n,8);
            } else {
                char* last=nullptr;
                double d=line=="%pi" ? acos(-1.) : strtod(line.c_str()+1,&last);
                if (line!="%pi" && last!=end) throw runtime_error("invalid AM64 number");
                memcpy(bytes,&d,8);
            }
            code.append(bytes,8);
            break;
        }
        case '@': case '&':
            fixes.push_back({code.size(),line});
            word(0);
            break;
        default:
            if (line.size()%2!=0) throw runtime_error("incomplete instruction");
            for (size_t i=0;i<line.size();i+=2) code+=char(number(string_view(line).substr(i,2),16));
        }
        if (code.size()>capacity) throw runtime_error("AM64 code exceeds 1 MiB");
    }
    if (code.empty()) throw runtime_error("empty object");
    for (auto& fix:fixes) {
        string id=fix.name;
        if (id.front()=='&') {
            if (targets.emplace(id,base+code.size()).second) {
                code+=id.substr(1);
                code+='\0';
                if (code.size()>capacity) throw runtime_error("AM64 code and constants exceed 1 MiB");
            }
        } else id.erase(0,1);
        auto found=targets.find(id);
        if (found==targets.end()) throw runtime_error("undefined symbol "+id);
        int64_t delta=found->second-(int64_t(base)+int64_t(fix.offset)+4);
        if (delta<INT32_MIN || delta>INT32_MAX) throw runtime_error("relocation out of range");
        int32_t rel=int32_t(delta);
        memcpy(&code[fix.offset],&rel,4);
    }
    image.replace(offset,code.size(),code);
    return image;
}
inline void writeNew(const fs::path& target, const string& bytes) {
    int fd=open(target.c_str(),O_WRONLY|O_CREAT|O_EXCL|O_CLOEXEC,0755);
    if (fd<0) throw runtime_error("cannot create "+target.string()+": "+strerror(errno));
    size_t n=0;
    while (n<bytes.size()) {
        ssize_t sent=write(fd,bytes.data()+n,bytes.size()-n);
        if (sent<0 && errno==EINTR) continue;
        if (sent<=0) break;
        n+=size_t(sent);
    }
    if (close(fd)<0 || n!=bytes.size()) {
        unlink(target.c_str());
        throw runtime_error("failed writing executable");
    }
}
} // namespace am
