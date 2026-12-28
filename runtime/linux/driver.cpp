// Native Linux CLI. Only the companion AMLang compiler is invoked to build.
#include "link.hpp"
#include <iostream>
#include <sys/wait.h>
using namespace am;

static int launch(const vector<string>& args,string* output=nullptr) {
    vector<char*> argv;
    for (auto& arg:args) argv.push_back(const_cast<char*>(arg.c_str()));
    argv.push_back(nullptr);
    int pipes[2];
    if (output && pipe(pipes)<0) throw runtime_error("cannot open compiler pipe");
    pid_t pid=fork();
    if (pid<0) throw runtime_error("cannot launch "+args[0]);
    if (pid==0) {
        if (output) {
            close(pipes[0]);
            if (dup2(pipes[1],STDOUT_FILENO)<0) _exit(126);
            close(pipes[1]);
        }
        execv(argv[0],argv.data());
        perror(argv[0]);
        _exit(127);
    }
    if (output) {
        close(pipes[1]);
        char buf[16384];
        for (;;) {
            auto n=read(pipes[0],buf,sizeof buf);
            if (n<0 && errno==EINTR) continue;
            if (n<0) throw runtime_error("compiler read failed");
            if (n==0) break;
            output->append(buf,n);
        }
        close(pipes[0]);
    }
    int status;
    while (waitpid(pid,&status,0)<0) if (errno!=EINTR) throw runtime_error("wait failed");
    if (WIFEXITED(status)) return WEXITSTATUS(status);
    cerr<<args[0]<<" terminated by signal "<<WTERMSIG(status)<<'\n';
    return 128+WTERMSIG(status);
}
struct Temp {
    string name=(fs::temp_directory_path()/"amlang-XXXXXX").string();
    Temp() { if (!mkdtemp(name.data())) throw runtime_error("cannot create temporary directory"); }
    ~Temp() { unlink((name+"/app").c_str()); rmdir(name.c_str()); }
};
int main(int argc,char** argv) try {
    auto home=fs::read_symlink("/proc/self/exe").parent_path();
    string command=argc>1 ? argv[1] : "--help";
    if ((command=="--version" || command=="version") && argc==2) {
        cout<<"AMLang "<<AMLANG_VERSION<<'\n';
        return 0;
    }
    if (command=="--help" || command=="help") {
        cout<<"AMLang / Linux x86-64\nam --version\nam build source.am output\nam run source.am [args...]\n"
              "am check source.am [--strict]\nam test source.am\nam ir source.am\nam loops source.am\n"
              "am rebuild compiler/compiler.am new-amc\n";
        return 0;
    }
    if (command=="--link" && argc==4) {
        writeNew(argv[3],linkProgram(home,contents(argv[2])));
        return 0;
    }
    bool strict=command=="check" && argc==4 && string(argv[3])=="--strict";
    if (argc<3 || !(strict || command=="run" || ((command=="build" || command=="rebuild") && argc==4) ||
        ((command=="test" || command=="check" || command=="ir" || command=="loops") && argc==3)))
        throw runtime_error("invalid arguments, see am --help");
    string mode=command=="test" ? "x64-test" : command=="ir" || command=="loops" ? command : "x64";
    if (command=="check") mode=strict ? "x64-strict" : "x64-check";
    vector<string> compile={(home/"amc").string(),argv[2],mode,(home/"std/index").string()};
    if (command=="ir" || command=="loops") return launch(compile);
    string obj;
    if (int status=launch(compile,&obj)) return status;
    auto image=linkProgram(home,obj);
    if (command=="check") { cout<<"OK "<<argv[2]<<'\n'; return 0; }
    if (command=="build") { writeNew(argv[3],image); return 0; }
    Temp temp;
    if (command=="rebuild") {
        // Only execute a compiler explicitly requested by the developer.
        // Changes to code generation can require a generation to settle.
        for (int i=1;i<=2;++i) {
            writeNew(temp.name+"/app",image);
            compile[0]=temp.name+"/app";
            obj.clear();
            if (int status=launch(compile,&obj)) return status;
            fs::remove(temp.name+"/app");
            auto next=linkProgram(home,obj);
            if (i==2 && image!=next) throw runtime_error("native stages 2 and 3 differ");
            image=move(next);
        }
        writeNew(argv[3],image);
        cout<<"Native stages 2 and 3 are identical. Built "<<argv[3]<<'\n';
        return 0;
    }
    vector<string> run={temp.name+"/app"};
    for (int i=3;i<argc;++i) run.emplace_back(argv[i]);
    writeNew(run[0],image);
    return launch(run);
} catch (const exception& e) {
    cerr<<e.what()<<'\n';
    return 1;
}
