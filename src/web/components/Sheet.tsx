import type { ReactNode } from 'react';
import { useDialog } from '../dialog.ts';

/**
 * A sheet over the page. `alert`: it asks something that has to be answered. Without `lightDismiss` a touch beside it
 * does not close it, for a sheet that should be read before it goes.
 */
export function Sheet({ label, onClose, alert = false, lightDismiss = true, className, children }: {
  label: string;
  onClose(): void;
  alert?: boolean;
  lightDismiss?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const ref = useDialog<HTMLDivElement>(onClose);
  return (
    <div className="sheet-backdrop" onClick={lightDismiss ? onClose : undefined}>
      <div className={className ? `sheet ${className}` : 'sheet'} ref={ref} role={alert ? 'alertdialog' : 'dialog'} aria-modal="true" aria-label={label} onClick={(event) => event.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}
