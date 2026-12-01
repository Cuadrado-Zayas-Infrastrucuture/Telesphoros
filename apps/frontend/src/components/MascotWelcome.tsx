import type { ReactNode } from 'react';
import mascot from '@/assets/telesphoros-mascot.png';
import '@/styles/mascot-welcome.css';

/** Approved landing companion layout for the Telesphoros mascot. */
export function MascotWelcome({ children, alt = 'Telesphoros mascot in a teal cloak' }: { context?: 'landing'; children: ReactNode; alt?: string }) {
  return (
    <div className="mascot-welcome mascot-welcome--landing mascot-welcome--companion" data-mascot-context="landing" data-mascot-variant="companion">
      <img className="mascot-welcome-image mascot-plate" src={mascot} width="162" height="192" alt={alt} loading="lazy" decoding="async" />
      <div className="mascot-welcome-content">{children}</div>
    </div>
  );
}
