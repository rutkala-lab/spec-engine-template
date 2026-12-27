# How level 3 is started

An issue with the label `for-architect` waits for Claude. Nothing looks for such issues on a schedule, because an empty look also uses the subscription.

1. Open the issue. The last comment of the line holds the last answer and the failed tests of both levels.
2. Start a Claude session on the product's repository with `prompts/level3.md` and the number of the issue.
3. After a correction the session runs `node dist/src/index.js corrected <issue>`; after code it opens the pull request from the branch `line/<number>` with `Closes #<number>`.
