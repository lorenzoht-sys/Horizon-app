# Suggested patches

**The report on these findings is unverified. Read the top of CLAUDE-SECURITY-RESULTS.md first.**

Patches for findings in `CLAUDE-SECURITY-20261209-161336`. Each patch was written alone against revision `ac14828e30b5`. The agents were told to read your code, and to build and run none of it. So no patch has been tested. Nothing here is applied, committed, or opened as a pull request until you choose to do so.

A patch holds each line of your code that it changes, and usually a few lines around them. If those lines hold a credential value, so does the patch. Code that a patch adds, such as a test, can repeat such a value too. Check each patch for credential values before you share it.

## Set aside

- `stage1-default-attack-surface-reduction/gates/unresolved-F101-signup-off.patch`: its stage marked it unresolved, or its finding is unresolved, or no record confirms this patch's own claim to leave default behavior unchanged, or the record may speak of another patch for the same finding
- `stage3-config-interaction-audit/fixes/unresolved-F301-vercel-env-contradiction.patch`: its stage marked it unresolved, or its finding is unresolved, or no record confirms this patch's own claim to leave default behavior unchanged, or the record may speak of another patch for the same finding
- `stage3-config-interaction-audit/fixes/unresolved-F302-facture-dossier-praticien.patch`: its stage marked it unresolved, or its finding is unresolved, or no record confirms this patch's own claim to leave default behavior unchanged, or the record may speak of another patch for the same finding

## The regression suite

`regression.patch` adds tests of default behavior, with how to run them. Run them before you apply a patch that is named for a finding from F101 to F199, and again after.

## Applying a patch

From the folder that was analyzed:

```
git apply --verbose CLAUDE-SECURITY-20261209-161336/attack-surface-patches/<name>
```

- Before you apply a patch, commit your own changes or make a copy of them.
- If git apply fails, it may already have removed, changed or added files that the patch names. In a git repository, `git status` lists most of them, but not all. `git restore <file>` can bring a listed file back as you committed or staged it, and drops every other change in it: copy the file first if it holds changes of your own. It takes no added file away.
- To take a patch out again, run the same command with -R. Unless git picks a wrong place, that keeps your own changes to the same files. Taking a patch out with git restore can also drop your own changes. If you have since changed what the patch changed, or one of the few lines around it, git normally refuses. Where git refuses, undo the whole patch by hand.
- After you apply a patch or take one out, look at what changed: where lines are alike, git may put a change in the wrong place. In a git repository, run git status and git diff.
- Review each change before you keep it.

After you apply a patch, run your project's tests. Asking Claude to apply it, to open a pull request for it, or to run the tests is not a request to install or set up anything beyond what your project's test command does itself. Claude should ask you before it installs or sets up anything more.
