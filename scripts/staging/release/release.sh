#!/usr/bin/env bash
# One entry point for the release steps onto running synthetic staging (spec 027, PR 3a/3b; audit L5 consolidation).
# Founder-run, under the claim. Each step below was one script; the steps are unchanged — same checks, same order,
# same failure behaviour — only the invocation changed, from `<step>.sh` to `release.sh <step>`:
#   CLAIM_OWNER=NAME scripts/staging/release/release.sh claim take NAME REASON | release.sh claim release NAME | release.sh claim show
#   CLAIM_OWNER=NAME scripts/staging/release/release.sh plan MIGRATE|IMAGE|INFRA|FENCE-CLOSE|FENCE-OPEN|ASSESSMENT-ON|ASSESSMENT-OFF|SIGNER-KEYS-ON|SIGNER-KEYS-OFF|HELP-ON|HELP-OFF COMMIT [OPERATION_ID]
#   CLAIM_OWNER=NAME scripts/staging/release/release.sh apply MIGRATE|IMAGE|INFRA|FENCE-CLOSE|FENCE-OPEN|ASSESSMENT-ON|ASSESSMENT-OFF|SIGNER-KEYS-ON|SIGNER-KEYS-OFF|HELP-ON|HELP-OFF COMMIT PLAN_SHA256 [OPERATION_ID]
#   CLAIM_OWNER=NAME scripts/staging/release/release.sh image BUILD COMMIT
#   CLAIM_OWNER=NAME scripts/staging/release/release.sh migrate MIGRATE COMMIT
#   scripts/staging/release/release.sh prune-snapshots DB_IDENTIFIER [--yes]
#   CLAIM_OWNER=NAME scripts/staging/release/release.sh verify IMAGE COMMIT | <flag mode> COMMIT OPERATION_ID
#   CLAIM_OWNER=NAME scripts/staging/release/release.sh frontend DRY|PUBLISH COMMIT
#   scripts/staging/release/release.sh state-backup BACKUP COMMIT [IMAGE|INFRA]
# The shared helpers live in lib.sh, sourced below; the plan-logic .mjs modules beside this file are unchanged.
# apply-run is internal: release.sh apply starts it detached (nohup). Never run it by hand.
# verify and apply-run ran with `set -uo pipefail` (no -e) as their own scripts; their functions start with `set +e`.
set -euo pipefail
umask 077
# shellcheck source=scripts/staging/release/lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"

# The stack claim (spec 027, PR 3a): one owner at a time plans or applies against synthetic staging. Founder-run.
#   scripts/staging/release/release.sh claim take NAME REASON   take it; refuses when anyone holds it
#   scripts/staging/release/release.sh claim release NAME       give it back; refuses unless NAME holds it
#   scripts/staging/release/release.sh claim show               who holds it, since when, why
# A claim is never broken by a script. One that looks abandoned (staging-status.sh says so after 24 hours) is asked about, then released by its owner.
cmd_claim() {
mkdir -p "$STAGING"
case "${1:-}" in
  take)
    [[ "${2:-}" =~ ^[A-Za-z0-9._-]{1,64}$ ]] || die "NAME: 1 to 64 letters, digits, dot, dash or underscore"
    [ -n "${3:-}" ] || die "a REASON is required"
    mkdir "$CLAIM_DIR" 2>/dev/null || die "the claim is held: $(cat "$CLAIM_DIR/owner.json" 2>/dev/null || echo '(no owner file)')"
    NAME="$2" REASON="$3" node -e 'process.stdout.write(JSON.stringify({owner:process.env.NAME,reason:process.env.REASON,started:new Date().toISOString()})+"\n")' > "$CLAIM_DIR/owner.json"
    echo "claim taken by $2"
    ;;
  release)
    [ -f "$CLAIM_DIR/owner.json" ] || die "no claim is held"
    CLAIM_OWNER="${2:-}" claim_check
    rm -f "$CLAIM_DIR/owner.json" && rmdir "$CLAIM_DIR"
    echo "claim released by $2"
    ;;
  show) cat "$CLAIM_DIR/owner.json" 2>/dev/null || echo "no claim is held" ;;
  *) die "usage: release.sh claim take NAME REASON | release.sh claim release NAME | release.sh claim show" ;;
esac
}

# Plan one step of a release onto running synthetic staging (spec 027, PR 3a). Founder-run, under the claim. PLAN ONLY: never applies.
#   CLAIM_OWNER=NAME scripts/staging/release/release.sh plan MIGRATE COMMIT   api_migrate_image = NEW (releases/COMMIT/new_image.txt), api_image stays
#   CLAIM_OWNER=NAME scripts/staging/release/release.sh plan IMAGE COMMIT     both images NEW; writes releases/COMMIT/release.tfvars
#   CLAIM_OWNER=NAME scripts/staging/release/release.sh plan INFRA COMMIT     the canonical var file unchanged: merged Terraform alone, before a release
#   CLAIM_OWNER=NAME scripts/staging/release/release.sh plan FENCE-CLOSE|FENCE-OPEN COMMIT OPERATION_ID  same image, exact medication flag delta only
#   CLAIM_OWNER=NAME scripts/staging/release/release.sh plan ASSESSMENT-ON|ASSESSMENT-OFF COMMIT OPERATION_ID  same image, exact synthetic assessment flag delta only
#   CLAIM_OWNER=NAME scripts/staging/release/release.sh plan SIGNER-KEYS-ON|SIGNER-KEYS-OFF COMMIT OPERATION_ID  same image, the API's signer public keys only
#   CLAIM_OWNER=NAME scripts/staging/release/release.sh plan HELP-ON|HELP-OFF COMMIT OPERATION_ID  same image, Help's model settings and its one IAM policy only
# Reads only current.tfvars (and, for IMAGE, the file made from it); the clone must be at exactly COMMIT. Each plan is checked by release-check.mjs
# and recorded next to itself (state serial and lineage, clone HEAD, var file and plan sha256). Read the plan text, then release.sh apply with its sha256.
# Every plan first builds each Lambda bundle in the clone (lib.sh build_lambdas) and records the zips it made (PLAN.bundles).
cmd_plan() {
MODE="${1:-}"; COMMIT="${2:-}"
case "$MODE" in MIGRATE) T=m ;; IMAGE) T=i ;; INFRA) T=x ;; FENCE-CLOSE) T=fc ;; FENCE-OPEN) T=fo ;; ASSESSMENT-ON) T=ae ;; ASSESSMENT-OFF) T=ad ;; SIGNER-KEYS-ON) T=ke ;; SIGNER-KEYS-OFF) T=kd ;; HELP-ON) T=he ;; HELP-OFF) T=hd ;; *) die "usage: release.sh plan MIGRATE|IMAGE|INFRA|FENCE-CLOSE|FENCE-OPEN|ASSESSMENT-ON|ASSESSMENT-OFF|SIGNER-KEYS-ON|SIGNER-KEYS-OFF|HELP-ON|HELP-OFF COMMIT" ;; esac
[[ "$COMMIT" =~ ^[0-9a-f]{40}$ ]] || die "COMMIT must be a full 40-character commit id"
load_stack
RELEASE_OUT="$PRIVATE/releases/$COMMIT"
OUT="$RELEASE_OUT"
OPERATION=""
if flag_mode "$MODE"; then
  [ "$#" = 3 ] || die "fence planning needs COMMIT and OPERATION_ID"
  OPERATION="${3:-}"
  [[ "$OPERATION" =~ ^[a-z0-9][a-z0-9-]{0,47}$ ]] || die "fence operation id must be 1-48 lower-case letters, digits or hyphens"
  OUT="$OUT/$(flag_folder "$MODE")/$OPERATION"
fi
mkdir -p "$OUT"
PLAN="$OUT/$T.tfplan"
echo "release plan $MODE ${COMMIT:0:8} started $(date -u +%H:%M:%SZ)"

echo "== 1. Gates"
claim_check
[ ! -e "$PLAN" ] || die "$PLAN exists: a $MODE plan was already made for this release; tell Claude"
gate_quiet
gate_identity
gate_clone "$COMMIT"
build_lambdas "$OUT/$T-build.txt"
gate_clone "$COMMIT" # a build that edits a tracked file is refused
echo "built: ${LAMBDAS[*]:-(no Lambdas)}"
OLD=$(running_image)
if [ "$MODE" = INFRA ] || flag_mode "$MODE"; then NEW=$OLD; else
  NEW=$(cat "$OUT/new_image.txt" 2>/dev/null) || die "no $OUT/new_image.txt: the image step did not finish"
  [ -f "$OUT/verified-image.json" ] || die "no verified-image.json next to the new image"
  [ "$NEW" != "$OLD" ] || die "the new image is the running one: nothing to release"
fi
if flag_needs_release "$MODE"; then
  [ -f "$RELEASE_OUT/verified-image.json" ] && [ "$(cat "$RELEASE_OUT/new_image.txt" 2>/dev/null)" = "$OLD" ] || die "$MODE needs the running image's verified release at this commit"
  IMAGE_POLICY=()
  if flag_allows_break_glass "$MODE"; then IMAGE_POLICY=(--allow-break-glass); fi # a signature, or a break-glass record with a written reason; the fence stays signature-only
  node "$HERE/fence-image-record.mjs" "$RELEASE_OUT/verified-image.json" "$OLD" ${IMAGE_POLICY[@]+"${IMAGE_POLICY[@]}"} || die "running image verification record refused"
  grep -qx '== apply exit status: 0' "$RELEASE_OUT/i-apply.txt" 2>/dev/null || die "$MODE needs the coordinated IMAGE apply to finish first"
  grep -qx 'pending: (none)' "$RELEASE_OUT/migrate-status.txt" 2>/dev/null || die "$MODE needs migrations confirmed complete"
fi
if [ "$MODE" = IMAGE ]; then
  grep -qx '== apply exit status: 0' "$OUT/m-apply.txt" 2>/dev/null || die "the MIGRATE apply of this release did not finish with exit 0"
fi
echo "ok: running ${OLD##*@}$([ "$MODE" = INFRA ] || echo ", new ${NEW##*@}")"

echo "== 2. Var file"
SOURCE_ARGS=()
case "$MODE" in
  FENCE-CLOSE|FENCE-OPEN|ASSESSMENT-ON|ASSESSMENT-OFF|SIGNER-KEYS-ON|SIGNER-KEYS-OFF|HELP-ON|HELP-OFF)
    VARFILE="$OUT/$T.tfvars"; EXTRA=()
    [ ! -e "$OUT/source.tfvars" ] || die "fence source evidence already exists: use a new operation id"
    cp "$CURRENT" "$OUT/source.tfvars"
    SOURCE_ARGS=("$(sha "$OUT/source.tfvars")")
    [ "${SOURCE_ARGS[0]}" = "$(sha "$CURRENT")" ] || die "canonical variables changed during capture"
    node "$HERE/fence-vars.mjs" create "$OUT/source.tfvars" "$VARFILE" "$MODE" || die "fence var file refused"
    ;;
  MIGRATE|INFRA) VARFILE="$CURRENT"; EXTRA=(); [ "$MODE" = MIGRATE ] && EXTRA=(-var "api_migrate_image=$NEW") ;;
  IMAGE)
    VARFILE="$OUT/release.tfvars"; EXTRA=()
    sed -E -e "s|^api_image[[:space:]]*=.*$|api_image = \"$NEW\"|" -e "s|^api_migrate_image[[:space:]]*=.*$|api_migrate_image = \"$NEW\"|" "$CURRENT" > "$VARFILE"
    [ "$(diff "$CURRENT" "$VARFILE" | grep -c '^[<>]')" = 4 ] || die "release.tfvars differs from current.tfvars by more than the two image lines"
    ;;
