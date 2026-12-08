# FD-4b: no credentials, deployment, Python, or synthetic reader in this image.
# Layer order follows how often each input changes, so an edit reruns only the steps that read it: a docs, spec, Terraform, CI, frontend or test edit
# reruns nothing here, a worker edit only the worker bundle, a backend edit the backend build and the steps after it. Every COPY names its files; the
# build stage never copies the whole context (.github/ci/cache.test.mjs and guard.test.mjs hold this order and these inputs).
FROM node:22.23.5-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS build
WORKDIR /workspace
RUN npm install --global pnpm@10.28.0
# Dependency fetch depends only on reviewed lock/workspace inputs.
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch --frozen-lockfile
# The install reads only the manifests: every workspace package's package.json (pnpm checks each against the lockfile), the root one and .npmrc. No
# workspace package has an install-time script, so no source is needed here.
COPY package.json .npmrc ./
COPY apps/ai-service/package.json apps/ai-service/
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/
COPY apps/worker/package.json apps/worker/
COPY packages/cpic-schema/package.json packages/cpic-schema/
COPY packages/fake-idp/package.json packages/fake-idp/
COPY packages/fhir-utils/package.json packages/fhir-utils/
COPY packages/help-content/package.json packages/help-content/
COPY packages/jobs/package.json packages/jobs/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/smart-pilot/package.json packages/smart-pilot/
COPY infrastructure/lambda/password-change-notifier/package.json infrastructure/lambda/password-change-notifier/
COPY infrastructure/lambda/staging-freshness/package.json infrastructure/lambda/staging-freshness/
RUN pnpm install --frozen-lockfile --offline
# The libraries the backend and the worker compile against, built once here (the backend's and the worker's prebuild name these). The marker then
# makes those prebuilds skip the rebuild, as the workspace's own `run build` does; it exists in this stage only.
COPY scripts/workspace-build/workspace.cjs scripts/workspace-build/
COPY packages/shared-types packages/shared-types
COPY packages/cpic-schema packages/cpic-schema
COPY packages/fhir-utils packages/fhir-utils
COPY packages/jobs packages/jobs
# The help lane (spec 053 C3a): the AI service builds as a library, and its build compiles Help's articles in, so their source is an input here and
# never ships (the deployment carries only the AI service's dist).
COPY packages/help-content/tsconfig.json packages/help-content/
COPY packages/help-content/src packages/help-content/src
COPY apps/ai-service/tsconfig.json apps/ai-service/tsup.config.ts apps/ai-service/
COPY apps/ai-service/src apps/ai-service/src
RUN node scripts/workspace-build/workspace.cjs prepare shared-types cpic-schema fhir-utils jobs ai-service
ENV TELESPHOROS_WORKSPACE_PREPARED=1
# The backend's build inputs and the files its deployment ships (migrations). Tests, scripts and lint/test configuration are not copied: the cleanup
# below removed them from the deployment anyway.
COPY apps/backend/tsconfig.json apps/backend/tsconfig.build.json apps/backend/
COPY apps/backend/migrations apps/backend/migrations
COPY apps/backend/src apps/backend/src
RUN pnpm --filter @telesphoros/backend build
# Legacy deploy keeps workspace isolation without altering the shared lockfile.
# Remove only checkout backlinks from the disposable deploy output; the existing
# graph comparison still refuses any missing or changed production dependency.
COPY infrastructure/docker/dependency-graph.cjs infrastructure/docker/
RUN node infrastructure/docker/dependency-graph.cjs record && pnpm --filter @telesphoros/backend deploy --legacy --prod /output && find /output -type l -lname '*workspace/*' -delete && node infrastructure/docker/dependency-graph.cjs compare
# Removes only throwaway build output, never the checkout.
RUN rm -rf /output/src /output/test /output/scripts /output/*.mjs /output/jest.config.js /output/tsconfig*.json /output/README.md && find /output -name '*.map' -delete
# The background worker is one self-contained bundle (its workspace packages and the backend's database TLS rule are compiled in); it runs from this same
# image as `node worker/main.js` and needs only modules the API already ships (pg, zod, the AWS SDK).
COPY apps/worker/tsconfig.json apps/worker/tsup.config.ts apps/worker/
COPY apps/worker/src apps/worker/src
# The worker's main.ts imports test/test-jobs.ts behind the WORKER_TEST_JOBS switch (audit D7), so the test directory is a build input; the jobs are never registered in production.
COPY apps/worker/test apps/worker/test
RUN pnpm --filter @telesphoros/worker build
RUN mkdir /output/worker && cp apps/worker/dist/main.js /output/worker/main.js
# The finished application must carry no native code: Node's reviewed library closure (runtime_files) is all the runtime has.
COPY infrastructure/docker/runtime-rootfs.cjs infrastructure/docker/
RUN node infrastructure/docker/runtime-rootfs.cjs check /output

# Reads nothing from the build stage, so it stays cached across application changes and builds beside the build stage.
FROM node:22.23.5-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS runtime_files
# Fixed versions from the blocking scan; unavailable fixes fail the build. glibc and dpkg are below the gate (Debian rates them medium/low) but
# the registry scan reports them high, and Debian has fixes (2026-10-30), so they are pinned too.
RUN apt-get update && apt-get install --yes --no-install-recommends --only-upgrade \
    libcap2=1:2.66-4+deb12u3+b1 libgnutls30=3.7.9-2+deb12u7 \
    libpcre2-8-0=10.42-1+deb12u2 perl-base=5.36.0-7+deb12u4 \
    libc6=2.36-9+deb12u14 libc-bin=2.36-9+deb12u14 dpkg=1.21.23 \
    && rm -rf /var/lib/apt/lists/*
COPY infrastructure/docker/runtime-rootfs.cjs /tmp/runtime-rootfs.cjs
RUN node /tmp/runtime-rootfs.cjs /runtime-rootfs
COPY infrastructure/docker/global-bundle.pem infrastructure/docker/global-bundle.sha256 /opt/telesphoros/ca/
RUN cd /opt/telesphoros/ca && sha256sum --check global-bundle.sha256

# Carry only Node's reviewed shared-library closure, not the build OS utilities.
# The generated root retains Debian identity and the copied libraries' inventory.
# Layers from least to most often changed: the runtime root, the CA bundle, the synthetic knowledge, then the application.
FROM scratch AS runtime
COPY --from=runtime_files /runtime-rootfs/ /
COPY --from=runtime_files /opt/telesphoros/ca/ /opt/telesphoros/ca/
WORKDIR /app
# Synthetic knowledge for the structured assessment (spec 032 S3): invented genes and drugs, data only. The API reads it only while SYNTHETIC_ASSESSMENT is enabled.
COPY data/fixtures/knowledge/synthetic-structured/ /app/synthetic-knowledge/
COPY --from=build /output/ ./
# Report intake stages uploads in /tmp, where ECS mounts the task's ephemeral `scratch` volume (api-compute.tf). ECS gives that volume the image's /tmp
# permissions (1777, from runtime-rootfs.cjs) only for a path the image declares a VOLUME; without it the volume is root-owned 0755 and user 10001 cannot write.
VOLUME ["/tmp"]
ENV PATH=/usr/local/bin NODE_ENV=production NODE_EXTRA_CA_CERTS=/opt/telesphoros/ca/global-bundle.pem LANG=C LC_ALL=C LANGUAGE=C
USER 10001:10001
EXPOSE 3000
ENTRYPOINT ["node"]
CMD ["dist/main.js"]
