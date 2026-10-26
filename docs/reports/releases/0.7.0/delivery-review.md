task: RELEASE-VERIFY-070-01
status: complete
outcome: "Actual e376 publication and global installation independently verified. No additional findings; full release acceptance remains blocked by the known exact hosted CI portability failure. No source/global writes or publication retry."
reviewed_revision: e37645b11ea012f98b213f6eddc38b513cb9248c
delivered_revision: e37645b11ea012f98b213f6eddc38b513cb9248c
receipt_revision: 22b450388c0f12a0a7766a25f4337e4a474a8a4b
source_review_revision: 6ef7002e2b55df7cabd4a5946cf9eac6ee9b73e1
destination_before: 2b693cd72bf39c29575841a88d9c7ae719a29715
artifacts:
  - docs/assignments/c1-c5/RELEASE-VERIFY-070-01.md
  - docs/reports/releases/0.7.0/delivery-review.md
  - docs/reports/releases/0.7.0/delivery-review-artifacts/observations.json
  - docs/reports/releases/0.7.0/delivery-review-artifacts/commands.json
  - /tmp/ruach-070-delivery-review-hCogrE
verification:
  - "Passed: fresh bounded remote refs and actual local clean main/two annotated tag objects/peeled targets equal accepted e376."
  - "Passed: independent read/hash verification of 114 shared and 127 plugin managed records against source Git blobs and executable modes; literal Unix permissions also equal delivered source. Fifteen shared skills, plugin seven roles/fifteen skills, enabled user-scope 0.7.0/e376 verified."
  - "Passed: actual main/shared/plugin owned Ajv fast-uri 3.1.9 resolution, direct dependency pins, unchanged manifests/locks and inventoried discovery/settings/unrelated metadata preservation."
  - "Passed as recorded and audited: all 49 delivery receipts/full-log digests, guarded fast-forward/atomic push, six installed-copy frozen commands and four main frozen setups. No operations replayed."
  - "Observed defect / known blocking gate: hosted main-push run 40314249964 for e376 completed failure at Resource, link and type checks; 82 broken machine-local targets across seven reports. Later hosted audit/test steps skipped."
  - "Passed: own report scope/assignment/privacy/links/staged diff and canonical handoff, exit 0 each; receipts retained in commands.json. Prior source tests/audits reused; no new application tests or install commands."
review:
  - "No additional findings. Publication and installation pass actual-state verification; known CI-PORTABILITY-070 remains a separate release-acceptance blocker."
discoveries:
  - "CI's 82 machine-local targets comprise 74 temporary-evidence paths and eight local consumer references; current successful installation does not make this CI failure green."
  - "No new checkout/worktree was created. Own raw scratch is /tmp/ruach-070-delivery-review-hCogrE; original delivery raw and backups remain untouched."
blockers:
  - "Known hosted CI portability failure remains unresolved on published e376. Coordinator has separately assigned worker-branch documentation correction; this audit neither inspects nor accepts that work in progress."

**Actual publication and global installation are verified at exact
`e37645b11ea012f98b213f6eddc38b513cb9248c`. No additional findings.** Overall
release acceptance remains held by the known hosted CI failure below. This is
independent read-only verification of completed delivery, not another source
review, an installation replay or acceptance of the concurrent future CI repair.

Read the complete immutable delivery handoff, unchanged assignment and evidence
at `22b450388c0f12a0a7766a25f4337e4a474a8a4b`, rather than the Implementer's
current worktree. That recording adds only those three documents to e376; it
changes no product/version and is not the published main/tag revision. The
[passed source review](audit-fix-review.md) at `6ef7002e` and its root 110,
handoff 28, actual audits/frozen check and audited full 529/packaging evidence
remain applicable to unchanged e376 source. No application/executable boundary
changed, so those suites were not rerun here.