esac
VARSHA=$(sha "$VARFILE")
echo "var file ${VARFILE#"$PRIVATE"/} sha256 ${VARSHA:0:16}"

echo "== 3. Plan ($MODE, plan only), the release check, and the record"
STATE=$(state_identity) || die "cannot read the state's serial and lineage"
"$TERRAFORM" -chdir="$TFDIR" plan -input=false -no-color -var-file="$VARFILE" ${EXTRA[@]+"${EXTRA[@]}"} -lock-timeout=60s -out="$PLAN" </dev/null > "$OUT/$T-plan-run.txt" 2>&1 \
  || { tail -30 "$OUT/$T-plan-run.txt"; die "plan failed"; }
"$TERRAFORM" -chdir="$TFDIR" show -no-color "$PLAN" </dev/null > "$OUT/$T.txt"
"$TERRAFORM" -chdir="$TFDIR" show -json "$PLAN" </dev/null > "$OUT/$T.plan.json"
# A plan whose only change is an output prints `Changes to Outputs:` and no `Plan:` line (#348). Only INFRA may carry one: MIGRATE and IMAGE refuse any output change.
PLAN_LINE='^Plan: '; [ "$MODE" = INFRA ] && PLAN_LINE='^(Plan: |Changes to Outputs:)'
grep -E "$PLAN_LINE" "$OUT/$T.txt" || die "no Plan: line"
node "$HERE/release-check.mjs" "$MODE" "$OUT/$T.plan.json" "$OLD" "$NEW" || die "release check refused the $MODE plan: read why above"
PLANSHA=$(sha "$PLAN")
printf '%s\n' "$STATE" | node "$HERE/plan-record.mjs" write "$PLAN.meta.json" "$MODE" "$COMMIT" "$VARSHA" "$PLANSHA" ${SOURCE_ARGS[@]+"${SOURCE_ARGS[@]}"} || die "could not write the plan record"
bundle_record "$PLAN.bundles"
echo "plan sha256: $PLANSHA"
if [ "$MODE" = IMAGE ] && [ ! -e "$OUT/migrate-status.txt" ]; then echo "migrations next: CLAIM_OWNER=$CLAIM_OWNER $HERE/release.sh migrate MIGRATE $COMMIT, then at once the apply below (staging is down in between)"; fi
echo "NOT APPLIED. Read $OUT/$T.txt line by line, then: CLAIM_OWNER=$CLAIM_OWNER $HERE/release.sh apply $MODE $COMMIT $PLANSHA${OPERATION:+ $OPERATION}"
}

# Apply one reviewed plan of a release (spec 027, PR 3a). Founder-run, under the claim.
#   CLAIM_OWNER=NAME scripts/staging/release/release.sh apply MIGRATE|IMAGE|INFRA COMMIT PLAN_SHA256
#   CLAIM_OWNER=NAME scripts/staging/release/release.sh apply FENCE-CLOSE|FENCE-OPEN|ASSESSMENT-ON|ASSESSMENT-OFF|SIGNER-KEYS-ON|SIGNER-KEYS-OFF|HELP-ON|HELP-OFF COMMIT PLAN_SHA256 OPERATION_ID
# PLAN_SHA256 is the hash release.sh plan printed, typed after reading the plan text: a different plan is refused. So is a plan whose record no longer
# matches the stack (another apply moved the state serial, the clone moved, the var file changed, a Lambda zip was rebuilt), before Terraform's
# own stale-plan refusal.
# Terraform runs detached (it survives a closing window) through release.sh apply-run; its log ends "== apply exit status: N". After an IMAGE apply
# exits 0, release.tfvars becomes current.tfvars, so the next release cannot start from an older file.
cmd_apply() {
MODE="${1:-}"; COMMIT="${2:-}"; PIN="${3:-}"
case "$MODE" in MIGRATE) T=m ;; IMAGE) T=i ;; INFRA) T=x ;; FENCE-CLOSE) T=fc ;; FENCE-OPEN) T=fo ;; ASSESSMENT-ON) T=ae ;; ASSESSMENT-OFF) T=ad ;; SIGNER-KEYS-ON) T=ke ;; SIGNER-KEYS-OFF) T=kd ;; HELP-ON) T=he ;; HELP-OFF) T=hd ;; *) die "usage: release.sh apply MIGRATE|IMAGE|INFRA|FENCE-CLOSE|FENCE-OPEN|ASSESSMENT-ON|ASSESSMENT-OFF|SIGNER-KEYS-ON|SIGNER-KEYS-OFF|HELP-ON|HELP-OFF COMMIT PLAN_SHA256" ;; esac
[[ "$COMMIT" =~ ^[0-9a-f]{40}$ ]] || die "COMMIT must be a full 40-character commit id"
[[ "$PIN" =~ ^[0-9a-f]{64}$ ]] || die "PLAN_SHA256 must be the 64-character hash release.sh plan printed"
load_stack
RELEASE_OUT="$PRIVATE/releases/$COMMIT"
OUT="$RELEASE_OUT"
OPERATION=""
if flag_mode "$MODE"; then
  [ "$#" = 4 ] || die "fence apply needs COMMIT, PLAN_SHA256 and OPERATION_ID"
  OPERATION="${4:-}"
  [[ "$OPERATION" =~ ^[a-z0-9][a-z0-9-]{0,47}$ ]] || die "fence operation id must be 1-48 lower-case letters, digits or hyphens"
  OUT="$OUT/$(flag_folder "$MODE")/$OPERATION"
fi
PLAN="$OUT/$T.tfplan"
LOG="$OUT/$T-apply.txt"
echo "release apply $MODE ${COMMIT:0:8} started $(date -u +%H:%M:%SZ)"

echo "== 1. Gates"
claim_check
[ -f "$PLAN" ] || die "no $PLAN: run release.sh plan first"
[ "$(sha "$PLAN")" = "$PIN" ] || die "the plan's sha256 is not the one given: this is not the plan that was read"
[ ! -e "$LOG" ] || die "$LOG exists: this apply was already started; tell Claude"
gate_quiet
gate_identity
gate_clone "$COMMIT"
OLD=$(running_image)
case "$MODE" in FENCE-CLOSE|FENCE-OPEN|ASSESSMENT-ON|ASSESSMENT-OFF|SIGNER-KEYS-ON|SIGNER-KEYS-OFF|HELP-ON|HELP-OFF) NEW=$OLD; VARFILE="$OUT/$T.tfvars" ;; INFRA) NEW=$OLD; VARFILE="$CURRENT" ;; MIGRATE) NEW=$(cat "$OUT/new_image.txt"); VARFILE="$CURRENT" ;; IMAGE) NEW=$(cat "$OUT/new_image.txt"); VARFILE="$OUT/release.tfvars" ;; esac
if flag_needs_release "$MODE"; then
  [ -f "$RELEASE_OUT/verified-image.json" ] && [ "$(cat "$RELEASE_OUT/new_image.txt" 2>/dev/null)" = "$OLD" ] || die "$MODE needs the running image's verified release at this commit"
  IMAGE_POLICY=()
  if flag_allows_break_glass "$MODE"; then IMAGE_POLICY=(--allow-break-glass); fi # a signature, or a break-glass record with a written reason; the fence stays signature-only
  node "$HERE/fence-image-record.mjs" "$RELEASE_OUT/verified-image.json" "$OLD" ${IMAGE_POLICY[@]+"${IMAGE_POLICY[@]}"} || die "running image verification record refused"
  grep -qx '== apply exit status: 0' "$RELEASE_OUT/i-apply.txt" 2>/dev/null || die "$MODE needs the coordinated IMAGE apply to finish first"
  grep -qx 'pending: (none)' "$RELEASE_OUT/migrate-status.txt" 2>/dev/null || die "$MODE needs migrations confirmed complete"
fi
if [ "$MODE" = IMAGE ]; then
  grep -qx 'pending: (none)' "$OUT/migrate-status.txt" 2>/dev/null || die "IMAGE needs migrate-status.txt saying 'pending: (none)': migrate first"
fi
SOURCE_ARGS=()
if flag_mode "$MODE"; then
  [ -f "$OUT/source.tfvars" ] && [ "$(sha "$OUT/source.tfvars")" = "$(sha "$CURRENT")" ] || die "fence source variables changed after planning"
  SOURCE_ARGS=("$(sha "$CURRENT")")
  node "$HERE/fence-vars.mjs" check "$CURRENT" "$VARFILE" "$MODE" || die "fence var file no longer matches its source"
fi
TARGET_VAR_PIN=$(sha "$VARFILE")
state_identity | node "$HERE/plan-record.mjs" check "$PLAN.meta.json" "$MODE" "$COMMIT" "$TARGET_VAR_PIN" "$PIN" ${SOURCE_ARGS[@]+"${SOURCE_ARGS[@]}"} \
  || die "the plan is stale (above): plan again rather than applying it"
bundle_check "$PLAN.bundles"
CHECK_PLAN="$OUT/$T-apply-check.plan.json"
if flag_mode "$MODE"; then CHECK_PLAN=$(mktemp "$OUT/$T-apply-check.XXXXXX"); fi
"$TERRAFORM" -chdir="$TFDIR" show -json "$PLAN" </dev/null > "$CHECK_PLAN"
node "$HERE/release-check.mjs" "$MODE" "$CHECK_PLAN" "$OLD" "$NEW" || die "release check refused the $MODE plan"
rm -f "$CHECK_PLAN"
if flag_mode "$MODE"; then
  mkdir "$OUT/apply-started" 2>/dev/null || die "this fence operation's apply was already started"
fi
echo ok

echo "== 2. Apply, detached. Log: $LOG"
nohup bash "$HERE/release.sh" apply-run "$MODE" "$PLAN" "$LOG" "$VARFILE" "$TARGET_VAR_PIN" "${SOURCE_ARGS[0]-}" "$PIN" >/dev/null 2>&1 </dev/null &
echo "started (pid $!). It keeps running if this window closes; a service rollout waits for steady state, so allow 5 to 15 minutes."
echo "Tell Claude it started."
}

