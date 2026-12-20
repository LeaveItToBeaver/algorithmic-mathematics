#pragma once
#include <csignal>
#include <spawn.h>
#include <sstream>
#include <sys/wait.h>

// No implicit shell or PATH search. Capture is synchronous and bounded to
// 4 MiB of UTF-8 stdout. A normal run inherits all three standard streams.
static int runChild(string* output) {
    auto params=arrayOf(take());
    vector<string> values={fileName()};
    for (const auto& arg:params->items) values.push_back(utf8(stringOf(arg)));
    vector<char*> argv;
    for (auto& value:values) argv.push_back(value.data());
    argv.push_back(nullptr);
    pid_t pid;
    int pipes[2];
    posix_spawn_file_actions_t actions;
    if (output) {
        if (pipe2(pipes,O_CLOEXEC)!=0) return -1;
        // Avoid colliding with standard descriptors closed by a caller.
        if (pipes[0]<3 || pipes[1]<3 || posix_spawn_file_actions_init(&actions)!=0) {
            close(pipes[0]);
            close(pipes[1]);
            return -1;
        }
        if (posix_spawn_file_actions_adddup2(&actions,pipes[1],STDOUT_FILENO) ||
            posix_spawn_file_actions_addopen(&actions,STDIN_FILENO,"/dev/null",O_RDONLY,0) ||
            posix_spawn_file_actions_addopen(&actions,STDERR_FILENO,"/dev/null",O_WRONLY,0)) {
            posix_spawn_file_actions_destroy(&actions);
            close(pipes[0]);
            close(pipes[1]);
            return -1;
        }
    }
    int rc=posix_spawn(&pid,argv[0],output ? &actions : nullptr,nullptr,argv.data(),environ);
    if (output) {
        posix_spawn_file_actions_destroy(&actions);
        close(pipes[1]);
        if (rc==0) {
            char buf[8192];
            while (true) {
                auto n=read(pipes[0],buf,sizeof buf);
                if (n==0) break;
                if (n<0 && errno==EINTR) continue;
                if (n<0 || output->size()+size_t(n)>4194304) {
                    kill(pid,SIGKILL);
                    rc=-1;
                    break;
                }
                output->append(buf,size_t(n));
            }
        }
        close(pipes[0]);
    }
    if (rc>0) return -1;
    int status;
    while (waitpid(pid,&status,0)<0) {
        if (errno!=EINTR) fail("cannot wait for child process");
    }
    if (rc<0) return -1;
    return WIFEXITED(status) ? WEXITSTATUS(status) : 128+WTERMSIG(status);
}
extern "C" {
void rt_sys_run() { give(double(runChild(nullptr))); }
void rt_sys_capture() {
    string data;
    int status=runChild(&data);
    auto result=strings();
    Text out;
    string error;
    if (status<0) error="cannot capture child output";
    else {
        istringstream input(data);
        if (!readUtf8(input,out)) error="invalid UTF-8 from child";
    }
    result->items={str(to_string(status)),str(error.empty() ? move(out) : Text{}),str(error)};
    give(result);
}
}
