/** One medicine on the list: its name, then in words whatever matters before it is opened (CW-4). */
export function MedicineListRow({ name, lines, open, onOpen }: { name: string; lines: readonly string[]; open: boolean; onOpen: () => void }) {
  return (
    <button
      type="button"
      aria-current={open ? 'true' : undefined}
      onClick={onOpen}
      className={`flex min-h-control w-full flex-col items-start justify-center gap-0.5 border-l-4 px-3 py-2 text-left hover:bg-muted ${open ? 'border-l-primary bg-muted' : 'border-l-transparent'}`}
    >
      <span className="font-medium wrap-anywhere">{name}</span>{' '}
      {lines.map((line) => (
        <span key={line} className="text-sm text-muted-foreground">
          {line}.{' '}
        </span>
      ))}
    </button>
  );
}
