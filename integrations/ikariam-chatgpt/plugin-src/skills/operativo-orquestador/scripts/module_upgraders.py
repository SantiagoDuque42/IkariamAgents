"""Python compatibility API for the server's deterministic module review functions."""
from kernel_bridge import call


def fingerprint(value):
    return call("fingerprint", value)


def progress_key(revisions):
    return call("progressKey", revisions)


def new_debugger(module_id, account_id, world, now):
    return call("newDebugger", module_id, account_id, world, now)


def debugger_step(state, **options):
    return call("debuggerStep", state, options)


def new_learning_case(module_id, account_id, world, **options):
    return call("newLearningCase", module_id, account_id, world, options)


def resume_after_learning(state, case, **options):
    return call("resumeAfterLearning", state, case, options)


def should_ask(case, **options):
    return call("shouldAsk", case, options)


def mark_asked(case, **options):
    return call("markAsked", case, options)


def answer_learning(case, **options):
    return call("answerLearning", case, options)


def apply_learning(case, **options):
    return call("applyLearning", case, options)
