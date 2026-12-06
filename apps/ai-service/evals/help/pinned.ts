/**
 * The digests the help gate was last measured against (help-lane.md FR-H7, FR-010): the template, the HC3 and HC4 lexicons, the product's
 * articles and glossary, the gated model's identity and the limits. Changing any of them changes the help lane's version; the gate is red
 * until these are updated in a reviewed diff, which is the moment to re-measure. A content change to an article re-pins here too.
 *
 * No code runs in an agent session (P2): these are the values the gate test printed on this pull request's first CI run (plan C2c section 5).
 * The model digest equals the clinical gate's (evals/pinned.ts), as both gate the same scripted model.
 */
export const HELP_PINNED: Readonly<Record<string, string>> = {
  template: 'sha256:a6e58358fb0afd4644179a8b90a035d9f3b3f482bcb192beebeaa8166247c3fc',
  lexicon: 'sha256:32379a580bfac867a636631ba18e180e388de1169fdf04670282fa187955a3e4',
  corpus: 'sha256:8277ab97b17ba080bb156eb176f2eb8d7e0ec86b0e456433438a9a45446ce379',
  model: 'sha256:4fd7c803068e47f164356d25f2ee08b406682cf838fefd6e8d719e0af31f9be6',
  limits: 'sha256:c4c2982892d4b93bcaecdba8109525702a02e498c9f134d09980447106885368',
};