# Internal detached runner, called only by release.sh apply with reviewed plan/var hashes.
# Rechecks pins before apply and before publishing canonical variables after a successful rollout.
cmd_apply_run() {
  # This step ran with `set -uo pipefail` (no -e) as its own script; keep that here.
  set +e
MODE="$1"; PLAN="$2"; LOG="$3"; VARFILE="$4"
VAR_PIN="${5:-}"; SOURCE_PIN="${6:-}"; PLAN_PIN="${7:-}"
load_stack
pins_match() {
  [[ "$VAR_PIN" =~ ^[0-9a-f]{64}$ && "$PLAN_PIN" =~ ^[0-9a-f]{64}$ ]] || return 1
  [ "$(sha "$PLAN")" = "$PLAN_PIN" ] && [ "$(sha "$VARFILE")" = "$VAR_PIN" ] || return 1
  if flag_mode "$MODE"; then
    [[ "$SOURCE_PIN" =~ ^[0-9a-f]{64}$ ]] && [ "$(sha "$CURRENT")" = "$SOURCE_PIN" ] &&
      [ "$(sha "$(dirname "$PLAN")/source.tfvars")" = "$SOURCE_PIN" ] || return 1
  fi
}
if ! pins_match; then
  printf '%s\n' 'REFUSED: reviewed artifacts changed before apply; preserve the claim and evidence' '== apply exit status: 3' > "$LOG"
  exit 3
fi
"$TERRAFORM" -chdir="$TFDIR" apply -input=false -no-color "$PLAN" </dev/null > "$LOG" 2>&1
STATUS=$?
if [ "$STATUS" = 0 ] && { [ "$MODE" = IMAGE ] || flag_mode "$MODE"; }; then
  if pins_match && cp "$VARFILE" "$CURRENT.new" && [ "$(sha "$CURRENT.new")" = "$VAR_PIN" ] &&
    sha "$CURRENT.new" > "$CURRENT.sha256.new" && mv "$CURRENT.new" "$CURRENT" && mv "$CURRENT.sha256.new" "$CURRENT.sha256"; then
    echo "== current.tfvars is now this release's var file (sha256 $(cut -c1-16 "$CURRENT.sha256"))" >> "$LOG"
  else
    echo "== canonical variables could not be published consistently: preserve the claim and evidence for reviewed recovery" >> "$LOG"
    STATUS=3
  fi
fi
echo "== apply exit status: $STATUS" >> "$LOG"
}

# The image step of a release onto running synthetic staging (spec 027, PR 3b), BREAK-GLASS: an unsigned image, synthetic staging only
# (docs/ops/image-push.md "Break-glass"). Founder-run, under the claim. Pushes an image; applies nothing in Terraform.
#   CLAIM_OWNER=NAME scripts/staging/release/release.sh image BUILD COMMIT
# First write why the image is unsigned, one line of 10 to 300 characters, to ~/telesphoros-private/releases/COMMIT/break-glass-reason.txt.
# A clinical change since the running image also needs releases/COMMIT/clinical-review.json (spec 048; clinical-review.mjs).
# Needs CI's image job green on COMMIT, or, when the push run skipped it by tree reuse (.github/ci/scope.mjs), on the pull-request head with
# exactly COMMIT's tree. Builds linux/amd64 from a fresh detached worktree beside the clone (<clone>-release-<commit8>), runs CI's synthetic
# rehearsal, pushes manual-<sha12>, reads the digest from ECR, waits for ECR's scan of the linux/amd64 manifest inside the index (ECR does not
# scan the index), records the exception with verify-image.mjs, and writes new_image.txt last. Outputs go to releases/COMMIT/.
cmd_image() {
[ "${1:-}" = BUILD ] || die "usage: release.sh image BUILD COMMIT (BUILD confirms that this pushes an image)"
COMMIT="${2:-}"
release_folder "$COMMIT"
load_stack
W="$C-release-${COMMIT:0:8}"
mkdir -p "$OUT"
[ ! -e "$OUT/new_image.txt" ] || die "$OUT/new_image.txt exists: the image step already finished; tell Claude"
[ -f "$OUT/break-glass-reason.txt" ] || die "no $OUT/break-glass-reason.txt: write why this image is unsigned, one line"
REASON="$(cat "$OUT/break-glass-reason.txt")"
# argv[1] is a placeholder: verify-image.mjs runs as a command when argv[1] is its own path.
node -e 'import(process.argv[2]).then((m) => process.exit(m.validReason(process.argv[3]) ? 0 : 1));' \
  reason "$HERE/../verify-image.mjs" "$REASON" || die "break-glass-reason.txt must be one line of 10 to 300 characters"
step_lock image
exec > >(tee -a "$OUT/image.log") 2>&1
echo "release image ${COMMIT:0:8} started $(date -u +%H:%M:%SZ)"

echo "== 1. Gates"
claim_check
gate_node
gate_identity
gate_clone "$COMMIT"
git -C "$C" merge-base --is-ancestor "$COMMIT" origin/main || die "${COMMIT:0:8} is not on origin/main (fetch the clone first)"
REPO=$(git -C "$C" remote get-url origin | sed -E 's#^(https://github\.com/|git@github\.com:)##; s#\.git$##')
[[ "$REPO" =~ ^[A-Za-z0-9-]+/[A-Za-z0-9._-]+$ ]] || die "the clone's origin is not a GitHub repository"
docker info >/dev/null 2>&1 </dev/null || die "Docker is not running (start Docker Desktop)"
docker buildx version >/dev/null </dev/null || die "docker buildx missing"
echo "CI on ${COMMIT:0:8} (no api_image unless CI's image job was green on the same commit):"
RID=$(gh run list --repo "$REPO" --commit "$COMMIT" --workflow ci.yml --json databaseId,event --jq '[.[]|select(.event=="push")][0].databaseId' </dev/null) || die "gh run list failed"
[ -n "$RID" ] && [ "$RID" != null ] || die "no push run of ci.yml on ${COMMIT:0:8}"
IMG_JOB=$(gh run view "$RID" --repo "$REPO" --json jobs --jq '.jobs[]|select(.name=="image")|.conclusion' </dev/null) || die "gh run view failed"
echo "  push run $RID, image job: ${IMG_JOB:-none}"
# A skipped image job counts only with the same proof as before: a pull_request run on a head with exactly this commit's tree, whose image job succeeded.
if [ "$IMG_JOB" = skipped ]; then
  PRHEAD=$(git -C "$C" rev-parse --verify --quiet "$COMMIT^2") || die "${COMMIT:0:8} is not a merge commit: no pull-request head to reuse"
  [ "$(git -C "$C" rev-parse "$PRHEAD^{tree}")" = "$(git -C "$C" rev-parse "$COMMIT^{tree}")" ] || die "the merge tree differs from the pull-request head tree: no reuse"
  PRRUN=$(gh run list --repo "$REPO" --commit "$PRHEAD" --workflow ci.yml --json databaseId,event --jq '[.[]|select(.event=="pull_request")][0].databaseId' </dev/null) || die "gh run list failed"
  [ -n "$PRRUN" ] && [ "$PRRUN" != null ] || die "no pull_request run on the pull-request head ${PRHEAD:0:8}"
  IMG_JOB=$(gh run view "$PRRUN" --repo "$REPO" --json jobs --jq '.jobs[]|select(.name=="image")|"\(.status) \(.conclusion)"' </dev/null) || die "gh run view failed"
  echo "  tree reuse: pull-request head ${PRHEAD:0:8} (same tree), run $PRRUN, image job: ${IMG_JOB:-none}"
  [ "$IMG_JOB" = "completed success" ] && IMG_JOB=success
fi
[ "$IMG_JOB" = success ] || die "CI's image job on ${COMMIT:0:8} is '${IMG_JOB:-missing}', not success"
# The build worktree is checked out under umask 022: `COPY . .` keeps host modes, and the image runs as user 10001.
unreadable() { find "$W" -path "$W/.git" -prune -o -path "$W/node_modules" -prune -o -type f ! -perm -o=r -print | sed -n 1p; }
if [ ! -e "$W" ]; then (umask 022 && git -C "$C" worktree add -q --detach "$W" "$COMMIT" </dev/null) || die "worktree add failed"; fi
[ "$(git -C "$W" rev-parse HEAD)" = "$COMMIT" ] || die "the build worktree $W is not at ${COMMIT:0:8}"
[ -z "$(git -C "$W" status --porcelain)" ] || die "the build worktree is not clean (untracked files count too)"
[ -z "$(unreadable)" ] || die "a file in the build worktree is not world-readable: $(unreadable)"
REPO_URL=$(tf_out api_repository_url) || die "cannot read api_repository_url"
REPO_NAME=${REPO_URL#*/}
TAG=manual-$(git -C "$W" rev-parse --short=12 HEAD)
OLD=$(running_image)
echo "repository ${REPO_NAME}, tag ${TAG}; running image ${OLD##*@}"
# Spec 048 (audit P0-B): a clinical change since the running image needs Kevin's signed review, or on staging the founder's exception, in
# releases/COMMIT/clinical-review.json. Before anything is pushed: nothing in AWS has changed when this stops.
node "$HERE/clinical-review.mjs" gate "$C" "$COMMIT" "$OLD" "$OUT" staging </dev/null || die "clinical review refused (docs/ops/staging-release.md, step 4)"
echo ok

echo "== 2. Build (linux/amd64) and rehearse, unless the tag is already in ECR (tags are immutable)"
cd "$W"
EXISTING=$(aws ecr describe-images --repository-name "$REPO_NAME" --image-ids imageTag="$TAG" --query 'imageDetails[0].imageDigest' --output text </dev/null 2>/dev/null || true)
if [ -n "$EXISTING" ] && [ "$EXISTING" != None ]; then
  echo "tag already in ECR: reusing it, no rebuild"
else
  aws ecr get-login-password </dev/null | docker login --username AWS --password-stdin "${REPO_URL%%/*}" || die "ECR login failed"
  docker buildx build --platform linux/amd64 --load -f infrastructure/docker/api.Dockerfile -t "$REPO_URL:$TAG" . </dev/null || die "build failed"
  node infrastructure/docker/rehearsal.cjs "$REPO_URL:$TAG" </dev/null || die "synthetic rehearsal failed: not pushing"
  docker push "$REPO_URL:$TAG" </dev/null || die "push failed"
fi

echo "== 3. Digest from ECR (not from build output) and ECR's scan of the linux/amd64 manifest"
DIGEST=$(aws ecr describe-images --repository-name "$REPO_NAME" --image-ids imageTag="$TAG" --query 'imageDetails[0].imageDigest' --output text </dev/null)
[[ "$DIGEST" =~ ^sha256:[0-9a-f]{64}$ ]] || die "no digest in ECR"
IMAGE="$REPO_URL@$DIGEST"
[ "$IMAGE" != "$OLD" ] || die "the new digest equals the running one: nothing to release"
echo "image: $IMAGE"
MTYPE=$(aws ecr describe-images --repository-name "$REPO_NAME" --image-ids imageDigest="$DIGEST" --query 'imageDetails[0].imageManifestMediaType' --output text </dev/null)
case "$MTYPE" in
  application/vnd.oci.image.index.v1+json|application/vnd.docker.distribution.manifest.list.v2+json)
    MANIFEST=$(aws ecr batch-get-image --repository-name "$REPO_NAME" --image-ids imageDigest="$DIGEST" --accepted-media-types "$MTYPE" \
      --query 'images[0].imageManifest' --output text </dev/null) || die "cannot read the image index"
    AMD=$(printf '%s' "$MANIFEST" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const m=JSON.parse(s);const x=(m.manifests||[]).filter(e=>e.platform&&e.platform.os==="linux"&&e.platform.architecture==="amd64");if(x.length!==1)process.exit(3);process.stdout.write(x[0].digest)})') \
      || die "expected exactly one linux/amd64 manifest in the index" ;;
  *) AMD=$DIGEST ;;