**Known blocking outcome — CI-PORTABILITY-070.** Fresh native `gh` metadata and
the full failed job log confirm [run 40314249964](https://github.com/rothzeta/ruach/actions/runs/40314249964)
is a **main push of exact e376**, completed **failure**. Job `verify`
(`121542745177`) failed at **Resource, link and type checks**, with check process
exit 1 and 82 `Broken target` diagnostics. Each target is present literally in
the corresponding delivered Git report. Counts are:

| Location under `docs/reports/c1-c5/` | Broken targets |
| --- | ---: |
| `c2-capability.md` | 3 |
| `c2-native-interface.md` | 7 |
| `council-isolation.md` | 6 |
| `council-member-prep.md` | 10 |
| `council-native-controls.md` | 23 |
| `council-native-preflight.md` | 10 |
| `demo-readiness.md` | 23 |

There are 74 absolute temporary-evidence locators and eight absolute local
consumer-document references. The hosted checker cannot resolve those
machine-local targets. This prevents the release metadata, dependency audit,
root/skill tests and native/coordination packet stages from running there; they
are **skipped**, not passed. No additional failed job/step appeared in this run.
Successful metadata/log retrieval is transport evidence, not passing CI. This
observed cause is specific to 40314249964; historical baseline 40134877122's empty
audit log remains unverified.

Continue the separately assigned documentation portability correction and exact
independent review on its worker branch. No checker waiver, source fix, workflow
rerun or new publication belongs to this audit. Completed install remains verified
while this known release-acceptance gate stays failed.

Fresh bounded `git ls-remote` confirms these actual remote refs. Local tag objects
have type `tag`; their exact object IDs match the remote and peel to e376:

| Ref | Actual object | Peeled source |
| --- | --- | --- |
| `origin/main` | `e37645b11ea012f98b213f6eddc38b513cb9248c` | same commit |
| `v0.7.0` | `7abf5ecd846807214595b155050cb9c49204c370` | e376 |
| `ruach--v0.7.0` | `a9c9467162864c390aa4f174f00bde7770101088` | e376 |

Actual local main is e376 with clean tracked/untracked source. Its Git ancestry
permits the recorded fast-forward from `2b693cd7`; unsafe original Scout/retained
tip ancestry is absent. The original six explicit Codex alternatives and
preferences are present alongside Tester/Gemini. Original routing byte and patch
backups remain intact, with SHA-256s respectively
`9000bb915bb361d4a7e1e6eb66c7f9b896c3420b61f79b52429688df8f2b671b` and
`9fbe68920abcbcb881223ec62f8e92c231459c3efc53c15fb553805aed8a5926`.

All **49** consequential delivery command records match their full raw stream
digests, argv, cwd, timestamps and actual exits after expanding declared private
aliases. The preflight/merge/tag/push remote guards observe expected old main and
unused tags; the operator `flock` and serialized helper preserve backup-before-
clear ordering. Only the represented routing path was cleared, followed by exact
`git merge --ff-only e376...`. Main checks precede tagging. The sole recorded push
is successful `git push --atomic origin main refs/tags/v0.7.0 refs/tags/ruach--v0.7.0`,
without force/replacement or unrelated refs; immediate/final remote receipts agree
with this independent observation. These historical operation details are
**receipt/code-audit facts**, not newly replayed actions or independent observation
of every instant during delivery. Current final state is independently observed.

Expected installed content was derived from **e376 Git blobs and managed resource
roots**, independently of installed manifests/receipt counts: shared `skills/`,
and plugin roles/skills/metadata/hooks/root notices/package metadata. All **114
shared** and **127 plugin** managed records match, including per-skill notices and
native helper. Source-derived inventories yield **15 shared skills**, **seven
plugin roles** and **15 plugin skills**. Git executable classification matches
every file; full installed Unix permissions equal actual delivered source.
The 239 ordinary 0664 records correctly normalize to Git 100644. No chmod or
personal preference for literal 0644 was applied.

Fresh native Claude Code **2.1.310** reports `ruach@ruach` **enabled**, user scope,
plugin and folder versions **0.7.0**, reading from the existing source marketplace.
Allocated actual user registry/cache metadata identifies source **e376**; cached
managed bytes independently agree. The existing local marketplace registration is
unchanged. Shared skills have no independent bundle-version field: exact comparison
with e376's 0.7.0 resource tree establishes their release identity. Empty exit-0
output was not used as installation proof.

Read-only package resolution verifies main, shared and plugin handoff copies each
resolve **their own fast-uri 3.1.9 through Ajv** within ordinary owned node_modules.
All nine installed main/shared/plugin handoff/Herdr/harness-eval directories have
the accepted manifests/locks and matching direct dependency pins. The actual six
shared/plugin frozen-install receipts and four main setup receipts have exit 0,
full log digests and the expected `--frozen-lockfile --backend copyfile` recipe.
These are **passed as recorded**, not new frozen installations. Dependency-free
harness-eval is recorded honestly; no stale shared resolution substitutes for an
owned handoff runtime. Prior independent security audit results are reused, not
claimed as new audit executions.

Preservation checks cover the declared before inventory: all **307** old discovery
entries agree, including **nine old Claude symlink inode/device identities and
literal targets**. Codex's universal root contains the 15 source-matching skills;
Pi and Goose each have 15 targets resolving to those shared copies. Plugin role/
skill inventory agrees. Existing Claude shared/plugin duplicate exposure remains.
The **two known unrelated settings hashes**, two inventoried unrelated shared
skill records, non-Ruach Skills CLI/plugin metadata and complete marketplace
registration agree with their before records. Settings were hashed only; no raw
global instruction text or credentials were inspected. This verifies the allocated
inventory, not an unrelated filesystem survey or a new model/activation test.

Original empty sandbox plugin-help streams, actual useful native help/lifecycle
results, the mistyped CI command's exit 127, and the installed-mode helper's exit 1
remain retained. The latter required literal 0644; its corrected read-only oracle
and this independent Git/source-mode comparison pass without mode/cache/security
workarounds. Those diagnostics do not erase the hosted failure or consume a failed
product correction cycle. One own scratch result filename initially collided with
its command receipt; distinct output naming and a read/hash-only rerun retained
the complete result. No delivery/install command was repeated for that diagnostic.

| Required check / disposition | Evidence |
| --- | --- |
| Actual local main/tags/source/policy and installed read/hash audit, 120s | **Passed**, exit 0; [observations.json](delivery-review-artifacts/observations.json). Full managed comparison records remain in own raw scratch with a public digest. |
| Fresh exact remote refs; native plugin version/list, 120s each | **Passed**, exit 0 each with useful output; actual remote tag objects/targets and enabled 0.7.0 confirmed. |
| Fresh exact-run metadata and failed job log, 120s each | Retrieval **passed**, exit 0; observed required CI gate is **failed / known portability defect**. Later hosted audits/tests **not run/skipped**. |
| Delivery guard/lifecycle/atomic-push/frozen/check receipts | **Passed as recorded and independently audited**, 49 full records; no mutation replay. Known diagnostic failures remain separately classified above. |
| Own report/assignment scope, privacy, links, staged diff and canonical handoff, 120s each | **Passed**, exit 0 each; [commands.json](delivery-review-artifacts/commands.json). Schema validation proves structure/revision resolution only. |
| Prior source tests/security audits/full529/snapshot | **Reused unchanged passed evidence**, not executed here; no changed executable boundary. No registered-flake retry authority applied. |
| New source repair, install/update/reload, workflow rerun, push/tag, native/model/council/product/browser tests | **Not run**, outside this read-only audit. Concurrent worker repair was not inspected. |

Full own stdout/stderr, command receipts, read/hash helpers and detailed managed
comparison remain at **`/tmp/ruach-070-delivery-review-hCogrE`**. Original delivery
raw **`/tmp/ruach-070-delivery-qePGAj`**, its backups and prior evidence remain
untouched. **No new checkout/worktree was created.** The retained Reviewer branch
commits only the unchanged assignment, this new report and safe evidence; creating
SHA and clean status are returned separately. Main, tags, global installation,
settings, discovery and retained consumers were not written or cleaned up by this
Reviewer. Coordinator owns later cleanup. Installation does not expand actual
C1/council/C2 advisory/native parity/listening/quality acceptance.
