#!/usr/bin/env bash
# Read-only checks after an apply of a release onto running synthetic staging (spec 027, PR 3b). Founder-run. Writes nothing in AWS; safe to
# run again (each run appends to the folder's verify.log). Needs API_BASE_URL in stack.env.
#   scripts/staging/release/verify.sh IMAGE COMMIT
#   scripts/staging/release/verify.sh ASSESSMENT-ON|ASSESSMENT-OFF|SIGNER-KEYS-ON|SIGNER-KEYS-OFF|HELP-ON|HELP-OFF|FENCE-CLOSE COMMIT OPERATION_ID
# The apply it follows must have exited 0, and its var file must still be current.tfvars: what is expected comes from that file, not from the
# running task. Checks: both services steady with every running task on the image current.tfvars names; /ready and /health; no alarm in
# ALARM; a ledger full check since the plan; the medication-fence observation judged by check-medication-fence-rollout.mjs (writes closed);
# the synthetic assessment settings present exactly when current.tfvars switches it on; and the knowledge signers' public keys present exactly
# when current.tfvars switches them on, each one the public key KMS holds for that signer (read-only); and Help's model settings in the API task and
# Help's policy on the API task role present exactly when current.tfvars switches help_model_enabled on (help-verify.mjs). Writes verify-ok.txt next to the apply only when
# every check passes, with the current.tfvars sha256 it verified (frontend.sh publishes only on that). A `hold` with task-not-stable or
# deployment-not-complete right after an apply means "run it again in five minutes": old tasks can still be stopping.
set -uo pipefail
umask 077
# shellcheck source=scripts/staging/release/lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"
MODE="${1:-}"; COMMIT="${2:-}"; OPERATION="${3:-}"
case "$MODE" in
  IMAGE) T=i ;; ASSESSMENT-ON) T=ae ;; ASSESSMENT-OFF) T=ad ;; SIGNER-KEYS-ON) T=ke ;; SIGNER-KEYS-OFF) T=kd ;; HELP-ON) T=he ;; HELP-OFF) T=hd ;; FENCE-CLOSE) T="fc" ;;
  FENCE-OPEN) die "verify.sh checks a closed medication fence only (check-medication-fence-rollout.mjs): tell Claude" ;;
  *) die "usage: verify.sh IMAGE COMMIT, or verify.sh ASSESSMENT-ON|ASSESSMENT-OFF|SIGNER-KEYS-ON|SIGNER-KEYS-OFF|HELP-ON|HELP-OFF|FENCE-CLOSE COMMIT OPERATION_ID" ;;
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
grep -Eq '^medication_writes_enabled[[:space:]]*=[[:space:]]*true' "$CURRENT" && die "current.tfvars opens medication writes: verify.sh checks a closed fence only; tell Claude"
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