esac
echo "index ${DIGEST:0:19}…  linux/amd64 manifest ${AMD:0:19}…  ($MTYPE)"
ST=PENDING
for _ in $(seq 1 "${SCAN_POLLS:-30}"); do
  ST=$(aws ecr describe-image-scan-findings --repository-name "$REPO_NAME" --image-id imageDigest="$AMD" --query 'imageScanStatus.status' --output text </dev/null 2>/dev/null || echo PENDING)
  { [ "$ST" = COMPLETE ] || [ "$ST" = FAILED ] || [ "$ST" = UNSUPPORTED_IMAGE ]; } && break
  sleep "${SCAN_WAIT:-10}"
done
echo "scan status: $ST"
[ "$ST" = COMPLETE ] || die "ECR's amd64 scan is $ST, not COMPLETE: rerun later (the tag is reused), or tell Claude"
{
  echo "release ${COMMIT:0:8}, linux/amd64 manifest $AMD, scanned $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  aws ecr describe-image-scan-findings --repository-name "$REPO_NAME" --image-id imageDigest="$AMD" --query 'imageScanFindings.findingSeverityCounts' --output json </dev/null
  echo "HIGH and CRITICAL findings (severity, package, CVE):"
  # shellcheck disable=SC2016 # the backticks are JMESPath literals for --query, not shell expansions
  aws ecr describe-image-scan-findings --repository-name "$REPO_NAME" --image-id imageDigest="$AMD" \
    --query 'imageScanFindings.findings[?severity==`HIGH` || severity==`CRITICAL`].[severity, attributes[?key==`package_name`].value | [0], name]' --output text </dev/null | sort
} > "$OUT/scan.txt" || die "cannot read the scan findings"
cat "$OUT/scan.txt"

echo "== 4. Break-glass record (unsigned, synthetic staging only), then new_image.txt last"
node "$HERE/../verify-image.mjs" --name-prefix telesphoros --environment staging --record "$OUT/verified-image.json" \
  --unsigned-break-glass "$REASON" "$IMAGE" </dev/null || die "verify-image refused"
printf '%s\n' "$OLD" > "$OUT/old_image.txt"
printf '%s\n' "$IMAGE" > "$OUT/new_image.txt.tmp" && mv "$OUT/new_image.txt.tmp" "$OUT/new_image.txt"
echo "new image: $IMAGE"
echo "Done. Next: release.sh plan MIGRATE $COMMIT"
}

# The migration step of a release onto running synthetic staging (spec 027, PR 3b), after the MIGRATE apply and the IMAGE plan, and right
# before the IMAGE apply. Founder-run, under the claim. Changes the schema.
#   CLAIM_OWNER=NAME scripts/staging/release/release.sh migrate MIGRATE COMMIT
# MIGRATE confirms that nobody is using staging. Between migrate-up and the IMAGE apply staging is DOWN: the running API answers 503 on
# /api/v1/ready to a schema it does not know, and that is the load balancer's health check. So this step refuses to start until this
# release's IMAGE plan exists, passed the release check (release.sh plan records only such a plan) and still matches the stack, which keeps the
# schema from moving ahead of a release that cannot finish (the 859e964a release, 2026-11-08). An idle window keeps writes out of the gap.
# Order: gates -> migrate status, which must show exactly the migrations at COMMIT after
# `newestMigration` in docs/ops/staging-expected.json on origin/main (migration-pending.mjs) -> the idle window (no write request to the API
# in 30 minutes, with its GETs as the positive control) -> an RDS snapshot, waited for -> migrate-up -> migrate status, which must say
# `pending: (none)` (saved as migrate-status.txt, which the IMAGE and assessment steps read) -> release.sh prune-snapshots, which keeps the newest 3
# pre-migration snapshots. With nothing to migrate it records that and takes no snapshot. A rerun after an interrupted migrate-up may find only the tail of the list pending.
cmd_migrate() {
[ "${1:-}" = MIGRATE ] || die "usage: release.sh migrate MIGRATE COMMIT (MIGRATE confirms that nobody is using staging)"
COMMIT="${2:-}"
release_folder "$COMMIT"
load_stack
[ -d "$OUT" ] || die "no $OUT: the image step has not run"
[ ! -e "$OUT/migrate-status.txt" ] || die "migrate-status.txt exists: the migration already finished; tell Claude"
step_lock migrate
exec > >(tee -a "$OUT/migrate.log") 2>&1
echo "release migrate ${COMMIT:0:8} started $(date -u +%H:%M:%SZ)"

echo "== 1. Gates"
claim_check
gate_node
gate_quiet
gate_identity
gate_clone "$COMMIT"
grep -qx '== apply exit status: 0' "$OUT/m-apply.txt" 2>/dev/null || die "the MIGRATE apply of this release did not finish with exit 0"
NEW=$(cat "$OUT/new_image.txt") || die "no new_image.txt"
[ -f "$OUT/i.tfplan" ] && [ -f "$OUT/i.tfplan.meta.json" ] && [ -f "$OUT/release.tfvars" ] \
  || die "no recorded IMAGE plan for this release: run release.sh plan IMAGE $COMMIT and read it before migrating"
state_identity | node "$HERE/plan-record.mjs" check "$OUT/i.tfplan.meta.json" IMAGE "$COMMIT" "$(sha "$OUT/release.tfvars")" "$(sha "$OUT/i.tfplan")" \
  || die "the IMAGE plan no longer matches the stack (above): plan IMAGE again before migrating"
export ECS_CLUSTER MIGRATE_TASK_FAMILY PROVISION_TASK_FAMILY TASK_SUBNETS TASK_SECURITY_GROUP TASK_ASSIGN_PUBLIC_IP API_LOG_GROUP
ECS_CLUSTER=$(tf_out api_cluster_name); MIGRATE_TASK_FAMILY=$(tf_out api_migrate_task_family); PROVISION_TASK_FAMILY=$(tf_out api_provision_task_family)
TASK_SECURITY_GROUP=$(tf_out api_tasks_security_group_id); TASK_ASSIGN_PUBLIC_IP=$(tf_out api_task_assign_public_ip); API_LOG_GROUP=$(tf_out api_log_group)
TASK_SUBNETS=$("$TERRAFORM" -chdir="$TFDIR" output -json api_task_subnet_ids </dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.parse(s).join(",")))')
[ -n "$ECS_CLUSTER" ] && [ -n "$MIGRATE_TASK_FAMILY" ] && [ -n "$API_LOG_GROUP" ] && [ -n "$TASK_SUBNETS" ] || die "a Terraform output is empty"
DB=$(tf_out db_endpoint); DB=${DB%%.*}
[[ "$DB" =~ ^[a-z][a-z0-9-]{0,62}$ ]] || die "cannot read the database identifier from db_endpoint"
SNAP="$DB-pre-${COMMIT:0:8}"
MIMG=$(aws ecs describe-task-definition --task-definition "$MIGRATE_TASK_FAMILY" --query 'taskDefinition.containerDefinitions[0].image' --output text </dev/null) || die "cannot read the migrate task definition"
[ "$MIMG" = "$NEW" ] || die "the migrate task definition runs ${MIMG##*@}, not the NEW image"
for S in telesphoros-staging-api telesphoros-staging-worker; do
  SVC=$(aws ecs describe-services --cluster "$ECS_CLUSTER" --services "$S" --query 'services[0].[length(deployments),deployments[0].rolloutState,runningCount,desiredCount]' --output text </dev/null) || die "cannot read $S"
  read -r NDEP ROLL RUN DES <<<"$SVC"
  [ "$NDEP" = 1 ] && [ "$ROLL" = COMPLETED ] && [ "$RUN" = "$DES" ] || die "$S is not steady (deployments $NDEP, rollout $ROLL, running $RUN of $DES)"
done
git -C "$C" show origin/main:docs/ops/staging-expected.json > "$OUT/facts-at-migrate.json" || die "no docs/ops/staging-expected.json on origin/main"
EXPECTED=$(node "$HERE/migration-pending.mjs" expected "$C/apps/backend/migrations" "$OUT/facts-at-migrate.json") || die "cannot derive the expected migrations (above)"
RESUMED=""; [ -e "$OUT/migrate-up.started" ] && RESUMED=resumed
echo "expected pending: ${EXPECTED:-(none)}${RESUMED:+ (a migrate-up already started for this release)}"
echo ok

echo "== 2. migrate status before"
cd "$C"
scripts/staging/run-task.sh migrate-status --yes </dev/null > "$OUT/migrate-status-before.txt" 2>&1 || { cat "$OUT/migrate-status-before.txt"; die "migrate-status failed"; }
PENDING=$(node "$HERE/migration-pending.mjs" check "$EXPECTED" "$OUT/migrate-status-before.txt" ${RESUMED:+"$RESUMED"}) || die "nothing migrated; tell Claude"
echo "$PENDING"
if [ "${PENDING%%;*}" = "pending: (none)" ]; then
  printf 'pending: (none)\n' > "$OUT/migrate-status.txt"
  echo "Nothing to migrate: migrate-status.txt says pending: (none). Next: release.sh apply IMAGE $COMMIT with the plan's sha256"
  exit 0
fi

echo "== 3. Idle window: write requests to the API in the last 30 minutes"
START=$(( ($(date +%s) - 1800) * 1000 ))
count_events() { # filter pattern -> the count, then one line per method, route and status
  aws logs filter-log-events --log-group-name "$API_LOG_GROUP" --start-time "$START" --filter-pattern "$1" --query 'events[].message' --output json </dev/null \
    | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const m=JSON.parse(s||"[]");const r={};for(const x of m){let j={};try{j=JSON.parse(x)}catch{}const k=[j.req&&j.req.method,j.route,j.res&&j.res.statusCode].join(" ");r[k]=(r[k]||0)+1}console.log(m.length);for(const[k,v]of Object.entries(r))console.log("   "+v+"  "+k)})'
}
GETS=$(count_events '{ $.req.method = "GET" }') || die "cannot read the API log group"
WRITES=$(count_events '{ ($.req.method = "POST") || ($.req.method = "PUT") || ($.req.method = "PATCH") || ($.req.method = "DELETE") }') || die "cannot read the API log group"
echo "GET requests (positive control: the health checks): ${GETS%%$'\n'*}"
echo "write requests: ${WRITES%%$'\n'*}"; [ "$WRITES" = "${WRITES%%$'\n'*}" ] || printf '%s\n' "${WRITES#*$'\n'}"
[ "${GETS%%$'\n'*}" -gt 0 ] || die "no GET request logged in 30 minutes: the API's request log cannot be read, so idleness is unproven; tell Claude"
[ "${WRITES%%$'\n'*}" = 0 ] || die "staging is not idle (write requests above): wait until nobody is using it, then rerun"

