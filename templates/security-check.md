<!-- A session that did not build the product fills this in (LIFECYCLE.md, "A second reader"). It reads the code and tries to break in,
on a copy or as a test user, never with data of others. The areas are the chapters of OWASP ASVS 5.0
(https://github.com/OWASP/ASVS/tree/master/5.0/en); for a product that is no website the same questions are asked in its own terms.
V1 encoding, V2 input and business rules, V3 browser, V4 API, V5 files, V6 sign-in, V7 sessions, V8 rights, V9 tokens, V10 OAuth,
V11 cryptography, V12 connections, V13 configuration and keys, V14 data protection, V15 structure and used parts, V16 logs and errors, V17 WebRTC.
Every area stands here once. A high or medium finding is fixed before the release; a low one may stay open with its reason.
In a public repository an open finding is described only after it is fixed: until then the line says "being fixed" and nothing more. -->
Commit: <full commit that was read>
Built by: <link to the session that built it>
Read by: <link to the session that reviewed it>

- V1, V2, V3 | clean | <what was read and tried>
- V8 | S-1 | <what was read and tried>
- V9, V10, V17 | does not apply | <why>
- S-1 | high | <file:line> | <what was wrong> | fixed: <how, and how it was tried again>
