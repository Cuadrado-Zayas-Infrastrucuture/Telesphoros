/**
 * Moves keyboard focus to the section a sticky-bar link names. The target is given a tab stop only if it has none, so the heading itself stays
 * out of the normal tab order. The link's default jump still runs, so the address and the scroll position follow the link as before.
 */
function focusSection(href: string) {
  const target = document.getElementById(href.slice(1));
  if (!(target instanceof HTMLElement)) return;
  if (target.tabIndex < 0) target.tabIndex = -1;
  target.focus();
}

/**
 * The sticky section bar on the patient page: the record's name, and links to each section (spec 042 D9), so the person never has to scroll back
 * to the top. Only the sections the person may see are listed: the genomic sections need the clinical roles (spec 042 D6), the results and
 * follow-ups need the record to be there at all. Following a link also moves keyboard focus to the section, so a keyboard or screen-reader user
 * lands where the link said they would.
 */
export function PatientStickyBar({ label, showClinical, showResultsAndFollowups }: { label: string; showClinical: boolean; showResultsAndFollowups: boolean }) {
  const links = [
    ...(showClinical
      ? [
          { href: '#genomic-profile-heading', text: 'Profile' },
          { href: '#genomic-check-heading', text: 'Check drug' },
        ]
      : []),
    { href: '#demographics-heading', text: 'Demographics' },
    { href: '#medications-heading', text: 'Medications' },
    ...(showResultsAndFollowups
      ? [
          { href: '#patient-results', text: 'Results' },
          { href: '#followups', text: 'Follow-ups' },
        ]
      : []),
  ];
  return (
    <nav
      aria-label="Patient sections"
      className="patient-sticky-bar flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg border border-divider bg-panel px-3 py-1 shadow-panel"
    >
      <span className="slashed-zero text-sm font-semibold text-foreground">{label}</span>
      <ul className="flex flex-wrap items-center gap-1">
        {links.map((link) => (
          <li key={link.href}>
            <a
              href={link.href}
              onClick={() => focusSection(link.href)}
              className="inline-flex min-h-control items-center rounded-md px-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              {link.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
