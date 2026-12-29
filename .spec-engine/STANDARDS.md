# Which standards the framework follows

Checked on 26 Dec 2026. The standards are paid documents. Their public previews were read: contents, foreword and scope. **The text of the clauses was not.** So the names and the order below follow the standards; whether each part meets the full text of its clause is not checked, and nothing here claims conformance.

| Our file | Standard | What we take from it |
| :--- | :--- | :--- |
| `01_SRS_ISO29148.md`, specification | ISO/IEC/IEEE 29148:2018, Requirements engineering ([preview](https://cdn.standards.iteh.ai/samples/72089/62bb2ea1ef8b4f33a80d984f826267c1/ISO-IEC-IEEE-29148-2018.pdf)) | Section names and order of clause 9.6 |
| `01_SRS_ISO29148.md`, 3.3, 3.4, 3.8 | ISO/IEC 25010:2023, Product quality model ([ISO page](https://www.iso.org/standard/78176.html); names of the nine characteristics from [a secondary source](https://www.sonarsource.com/resources/library/iso-iec-25010-explained/)) | Every one of the nine quality characteristics has its place |
| `LIFECYCLE.md` | ISO/IEC/IEEE 12207:2026, Software life cycle processes ([preview](https://cdn.standards.iteh.ai/samples/iso/iso-iec-ieee-12207-2026/422278b89dc34c5582cfcb36e5dabac1/iso-iec-ieee-12207-2026.pdf)) | The list of processes, as a check that nothing is forgotten (below) |
| `02_ARCH_ARC42_C4.md`, design | arc42 and the C4 model. Open templates, not ISO standards | The twelve sections, the diagram levels |
| `templates/backlog.json`, issues | None. A search found no ISO standard that fixes the format of a backlog | Our own format, checked by script |

A third edition of 29148 is a draft whose vote closed on 8 Dec 2026 ([ISO page](https://www.iso.org/standard/94091.html)). When it is published, the section names are compared again.

## Where we go beyond or leave the standard
- **Core, modules, features.** Ours. Clause 9.6 has one section, "Functions"; the preview shows no rule on how to divide it. 12207 says it requires no life cycle model or method and gives no format for documents.
- **Definitions and References** as sections of their own, and **Operation, maintenance and retirement** (after 12207, 6.4.12 to 6.4.14). They are not headings of clause 9.6.
- **Specified requirements** comes after References in our file; the standard's headings of 9.6 are otherwise in their order.
- **Source and status of every requirement.** Ours, against invention: a script refuses a requirement without a source.

## What a script can check, and what not
It can: every section is there, filled, in order, with nothing unresolved; every requirement has a source that exists; core, module, feature, requirement and issue form one tree; five phrases nobody can test are refused.
It cannot: tell whether a source really supports the requirement, whether a section says enough, or whether two requirements contradict each other. The AI reading of the backlog looks for the last one, and the owner sees the architect's own proposals listed.

## The 30 processes of 12207:2026 and our lifecycle
Compared by name only. "Partly" and "left out" say what is missing.

| Process | Where it is |
| :--- | :--- |
| 6.1.1 Acquisition, 6.1.2 Supply | Left out: one owner, no contract between a buyer and a supplier |
| 6.2.1 Life cycle model management | `LIFECYCLE.md`; Claude changes it and tells the owner |
| 6.2.2 Infrastructure management | Partly: accounts and keys wait for the owner. No list of what exists |
| 6.2.3 Portfolio management | Partly: the owner says which product comes first. No written step |
| 6.2.4 Human resource management | Left out: no staff. The levels of coder stand for skill |
| 6.2.5 Quality management | Partly: rules and scoreboard. No goals over all products |
| 6.2.6 Knowledge management | Partly: one page of context per product |
| 6.3.1 Project planning | Releases in the backlog |
| 6.3.2 Project assessment and control | Scoreboard, pause and stop |
| 6.3.3 Decision management | "Who decides what"; decisions in section 9 of the design |
| 6.3.4 Risk management | Partly: weak points in every summary, section 11 of the design. Nobody returns to them later |
| 6.3.5 Configuration management | Git, pull requests, seals on every design step |
| 6.3.6 Information management | One change folder per product; scan for personal data |
| 6.3.7 Measurement | Scoreboard |
| 6.3.8 Quality assurance | Planted faults, fixed test set |
| 6.4.1 Business or mission analysis | Step 1, or the review of the existing product |
| 6.4.2 Stakeholder needs and requirements definition | Initial specification and questions |
| 6.4.3 System requirements definition | Full specification (Gate 1) |
| 6.4.4 System architecture definition, 6.4.5 Design definition | Design (Gate 2) |
| 6.4.6 System analysis | Research and trials |
| 6.4.7 Implementation | Coding station |
| 6.4.8 Integration | Merge of one issue at a time |
| 6.4.9 Verification | Reviews and pull request tests |
| 6.4.10 Transition | Deploy and release |
| 6.4.11 Validation | Tester agents, and the owner before a release |
| 6.4.12 Operation | Partly: a script watches production once a release exists. Each specification now states it (3.9) |
| 6.4.13 Maintenance | Partly: a bug becomes an issue. Regular updates of what a product uses were missing; each specification now states them (3.9) |
| 6.4.14 Disposal | Was missing. Each specification now states what happens at the end of a product or a part (3.9) |