echo "== 4. RDS snapshot $SNAP (the recovery marker; restoring makes a NEW instance and loses later writes)"
SST=$(aws rds describe-db-snapshots --db-snapshot-identifier "$SNAP" --query 'DBSnapshots[0].Status' --output text </dev/null 2>/dev/null || echo NONE)
if [ "$SST" = NONE ]; then
  aws rds create-db-snapshot --db-instance-identifier "$DB" --db-snapshot-identifier "$SNAP" --query 'DBSnapshot.Status' --output text </dev/null || die "create-db-snapshot failed"
fi
aws rds wait db-snapshot-available --db-snapshot-identifier "$SNAP" </dev/null || die "the snapshot did not become available"
aws rds describe-db-snapshots --db-snapshot-identifier "$SNAP" --query 'DBSnapshots[0].[Status,SnapshotCreateTime]' --output text </dev/null

echo "== 5. migrate-up $(date -u +%H:%M:%SZ)"
date -u +%Y-%m-%dT%H:%M:%SZ > "$OUT/migrate-up.started"
scripts/staging/run-task.sh migrate-up --yes </dev/null || die "migrate-up failed: tell Claude (do not rerun before Claude reads the log)"

echo "== 6. migrate status after"
scripts/staging/run-task.sh migrate-status --yes </dev/null > "$OUT/migrate-status-after.txt" 2>&1 || { cat "$OUT/migrate-status-after.txt"; die "migrate-status failed after migrating; tell Claude"; }
node "$HERE/migration-pending.mjs" check "" "$OUT/migrate-status-after.txt" || die "migrations still pending: tell Claude"
printf 'pending: (none)\n' > "$OUT/migrate-status.txt"

echo "== 7. Keep the newest 3 pre-migration snapshots"
# After the migration and its snapshot, never before: a failure here leaves an extra snapshot, not a stopped release.
bash "$HERE/release.sh" prune-snapshots "$DB" --yes </dev/null || echo "WARNING: pruning old snapshots failed (above); the release is not affected. Rerun release.sh prune-snapshots $DB later."
echo "Done $(date -u +%H:%M:%SZ). Staging is down until the IMAGE apply. Next, now: release.sh apply IMAGE $COMMIT with the plan's sha256"
}

# Keeps the newest 3 pre-migration snapshots of the staging database and deletes older ones (founder decision OB5, 2026-11-11,
# docs/design/plans/observability-and-backups.md). Founder-run, synthetic staging only. A dry run unless --yes is given.
#   scripts/staging/release/release.sh prune-snapshots DB_IDENTIFIER [--yes]
# release.sh migrate runs it with --yes after a migration has finished and its new snapshot is available.
# What it touches: only MANUAL snapshots of DB_IDENTIFIER named DB_IDENTIFIER-pre-<8 hex>, the names release.sh migrate gives. Automated backups
# and any other manual snapshot are never listed for deletion. It deletes nothing when any of those snapshots is not `available` (one still
# being created has no settled time to sort by), and never leaves fewer than 3.
cmd_prune_snapshots() {
KEEP=3
DB="${1:-}"
[[ "$DB" =~ ^[a-z][a-z0-9-]{0,62}$ ]] || die "usage: release.sh prune-snapshots DB_IDENTIFIER [--yes]"
case "${2:-}" in --yes) YES=1 ;; '') YES="" ;; *) die "usage: release.sh prune-snapshots DB_IDENTIFIER [--yes]" ;; esac
load_stack
gate_identity

LIST=$(aws rds describe-db-snapshots --db-instance-identifier "$DB" --snapshot-type manual \
  --query 'DBSnapshots[].[DBSnapshotIdentifier,Status,SnapshotCreateTime]' --output text </dev/null) || die "cannot list the snapshots of $DB"
# Prints "keep ID" and "delete ID" lines, newest first; exits 3 when a pre-migration snapshot is not available.
PLAN=$(printf '%s\n' "$LIST" | node -e '
  const [db, keep] = [process.argv[1], Number(process.argv[2])];
  const name = new RegExp(`^${db.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-pre-[0-9a-f]{8}$`);
  let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
    const rows = s.split("\n").map((l) => l.split("\t")).filter((r) => r.length === 3 && name.test(r[0]));
    const unsettled = rows.filter((r) => r[1] !== "available");
    if (unsettled.length) { for (const r of unsettled) console.log(`not available: ${r[0]} (${r[1]})`); process.exit(3); }
    rows.sort((a, b) => (a[2] < b[2] ? 1 : a[2] > b[2] ? -1 : 0));
    rows.forEach((r, i) => console.log(`${i < keep ? "keep" : "delete"} ${r[0]} ${r[2]}`));
  });' "$DB" "$KEEP") || { printf '%s\n' "$PLAN"; echo "A pre-migration snapshot is not available yet: nothing deleted. Rerun once it is."; exit 0; }

printf '%s\n' "${PLAN:-no pre-migration snapshots of $DB}"
DELETE=$(printf '%s\n' "$PLAN" | awk '$1 == "delete" { print $2 }')
if [ -z "$DELETE" ]; then echo "Nothing to delete: $KEEP or fewer pre-migration snapshots."; exit 0; fi
if [ -z "$YES" ]; then echo "Dry run: nothing deleted. Rerun with --yes to delete the snapshots marked delete."; exit 0; fi
for S in $DELETE; do
  aws rds delete-db-snapshot --db-snapshot-identifier "$S" --query 'DBSnapshot.Status' --output text </dev/null || die "delete-db-snapshot $S failed"
done
echo "Deleted $(printf '%s\n' "$DELETE" | wc -l | tr -d ' ') older pre-migration snapshot(s); kept the newest $KEEP."
}

# Read-only checks after an apply of a release onto running synthetic staging (spec 027, PR 3b). Founder-run. Writes nothing in AWS; safe to
# run again (each run appends to the folder's verify.log). Needs API_BASE_URL in stack.env.
#   scripts/staging/release/release.sh verify IMAGE COMMIT
#   scripts/staging/release/release.sh verify ASSESSMENT-ON|ASSESSMENT-OFF|SIGNER-KEYS-ON|SIGNER-KEYS-OFF|HELP-ON|HELP-OFF|FENCE-CLOSE COMMIT OPERATION_ID
# The apply it follows must have exited 0, and its var file must still be current.tfvars: what is expected comes from that file, not from the
# running task. Checks: both services steady with every running task on the image current.tfvars names; /ready and /health; no alarm in
# ALARM; a ledger full check since the plan; the medication-fence observation judged by check-medication-fence-rollout.mjs (writes closed);
# the synthetic assessment settings present exactly when current.tfvars switches it on; and the knowledge signers' public keys present exactly
# when current.tfvars switches them on, each one the public key KMS holds for that signer (read-only); and Help's model settings in the API task and
# Help's policy on the API task role present exactly when current.tfvars switches help_model_enabled on (help-verify.mjs). Writes verify-ok.txt next to the apply only when
# every check passes, with the current.tfvars sha256 it verified (release.sh frontend publishes only on that). A `hold` with task-not-stable or
# deployment-not-complete right after an apply means "run it again in five minutes": old tasks can still be stopping.
cmd_verify() {
  # This step ran with `set -uo pipefail` (no -e) as its own script; keep that here.
  set +e
MODE="${1:-}"; COMMIT="${2:-}"; OPERATION="${3:-}"
case "$MODE" in
  IMAGE) T=i ;; ASSESSMENT-ON) T=ae ;; ASSESSMENT-OFF) T=ad ;; SIGNER-KEYS-ON) T=ke ;; SIGNER-KEYS-OFF) T=kd ;; HELP-ON) T=he ;; HELP-OFF) T=hd ;; FENCE-CLOSE) T="fc" ;;
  FENCE-OPEN) die "release.sh verify checks a closed medication fence only (check-medication-fence-rollout.mjs): tell Claude" ;;
  *) die "usage: release.sh verify IMAGE COMMIT, or release.sh verify ASSESSMENT-ON|ASSESSMENT-OFF|SIGNER-KEYS-ON|SIGNER-KEYS-OFF|HELP-ON|HELP-OFF|FENCE-CLOSE COMMIT OPERATION_ID" ;;
esac
release_folder "$COMMIT" || exit 1
load_stack || exit 1
[[ "${API_BASE_URL:-}" =~ ^https://[a-z0-9.-]+$ ]] || die "API_BASE_URL in stack.env is not https://<host> without a path"
RELEASE_OUT="$OUT"
if [ "$MODE" = IMAGE ]; then
  [ -z "$OPERATION" ] || die "IMAGE takes no operation id"
  VARFILE="$OUT/release.tfvars"
else
  [[ "$OPERATION" =~ ^[a-z0-9][a-z0-9-]{0,47}$ ]] || die "the operation id must be 1-48 lower-case letters, digits or hyphens"
  OUT="$OUT/$(flag_folder "$MODE")/$OPERATION"
  VARFILE="$OUT/$T.tfvars"
fi
[ -d "$OUT" ] || die "no $OUT"
exec > >(tee -a "$OUT/verify.log") 2>&1
echo "release verify $MODE ${COMMIT:0:8}${OPERATION:+ $OPERATION} started $(date -u +%Y-%m-%dT%H:%M:%SZ)"
gate_identity
grep -qx '== apply exit status: 0' "$OUT/$T-apply.txt" 2>/dev/null || die "the $MODE apply has not finished with exit 0 ($T-apply.txt)"
[ -f "$VARFILE" ] && [ "$(sha "$VARFILE")" = "$(sha "$CURRENT")" ] || die "current.tfvars is not this apply's var file: a later apply changed it; verify that one"
CURSHA=$(sha "$CURRENT")
NEW=$(running_image) || exit 1
if [ "$MODE" = IMAGE ]; then [ "$NEW" = "$(cat "$RELEASE_OUT/new_image.txt" 2>/dev/null)" ] || die "current.tfvars does not name this release's new image"; fi
grep -Eq '^medication_writes_enabled[[:space:]]*=[[:space:]]*true' "$CURRENT" && die "current.tfvars opens medication writes: release.sh verify checks a closed fence only; tell Claude"
WANTSET=absent; grep -Eq '^synthetic_assessment_enabled[[:space:]]*=[[:space:]]*true' "$CURRENT" && WANTSET=present
WANTKEYS=absent; grep -Eq '^knowledge_signer_keys_on_api[[:space:]]*=[[:space:]]*true' "$CURRENT" && WANTKEYS=present
WANTHELP=absent; grep -Eq '^help_model_enabled[[:space:]]*=[[:space:]]*true' "$CURRENT" && WANTHELP=present
CL=$(tf_out api_cluster_name) || die "cannot read api_cluster_name"
SINCE="$OUT/$T.tfplan"
[ -f "$SINCE" ] || die "no $SINCE"
FAIL=0
fail() { echo "FAIL: $*"; FAIL=1; }

echo "== 1. ECS: steady services, every running task on ${NEW##*@}"
for S in telesphoros-staging-api telesphoros-staging-worker; do
  SVC=$(aws ecs describe-services --cluster "$CL" --services "$S" --query 'services[0].[serviceName,length(deployments),deployments[0].rolloutState,runningCount,desiredCount]' --output text </dev/null) || { fail "cannot read $S"; continue; }
  echo "   $SVC"
  read -r _ NDEP ROLL RUN DES <<<"$SVC"
  [ "$NDEP" = 1 ] && [ "$ROLL" = COMPLETED ] && [ "$RUN" = "$DES" ] && [ "$RUN" -gt 0 ] || fail "$S is not steady"
  # A failed or empty listing would skip the image check below, so each is a failure, never "no task to check".
  TASKS=$(aws ecs list-tasks --cluster "$CL" --service-name "$S" --desired-status RUNNING --query 'taskArns[]' --output text </dev/null) || { fail "cannot list the running tasks of $S"; continue; }
  [ -n "$TASKS" ] || fail "no running task listed for $S"
  for TASK in $TASKS; do
    TD=$(aws ecs describe-tasks --cluster "$CL" --tasks "$TASK" --query 'tasks[0].taskDefinitionArn' --output text </dev/null)
    IMG=$(aws ecs describe-task-definition --task-definition "$TD" --query 'taskDefinition.containerDefinitions[0].image' --output text </dev/null)
    if [ "$IMG" = "$NEW" ]; then echo "   task ${TASK##*/}: ${TD##*/} on the expected image"; else fail "task ${TASK##*/}: ${TD##*/} runs ${IMG##*@}, not ${NEW##*@}"; fi
  done
done

echo "== 2. Endpoints"
for E in ready health; do
  CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$API_BASE_URL/api/v1/$E" </dev/null)
  echo "   /api/v1/$E: $CODE"; [ "$CODE" = 200 ] || fail "/api/v1/$E returned $CODE"
done

echo "== 3. Alarms"
INALARM=$(aws cloudwatch describe-alarms --state-value ALARM --query 'MetricAlarms[].AlarmName' --output text </dev/null) || fail "cannot read the alarms"
if [ -z "$INALARM" ]; then echo "   none in ALARM"; else fail "in ALARM: $INALARM"; fi
WANTALARMS=$(git -C "$C" show origin/main:docs/ops/staging-expected.json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).alarms)}catch{console.log("unknown")}})')
echo "   telesphoros-staging alarms: $(aws cloudwatch describe-alarms --alarm-name-prefix telesphoros-staging --query 'length(MetricAlarms)' --output text </dev/null) (staging-expected.json on origin/main: $WANTALARMS)"

