import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PatientStickyBar } from '@/components/patients/PatientStickyBar';

describe('PatientStickyBar', () => {
  it('moves keyboard focus to the section a link names, and keeps the link a plain deep link', () => {
    render(
      <>
        <PatientStickyBar label="SYN-004" showClinical showResultsAndFollowups />
        <h2 id="genomic-profile-heading">Genomic profile</h2>
        <h3 id="genomic-check-heading">Check drug</h3>
        <h2 id="demographics-heading">Demographics</h2>
        <h2 id="medications-heading">Medications</h2>
        <section id="patient-results" aria-label="Results" />
        <section id="followups" aria-label="Follow-ups" />
      </>,
    );
    const link = screen.getByRole('link', { name: 'Demographics' });
    expect(link).toHaveAttribute('href', '#demographics-heading');
    fireEvent.click(link);
    const heading = document.getElementById('demographics-heading');
    expect(heading).toHaveFocus();
    expect(heading).toHaveAttribute('tabindex', '-1');
  });
});
