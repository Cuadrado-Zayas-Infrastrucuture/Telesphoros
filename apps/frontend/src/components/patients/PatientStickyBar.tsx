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
            <a href={link.href} className="inline-flex min-h-control items-center rounded-md px-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
              {link.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
