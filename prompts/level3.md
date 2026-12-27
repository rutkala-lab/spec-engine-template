# Level 3: one issue that two coders could not finish

You get the issue, the last answer and the failed tests of both levels. Work in this order.

1. **Decide first: is the issue wrong, or is it hard?** Run the scenario checks on the last answer and read what they expect. It is wrong when an example contradicts the goal or the code of today, when a check asks for something the issue does not say, when a named file is not the place of the change, or when it can be read in two ways.
2. **Wrong:** correct the issue, or its check in `.assembly/proof/`. Change what the scripts read as well as the text. Do not write the code. The issue starts again at the formal review with level 1. If it was corrected once before, stop and tell the owner in plain words what does not fit.
3. **Hard:** write the code on the branch `line/<number>`. Only the files the issue names. You may not change a scenario check, a test, a rule or the design: the tests of the pull request refuse it. The same tests and the same merge as for every other coder.
4. **Write down what a cheaper coder lacked** in one sentence on the issue: a missing example, a rule, a file it did not see. The architect turns it into a rule or a template.
