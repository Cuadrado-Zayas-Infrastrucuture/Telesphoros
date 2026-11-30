import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ContextDrawer } from './ContextDrawer';

describe('ContextDrawer', () => {
  it('closes on backdrop click only when dismissOnBackdrop is enabled, never on body clicks', () => {
    const onClose = vi.fn();
    render(
      <ContextDrawer open onClose={onClose} title="Help" id="help-drawer" dismissOnBackdrop>
        <p>Article body</p>
      </ContextDrawer>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Help' });
    fireEvent.click(screen.getByText('Article body'));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('does not dismiss when a pointer gesture starts inside the drawer and releases on the backdrop', () => {
    const onClose = vi.fn();
    render(
      <ContextDrawer open onClose={onClose} title="Help" id="help-drawer-drag" dismissOnBackdrop>
        <p>Selectable article text</p>
      </ContextDrawer>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Help' });
    fireEvent.pointerDown(screen.getByText('Selectable article text'));
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('ignores backdrop clicks by default so form and consent drawers stay explicit', () => {
    const onClose = vi.fn();
    render(
      <ContextDrawer open onClose={onClose} title="Storage preferences" id="storage-drawer">
        <p>Preferences form</p>
      </ContextDrawer>,
    );
    fireEvent.click(screen.getByRole('dialog', { name: 'Storage preferences' }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('calls onClose when Escape cancels the dialog', () => {
    const onClose = vi.fn();
    render(
      <ContextDrawer open onClose={onClose} title="Glossary" id="glossary-drawer">
        <p>Definition</p>
      </ContextDrawer>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Glossary' });
    const cancel = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledOnce();
  });
});
