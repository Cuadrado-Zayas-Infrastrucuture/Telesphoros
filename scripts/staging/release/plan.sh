#!/usr/bin/env bash
# Plan one step of a release onto running synthetic staging (spec 027, PR 3a). Founder-run, under the claim. PLAN ONLY: never applies.
#   CLAIM_OWNER=NAME scripts/staging/release/plan.sh MIGRATE COMMIT   api_migrate_image = NEW (releases/COMMIT/new_image.txt), api_image stays
#   CLAIM_OWNER=NAME scripts/staging/release/plan.sh IMAGE COMMIT     both images NEW; writes releases/COMMIT/release.tfvars
#   CLAIM_OWNER=NAME scripts/staging/release/plan.sh INFRA COMMIT     the canonical var file unchanged: merged Terraform alone, before a release
#   CLAIM_OWNER=NAME scripts/staging/release/plan.sh FENCE-CLOSE|FENCE-OPEN COMMIT OPERATION_ID  same image, exact medication flag delta only
#   CLAIM_OWNER=NAME scripts/staging/release/plan.sh ASSESSMENT-ON|ASSESSMENT-OFF COMMIT OPERATION_ID  same image, exact synthetic assessment flag delta only
#   CLAIM_OWNER=NAME scripts/staging/release/plan.sh SIGNER-KEYS-ON|SIGNER-KEYS-OFF COMMIT OPERATION_ID  same image, the API's signer public keys only
#   CLAIM_OWNER=NAME scripts/staging/release/plan.sh HELP-ON|HELP-OFF COMMIT OPERATION_ID  same image, Help's model settings and its one IAM policy only
# Reads only current.tfvars (and, for IMAGE, the file made from it); the clone must be at exactly COMMIT. Each plan is checked by release-check.mjs
# and recorded next to itself (state serial and lineage, clone HEAD, var file and plan sha256). Read the plan text, then apply.sh with its sha256.
# Every plan first builds each Lambda bundle in the clone (lib.sh build_lambdas) and records the zips it made (PLAN.bundles).
set -euo pipefail
umask 077
# shellcheck source=scripts/staging/release/lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"
MODE="${1:-}"; COMMIT="${2:-}"
case "$MODE" in MIGRATE) T=m ;; IMAGE) T=i ;; INFRA) T=x ;; FENCE-CLOSE) T=fc ;; FENCE-OPEN) T=fo ;; ASSESSMENT-ON) T=ae ;; ASSESSMENT-OFF) T=ad ;; SIGNER-KEYS-ON) T=ke ;; SIGNER-KEYS-OFF) T=kd ;; HELP-ON) T=he ;; HELP-OFF) T=hd ;; *) die "usage: plan.sh MIGRATE|IMAGE|INFRA|FENCE-CLOSE|FENCE-OPEN|ASSESSMENT-ON|ASSESSMENT-OFF|SIGNER-KEYS-ON|SIGNER-KEYS-OFF|HELP-ON|HELP-OFF COMMIT" ;; esac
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
if [ "$MODE" = IMAGE ] && [ ! -e "$OUT/migrate-status.txt" ]; then echo "migrations next: CLAIM_OWNER=$CLAIM_OWNER $HERE/migrate.sh MIGRATE $COMMIT, then at once the apply below (staging is down in between)"; fi
echo "NOT APPLIED. Read $OUT/$T.txt line by line, then: CLAIM_OWNER=$CLAIM_OWNER $HERE/apply.sh $MODE $COMMIT $PLANSHA${OPERATION:+ $OPERATION}"
