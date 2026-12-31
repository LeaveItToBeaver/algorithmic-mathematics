// attempt calls a method of an algorithm and goes on after a failure. An
// algorithm has no effects and cannot use attempt, so all there is to undo is
// what the call left on the runtime stacks, and attempts never nest.
//
// Machine code has no unwind tables. A failure therefore unwinds the runtime's
// own C++ frames, which releases the references they hold, and then jumps from
// the first frame without a table back to rt_attempt. pthread_exit works the
// same way.
#include <csetjmp>
#include <unwind.h>
extern "C" { jmp_buf rt_attempt_point; }
static struct { size_t stack, frames, locals; string message; _Unwind_Exception unwinding; } attempted;
static _Unwind_Reason_Code unwound(int, _Unwind_Action actions, _Unwind_Exception_Class, _Unwind_Exception*, _Unwind_Context*, void*) {
    if (actions & _UA_END_OF_STACK) _longjmp(rt_attempt_point,1);
    return _URC_NO_REASON;
}
static void leaveAttempt(const string& message) {
    caught=nullptr;
    attempted.message=message;
    attempted.unwinding={};
    _Unwind_ForcedUnwind(&attempted.unwinding,unwound,nullptr);
    // Nothing had to be unwound.
    _longjmp(rt_attempt_point,1);
}
extern "C" {
void rt_attempt_enter() {
    attempted.stack=stack.size();
    attempted.frames=frames.size();
    attempted.locals=locals.size();
    caught=leaveAttempt;
}
// Returns 0, and once more with 1 if a failure follows. The frame that calls
// it must still exist then, so it ends in a jump instead of a call.
int rt_attempt();
asm(".pushsection .text\n.global rt_attempt\n.type rt_attempt,@function\nrt_attempt:\n"
    "subq $8,%rsp\ncall rt_attempt_enter\naddq $8,%rsp\n"
    "movl $rt_attempt_point,%edi\njmp _setjmp\n.popsection\n");
void rt_attempted() {
    caught=nullptr;
    Value answer=take();
    give(true);
    give(move(answer));
    rt_list(2);
}
void rt_attempt_failed() {
    stack.resize(attempted.stack);
    frames.resize(attempted.frames);
    locals.resize(attempted.locals);
    give(false);
    give(str(decode(attempted.message)));
    rt_list(2);
}
}