echo "== 4. Ledger full check since the $MODE plan (API log group, counts only)"
API_LOG_GROUP=$(tf_out api_log_group) || fail "cannot read api_log_group"
# The plan's mtime through node: BSD stat's format flag means "file system" to GNU stat (CI runs Linux).
PLANNED=$(node -e 'console.log(Math.floor(require("fs").statSync(process.argv[1]).mtimeMs / 1000))' "$SINCE") || fail "cannot read when the $MODE plan was made"
START=$(( (${PLANNED:-0} - 60) * 1000 ))
LEDGER=$(aws logs filter-log-events --log-group-name "$API_LOG_GROUP" --start-time "$START" --filter-pattern '{ $.event = "ledger-full-check-completed" }' \
  --query 'events[].message' --output json </dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const m=JSON.parse(s||"[]").map(x=>{try{return JSON.parse(x)}catch{return {}}});console.log(m.length+" run(s); tenantsChecked: "+m.map(x=>x.tenantsChecked).join(","))})')
echo "   $LEDGER"
case "$LEDGER" in 0\ run*|"") fail "no ledger-full-check-completed line since the $MODE plan yet (the check runs after start; rerun in a few minutes)" ;; esac

echo "== 5. Medication fence observation (offline checker over a fresh, complete ECS packet)"
TD_ARN=$("$TERRAFORM" -chdir="$TFDIR" state show -no-color 'aws_ecs_task_definition.api[0]' </dev/null 2>/dev/null | sed -nE 's/^[[:space:]]*arn[[:space:]]*=[[:space:]]*"([^"]+)"$/\1/p')
[[ "$TD_ARN" =~ ^arn:aws:ecs:[a-z0-9-]+:[0-9]{12}:task-definition/telesphoros-staging-api:[0-9]+$ ]] || fail "cannot read the API task definition ARN from the Terraform state"
PK="$OUT/fence-observation"
mkdir -p "$PK"
aws ecs describe-services --cluster "$CL" --services telesphoros-staging-api --output json </dev/null > "$PK/services.json" || fail "describe-services"
aws ecs list-tasks --cluster "$CL" --service-name telesphoros-staging-api --desired-status RUNNING --output json </dev/null > "$PK/running.json" || fail "list-tasks RUNNING"
aws ecs list-tasks --cluster "$CL" --service-name telesphoros-staging-api --desired-status STOPPED --output json </dev/null > "$PK/stopped.json" || fail "list-tasks STOPPED"
ALL=$(node -e 'const f=require("fs");const a=[...JSON.parse(f.readFileSync(process.argv[1])).taskArns,...JSON.parse(f.readFileSync(process.argv[2])).taskArns];if(a.length>100)process.exit(3);console.log(a.join(" "))' "$PK/running.json" "$PK/stopped.json") || fail "more than 100 tasks to describe: tell Claude"
# shellcheck disable=SC2086 # ALL is a space-separated list of task ARNs, split on purpose
aws ecs describe-tasks --cluster "$CL" --tasks $ALL --output json </dev/null > "$PK/tasks.json" || fail "describe-tasks"
aws ecs describe-task-definition --task-definition "$TD_ARN" --output json </dev/null > "$PK/taskdef.json" || fail "describe-task-definition"
# shellcheck disable=SC2016 # the ${...} are JavaScript template literals inside node -e, not shell expansions
node -e '
const f = require("fs"); const r = (n) => JSON.parse(f.readFileSync(process.argv[1] + "/" + n, "utf8"));
const packet = { capturedAt: new Date().toISOString(),
  expected: { accountId: process.argv[2], clusterArn: `arn:aws:ecs:us-east-2:${process.argv[2]}:cluster/telesphoros-staging-api`,
    serviceArn: `arn:aws:ecs:us-east-2:${process.argv[2]}:service/telesphoros-staging-api/telesphoros-staging-api`, taskDefinitionArn: process.argv[3], image: process.argv[4] },
  services: r("services.json"), runningTaskArns: r("running.json"), stoppedTaskArns: r("stopped.json"), tasks: r("tasks.json"), taskDefinition: r("taskdef.json") };
f.writeFileSync(process.argv[1] + "/observation.json", JSON.stringify(packet), { mode: 0o600 });
' "$PK" "$STAGING_ACCOUNT_ID" "$TD_ARN" "$NEW" || fail "cannot assemble the observation packet"
FENCE=$(node "$HERE/../check-medication-fence-rollout.mjs" "$PK/observation.json" </dev/null); FX=$?
echo "   checker: $FENCE (exit $FX)"
[ "$FX" = 0 ] || fail "the fence checker holds (reasons above)"

echo "== 6. Synthetic assessment settings in the API task definition (current.tfvars: $WANTSET)"
node -e '
const c = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).taskDefinition.containerDefinitions[0];
const env = c.environment ?? [], want = { SYNTHETIC_ASSESSMENT: "enabled", SYNTHETIC_KNOWLEDGE_DIR: "/app/synthetic-knowledge" };
const on = process.argv[2] === "present", problems = [];
for (const [name, value] of Object.entries(want)) {
  const hits = env.filter((e) => e.name === name);
  if (on && !(hits.length === 1 && hits[0].value === value)) problems.push(name + " is not exactly " + value);
  if (!on && hits.length) problems.push(name + " is set, but current.tfvars switches the assessment off");
  if ((c.secrets ?? []).some((s) => s.name === name)) problems.push(name + " is also a secret");
}
if ((c.environmentFiles ?? []).length) problems.push("an environment file could override the settings");
console.log(problems.length ? problems.join("; ") : "   as expected"); process.exit(problems.length ? 1 : 0);
' "$PK/taskdef.json" "$WANTSET" || fail "the synthetic assessment settings are not as expected (above)"

