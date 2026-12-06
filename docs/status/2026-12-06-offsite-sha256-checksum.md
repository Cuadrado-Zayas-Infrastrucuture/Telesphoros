# Off-site backups can also send a SHA-256 checksum (post-quantum plan, slice C)
Date: 2026-12-06

Slice C of [the post-quantum plan](../design/plans/post-quantum-readiness.md). With `BACKUP_S3_SHA256_CHECKSUM=true`, every off-site upload
also carries `x-amz-checksum-sha256` as a plain header, and the upload is refused unless the provider confirms the same value.
`Content-MD5` and the ETag check stay, as decided (D5). The setting is off by default, because several S3-compatible providers refuse
checksum headers. [offsite-backups.md](../ops/offsite-backups.md) documents it, with a question for choosing a provider. Nothing is applied:
no provider is chosen yet.
