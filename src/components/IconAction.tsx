import type { ComponentPropsWithoutRef } from 'react';

type Props = Omit<ComponentPropsWithoutRef<'button'>, 'aria-label' | 'title' | 'type'> & {
  label: string;
  destructive?: boolean;
};

export function IconAction({ label, destructive, className = '', ...props }: Props) {
  return (
    <button
      {...props}
      type="button"
      className={`m3-action m3-icon-action${destructive ? ' m3-action-danger' : ''} ${className}`.trim()}
      aria-label={label}
      title={label}
    />
  );
}