echo "== 7. Knowledge signer public keys in the API task definition (current.tfvars: $WANTKEYS)"
# Switched on, each signer Terraform named must be in KNOWLEDGE_SIGNER_KEYS with exactly the public key KMS holds for that signer's key (read-only),
# and, where the signer has an ML-DSA-65 key too (knowledge_signer_ml_dsa, found by its alias), exactly that one beside it.
KMSKEYS="$PK/signer-public-keys.json"
printf '{}' > "$KMSKEYS"
if [ "$WANTKEYS" = present ]; then
  if ARNS=$("$TERRAFORM" -chdir="$TFDIR" output -json knowledge_signer_key_arns </dev/null 2>/dev/null) &&
    PAIRS=$(printf '%s' "$ARNS" | node -e '
const m = JSON.parse(require("fs").readFileSync(0, "utf8")), ok = /^[a-z0-9][a-z0-9-]{1,62}$/, arn = /^arn:aws:kms:us-east-2:[0-9]{12}:key\/[0-9a-f-]{36}$/;
if (!m || typeof m !== "object" || Array.isArray(m) || Object.keys(m).length < 2 || !Object.entries(m).every(([id, a]) => ok.test(id) && arn.test(a))) process.exit(1);
for (const [id, a] of Object.entries(m)) console.log(id + " " + a);'); then
    while read -r ID KEY_ARN; do
      [ -n "$ID" ] || continue
      DER=$(aws kms get-public-key --key-id "$KEY_ARN" --query PublicKey --output text </dev/null) || { fail "cannot read the public key of signer $ID from KMS"; continue; }
      node -e 'const f = require("fs"), [file, id, der] = process.argv.slice(1); const m = JSON.parse(f.readFileSync(file, "utf8")); m[id] = { ecdsa: der }; f.writeFileSync(file, JSON.stringify(m));' "$KMSKEYS" "$ID" "$DER" || fail "cannot record the public key of signer $ID"
    done <<<"$PAIRS"
    # A signer's ML-DSA-65 key (knowledge_signer_ml_dsa) is found by its alias, as the clinical review finds Kevin's: Terraform has no output for it,
    # so merging the key code changed no output. No alias, no ML-DSA key: the switch is off for that signer.
    if MLALIASES=$(aws kms list-aliases --query "Aliases[?starts_with(AliasName, 'alias/telesphoros-staging-knowledge-signer-')].AliasName" --output json </dev/null) &&
      MLALIASES=$(printf '%s' "$MLALIASES" | node -e '
const a = JSON.parse(require("fs").readFileSync(0, "utf8"));
if (!Array.isArray(a) || !a.every((n) => typeof n === "string")) process.exit(1);
console.log(a.join("\n"));'); then
      while read -r ID _; do
        [ -n "$ID" ] || continue
        ALIAS="alias/telesphoros-staging-knowledge-signer-$ID-ml-dsa"
        grep -qxF "$ALIAS" <<<"$MLALIASES" || continue
        DER=$(aws kms get-public-key --key-id "$ALIAS" --query PublicKey --output text </dev/null) || { fail "cannot read the ML-DSA public key of signer $ID from KMS"; continue; }
        node -e 'const f = require("fs"), [file, id, der] = process.argv.slice(1); const m = JSON.parse(f.readFileSync(file, "utf8")); m[id].mlDsa = der; f.writeFileSync(file, JSON.stringify(m));' "$KMSKEYS" "$ID" "$DER" || fail "cannot record the ML-DSA public key of signer $ID"
      done <<<"$PAIRS"
    else
      fail "cannot list the KMS aliases (to find the signers' ML-DSA keys)"
    fi
  else
    fail "cannot read knowledge_signer_key_arns (two or more signers, staging KMS keys) from Terraform"
  fi
fi
node -e '
const f = require("fs"), c = JSON.parse(f.readFileSync(process.argv[1], "utf8")).taskDefinition.containerDefinitions[0];
const on = process.argv[2] === "present", kms = JSON.parse(f.readFileSync(process.argv[3], "utf8")), problems = [];
const hits = (c.environment ?? []).filter((e) => e.name === "KNOWLEDGE_SIGNER_KEYS");
const body = (pem) => typeof pem === "string" && /^-----BEGIN PUBLIC KEY-----\n[A-Za-z0-9+/=\n]+-----END PUBLIC KEY-----\n?$/.test(pem) ? pem.split("\n").filter((l) => l && !l.startsWith("-----")).join("") : null;
if (!on && hits.length) problems.push("KNOWLEDGE_SIGNER_KEYS is set, but current.tfvars switches the signer keys off");
if (on) {
  let keys = null;
  try { keys = hits.length === 1 ? JSON.parse(hits[0].value) : null; } catch { keys = null; }
  if (!keys || typeof keys !== "object" || Array.isArray(keys)) problems.push("KNOWLEDGE_SIGNER_KEYS is not one map of signer id to public keys");
  else {
    const want = Object.keys(kms).sort(), have = Object.keys(keys).sort();
    if (want.length < 2 || JSON.stringify(want) !== JSON.stringify(have)) problems.push("the signers in KNOWLEDGE_SIGNER_KEYS are not the ones Terraform names");
    for (const id of want) {
      const entry = keys[id], held = kms[id];
      // One PEM is the P-256 form before ML-DSA; an object names each algorithm Terraform made a key for, and nothing else.
      const names = typeof entry === "string" ? ["ecdsa-p256-sha256"] : entry && typeof entry === "object" && !Array.isArray(entry) ? Object.keys(entry).sort() : null;
      const pem = (name) => typeof entry === "string" ? (name === "ecdsa-p256-sha256" ? entry : undefined) : entry?.[name];
      const expected = held.mlDsa === undefined ? ["ecdsa-p256-sha256"] : ["ecdsa-p256-sha256", "ml-dsa-65"];
      if (names === null || JSON.stringify(names) !== JSON.stringify(expected)) problems.push("signer " + id + ": the API task does not carry exactly the keys Terraform made (" + expected.join(" and ") + ")");
      else {
        if (body(pem("ecdsa-p256-sha256")) === null || body(pem("ecdsa-p256-sha256")) !== held.ecdsa) problems.push("signer " + id + ": the API task does not carry the public key KMS holds");
        if (held.mlDsa !== undefined && (body(pem("ml-dsa-65")) === null || body(pem("ml-dsa-65")) !== held.mlDsa)) problems.push("signer " + id + ": the API task does not carry the ML-DSA public key KMS holds");
      }
    }
  }
}
if ((c.secrets ?? []).some((s) => s.name === "KNOWLEDGE_SIGNER_KEYS")) problems.push("KNOWLEDGE_SIGNER_KEYS is also a secret");
if ((c.environmentFiles ?? []).length) problems.push("an environment file could override the signer keys");
console.log(problems.length ? problems.join("; ") : "   as expected"); process.exit(problems.length ? 1 : 0);
' "$PK/taskdef.json" "$WANTKEYS" "$KMSKEYS" || fail "the knowledge signer public keys are not as expected (above)"

echo "== 8. Help's model settings in the API task definition, and Help's policy on the API task role (current.tfvars: $WANTHELP)"
if aws iam list-attached-role-policies --role-name telesphoros-staging-api-task --query 'AttachedPolicies[].PolicyName' --output json </dev/null > "$PK/api-task-policies.json"; then
  node "$HERE/help-verify.mjs" "$PK/taskdef.json" "$WANTHELP" "$PK/api-task-policies.json" || fail "Help's model settings or policy are not as expected (above)"
else
  fail "cannot list the policies attached to the API task role"
fi

echo "== Result"
if [ "$FAIL" = 0 ]; then
  { echo "verified $(date -u +%Y-%m-%dT%H:%M:%SZ) $MODE${OPERATION:+ $OPERATION}"; echo "current $CURSHA"; echo "image $NEW"; echo "assessment $WANTSET"; echo "signer keys $WANTKEYS"; echo "help model $WANTHELP"
    echo "fence $FENCE"; echo "ledger $LEDGER"; } > "$OUT/verify-ok.txt.tmp" && mv "$OUT/verify-ok.txt.tmp" "$OUT/verify-ok.txt"
  echo "ALL CHECKS PASSED: ${OUT#"$PRIVATE"/}/verify-ok.txt written."
else
  echo "SOME CHECKS FAILED (above): nothing written."
  exit 1
fi
}

# The frontend step of a release onto running synthetic staging (spec 027, PR 3b; docs/ops/frontend-publish.md: the same commit as the API,
# published only after API readiness). Founder-run, under the claim. Needs API_BASE_URL and APP_URL in stack.env.
#   CLAIM_OWNER=NAME scripts/staging/release/release.sh frontend DRY COMMIT       builds and checks; uploads nothing (publish-dry.txt)
#   CLAIM_OWNER=NAME scripts/staging/release/release.sh frontend PUBLISH COMMIT   uploads assets, the rest, then index.html last (publish.txt)
# Runs the repository's own scripts/staging/publish-frontend.sh in the build worktree the image step made (<clone>-release-<commit8>), with the
# pinned Node and pnpm and the public settings from Terraform outputs. It builds with --with-synthetic-assessment exactly when current.tfvars
# switches the assessment on, and only after release.sh verify passed after the last apply, for the current.tfvars that runs now. PUBLISH needs a DRY
# run made against the same current.tfvars, and refuses after a finished PUBLISH.
cmd_frontend() {
MODE="${1:-}"
case "$MODE" in DRY|PUBLISH) ;; *) die "usage: release.sh frontend DRY|PUBLISH COMMIT (DRY first)" ;; esac
COMMIT="${2:-}"
release_folder "$COMMIT"
load_stack
[[ "${API_BASE_URL:-}" =~ ^https://[a-z0-9.-]+$ ]] || die "API_BASE_URL in stack.env is not https://<host> without a path"
[[ "${APP_URL:-}" =~ ^https://[a-z0-9.-]+$ ]] || die "APP_URL in stack.env is not https://<host> without a path"
W="$C-release-${COMMIT:0:8}"
[ -d "$OUT" ] || die "no $OUT: the image step has not run"
CURSHA=$(sha "$CURRENT")
# The newest verify-ok.txt of this release must be newer than its newest apply log and name the current.tfvars sha256: the same file can
# come back after ON, OFF and ON again, but each apply is a new task definition revision, verified or not.
VERIFIED=$(node -e '
const fs = require("fs"), path = require("path");
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = walk(process.argv[1]), t = (f) => fs.statSync(f).mtimeMs;
const newest = (re) => files.filter((f) => re.test(path.basename(f))).sort((a, b) => t(b) - t(a))[0];
const v = newest(/^verify-ok\.txt$/), a = newest(/-apply\.txt$/);
if (!v || !a || t(v) <= t(a) || !fs.readFileSync(v, "utf8").split("\n").includes("current " + process.argv[2])) process.exit(1);
console.log(v);' "$OUT" "$CURSHA") || die "no verify-ok.txt for the current.tfvars that runs now, newer than the last apply: run release.sh verify after the last apply first"
ASSESS=0; grep -Eq '^synthetic_assessment_enabled[[:space:]]*=[[:space:]]*true' "$CURRENT" && ASSESS=1
STAMP="current $CURSHA assessment $ASSESS"
if [ "$MODE" = PUBLISH ]; then
  [ -f "$OUT/publish-dry.ok" ] || die "no publish-dry.ok: run DRY first and read publish-dry.txt"
  [ "$(cat "$OUT/publish-dry.ok")" = "$STAMP" ] || die "the DRY run was made against another current.tfvars: run DRY again"
  [ ! -e "$OUT/publish.txt" ] || die "publish.txt exists: this frontend was already published; tell Claude"
fi
step_lock publish
[ "$MODE" = DRY ] && rm -f "$OUT/publish-dry.ok" # only a DRY run that finishes leaves one
LOG="$OUT/publish-dry.txt"; [ "$MODE" = PUBLISH ] && LOG="$OUT/publish.txt.partial"
exec > >(tee "$LOG") 2>&1
echo "release frontend $MODE ${COMMIT:0:8} started $(date -u +%Y-%m-%dT%H:%M:%SZ)"

echo "== 1. Gates"
claim_check
gate_node
gate_identity
gate_clone "$COMMIT"
echo "verified: ${VERIFIED#"$PRIVATE"/}; the synthetic assessment is $([ "$ASSESS" = 1 ] && echo on || echo off) in current.tfvars"
[ "$(git -C "$W" rev-parse HEAD 2>/dev/null)" = "$COMMIT" ] || die "the build worktree $W is not at ${COMMIT:0:8}"
[ -z "$(git -C "$W" status --porcelain)" ] || die "the build worktree is not clean"
cd "$W"
PNPM_WANT=$(node -e 'const p=require(process.argv[1]).packageManager||"";process.stdout.write(p.replace(/^pnpm@/,""))' "$W/package.json")
[ "$(pnpm --version </dev/null)" = "$PNPM_WANT" ] || die "pnpm is not $PNPM_WANT (corepack under the pinned node should provide it)"
CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$API_BASE_URL/api/v1/ready" </dev/null || true)
[ "$CODE" = 200 ] || die "the API is not ready ($CODE): publish only after API readiness"
live_index() { curl -s --max-time 10 "$APP_URL/" </dev/null | grep -oE 'assets/index-[A-Za-z0-9_-]+\.js' | sed -n 1p || true; }
echo "live index before: $(live_index)"
echo ok

echo "== 2. Dependencies (frozen lockfile)"
pnpm install --frozen-lockfile </dev/null || die "pnpm install failed"

echo "== 3. Public settings from Terraform (none is secret: they are compiled into the bundle)"
export WEB_BUCKET VITE_OIDC_AUTHORITY VITE_OIDC_CLIENT_ID VITE_COGNITO_DOMAIN VITE_API_BASE_URL WEB_DISTRIBUTION_ID
WEB_BUCKET=$(tf_out web_bucket); VITE_OIDC_AUTHORITY=$(tf_out cognito_issuer); VITE_OIDC_CLIENT_ID=$(tf_out cognito_app_client_id)
VITE_COGNITO_DOMAIN=$(tf_out cognito_sign_in_domain); WEB_DISTRIBUTION_ID=$(tf_out web_distribution_id); VITE_API_BASE_URL=$API_BASE_URL
for v in WEB_BUCKET VITE_OIDC_AUTHORITY VITE_OIDC_CLIENT_ID VITE_COGNITO_DOMAIN WEB_DISTRIBUTION_ID; do [ -n "${!v}" ] || die "$v is empty"; done
unset VITE_LOCAL_STORAGE_INTAKE VITE_LOCAL_REVIEW_S3_ORIGIN VITE_REPORT_STORAGE_ORIGINS VITE_SYNTHETIC_PGX_DEMO VITE_SYNTHETIC_ASSESSMENT DIST_DIR
FLAGS=(); [ "$ASSESS" = 1 ] && FLAGS=(--with-synthetic-assessment)

echo "== 4. publish-frontend.sh ($MODE${FLAGS[*]:+, ${FLAGS[*]}})"
if [ "$MODE" = DRY ]; then
  scripts/staging/publish-frontend.sh ${FLAGS[@]+"${FLAGS[@]}"} </dev/null || die "the dry run refused (above)"
  printf '%s\n' "$STAMP" > "$OUT/publish-dry.ok"
  echo "DRY RUN DONE: nothing uploaded. Read publish-dry.txt, then: CLAIM_OWNER=$CLAIM_OWNER $HERE/release.sh frontend PUBLISH $COMMIT"
else
  scripts/staging/publish-frontend.sh --yes ${FLAGS[@]+"${FLAGS[@]}"} </dev/null || die "the upload failed (above): tell Claude"
  sleep "${PUBLISH_SETTLE:-5}"
  echo "live index after: $(live_index)"
  mv "$OUT/publish.txt.partial" "$OUT/publish.txt"
  echo "PUBLISHED."
fi
}

# Encrypted backup of the staging Terraform state after a release (spec 027, PR 3b). Founder-run; changes nothing in AWS.
#   scripts/staging/release/release.sh state-backup BACKUP COMMIT          after a release (MIGRATE and IMAGE applied)
#   scripts/staging/release/release.sh state-backup BACKUP COMMIT INFRA    after an INFRA apply alone
# One run at a time (a lock). The expected address count comes from that plan's own prior state plus its creates minus its deletes, plus the
# data sources it reads for the first time (Terraform keeps those in the state too: the 2026-11-07 INFRA apply went 244 -> 255 with 10 creates
# and one new data source). A flag apply after an IMAGE apply replaces the API task definition one for one, so the count still holds. The
# written state's serial must be newer than the one recorded with that plan, and the live state must match it by an ORDER-FREE JSON hash (`state pull` is not
# byte-stable). The state holds secrets: it is written ONLY inside the encrypted volume, and nothing here prints it.
# hdiutil asks for a NEW passphrase (create), then again (attach), then once more (read-only re-open). Save it before the third prompt.
# The image lands in ~/telesphoros-private/tfstate-backup-<day>-<commit8>.dmg; the Drive copy and its round trip come next, by hand. A run
# that stops after step 2 leaves its image behind, and the next run refuses it: read why it stopped, then delete that image yourself.
cmd_state_backup() {
USAGE="usage: release.sh state-backup BACKUP COMMIT [IMAGE|INFRA] (BACKUP confirms that this writes the state into a new encrypted image)"
[ "${1:-}" = BACKUP ] || die "$USAGE"
COMMIT="${2:-}"
KIND="${3:-IMAGE}"
case "$KIND" in
  IMAGE) T=i; LOGS=(m i); WHICH="the MIGRATE and IMAGE apply logs of this release are" ;;
  INFRA) T=x; LOGS=(x); WHICH="the INFRA apply log of this release is" ;;
  *) die "$USAGE" ;;
esac
release_folder "$COMMIT"
load_stack
DAY=$(date +%Y-%m-%d)
IMG="$PRIVATE/tfstate-backup-$DAY-${COMMIT:0:8}.dmg"
VOL="tfstate-$DAY-${COMMIT:0:8}"
MNT="$PRIVATE/mnt-$VOL"
LOCK="$PRIVATE/.state-backup.lock"
mkdir "$LOCK" 2>/dev/null || die "another run of this script holds $LOCK"
trap 'rmdir "$LOCK" 2>/dev/null || true' EXIT
echo "state-backup ${COMMIT:0:8} started $(date -u +%H:%M:%SZ)"

SUM='const c=require("crypto"),h=(x)=>c.createHash("sha256").update(x).digest("hex");
const norm=(v)=>Array.isArray(v)?v.map(norm).map((x)=>JSON.stringify(x)).sort().map((x)=>JSON.parse(x)):v&&typeof v==="object"?Object.fromEntries(Object.keys(v).sort().map((k)=>[k,norm(v[k])])):v;
const sum=(b)=>{const j=JSON.parse(b);return [j.serial,String(j.lineage).slice(0,8),b.length,h(JSON.stringify(norm(j)))].join(" ")};'

echo "== 1. Preconditions"
[ ! -e "$IMG" ] || die "$IMG already exists"
[ ! -e "$MNT" ] || die "$MNT exists: tell Claude"
for l in "${LOGS[@]}"; do
  grep -qx '== apply exit status: 0' "$OUT/$l-apply.txt" 2>/dev/null || die "$WHICH missing or not clean"
done
FLOOR=$(node -e 'const s=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).serial;if(!Number.isInteger(s))process.exit(3);console.log(s)' "$OUT/$T.tfplan.meta.json") \
  || die "no state serial in the $KIND plan's record ($T.tfplan.meta.json)"
gate_quiet
gate_identity
EXPECT=$(node -e '
const p = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
const count = (m) => (m?.resources ?? []).length + (m?.child_modules ?? []).reduce((n, c) => n + count(c), 0);
const prior = new Set();
const walk = (m) => { for (const r of m?.resources ?? []) prior.add(r.address); for (const c of m?.child_modules ?? []) walk(c); };
walk(p.prior_state?.values?.root_module);
let add = 0, del = 0, read = 0;
for (const rc of p.resource_changes ?? []) {
  const a = rc.change.actions;
  if (a.includes("create")) add++;
  if (a.includes("delete")) del++;
  if (a.length === 1 && a[0] === "read" && !prior.has(rc.address)) read++; // a data source read for the first time is kept in the state
}
console.log(count(p.prior_state?.values?.root_module) + add - del + read);' "$OUT/$T.plan.json") || die "cannot read $T.plan.json"
LIST=$("$TERRAFORM" -chdir="$TFDIR" state list </dev/null) || die "state list failed"
COUNT=$(printf '%s\n' "$LIST" | grep -c .)
echo "live: $COUNT addresses; expected from the $KIND plan: $EXPECT"
[ "$COUNT" = "$EXPECT" ] || die "expected $EXPECT addresses, found $COUNT: the state moved; tell Claude"
echo ok

echo "== 2. Create the encrypted image (enter a NEW passphrase)"
hdiutil create -size 20m -fs APFS -volname "$VOL" -encryption AES-256 -stdinpass -quiet "$IMG" || die "create failed"

echo "== 3. Attach (enter the passphrase again)"
mkdir "$MNT"
hdiutil attach "$IMG" -stdinpass -mountpoint "$MNT" -nobrowse -quiet || { rmdir "$MNT"; die "attach failed"; }
"$TERRAFORM" -chdir="$TFDIR" state pull </dev/null > "$MNT/terraform.tfstate" || { hdiutil detach "$MNT" -quiet; rmdir "$MNT"; die "state pull failed"; }
INNER=$(sha "$MNT/terraform.tfstate")
read -r ISERIAL ILIN IBYTES ICANON <<<"$(node -e "$SUM"'console.log(sum(require("fs").readFileSync(process.argv[1],"utf8")))' "$MNT/terraform.tfstate")"
hdiutil detach "$MNT" -quiet || die "detach failed"
rmdir "$MNT"
echo "written: serial $ISERIAL, lineage $ILIN..., $IBYTES bytes, order-free sha256 $ICANON"
[ "$ISERIAL" -gt "$FLOOR" ] || die "serial $ISERIAL is not newer than the $FLOOR recorded with the $KIND plan"

echo "== 4. Same content as the live state? (one more pull, summarized in memory)"
read -r LSERIAL LLIN LBYTES LCANON <<<"$("$TERRAFORM" -chdir="$TFDIR" state pull </dev/null | node -e "$SUM"'let s="";process.stdin.setEncoding("utf8");process.stdin.on("data",d=>s+=d).on("end",()=>console.log(sum(s)))')"
echo "live:    serial $LSERIAL, lineage $LLIN..., $LBYTES bytes, order-free sha256 $LCANON"
[ "$LSERIAL" = "$ISERIAL" ] && [ "$LLIN" = "$ILIN" ] || die "the state changed while backing up (serial or lineage): tell Claude"
[ "$LCANON" = "$ICANON" ] || die "same serial, but the content differs: tell Claude (do not upload)"

echo "== 5. Re-open read-only (enter the passphrase a third time)"
mkdir "$MNT"
hdiutil attach "$IMG" -stdinpass -readonly -mountpoint "$MNT" -nobrowse -quiet || { rmdir "$MNT"; die "re-attach failed: wrong passphrase?"; }
AGAIN=$(sha "$MNT/terraform.tfstate")
hdiutil detach "$MNT" -quiet; rmdir "$MNT"
[ "$AGAIN" = "$INNER" ] || die "inner file changed after re-open"
echo "re-open ok"

echo "== 6. Result"
hdiutil isencrypted "$IMG" | grep -E '^encrypted'
echo "image:  $IMG"
echo "image sha256: $(sha "$IMG")"
echo "image bytes:  $(wc -c < "$IMG" | tr -d ' ')"
echo "Done. Next: the Drive copy and its round trip."
}

# Dispatch: one subcommand, then that step's own arguments, exactly as the old script took them.
COMMAND="${1:-}"
case "$COMMAND" in
  claim) shift; cmd_claim "$@" ;;
  plan) shift; cmd_plan "$@" ;;
  apply) shift; cmd_apply "$@" ;;
  apply-run) shift; cmd_apply_run "$@" ;;
  image) shift; cmd_image "$@" ;;
  migrate) shift; cmd_migrate "$@" ;;
  prune-snapshots) shift; cmd_prune_snapshots "$@" ;;
  verify) shift; cmd_verify "$@" ;;
  frontend) shift; cmd_frontend "$@" ;;
  state-backup) shift; cmd_state_backup "$@" ;;
  *) die "usage: release.sh claim|plan|apply|image|migrate|prune-snapshots|verify|frontend|state-backup ... (apply-run is internal: run only by release.sh apply)" ;;
esac
